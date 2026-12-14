import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { validateFileSignature } from "./fileSignatures.js";

const REQUIRED_ENV = [
  "NEON_STORAGE_ENDPOINT",
  "NEON_STORAGE_REGION",
  "NEON_STORAGE_BUCKET",
  "NEON_STORAGE_ACCESS_KEY_ID",
  "NEON_STORAGE_SECRET_ACCESS_KEY",
];
const URL_EXPIRY_SECONDS = 300;
let cachedClient = null;

export class StorageNotConfiguredError extends Error {
  constructor(missing) {
    super(`Document storage is not configured. Missing: ${missing.join(", ")}`);
    this.code = "STORAGE_NOT_CONFIGURED";
  }
}

export function getStorageConfig(env = process.env) {
  const missing = REQUIRED_ENV.filter((name) => !env[name]);
  if (missing.length > 0) throw new StorageNotConfiguredError(missing);
  return {
    endpoint: env.NEON_STORAGE_ENDPOINT,
    region: env.NEON_STORAGE_REGION,
    bucket: env.NEON_STORAGE_BUCKET,
    accessKeyId: env.NEON_STORAGE_ACCESS_KEY_ID,
    secretAccessKey: env.NEON_STORAGE_SECRET_ACCESS_KEY,
  };
}

function getStorage() {
  const config = getStorageConfig();
  if (!cachedClient) {
    cachedClient = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      forcePathStyle: true,
    });
  }
  return { client: cachedClient, bucket: config.bucket };
}

export async function createPresignedUploadUrl({ objectKey, mimeType, size }) {
  const { client, bucket } = getStorage();
  return getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      ContentType: mimeType,
      ContentLength: size,
    }),
    { expiresIn: URL_EXPIRY_SECONDS }
  );
}

export async function assertObjectUploaded({ objectKey, mimeType, size }) {
  const { client, bucket } = getStorage();
  let metadata;
  try {
    metadata = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }));
  } catch (err) {
    if (err?.$metadata?.httpStatusCode === 404 || err?.name === "NotFound" || err?.name === "NoSuchKey") {
      const notFound = new Error("Uploaded object was not found.");
      notFound.code = "UPLOAD_NOT_FOUND";
      throw notFound;
    }
    throw err;
  }
  if (metadata.ContentLength !== size || metadata.ContentType !== mimeType) {
    const mismatch = new Error("Uploaded object metadata does not match the approved upload.");
    mismatch.code = "UPLOAD_MISMATCH";
    throw mismatch;
  }

  // Verify the actual bytes, not just the declared extension and MIME type.
  // Only a small prefix is fetched; the full object is never buffered here.
  const prefix = await readObjectPrefix(client, bucket, objectKey, 512);
  if (!validateFileSignature(mimeType, prefix)) {
    const mismatch = new Error("File contents do not match the approved file type.");
    mismatch.code = "UPLOAD_MISMATCH";
    throw mismatch;
  }
}

export async function createPresignedDownloadUrl({ objectKey, originalName, mimeType }) {
  const { client, bucket } = getStorage();
  return getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      ResponseContentType: mimeType,
      ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(originalName)}`,
    }),
    { expiresIn: URL_EXPIRY_SECONDS }
  );
}

// Metadata for an existing object (server-side quarantine checks). Throws
// a UPLOAD_NOT_FOUND-coded error when the key does not exist.
export async function getStorageObjectMetadata(objectKey) {
  const { client, bucket } = getStorage();
  try {
    const metadata = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }));
    return { size: metadata.ContentLength ?? null, mimeType: metadata.ContentType ?? null };
  } catch (err) {
    if (err?.$metadata?.httpStatusCode === 404 || err?.name === "NotFound" || err?.name === "NoSuchKey") {
      const notFound = new Error("Stored object was not found.");
      notFound.code = "UPLOAD_NOT_FOUND";
      throw notFound;
    }
    throw err;
  }
}

// Server-side copy used when a quarantined submission is accepted into the
// normal case document collection (quarantine/ -> cases/<caseId>/...).
export async function copyStorageObject(sourceKey, destinationKey) {
  const { client, bucket } = getStorage();
  await client.send(
    new CopyObjectCommand({
      Bucket: bucket,
      CopySource: `/${bucket}/${sourceKey}`,
      Key: destinationKey,
    })
  );
}

export async function deleteStorageObject(objectKey) {
  const { client, bucket } = getStorage();
  try {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey }));
  } catch (err) {
    // Deleting an already-missing object is a successful cleanup, which makes
    // document deletion retryable after a partial failure.
    if (
      err?.$metadata?.httpStatusCode === 404 ||
      err?.name === "NotFound" ||
      err?.name === "NoSuchKey"
    ) {
      return;
    }
    throw err;
  }
}

// List stored objects under a prefix, optionally only objects older than a
// cutoff. Used by the orphaned-upload cleanup tool; paginated so a large
// bucket is never loaded through one response.
export async function listStorageObjects({ prefix = "cases/", olderThan } = {}) {
  const { client, bucket } = getStorage();
  const objects = [];
  let continuationToken;
  do {
    const page = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      })
    );
    for (const item of page.Contents ?? []) {
      if (!olderThan || (item.LastModified && item.LastModified < olderThan)) {
        objects.push({
          key: item.Key,
          size: item.Size,
          lastModified: item.LastModified,
        });
      }
    }
    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (continuationToken);
  return objects;
}

// Read the object back into memory for server-side text extraction. Text
// extraction is capped at 10 MB, so buffering is bounded.
export async function getObjectBuffer(objectKey) {
  const { client, bucket } = getStorage();
  const object = await client.send(
    new GetObjectCommand({ Bucket: bucket, Key: objectKey })
  );
  if (!object.Body) {
    const notFound = new Error("Stored object has no body.");
    notFound.code = "UPLOAD_NOT_FOUND";
    throw notFound;
  }
  return bodyToBuffer(object.Body);
}

async function readObjectPrefix(client, bucket, objectKey, length) {
  const object = await client.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      Range: `bytes=0-${length - 1}`,
    })
  );
  if (!object.Body) {
    const notFound = new Error("Stored object has no body.");
    notFound.code = "UPLOAD_NOT_FOUND";
    throw notFound;
  }
  return bodyToBuffer(object.Body);
}

async function bodyToBuffer(body) {
  if (typeof body.transformToByteArray === "function") {
    return Buffer.from(await body.transformToByteArray());
  }
  const chunks = [];
  for await (const chunk of body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export const STORAGE_URL_EXPIRY_SECONDS = URL_EXPIRY_SECONDS;
