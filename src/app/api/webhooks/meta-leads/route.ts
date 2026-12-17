import { NextResponse } from "next/server";
import { getDecryptedIntegration, type MetaConfig } from "@/lib/integrations";
import { createIngestedLead } from "@/lib/lead-ingest";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  const meta = await getDecryptedIntegration<MetaConfig>("META");
  if (!meta?.config.webhookVerifyToken) {
    return new NextResponse("Meta integration not configured", { status: 403 });
  }

  if (mode === "subscribe" && token === meta.config.webhookVerifyToken) {
    return new NextResponse(challenge || "", { status: 200 });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const meta = await getDecryptedIntegration<MetaConfig>("META");
  if (!meta) {
    return NextResponse.json(
      { error: "Not connected, configure in Admin > Integrations" },
      { status: 503 }
    );
  }

  const payload = (await req.json()) as {
    entry?: Array<{
      changes?: Array<{
        field?: string;
        value?: {
          leadgen_id?: string;
          ad_id?: string;
          adgroup_id?: string;
          campaign_id?: string;
          full_name?: string;
          email?: string;
          phone_number?: string;
        };
      }>;
    }>;
  };

  let ingested = 0;
  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value;
      if (!v) continue;

      let name = v.full_name || "Meta Lead";
      let email = v.email || null;
      let phone = v.phone_number || null;
      let address: string | null = null;

      // If Meta Graph leadgen_id & accessToken exist, fetch full fields from Graph API
      if (v.leadgen_id && meta.config.accessToken) {
        try {
          const res = await fetch(
            `https://graph.facebook.com/v20.0/${encodeURIComponent(v.leadgen_id)}?access_token=${encodeURIComponent(meta.config.accessToken)}`
          );
          if (res.ok) {
            const leadData = (await res.json()) as {
              field_data?: Array<{ name: string; values: string[] }>;
            };
            for (const f of leadData.field_data || []) {
              const val = f.values?.[0];
              if (!val) continue;
              if (f.name === "full_name") name = val;
              if (f.name === "email") email = val;
              if (f.name === "phone_number") phone = val;
              if (f.name === "street_address" || f.name === "city") {
                address = address ? `${address}, ${val}` : val;
              }
            }
          }
        } catch {
          // Use inline fields if Graph API call fails
        }
      }

      await createIngestedLead({
        name,
        email,
        phone,
        address,
        source: "META",
        adCampaignId: v.campaign_id || null,
        adSetId: v.adgroup_id || null,
        adId: v.ad_id || null,
      });
      ingested++;
    }
  }

  return NextResponse.json({ ok: true, ingested });
}
