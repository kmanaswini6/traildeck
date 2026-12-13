// TrailDeck dev seed (Task 1.1).
// Demo lawyer credentials come from SEED_LAWYER_EMAIL and SEED_LAWYER_PASSWORD.
// Add them to server/.env (see server/.env.example). The password is required:
// there is intentionally no default, so a known credential is never created.
import { PrismaClient } from "@prisma/client";
import bcryptjs from "bcryptjs";

const prisma = new PrismaClient();

const SEED_LAWYER_EMAIL = process.env.SEED_LAWYER_EMAIL || "demo.lawyer@traildeck.local";
const SEED_LAWYER_PASSWORD = process.env.SEED_LAWYER_PASSWORD;
const SEED_INTEGRATION_LAWYERS = process.env.SEED_INTEGRATION_LAWYERS === "true";

const INTEGRATION_LAWYERS = [
  { name: "Integration Lawyer A", email: "integration-lawyer-a@traildeck.local" },
  { name: "Integration Lawyer B", email: "integration-lawyer-b@traildeck.local" },
];

function requireSeedPassword() {
  if (!SEED_LAWYER_PASSWORD || SEED_LAWYER_PASSWORD.length < 8) {
    throw new Error(
      "SEED_LAWYER_PASSWORD is required (min 8 characters). Refusing to seed with a default password."
    );
  }
}

async function main() {
  requireSeedPassword();
  const passwordHash = await bcryptjs.hash(SEED_LAWYER_PASSWORD, 10);

  const lawyer = await prisma.user.upsert({
    where: { email: SEED_LAWYER_EMAIL },
    update: {},
    create: {
      name: "Demo Lawyer",
      email: SEED_LAWYER_EMAIL,
      passwordHash,
      role: "LAWYER",
    },
  });

  // Client has no natural unique key, so look up by lawyer + name first.
  const clientName = "Demo Client";
  let client = await prisma.client.findFirst({
    where: { lawyerId: lawyer.id, name: clientName },
  });
  if (!client) {
    client = await prisma.client.create({
      data: {
        name: clientName,
        email: "demo.client@traildeck.local",
        phone: "+1-555-0100",
        lawyerId: lawyer.id,
      },
    });
  }

  await prisma.case.upsert({
    where: {
      lawyerId_caseNumber: { lawyerId: lawyer.id, caseNumber: "DEMO-001" },
    },
    update: {},
    create: {
      title: "Demo Case",
      caseNumber: "DEMO-001",
      court: "Demo County Court",
      type: "Civil",
      opposingParty: "Opposing Party",
      status: "OPEN",
      lawyerId: lawyer.id,
      clientId: client.id,
    },
  });

  console.log("Seeded: lawyer, client, case");

  // Opt-in, development-only fixtures for the real-database integration suite.
  // Gated behind SEED_INTEGRATION_LAWYERS=true so ordinary seeding never
  // creates extra lawyer accounts. Uses the same password hash/password policy
  // as the demo lawyer; no default credential is introduced.
  if (SEED_INTEGRATION_LAWYERS) {
    for (const fixture of INTEGRATION_LAWYERS) {
      await prisma.user.upsert({
        where: { email: fixture.email },
        update: { role: "LAWYER" },
        create: {
          name: fixture.name,
          email: fixture.email,
          passwordHash,
          role: "LAWYER",
        },
      });
    }
    console.log("Seeded: integration lawyer fixtures");
  }
}

try {
  await main();
} catch (err) {
  console.error("Seed failed");
  throw err;
} finally {
  await prisma.$disconnect();
}
