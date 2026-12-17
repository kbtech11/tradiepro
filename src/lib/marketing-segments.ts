import { prisma } from "./prisma";
import type { LeadSource, LeadStatus, Prisma } from "@prisma/client";

export interface SegmentFilterRules {
  source?: string;
  leadStatus?: string;
  serviceTypeId?: string;
  lastJobWithinDays?: number;
  tags?: string[];
  nurtureOnly?: boolean;
}

export function buildSegmentWhere(rules: SegmentFilterRules): Prisma.ContactWhereInput {
  const andConditions: Prisma.ContactWhereInput[] = [
    { deletedAt: null },
    { unsubscribedAt: null },
    { consentGiven: true },
  ];

  if (rules.source) {
    andConditions.push({
      OR: [
        { source: rules.source },
        { lead: { source: rules.source as LeadSource } },
      ],
    });
  }

  if (rules.leadStatus) {
    andConditions.push({
      lead: { status: rules.leadStatus as LeadStatus, deletedAt: null },
    });
  }

  if (rules.serviceTypeId) {
    andConditions.push({
      lead: { serviceTypeId: rules.serviceTypeId, deletedAt: null },
    });
  }

  if (rules.lastJobWithinDays && rules.lastJobWithinDays > 0) {
    const cutoff = new Date(
      Date.now() - rules.lastJobWithinDays * 24 * 60 * 60 * 1000
    );
    andConditions.push({
      client: {
        jobs: {
          some: {
            deletedAt: null,
            createdAt: { gte: cutoff },
          },
        },
      },
    });
  }

  if (rules.nurtureOnly) {
    andConditions.push({ tags: { has: "Nurture" } });
  }

  if (rules.tags && rules.tags.length > 0) {
    andConditions.push({ tags: { hasSome: rules.tags } });
  }

  return { AND: andConditions };
}

export async function resolveSegmentContacts(rules: SegmentFilterRules) {
  return prisma.contact.findMany({
    where: buildSegmentWhere(rules),
    orderBy: { createdAt: "desc" },
  });
}
