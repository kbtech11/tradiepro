import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { syncGoogleAdsStats, syncMetaAdsStats } from "@/lib/ads-sync";

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const stats = await prisma.adCampaignStat.findMany({
    orderBy: [{ date: "desc" }, { spendCents: "desc" }],
    take: 200,
  });

  return NextResponse.json({ items: stats });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = (await req.json().catch(() => ({}))) as {
    provider?: "META" | "GOOGLE_ADS" | "ALL";
  };
  const target = body.provider || "ALL";

  const results = [];
  if (target === "ALL" || target === "META") {
    results.push(await syncMetaAdsStats());
  }
  if (target === "ALL" || target === "GOOGLE_ADS") {
    results.push(await syncGoogleAdsStats());
  }

  return NextResponse.json({ results });
}
