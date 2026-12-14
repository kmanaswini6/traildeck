// Phase 6.4 synthetic demo dataset seed.
//
// SAFETY GATES (all must pass, checked before any DB/storage write):
//   1. SEED_DEMO_DATASET=true must be set explicitly.
//   2. NODE_ENV=production additionally requires DEMO_SEED_ALLOW_PRODUCTION=true.
//   3. A demo lawyer password (>=8 chars) must come from
//      DEMO_LAWYER_PASSWORD or SEED_LAWYER_PASSWORD — there is no default.
//
// All data is invented and synthetic (@example.com emails, fictional
// parties). Idempotent: lawyers/clients/cases/documents upsert by natural
// keys, hearings/chat by content lookup; reruns overwrite demo objects with
// identical bytes and re-index. The one-time invitation link for the second
// client is printed once to the operator terminal (hash-only storage).
//
// Usage (dev, from server/):
//   $env:SEED_DEMO_DATASET="true"; node scripts/seed-demo-dataset.js

import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import { deflateSync } from "node:zlib";
import bcryptjs from "bcryptjs";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { prisma } from "../src/prisma.js";
import { extractStructuredInfo } from "../src/extraction/info.js";
import { getStorageConfig } from "../src/storage.js";
import { indexDocument } from "../src/indexing.js";
import { isEmbeddingConfigured } from "../src/ai/embeddings.js";

if (process.env.SEED_DEMO_DATASET !== "true") {
  console.log(JSON.stringify({ status: "skipped", reason: "SEED_DEMO_DATASET is not true" }));
  process.exit(0);
}
if (process.env.NODE_ENV === "production" && process.env.DEMO_SEED_ALLOW_PRODUCTION !== "true") {
  console.error(
    JSON.stringify({
      status: "refused",
      reason: "NODE_ENV=production requires DEMO_SEED_ALLOW_PRODUCTION=true as a second explicit gate",
    })
  );
  process.exit(1);
}

const password = process.env.DEMO_LAWYER_PASSWORD || process.env.SEED_LAWYER_PASSWORD || "";
if (password.length < 8) {
  console.error(
    JSON.stringify({ status: "refused", reason: "DEMO_LAWYER_PASSWORD/SEED_LAWYER_PASSWORD (>=8 chars) is required; no default exists" })
  );
  process.exit(1);
}

const TEXTS = {
  agreement: [
    "Services Agreement between Northwind Traders (synthetic) and Brightline Media (synthetic).",
    "The supplier must deliver the equipment within forty-five days of signing this agreement.",
    "Payment for services is due ninety days after delivery of a valid invoice.",
    "Either party may terminate this agreement for convenience with fifteen days written notice.",
    "Delayed payments bear a late fee of two percent per month on overdue amounts.",
    "The governing law of this agreement is the law of Delaware.",
    "Warranty coverage for the equipment lasts twenty-four months from delivery.",
  ].join("\n\n"),
  hearingOrder: [
    "Court Order in the matter of Northwind Traders v. Brightline Media (synthetic).",
    "The court orders that the case management hearing be held on 15 March 2027 at 10:00 in Courtroom 4.",
    "Both parties must file their evidence bundles no later than fourteen days before the hearing.",
    "The parties must submit a joint statement of agreed facts seven days before the hearing.",
    "Costs reserved.",
  ].join("\n\n"),
  paymentNotice: [
    "Notice of overdue payment from Brightline Media accounts department (synthetic).",
    "Our records show invoice 1042 for 12,400 dollars remains unpaid forty-five days after issue.",
    "Delayed payments of this invoice attract the late fee described in the services agreement.",
    "Please remit payment within seven days to avoid suspension of services.",
    "If payment has already been sent, please disregard this notice and send remittance advice.",
  ].join("\n\n"),
};

