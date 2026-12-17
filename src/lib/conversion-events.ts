import { prisma } from "./prisma";
import { sha256 } from "./crypto";
import {
  getDecryptedIntegration,
  type GoogleAdsConfig,
  type MetaConfig,
} from "./integrations";
import type { AdProvider } from "@prisma/client";

function normalizeAndHashEmail(email?: string | null): string | undefined {
  if (!email) return undefined;
  return sha256(email.trim().toLowerCase());
}

function normalizeAndHashPhone(phone?: string | null): string | undefined {
  if (!phone) return undefined;
  const digits = phone.replace(/[^0-9]/g, "");
  if (!digits) return undefined;
  return sha256(digits);
}

export async function dispatchConversionEvent(params: {
  eventName: "Lead" | "Schedule" | "Purchase";
  leadId?: string | null;
  bookingId?: string | null;
  jobId?: string | null;
  email?: string | null;
  phone?: string | null;
  valueCents?: number;
  currency?: string;
  fbclid?: string | null;
  gclid?: string | null;
}) {
  const valueCents = params.valueCents ?? 0;
  const currency = params.currency ?? "AUD";
  const emailHash = normalizeAndHashEmail(params.email);
  const phoneHash = normalizeAndHashPhone(params.phone);

  // 1. Meta Conversions API
  const meta = await getDecryptedIntegration<MetaConfig>("META");
  if (meta?.config.pixelId && meta?.config.accessToken) {
    const eventId = `meta_${params.eventName}_${params.jobId || params.bookingId || params.leadId || Date.now()}`;
    await sendAndLogConversion({
      provider: "META",
      eventName: params.eventName,
      eventId,
      leadId: params.leadId,
      bookingId: params.bookingId,
      jobId: params.jobId,
      valueCents,
      currency,
      payloadHash: emailHash || phoneHash || null,
      sender: async () => {
        const body = {
          data: [
            {
              event_name: params.eventName,
              event_time: Math.floor(Date.now() / 1000),
              event_id: eventId,
              action_source: "system_generated",
              user_data: {
                ...(emailHash ? { em: [emailHash] } : {}),
                ...(phoneHash ? { ph: [phoneHash] } : {}),
                ...(params.fbclid ? { fbc: `fb.1.${Date.now()}.${params.fbclid}` } : {}),
              },
              custom_data: {
                currency,
                value: Number((valueCents / 100).toFixed(2)),
              },
            },
          ],
          ...(meta.config.testEventCode
            ? { test_event_code: meta.config.testEventCode }
            : {}),
        };
        const res = await fetch(
          `https://graph.facebook.com/v20.0/${encodeURIComponent(meta.config.pixelId!)}/events?access_token=${encodeURIComponent(meta.config.accessToken!)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        );
        const text = await res.text();
        return { ok: res.ok, status: res.status, body: text };
      },
    });
  }

  // 2. Google Ads Offline / Enhanced Conversion
  const google = await getDecryptedIntegration<GoogleAdsConfig>("GOOGLE_ADS");
  if (
    google?.config.customerId &&
    google?.config.developerToken &&
    google?.config.refreshToken &&
    google?.config.clientId &&
    google?.config.clientSecret
  ) {
    const conversionActionId =
      params.eventName === "Lead"
        ? google.config.leadConversionActionId
        : params.eventName === "Schedule"
        ? google.config.bookingConversionActionId
        : google.config.purchaseConversionActionId;

    if (conversionActionId && (params.gclid || emailHash || phoneHash)) {
      const eventId = `google_${params.eventName}_${params.jobId || params.bookingId || params.leadId || Date.now()}`;
      await sendAndLogConversion({
        provider: "GOOGLE",
        eventName: params.eventName,
        eventId,
        leadId: params.leadId,
        bookingId: params.bookingId,
        jobId: params.jobId,
        valueCents,
        currency,
        payloadHash: emailHash || phoneHash || null,
        sender: async () => {
          const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              client_id: google.config.clientId!,
              client_secret: google.config.clientSecret!,
              refresh_token: google.config.refreshToken!,
              grant_type: "refresh_token",
            }),
          });
          if (!tokenRes.ok) {
            return {
              ok: false,
              status: tokenRes.status,
              body: await tokenRes.text(),
            };
          }
          const tokenJson = (await tokenRes.json()) as { access_token: string };
          const cid = google.config.customerId!.replace(/-/g, "");
          const conversionDateTime = new Date()
            .toISOString()
            .replace("T", " ")
            .replace("Z", "+00:00");

          const payload = {
            conversions: [
              {
                conversionAction: `customers/${cid}/conversionActions/${conversionActionId}`,
                conversionDateTime,
                conversionValue: Number((valueCents / 100).toFixed(2)),
                currencyCode: currency,
                orderId: eventId,
                ...(params.gclid ? { gclid: params.gclid } : {}),
                userIdentifiers: [
                  ...(emailHash ? [{ hashedEmail: emailHash }] : []),
                  ...(phoneHash ? [{ hashedPhoneNumber: phoneHash }] : []),
                ],
              },
            ],
            partialFailure: true,
          };

          const uploadRes = await fetch(
            `https://googleads.googleapis.com/v18/customers/${cid}:uploadClickConversions`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${tokenJson.access_token}`,
                "developer-token": google.config.developerToken!,
                "Content-Type": "application/json",
              },
              body: JSON.stringify(payload),
            }
          );
          const text = await uploadRes.text();
          return { ok: uploadRes.ok, status: uploadRes.status, body: text };
        },
      });
    }
  }
}

async function sendAndLogConversion(params: {
  provider: AdProvider;
  eventName: string;
  eventId: string;
  leadId?: string | null;
  bookingId?: string | null;
  jobId?: string | null;
  valueCents: number;
  currency: string;
  payloadHash: string | null;
  sender: () => Promise<{ ok: boolean; status: number; body: string }>;
}) {
  // Event ID deduplication
  const existing = await prisma.conversionEvent.findUnique({
    where: { eventId: params.eventId },
  });
  if (existing && existing.status === "SENT") return;

  const record = existing
    ? existing
    : await prisma.conversionEvent.create({
        data: {
          provider: params.provider,
          eventName: params.eventName,
          eventId: params.eventId,
          leadId: params.leadId ?? null,
          bookingId: params.bookingId ?? null,
          jobId: params.jobId ?? null,
          valueCents: params.valueCents,
          currency: params.currency,
          payloadHash: params.payloadHash,
          status: "PENDING",
        },
      });

  try {
    const res = await params.sender();
    await prisma.conversionEvent.update({
      where: { id: record.id },
      data: {
        status: res.ok ? "SENT" : "FAILED",
        attempts: { increment: 1 },
        responseCode: res.status,
        responseBody: res.body.slice(0, 2000),
        sentAt: res.ok ? new Date() : null,
      },
    });
  } catch (err) {
    await prisma.conversionEvent.update({
      where: { id: record.id },
      data: {
        status: "FAILED",
        attempts: { increment: 1 },
        responseBody: err instanceof Error ? err.message : "Network error",
      },
    });
  }
}
