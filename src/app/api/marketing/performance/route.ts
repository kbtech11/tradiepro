import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { toCsv } from "@/lib/utils";

export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const now = new Date();
  const from = url.searchParams.get("from")
    ? new Date(`${url.searchParams.get("from")}T00:00:00.000Z`)
    : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = url.searchParams.get("to")
    ? new Date(`${url.searchParams.get("to")}T23:59:59.999Z`)
    : now;
  const format = url.searchParams.get("format") || "json";

  const durationMs = Math.max(86400000, to.getTime() - from.getTime());
  const prevFrom = new Date(from.getTime() - durationMs);
  const prevTo = new Date(from.getTime() - 1);

  const [leads, prevLeads, adStats, campaigns] = await Promise.all([
    prisma.lead.findMany({
      where: { deletedAt: null, createdAt: { gte: from, lte: to } },
      include: {
        bookings: {
          where: { deletedAt: null, status: { not: "CANCELLED" } },
          select: { id: true },
        },
        jobs: {
          where: { deletedAt: null, status: { not: "CANCELLED" } },
          include: {
            invoices: {
              where: { deletedAt: null },
              select: { totalCents: true, amountPaidCents: true },
            },
          },
        },
      },
    }),
    prisma.lead.count({
      where: { deletedAt: null, createdAt: { gte: prevFrom, lte: prevTo } },
    }),
    prisma.adCampaignStat.findMany({
      where: { date: { gte: from, lte: to } },
    }),
    prisma.campaign.findMany({
      where: { deletedAt: null, createdAt: { gte: from, lte: to } },
    }),
  ]);

  const sources = [
    "META",
    "GOOGLE",
    "WEBSITE",
    "WORD_OF_MOUTH",
    "REFERRAL",
    "OTHER",
  ] as const;

  const bySource = sources.map((source) => {
    const srcLeads = leads.filter((l) => l.source === source);
    const bookingsCount = srcLeads.filter(
      (l) => l.bookings.length > 0 || l.status === "BOOKED" || l.status === "WON"
    ).length;
    const jobsWon = srcLeads.filter(
      (l) => l.status === "WON" || l.jobs.some((j) => ["COMPLETED", "INVOICED", "PAID"].includes(j.status))
    ).length;
    const revenueCents = srcLeads.reduce(
      (sum, l) =>
        sum +
        l.jobs.reduce(
          (js, j) =>
            js + j.invoices.reduce((is, inv) => is + inv.totalCents, 0),
          0
        ),
      0
    );

    const adSpendCents =
      source === "META"
        ? adStats
            .filter((s) => s.provider === "META")
            .reduce((sum, s) => sum + s.spendCents, 0)
        : source === "GOOGLE"
        ? adStats
            .filter((s) => s.provider === "GOOGLE")
            .reduce((sum, s) => sum + s.spendCents, 0)
        : 0;

    const leadCount = srcLeads.length;
    const cplCents = leadCount > 0 ? Math.round(adSpendCents / leadCount) : 0;
    const costPerBookedCents =
      bookingsCount > 0 ? Math.round(adSpendCents / bookingsCount) : 0;
    const roiPercent =
      adSpendCents > 0
        ? Math.round(((revenueCents - adSpendCents) / adSpendCents) * 100)
        : 0;

    return {
      source,
      leads: leadCount,
      bookings: bookingsCount,
      jobsWon,
      revenueCents,
      spendCents: adSpendCents,
      cplCents,
      costPerBookedCents,
      roiPercent,
    };
  });

  // Per-campaign attribution (Ad campaigns + Email campaigns)
  const adCampaignMap = new Map<
    string,
    {
      provider: string;
      campaignId: string;
      campaignName: string;
      impressions: number;
      clicks: number;
      spendCents: number;
      leads: number;
      bookings: number;
      revenueCents: number;
    }
  >();

  for (const s of adStats) {
    const key = `${s.provider}:${s.campaignId}`;
    const cur = adCampaignMap.get(key) || {
      provider: s.provider,
      campaignId: s.campaignId,
      campaignName: s.campaignName,
      impressions: 0,
      clicks: 0,
      spendCents: 0,
      leads: 0,
      bookings: 0,
      revenueCents: 0,
    };
    cur.impressions += s.impressions;
    cur.clicks += s.clicks;
    cur.spendCents += s.spendCents;
    adCampaignMap.set(key, cur);
  }

  for (const l of leads) {
    if (!l.adCampaignId) continue;
    const provider = l.source === "META" ? "META" : l.source === "GOOGLE" ? "GOOGLE" : l.source;
    const key = `${provider}:${l.adCampaignId}`;
    const cur = adCampaignMap.get(key) || {
      provider,
      campaignId: l.adCampaignId,
      campaignName: l.utmCampaign || l.adCampaignId,
      impressions: 0,
      clicks: 0,
      spendCents: 0,
      leads: 0,
      bookings: 0,
      revenueCents: 0,
    };
    cur.leads += 1;
    if (l.bookings.length > 0 || l.status === "BOOKED" || l.status === "WON") {
      cur.bookings += 1;
    }
    cur.revenueCents += l.jobs.reduce(
      (js, j) => js + j.invoices.reduce((is, inv) => is + inv.totalCents, 0),
      0
    );
    adCampaignMap.set(key, cur);
  }

  const byCampaign = Array.from(adCampaignMap.values()).map((c) => ({
    ...c,
    cplCents: c.leads > 0 ? Math.round(c.spendCents / c.leads) : 0,
    costPerBookedCents: c.bookings > 0 ? Math.round(c.spendCents / c.bookings) : 0,
    roiPercent:
      c.spendCents > 0
        ? Math.round(((c.revenueCents - c.spendCents) / c.spendCents) * 100)
        : 0,
  }));

  const totals = bySource.reduce(
    (acc, r) => ({
      leads: acc.leads + r.leads,
      bookings: acc.bookings + r.bookings,
      jobsWon: acc.jobsWon + r.jobsWon,
      revenueCents: acc.revenueCents + r.revenueCents,
      spendCents: acc.spendCents + r.spendCents,
    }),
    { leads: 0, bookings: 0, jobsWon: 0, revenueCents: 0, spendCents: 0 }
  );

  const emailSummary = {
    campaignsCount: campaigns.length,
    sentCount: campaigns.reduce((s, c) => s + c.sentCount, 0),
    openCount: campaigns.reduce((s, c) => s + c.openCount, 0),
    clickCount: campaigns.reduce((s, c) => s + c.clickCount, 0),
    unsubscribeCount: campaigns.reduce((s, c) => s + c.unsubscribeCount, 0),
  };

  if (format === "csv") {
    const csv = toCsv(
      ["Source", "Leads", "Bookings", "Jobs Won", "Revenue", "Ad Spend", "CPL", "Cost/Booked", "ROI %"],
      bySource.map((r) => [
        r.source,
        r.leads,
        r.bookings,
        r.jobsWon,
        (r.revenueCents / 100).toFixed(2),
        (r.spendCents / 100).toFixed(2),
        (r.cplCents / 100).toFixed(2),
        (r.costPerBookedCents / 100).toFixed(2),
        `${r.roiPercent}%`,
      ])
    );
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="marketing-performance.csv"',
      },
    });
  }

  return NextResponse.json({
    totals: {
      ...totals,
      prevLeads,
      cplCents: totals.leads > 0 ? Math.round(totals.spendCents / totals.leads) : 0,
      costPerBookedCents:
        totals.bookings > 0 ? Math.round(totals.spendCents / totals.bookings) : 0,
      roiPercent:
        totals.spendCents > 0
          ? Math.round(((totals.revenueCents - totals.spendCents) / totals.spendCents) * 100)
          : 0,
    },
    bySource,
    byCampaign,
    emailSummary,
  });
}