// Minimal VALID one-page image-only PDF with no text layer: simulates a
// scanned page so the extraction pipeline returns NO_TEXT_FOUND (needs OCR)
// instead of failing to parse. Built with a correct xref table; the only
// content is a 4x4 grayscale image drawn by the page content stream.
function buildScannedPdf() {
  const imageStream = deflateSync(Buffer.alloc(4 * 4, 128));
  const content = Buffer.from("q\n200 0 0 200 100 200 cm\n/Im1 Do\nQ\n", "latin1");
  const bodies = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>", "latin1"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "latin1"),
    Buffer.from(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>",
      "latin1"
    ),
    Buffer.concat([
      Buffer.from(`<< /Length ${content.length} >>\nstream\n`, "latin1"),
      content,
      Buffer.from("\nendstream", "latin1"),
    ]),
    Buffer.concat([
      Buffer.from(
        `<< /Type /XObject /Subtype /Image /Width 4 /Height 4 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${imageStream.length} >>\nstream\n`,
        "latin1"
      ),
      imageStream,
      Buffer.from("\nendstream", "latin1"),
    ]),
  ];
  const header = Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1");
  const chunks = [header];
  const offsets = [];
  let offset = header.length;
  bodies.forEach((body, i) => {
    offsets.push(offset);
    const obj = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`, "latin1"),
      body,
      Buffer.from("\nendobj\n", "latin1"),
    ]);
    chunks.push(obj);
    offset += obj.length;
  });
  const xrefStart = offset;
  let xref = `xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) xref += `${String(o).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(chunks);
}

const FAKE_SCANNED_PDF = buildScannedPdf();

async function putObject(objectKey, body, mimeType) {
  const config = getStorageConfig();
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    forcePathStyle: true,
  });
  await client.send(
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: objectKey,
      Body: body,
      ContentType: mimeType,
      ContentLength: body.length,
    })
  );
}

async function upsertLawyer(email, name, passwordHash) {
  return prisma.user.upsert({
    where: { email },
    update: {},
    create: { name, email, passwordHash, role: "LAWYER" },
  });
}

async function findOrCreateClient({ name, email, phone, lawyerId }) {
  const existing = await prisma.client.findFirst({ where: { email, lawyerId } });
  if (existing) return existing;
  return prisma.client.create({ data: { name, email, phone, lawyerId } });
}

async function main() {
  const passwordHash = await bcryptjs.hash(password, 10);
  const lawyerA = await upsertLawyer(
    process.env.DEMO_LAWYER_EMAIL || process.env.SEED_LAWYER_EMAIL || "demo.lawyer@traildeck.local",
    "Demo Lawyer",
    passwordHash
  );
  const lawyerB = await upsertLawyer("demo-lawyer-b@traildeck.local", "Demo Lawyer B", passwordHash);

  const clientPriya = await findOrCreateClient({
    name: "Priya Sharma (synthetic)",
    email: "priya.sharma@example.com",
    phone: "+1-555-0111",
    lawyerId: lawyerA.id,
  });
  const clientRohan = await findOrCreateClient({
    name: "Rohan Kapoor (synthetic)",
    email: "rohan.kapoor@example.com",
    phone: "+1-555-0122",
    lawyerId: lawyerA.id,
  });

  const caseContract = await prisma.case.upsert({
    where: { lawyerId_caseNumber: { lawyerId: lawyerA.id, caseNumber: "DEMO-1001" } },
    update: {},
    create: {
      title: "Northwind Traders contract dispute (synthetic)",
      caseNumber: "DEMO-1001",
      court: "County Court",
      type: "Civil",
      opposingParty: "Brightline Media (synthetic)",
      status: "IN_PROGRESS",
      lawyerId: lawyerA.id,
      clientId: clientPriya.id,
    },
  });
  const caseProperty = await prisma.case.upsert({
    where: { lawyerId_caseNumber: { lawyerId: lawyerA.id, caseNumber: "DEMO-1002" } },
    update: {},
    create: {
      title: "Harbor lease purchase (synthetic)",
      caseNumber: "DEMO-1002",
      court: "County Court",
      type: "Property",
      opposingParty: "Harbor Properties (synthetic)",
      status: "OPEN",
      lawyerId: lawyerA.id,
      clientId: clientRohan.id,
    },
  });
  const caseEmployment = await prisma.case.upsert({
    where: { lawyerId_caseNumber: { lawyerId: lawyerA.id, caseNumber: "DEMO-1003" } },
    update: {},
    create: {
      title: "Fernwell employment notice (synthetic)",
      caseNumber: "DEMO-1003",
      court: "Employment Tribunal",
      type: "Employment",
      opposingParty: "Fernwell Systems (synthetic)",
      status: "OPEN",
      lawyerId: lawyerA.id,
      clientId: clientPriya.id,
    },
  });
  const caseB = await prisma.case.upsert({
    where: { lawyerId_caseNumber: { lawyerId: lawyerB.id, caseNumber: "DEMO-2001" } },
    update: {},
    create: {
      title: "Isolation demo case for Lawyer B (synthetic)",
      caseNumber: "DEMO-2001",
      court: "County Court",
      type: "Civil",
      status: "OPEN",
      lawyerId: lawyerB.id,
      clientId: (await findOrCreateClient({
        name: "Isolation Client (synthetic)",
        email: "isolation-client@example.com",
        lawyerId: lawyerB.id,
      })).id,
    },
  });

  const structuredFor = (text) => {
    const info = extractStructuredInfo("demo-seed", text, "demo-seed");
    return info.success ? info.extraction : null;
  };

  const documentSpecs = [
    {
      caseId: caseContract.id,
      slug: "services-agreement.txt",
      originalName: "services-agreement.txt",
      mimeType: "text/plain",
      body: Buffer.from(TEXTS.agreement),
      status: "COMPLETED",
      extractedText: TEXTS.agreement,
      structured: structuredFor(TEXTS.agreement),
      error: null,
    },
    {
      caseId: caseContract.id,
      slug: "hearing-order.txt",
      originalName: "hearing-order.txt",
      mimeType: "text/plain",
      body: Buffer.from(TEXTS.hearingOrder),
      status: "COMPLETED",
      extractedText: TEXTS.hearingOrder,
      structured: structuredFor(TEXTS.hearingOrder),
      error: null,
    },
    {
      caseId: caseContract.id,
      slug: "payment-notice.txt",
      originalName: "payment-notice.txt",
      mimeType: "text/plain",
      body: Buffer.from(TEXTS.paymentNotice),
      status: "COMPLETED",
      extractedText: TEXTS.paymentNotice,
      structured: structuredFor(TEXTS.paymentNotice),
      error: null,
    },
    {
      caseId: caseProperty.id,
      slug: "scanned-lease.pdf",
      originalName: "scanned-lease.pdf",
      mimeType: "application/pdf",
      body: FAKE_SCANNED_PDF,
      status: "FAILED",
      extractedText: null,
      structured: null,
      error: {
        code: "NO_TEXT_FOUND",
        message: "The PDF contains no extractable text. This may be a scanned document that requires OCR, which TrailDeck does not support yet.",
      },
    },
  ];

  const createdDocs = [];
  for (const spec of documentSpecs) {
    const objectKey = `cases/${spec.caseId}/demo-${spec.slug}`;
    await putObject(objectKey, spec.body, spec.mimeType);
    const data = {
      originalName: spec.originalName,
      mimeType: spec.mimeType,
      size: spec.body.length,
      caseId: spec.caseId,
      status: spec.status,
      extractedText: spec.extractedText,
      structured: spec.structured,
      error: spec.error,
      processedAt: spec.status === "COMPLETED" ? new Date() : null,
      failedAt: spec.status === "FAILED" ? new Date() : null,
      failureCount: spec.status === "FAILED" ? 1 : 0,
    };
    const doc = await prisma.document.upsert({
      where: { objectKey },
      update: data,
      create: { ...data, objectKey },
    });
    createdDocs.push(doc);
  }

  // Hearings (deterministic dates; lookup before create for idempotency).
  const hearingSpecs = [
    { caseId: caseContract.id, lawyerId: lawyerA.id, hearingDate: new Date("2027-03-15T10:00:00Z"), court: "County Court, Courtroom 4", purpose: "Case management hearing", status: "SCHEDULED", notes: "Synthetic demo hearing." },
    { caseId: caseContract.id, lawyerId: lawyerA.id, hearingDate: new Date("2026-11-20T10:00:00Z"), court: "County Court", purpose: "Initial mention", status: "COMPLETED", notes: null },
  ];
  for (const spec of hearingSpecs) {
    const existing = await prisma.hearing.findFirst({
      where: { caseId: spec.caseId, hearingDate: spec.hearingDate, purpose: spec.purpose },
    });
    if (!existing) await prisma.hearing.create({ data: spec });
  }

  // Synthetic chat history for dashboard AI activity.
  const question = "Within how many days must the equipment be delivered?";
  const existingChat = await prisma.chatMessage.findFirst({
    where: { caseId: caseContract.id, role: "USER", content: question },
  });
  if (!existingChat) {
    await prisma.chatMessage.createMany({
      data: [
        { caseId: caseContract.id, lawyerId: lawyerA.id, role: "USER", content: question },
        {
          caseId: caseContract.id,
          lawyerId: lawyerA.id,
          role: "ASSISTANT",
          content: "The services agreement requires delivery within forty-five days of signing.",
          sources: [],
        },
      ],
    });
  }

  // Index completed text documents when embeddings are configured.
  let indexed = 0;
  if (isEmbeddingConfigured()) {
    for (const doc of createdDocs) {
      if (doc.status === "COMPLETED") {
        await indexDocument(doc.id);
        indexed += 1;
      }
    }
  }

  // One invited client (Rohan): revoke unused, issue a fresh token, print once.
  let inviteLink = null;
  const refreshedRohan = await prisma.client.findUnique({ where: { id: clientRohan.id } });
  if (!refreshedRohan.userId) {
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.clientInvite.updateMany({
        where: { clientId: clientRohan.id, usedAt: null },
        data: { usedAt: now },
      });
      await tx.clientInvite.create({
        data: {
          clientId: clientRohan.id,
          lawyerId: lawyerA.id,
          tokenHash,
          expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        },
      });
    });
    inviteLink = `/accept-invite?token=${token}`;
  }

  console.log(
    JSON.stringify(
      {
        status: "seeded",
        environment: process.env.NODE_ENV || "development",
        lawyerA: lawyerA.email,
        lawyerB: lawyerB.email,
        clients: [clientPriya.email, clientRohan.email],
        cases: [caseContract.caseNumber, caseProperty.caseNumber, caseEmployment.caseNumber, caseB.caseNumber],
        documents: createdDocs.map((d) => d.originalName),
        indexedDocuments: indexed,
        inviteLinkClient: clientRohan.email,
        inviteLink: inviteLink ? `(printed once; valid 7 days) ${inviteLink}` : "already linked/skipped",
      },
      null,
      2
    )
  );
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
