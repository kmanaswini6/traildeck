import "dotenv/config";
import { randomUUID } from "node:crypto";
import { prisma } from "../prisma.js";
import { signToken } from "../auth.js";

// Real development-database support. Nothing here mocks Prisma or creates
// lawyer fixtures automatically. Provision the two fixture lawyers through
// the existing seed mechanism before opting into integration tests.
export const RUN_ID = randomUUID().replaceAll("-", "").slice(0, 12);
export const LAWYER_A_EMAIL = "integration-lawyer-a@traildeck.local";
export const LAWYER_B_EMAIL = "integration-lawyer-b@traildeck.local";

export { prisma };

export async function getLawyerFixtures() {
  const users = await prisma.user.findMany({
    where: { email: { in: [LAWYER_A_EMAIL, LAWYER_B_EMAIL] } },
    select: { id: true, email: true, role: true },
  });
  if (users.length !== 2) {
    throw new Error(
      "Integration fixtures missing. Provision integration-lawyer-a and integration-lawyer-b with the approved existing seed mechanism before running this suite."
    );
  }
  return {
    lawyerA: users.find((user) => user.email === LAWYER_A_EMAIL),
    lawyerB: users.find((user) => user.email === LAWYER_B_EMAIL),
  };
}

export function signAs(user) {
  return signToken(user);
}

export async function disconnectRealDb() {
  await prisma.$disconnect();
}
