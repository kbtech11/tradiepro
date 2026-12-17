import { prisma } from "./prisma";
import type { Prisma } from "@prisma/client";

const DEFAULTS: Record<string, { prefix: string; padding: number }> = {
  JOB: { prefix: "JOB-", padding: 5 },
  QUOTE: { prefix: "QUO-", padding: 5 },
  INVOICE: { prefix: "INV-", padding: 5 },
  RECEIPT: { prefix: "RCT-", padding: 5 },
  BOOKING: { prefix: "BKG-", padding: 5 },
  PAYRUN: { prefix: "PRN-", padding: 5 },
};

export async function nextSequenceNumber(
  key: string,
  tx?: Prisma.TransactionClient
): Promise<string> {
  const client = tx ?? prisma;
  const def = DEFAULTS[key] ?? { prefix: `${key}-`, padding: 5 };

  const updated = await client.sequenceCounter.upsert({
    where: { key },
    update: { currentValue: { increment: 1 } },
    create: {
      key,
      prefix: def.prefix,
      currentValue: 1001,
      padding: def.padding,
    },
  });

  const padded = String(updated.currentValue).padStart(updated.padding, "0");
  return `${updated.prefix}${padded}`;
}
