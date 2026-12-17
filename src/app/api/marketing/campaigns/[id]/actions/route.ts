import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { processCampaignBatch, queueCampaignSend } from "@/lib/campaign-runner";
import { sendTransactionalEmail } from "@/lib/integrations";
import { applyMergeFields } from "@/lib/merge-fields";
import { getCompanyProfileSetting } from "@/lib/settings";
import { formatZodError } from "@/lib/utils";

const actionSchema = z.object({
  action: z.enum(["TEST", "SEND", "SCHEDULE", "PAUSE", "RESUME", "PROCESS_NOW"]),
  testEmail: z.string().email().optional(),
  scheduledAt: z.string().datetime().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const campaign = await prisma.campaign.findUnique({ where: { id } });
  if (!campaign || campaign.deletedAt) {
    return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
  }

  const body = await req.json();
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  if (parsed.data.action === "TEST") {
    if (!parsed.data.testEmail) {
      return NextResponse.json({ error: "testEmail is required" }, { status: 400 });
    }
    const company = await getCompanyProfileSetting();
    const ctx = {
      "contact.firstName": "Test",
      "contact.lastName": "User",
      "contact.email": parsed.data.testEmail,
      "contact.company": company.companyName,
      "company.name": company.companyName,
      "company.phone": company.phone || "",
    };
    const res = await sendTransactionalEmail({
      to: parsed.data.testEmail,
      subject: `[TEST] ${applyMergeFields(campaign.subject, ctx)}`,
      html: applyMergeFields(campaign.bodyHtml, ctx),
      fromName: campaign.fromName,
      fromEmail: campaign.fromEmail,
    });
    if (!res.sent) {
      return NextResponse.json(
        { error: res.skippedReason || "Not connected, configure in Admin > Integrations" },
        { status: 503 }
      );
    }
    return NextResponse.json({ ok: true, messageId: res.messageId });
  }

  if (parsed.data.action === "SEND") {
    const queued = await queueCampaignSend({ campaignId: id });
    const batch = await processCampaignBatch(id, 25);
    return NextResponse.json({ ok: true, ...queued, batch });
  }

  if (parsed.data.action === "SCHEDULE") {
    if (!parsed.data.scheduledAt) {
      return NextResponse.json({ error: "scheduledAt is required" }, { status: 400 });
    }
    const queued = await queueCampaignSend({
      campaignId: id,
      scheduledAt: new Date(parsed.data.scheduledAt),
    });
    return NextResponse.json({ ok: true, ...queued });
  }

  if (parsed.data.action === "PAUSE") {
    const updated = await prisma.campaign.update({
      where: { id },
      data: { status: "PAUSED" },
    });
    return NextResponse.json({ ok: true, item: updated });
  }

  if (parsed.data.action === "RESUME") {
    await prisma.campaign.update({
      where: { id },
      data: { status: "SENDING" },
    });
    const batch = await processCampaignBatch(id, 25);
    return NextResponse.json({ ok: true, batch });
  }

  const batch = await processCampaignBatch(id, 25);
  return NextResponse.json({ ok: true, batch });
}
