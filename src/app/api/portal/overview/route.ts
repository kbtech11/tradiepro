import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { getSignedFileUrl } from "@/lib/storage";
import { generateRandomToken, sha256 } from "@/lib/crypto";
import { getDecryptedIntegration, type StripeConfig } from "@/lib/integrations";

export async function GET() {
  const auth = await requireAuth(["CLIENT"]);
  if (auth.errorResponse) return auth.errorResponse;

  const clientId = auth.user.clientId;
  if (!clientId) {
    return NextResponse.json({ error: "No client linked to account" }, { status: 403 });
  }

  const [client, quotes, jobs, invoices, documents, bookings, stripeCfg] = await Promise.all([
    prisma.client.findUnique({ where: { id: clientId } }),
    prisma.quote.findMany({
      where: { clientId, deletedAt: null },
      include: { items: { orderBy: { sortOrder: "asc" } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.job.findMany({
      where: { clientId, deletedAt: null },
      include: {
        serviceType: { select: { name: true } },
        assignments: {
          include: { staff: { select: { name: true } } },
        },
        photos: {
          where: { deletedAt: null, clientVisible: true },
          orderBy: { uploadedAt: "desc" },
        },
        notes: {
          where: { deletedAt: null, isInternal: false },
          orderBy: { createdAt: "desc" },
        },
        timesheets: {
          select: { totalMinutes: true },
        },
        messages: {
          orderBy: { createdAt: "asc" },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.invoice.findMany({
      where: { clientId, deletedAt: null, status: { not: "DRAFT" } },
      include: {
        items: { orderBy: { sortOrder: "asc" } },
        payments: {
          where: { status: { in: ["SUCCEEDED", "PARTIALLY_REFUNDED"] } },
          orderBy: { paidAt: "desc" },
        },
      },
      orderBy: { issueDate: "desc" },
    }),
    prisma.documentRecord.findMany({
      where: { clientId, deletedAt: null, isStaffConfidential: false },
      orderBy: { createdAt: "desc" },
    }),
    prisma.booking.findMany({
      where: {
        clientId,
        deletedAt: null,
        status: { in: ["CONFIRMED", "RESCHEDULED"] },
        startTime: { gte: new Date() },
      },
      include: {
        serviceType: { select: { name: true } },
        assignedStaff: { select: { name: true } },
      },
      orderBy: { startTime: "asc" },
    }),
    getDecryptedIntegration<StripeConfig>("STRIPE"),
  ]);

  // Ensure quotes have a token link so client can e-sign directly from portal
  const quotesWithLinks = await Promise.all(
    quotes.map(async (q) => {
      if (!q.accessTokenHash) {
        const raw = generateRandomToken(24);
        await prisma.quote.update({
          where: { id: q.id },
          data: { accessTokenHash: sha256(raw) },
        });
        return { ...q, publicSignPath: `/quote/${raw}` };
      }
      return { ...q, publicSignPath: null as string | null };
    })
  );

  const jobsWithUrls = await Promise.all(
    jobs.map(async (j) => ({
      ...j,
      totalHours:
        j.timesheets.reduce((sum, t) => sum + t.totalMinutes, 0) / 60,
      photos: await Promise.all(
        j.photos.map(async (p) => ({
          ...p,
          signedUrl: await getSignedFileUrl(p.fileKey, 1800, p.fileName),
        }))
      ),
    }))
  );

  const docsWithUrls = await Promise.all(
    documents.map(async (d) => ({
      ...d,
      signedUrl: d.fileKey
        ? await getSignedFileUrl(d.fileKey, 900, d.fileName || d.title)
        : null,
    }))
  );

  return NextResponse.json({
    client,
    quotes: quotesWithLinks,
    jobs: jobsWithUrls,
    invoices,
    documents: docsWithUrls,
    upcomingBookings: bookings,
    stripeConnected: Boolean(stripeCfg?.config.secretKey),
  });
}
