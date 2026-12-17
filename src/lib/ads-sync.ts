import { prisma } from "./prisma";
import {
  getDecryptedIntegration,
  NOT_CONNECTED_MESSAGE,
  type GoogleAdsConfig,
  type MetaConfig,
} from "./integrations";

export interface ProviderSyncResult {
  provider: "META" | "GOOGLE_ADS";
  ok: boolean;
  notConnected?: boolean;
  syncedRows: number;
  message: string;
}

export async function syncMetaAdsStats(): Promise<ProviderSyncResult> {
  const integ = await getDecryptedIntegration<MetaConfig>("META");
  if (!integ?.config.accessToken || !integ.config.adAccountId) {
    return {
      provider: "META",
      ok: false,
      notConnected: true,
      syncedRows: 0,
      message: NOT_CONNECTED_MESSAGE,
    };
  }

  const accountId = integ.config.adAccountId.startsWith("act_")
    ? integ.config.adAccountId
    : `act_${integ.config.adAccountId}`;

  const row = await prisma.integration.findUnique({ where: { provider: "META" } });

  try {
    const fields =
      "campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,impressions,clicks,spend,actions,date_start";
    const url = `https://graph.facebook.com/v20.0/${encodeURIComponent(accountId)}/insights?level=ad&date_preset=last_30d&time_increment=1&fields=${fields}&access_token=${encodeURIComponent(integ.config.accessToken)}`;
    const res = await fetch(url);
    const json = (await res.json()) as {
      data?: Array<{
        campaign_id: string;
        campaign_name: string;
        adset_id?: string;
        adset_name?: string;
        ad_id?: string;
        ad_name?: string;
        impressions?: string;
        clicks?: string;
        spend?: string;
        actions?: Array<{ action_type: string; value: string }>;
        date_start: string;
      }>;
      error?: { message?: string };
    };

    if (!res.ok) {
      throw new Error(json.error?.message || `Meta Insights HTTP ${res.status}`);
    }

    let syncedRows = 0;
    for (const item of json.data || []) {
      const leadAction = (item.actions || []).find(
        (a) => a.action_type === "lead" || a.action_type === "onsite_conversion.lead_grouped"
      );
      const leadsCount = leadAction ? Math.round(Number(leadAction.value) || 0) : 0;
      const spendCents = Math.round((Number(item.spend) || 0) * 100);
      const date = new Date(`${item.date_start}T00:00:00.000Z`);
      const adSetId = item.adset_id || "";
      const adId = item.ad_id || "";

      await prisma.adCampaignStat.upsert({
        where: {
          provider_campaignId_adSetId_adId_date: {
            provider: "META",
            campaignId: item.campaign_id,
            adSetId,
            adId,
            date,
          },
        },
        update: {
          campaignName: item.campaign_name,
          adSetName: item.adset_name || null,
          adName: item.ad_name || null,
          impressions: Number(item.impressions) || 0,
          clicks: Number(item.clicks) || 0,
          spendCents,
          leadsCount,
          syncedAt: new Date(),
        },
        create: {
          provider: "META",
          campaignId: item.campaign_id,
          campaignName: item.campaign_name,
          adSetId,
          adSetName: item.adset_name || null,
          adId,
          adName: item.ad_name || null,
          date,
          impressions: Number(item.impressions) || 0,
          clicks: Number(item.clicks) || 0,
          spendCents,
          leadsCount,
        },
      });
      syncedRows++;
    }

    if (row) {
      await prisma.integration.update({
        where: { id: row.id },
        data: { lastSyncAt: new Date() },
      });
      await prisma.syncLog.create({
        data: {
          integrationId: row.id,
          action: "SYNC_ADS_STATS",
          status: "SUCCESS",
          message: `Synced ${syncedRows} Meta ad insight row(s).`,
        },
      });
    }

    return {
      provider: "META",
      ok: true,
      syncedRows,
      message: `Synced ${syncedRows} Meta ad performance row(s).`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Meta sync failed";
    if (row) {
      await prisma.syncLog.create({
        data: {
          integrationId: row.id,
          action: "SYNC_ADS_STATS",
          status: "ERROR",
          message: msg,
        },
      });
    }
    return { provider: "META", ok: false, syncedRows: 0, message: msg };
  }
}

export async function syncGoogleAdsStats(): Promise<ProviderSyncResult> {
  const integ = await getDecryptedIntegration<GoogleAdsConfig>("GOOGLE_ADS");
  if (
    !integ?.config.customerId ||
    !integ?.config.developerToken ||
    !integ?.config.clientId ||
    !integ?.config.clientSecret ||
    !integ?.config.refreshToken
  ) {
    return {
      provider: "GOOGLE_ADS",
      ok: false,
      notConnected: true,
      syncedRows: 0,
      message: NOT_CONNECTED_MESSAGE,
    };
  }

  const row = await prisma.integration.findUnique({ where: { provider: "GOOGLE_ADS" } });

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: integ.config.clientId,
        client_secret: integ.config.clientSecret,
        refresh_token: integ.config.refreshToken,
        grant_type: "refresh_token",
      }),
    });
    if (!tokenRes.ok) {
      throw new Error(`Google OAuth failed (${tokenRes.status})`);
    }
    const tokenJson = (await tokenRes.json()) as { access_token: string };
    const cid = integ.config.customerId.replace(/-/g, "");
    const query = `
      SELECT
        campaign.id,
        campaign.name,
        segments.date,
        metrics.impressions,
        metrics.clicks,
        metrics.cost_micros,
        metrics.conversions
      FROM campaign
      WHERE segments.date DURING LAST_30_DAYS
    `;

    const res = await fetch(
      `https://googleads.googleapis.com/v18/customers/${cid}/googleAds:search`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
          "developer-token": integ.config.developerToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query }),
      }
    );

    if (!res.ok) {
      throw new Error(`Google Ads API HTTP ${res.status}: ${await res.text()}`);
    }

    const json = (await res.json()) as {
      results?: Array<{
        campaign?: { id?: string; name?: string };
        segments?: { date?: string };
        metrics?: {
          impressions?: string;
          clicks?: string;
          costMicros?: string;
          conversions?: number;
        };
      }>;
    };

    let syncedRows = 0;
    for (const r of json.results || []) {
      const campaignId = String(r.campaign?.id || "");
      const campaignName = r.campaign?.name || "Google Campaign";
      const dateStr = r.segments?.date;
      if (!campaignId || !dateStr) continue;

      const date = new Date(`${dateStr}T00:00:00.000Z`);
      const spendCents = Math.round((Number(r.metrics?.costMicros) || 0) / 10000);

      await prisma.adCampaignStat.upsert({
        where: {
          provider_campaignId_adSetId_adId_date: {
            provider: "GOOGLE",
            campaignId,
            adSetId: "",
            adId: "",
            date,
          },
        },
        update: {
          campaignName,
          impressions: Number(r.metrics?.impressions) || 0,
          clicks: Number(r.metrics?.clicks) || 0,
          spendCents,
          leadsCount: Math.round(Number(r.metrics?.conversions) || 0),
          syncedAt: new Date(),
        },
        create: {
          provider: "GOOGLE",
          campaignId,
          campaignName,
          adSetId: "",
          adId: "",
          date,
          impressions: Number(r.metrics?.impressions) || 0,
          clicks: Number(r.metrics?.clicks) || 0,
          spendCents,
          leadsCount: Math.round(Number(r.metrics?.conversions) || 0),
        },
      });
      syncedRows++;
    }

    if (row) {
      await prisma.integration.update({
        where: { id: row.id },
        data: { lastSyncAt: new Date() },
      });
      await prisma.syncLog.create({
        data: {
          integrationId: row.id,
          action: "SYNC_ADS_STATS",
          status: "SUCCESS",
          message: `Synced ${syncedRows} Google Ads row(s).`,
        },
      });
    }

    return {
      provider: "GOOGLE_ADS",
      ok: true,
      syncedRows,
      message: `Synced ${syncedRows} Google Ads campaign row(s).`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Google Ads sync failed";
    if (row) {
      await prisma.syncLog.create({
        data: {
          integrationId: row.id,
          action: "SYNC_ADS_STATS",
          status: "ERROR",
          message: msg,
        },
      });
    }
    return { provider: "GOOGLE_ADS", ok: false, syncedRows: 0, message: msg };
  }
}
