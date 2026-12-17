import { NextResponse } from "next/server";
import {
  getDecryptedIntegration,
  type GoogleAdsConfig,
} from "@/lib/integrations";
import { createIngestedLead } from "@/lib/lead-ingest";

export async function POST(req: Request) {
  const google = await getDecryptedIntegration<GoogleAdsConfig>("GOOGLE_ADS");
  if (!google || !google.config.webhookKey) {
    return NextResponse.json(
      { error: "Not connected, configure in Admin > Integrations" },
      { status: 503 }
    );
  }

  const payload = (await req.json()) as {
    google_key?: string;
    lead_id?: string;
    campaign_id?: number | string;
    gcl_id?: string;
    user_column_data?: Array<{
      column_id: string;
      string_value?: string;
    }>;
  };

  if (payload.google_key !== google.config.webhookKey) {
    return NextResponse.json({ error: "Invalid google_key" }, { status: 403 });
  }

  let name = "Google Lead";
  let email: string | null = null;
  let phone: string | null = null;
  let address: string | null = null;

  for (const col of payload.user_column_data || []) {
    if (!col.string_value) continue;
    if (col.column_id === "FULL_NAME") name = col.string_value;
    if (col.column_id === "EMAIL") email = col.string_value;
    if (col.column_id === "PHONE_NUMBER") phone = col.string_value;
    if (col.column_id === "STREET_ADDRESS" || col.column_id === "POSTAL_CODE") {
      address = address ? `${address}, ${col.string_value}` : col.string_value;
    }
  }

  const lead = await createIngestedLead({
    name,
    email,
    phone,
    address,
    source: "GOOGLE",
    gclid: payload.gcl_id || null,
    adCampaignId: payload.campaign_id ? String(payload.campaign_id) : null,
  });

  return NextResponse.json({ ok: true, leadId: lead.id }, { status: 201 });
}
