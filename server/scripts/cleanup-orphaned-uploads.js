// Clean up storage objects that were uploaded through a signed URL but never
// registered as documents (for example an abandoned upload). Dry-run by
// default; pass --apply to delete. Only objects older than --max-age-hours
// (default 24) are considered, so an upload that is still in progress is safe.
//
// Usage, from server/:
//   node scripts/cleanup-orphaned-uploads.js
//   node scripts/cleanup-orphaned-uploads.js --apply --max-age-hours=48
import "dotenv/config";
import { prisma } from "../src/prisma.js";
import { deleteStorageObject, listStorageObjects } from "../src/storage.js";

const apply = process.argv.includes("--apply");
const hoursArgument = process.argv.find((argument) => argument.startsWith("--max-age-hours="));
const maxAgeHours = hoursArgument ? Number(hoursArgument.split("=")[1]) : 24;

if (!Number.isFinite(maxAgeHours) || maxAgeHours <= 0) {
  console.error("--max-age-hours must be a positive number.");
  process.exit(1);
}

const olderThan = new Date(Date.now() - maxAgeHours * 60 * 60 * 1000);

try {
  // Both prefixes: normal uploads (cases/) and Phase 7 client-request
  // quarantines (quarantine/) whose submit never completed (e.g. blocked
  // by the malware-scanner fail-safe) would otherwise accumulate forever.
  const prefixes = ["cases/", "quarantine/"];
  let scannedObjects = 0;
  let orphaned = 0;
  let deleted = 0;

  for (const prefix of prefixes) {
    const objects = await listStorageObjects({ prefix, olderThan });
    scannedObjects += objects.length;

    for (const object of objects) {
      const document = await prisma.document.findUnique({
        where: { objectKey: object.key },
        select: { id: true },
      });
      if (document) continue;
      const submission = await prisma.documentRequestSubmission.findFirst({
        where: { storageKey: object.key },
        select: { id: true },
      });
      if (submission) continue;

      orphaned += 1;
      if (apply) {
        await deleteStorageObject(object.key);
        deleted += 1;
      }
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: apply ? "apply" : "dry-run",
        prefixes,
        olderThanHours: maxAgeHours,
        scannedObjects,
        orphanedObjects: orphaned,
        deletedObjects: deleted,
      },
      null,
      2
    )
  );
} catch (err) {
  console.error(`Cleanup failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
