import { prisma } from "./prisma";
import {
  buildMaskedPreview,
  decryptSecretPayload,
  encryptSecretPayload,
} from "./crypto";
import type { IntegrationProvider } from "@prisma/client";
import nodemailer from "nodemailer";
import Stripe from "stripe";
import { S3Client, HeadBucketCommand } from "@aws-sdk/client-s3";
import fs from "node:fs/promises";
import path from "node:path";

export const NOT_CONNECTED_MESSAGE =
  "Not connected, configure in Admin > Integrations";

export interface EmailConfig {
  provider: "smtp" | "resend" | "sendgrid" | "ses";
  host?: string;
  port?: string;
  username?: string;
  password?: string;
  apiKey?: string;
  fromName?: string;
  fromEmail?: string;
}

export interface SmsConfig {
  accountSid?: string;
  authToken?: string;
  fromNumber?: string;
}

export interface StripeConfig {
  publishableKey?: string;
  secretKey?: string;
  webhookSecret?: string;
}

export interface MetaConfig {
  appId?: string;
  appSecret?: string;
  accessToken?: string;
  pixelId?: string;
  adAccountId?: string;
  pageId?: string;
  webhookVerifyToken?: string;
  testEventCode?: string;
}

export interface GoogleAdsConfig {
  developerToken?: string;
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  customerId?: string;
  leadConversionActionId?: string;
  bookingConversionActionId?: string;
  purchaseConversionActionId?: string;
  webhookKey?: string;
}

export interface StorageConfig {
  driver?: "local" | "s3";
  endpoint?: string;
  region?: string;
  bucket?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
}

export interface OutboundWebhookConfig {
  url?: string;
  secret?: string;
  events?: string;
}

export async function getIntegrationStatusList() {
  const rows = await prisma.integration.findMany({
    orderBy: { provider: "asc" },
    include: {
      syncLogs: {
        orderBy: { createdAt: "desc" },
        take: 10,
      },
    },
  });

  // Never send encryptedConfig or plaintext secrets to browser!
  return rows.map((row) => ({
    id: row.id,
    provider: row.provider,
    displayName: row.displayName,
    isEnabled: row.isEnabled,
    configured: Boolean(row.encryptedConfig),
    maskedPreview: (row.maskedPreview as Record<string, string> | null) ?? {},
    lastTestedAt: row.lastTestedAt,
    lastTestStatus: row.lastTestStatus,
    lastTestError: row.lastTestError,
    lastSyncAt: row.lastSyncAt,
    updatedAt: row.updatedAt,
    syncLogs: row.syncLogs,
  }));
}

export async function getDecryptedIntegration<T = Record<string, string>>(
  provider: IntegrationProvider
): Promise<{ enabled: boolean; config: T } | null> {
  const row = await prisma.integration.findUnique({ where: { provider } });
  if (!row || !row.isEnabled || !row.encryptedConfig) {
    return null;
  }
  try {
    const config = decryptSecretPayload<T>(row.encryptedConfig);
    return { enabled: true, config };
  } catch {
    return null;
  }
}

export async function saveIntegrationConfig(params: {
  provider: IntegrationProvider;
  isEnabled: boolean;
  config: Record<string, string>;
  actorUserId: string;
}) {
  const existing = await prisma.integration.findUnique({
    where: { provider: params.provider },
  });

  let mergedConfig: Record<string, string> = {};
  if (existing?.encryptedConfig) {
    try {
      mergedConfig = decryptSecretPayload<Record<string, string>>(
        existing.encryptedConfig
      );
    } catch {
      mergedConfig = {};
    }
  }

  // Only overwrite keys that are non-empty and not masked placeholder bullets
  for (const [k, v] of Object.entries(params.config)) {
    if (v === undefined) continue;
    const trimmed = v.trim();
    if (trimmed.includes("••••")) continue;
    if (trimmed === "") {
      delete mergedConfig[k];
    } else {
      mergedConfig[k] = trimmed;
    }
  }

  const hasValues = Object.keys(mergedConfig).length > 0;
  const encryptedConfig = hasValues
    ? encryptSecretPayload(mergedConfig)
    : null;
  const maskedPreview = hasValues ? buildMaskedPreview(mergedConfig) : {};

  const updated = await prisma.integration.upsert({
    where: { provider: params.provider },
    update: {
      isEnabled: params.isEnabled,
      encryptedConfig,
      maskedPreview,
      updatedById: params.actorUserId,
    },
    create: {
      provider: params.provider,
      displayName: params.provider,
      isEnabled: params.isEnabled,
      encryptedConfig,
      maskedPreview,
      updatedById: params.actorUserId,
    },
  });

  return {
    id: updated.id,
    provider: updated.provider,
    isEnabled: updated.isEnabled,
    configured: Boolean(updated.encryptedConfig),
    maskedPreview: updated.maskedPreview,
  };
}

export async function testIntegrationConnection(
  provider: IntegrationProvider
): Promise<{ ok: boolean; status: string; message: string }> {
  const row = await prisma.integration.findUnique({ where: { provider } });
  if (!row || !row.encryptedConfig) {
    return {
      ok: false,
      status: "NOT_CONNECTED",
      message: NOT_CONNECTED_MESSAGE,
    };
  }

  let ok = false;
  let message = "";

  try {
    if (provider === "EMAIL") {
      const cfg = decryptSecretPayload<EmailConfig>(row.encryptedConfig);
      if (cfg.provider === "resend") {
        if (!cfg.apiKey) throw new Error("Resend API key is missing.");
        const res = await fetch("https://api.resend.com/domains", {
          headers: { Authorization: `Bearer ${cfg.apiKey}` },
        });
        if (!res.ok) throw new Error(`Resend returned HTTP ${res.status}`);
        ok = true;
        message = "Connected to Resend API successfully.";
      } else if (cfg.provider === "sendgrid") {
        if (!cfg.apiKey) throw new Error("SendGrid API key is missing.");
        const res = await fetch("https://api.sendgrid.com/v3/user/profile", {
          headers: { Authorization: `Bearer ${cfg.apiKey}` },
        });
        if (!res.ok) throw new Error(`SendGrid returned HTTP ${res.status}`);
        ok = true;
        message = "Connected to SendGrid API successfully.";
      } else {
        if (!cfg.host) throw new Error("SMTP host is missing.");
        const transport = nodemailer.createTransport({
          host: cfg.host,
          port: Number(cfg.port || 587),
          secure: Number(cfg.port || 587) === 465,
          auth: cfg.username
            ? { user: cfg.username, pass: cfg.password || "" }
            : undefined,
        });
        await transport.verify();
        ok = true;
        message = `SMTP verified against ${cfg.host}.`;
      }
    } else if (provider === "SMS") {
      const cfg = decryptSecretPayload<SmsConfig>(row.encryptedConfig);
      if (!cfg.accountSid || !cfg.authToken) {
        throw new Error("Twilio Account SID and Auth Token are required.");
      }
      const auth = Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString("base64");
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.accountSid)}.json`,
        { headers: { Authorization: `Basic ${auth}` } }
      );
      if (!res.ok) throw new Error(`Twilio returned HTTP ${res.status}`);
      ok = true;
      message = "Twilio credentials verified.";
    } else if (provider === "STRIPE") {
      const cfg = decryptSecretPayload<StripeConfig>(row.encryptedConfig);
      if (!cfg.secretKey) throw new Error("Stripe secret key is missing.");
      const stripe = new Stripe(cfg.secretKey);
      await stripe.balance.retrieve();
      ok = true;
      message = "Stripe API connection verified.";
    } else if (provider === "META") {
      const cfg = decryptSecretPayload<MetaConfig>(row.encryptedConfig);
      if (!cfg.accessToken) throw new Error("Meta Access Token is missing.");
      const res = await fetch(
        `https://graph.facebook.com/v20.0/me?fields=id,name&access_token=${encodeURIComponent(cfg.accessToken)}`
      );
      const data = (await res.json()) as { name?: string; error?: { message?: string } };
      if (!res.ok) {
        throw new Error(data.error?.message || `Meta Graph HTTP ${res.status}`);
      }
      ok = true;
      message = `Connected to Meta Graph API (${data.name || "verified"}).`;
    } else if (provider === "GOOGLE_ADS") {
      const cfg = decryptSecretPayload<GoogleAdsConfig>(row.encryptedConfig);
      if (!cfg.clientId || !cfg.clientSecret || !cfg.refreshToken) {
        throw new Error("Google OAuth Client ID, Secret, and Refresh Token are required.");
      }
      const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          refresh_token: cfg.refreshToken,
          grant_type: "refresh_token",
        }),
      });
      if (!res.ok) throw new Error(`Google OAuth returned HTTP ${res.status}`);
      ok = true;
      message = "Google Ads OAuth refresh token verified.";
    } else if (provider === "STORAGE") {
      const cfg = decryptSecretPayload<StorageConfig>(row.encryptedConfig);
      if (cfg.driver === "s3") {
        if (!cfg.bucket || !cfg.accessKeyId || !cfg.secretAccessKey) {
          throw new Error("S3 bucket, access key, and secret key are required.");
        }
        const s3 = new S3Client({
          region: cfg.region || "auto",
          endpoint: cfg.endpoint || undefined,
          forcePathStyle: Boolean(cfg.endpoint),
          credentials: {
            accessKeyId: cfg.accessKeyId,
            secretAccessKey: cfg.secretAccessKey,
          },
        });
        await s3.send(new HeadBucketCommand({ Bucket: cfg.bucket }));
        ok = true;
        message = `S3 bucket "${cfg.bucket}" reachable.`;
      } else {
        const root = path.resolve(
          process.cwd(),
          process.env.LOCAL_STORAGE_PATH || "./storage"
        );
        await fs.mkdir(root, { recursive: true });
        ok = true;
        message = "Local storage adapter writable.";
      }
    } else if (provider === "OUTBOUND_WEBHOOK") {
      const cfg = decryptSecretPayload<OutboundWebhookConfig>(row.encryptedConfig);
      if (!cfg.url) throw new Error("Webhook URL is missing.");
      const res = await fetch(cfg.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: "tradiepro.ping", timestamp: new Date().toISOString() }),
      });
      if (!res.ok) throw new Error(`Endpoint returned HTTP ${res.status}`);
      ok = true;
      message = `Webhook endpoint responded HTTP ${res.status}.`;
    }
  } catch (err) {
    ok = false;
    message = err instanceof Error ? err.message : "Connection test failed.";
  }

  await prisma.integration.update({
    where: { id: row.id },
    data: {
      lastTestedAt: new Date(),
      lastTestStatus: ok ? "SUCCESS" : "ERROR",
      lastTestError: ok ? null : message,
    },
  });

  await prisma.syncLog.create({
    data: {
      integrationId: row.id,
      action: "TEST_CONNECTION",
      status: ok ? "SUCCESS" : "ERROR",
      message,
    },
  });

  return {
    ok,
    status: ok ? "SUCCESS" : "ERROR",
    message,
  };
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  html: string;
  text?: string;
  fromName?: string;
  fromEmail?: string;
}): Promise<{ sent: boolean; skippedReason?: string; messageId?: string }> {
  const integ = await getDecryptedIntegration<EmailConfig>("EMAIL");
  if (!integ) {
    return { sent: false, skippedReason: NOT_CONNECTED_MESSAGE };
  }

  const cfg = integ.config;
  const fromEmail = params.fromEmail || cfg.fromEmail || "noreply@tradiepro.local";
  const fromName = params.fromName || cfg.fromName || "TradiePro";
  const fromHeader = `${fromName} <${fromEmail}>`;

  if (cfg.provider === "resend" && cfg.apiKey) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromHeader,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Resend error (${res.status}): ${errText}`);
    }
    const data = (await res.json()) as { id?: string };
    return { sent: true, messageId: data.id };
  }

  if (cfg.provider === "sendgrid" && cfg.apiKey) {
    const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: params.to }] }],
        from: { email: fromEmail, name: fromName },
        subject: params.subject,
        content: [
          ...(params.text ? [{ type: "text/plain", value: params.text }] : []),
          { type: "text/html", value: params.html },
        ],
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`SendGrid error (${res.status}): ${errText}`);
    }
    return { sent: true, messageId: res.headers.get("x-message-id") ?? undefined };
  }

  if (!cfg.host) {
    return { sent: false, skippedReason: NOT_CONNECTED_MESSAGE };
  }

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: Number(cfg.port || 587),
    secure: Number(cfg.port || 587) === 465,
    auth: cfg.username
      ? { user: cfg.username, pass: cfg.password || "" }
      : undefined,
  });

  const info = await transporter.sendMail({
    from: fromHeader,
    to: params.to,
    subject: params.subject,
    html: params.html,
    text: params.text,
  });

  return { sent: true, messageId: info.messageId };
}

export async function sendSmsMessage(params: {
  to: string;
  body: string;
}): Promise<{ sent: boolean; skippedReason?: string; sid?: string }> {
  const integ = await getDecryptedIntegration<SmsConfig>("SMS");
  if (!integ || !integ.config.accountSid || !integ.config.authToken || !integ.config.fromNumber) {
    return { sent: false, skippedReason: NOT_CONNECTED_MESSAGE };
  }
  const { accountSid, authToken, fromNumber } = integ.config;
  const auth = Buffer.from(`${accountSid}:${authToken}`).toString("base64");
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        To: params.to,
        From: fromNumber,
        Body: params.body,
      }),
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Twilio SMS error (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as { sid?: string };
  return { sent: true, sid: data.sid };
}

export async function dispatchOutboundWebhook(
  event: string,
  payload: Record<string, unknown>
): Promise<void> {
  const integ = await getDecryptedIntegration<OutboundWebhookConfig>("OUTBOUND_WEBHOOK");
  if (!integ || !integ.config.url) return;

  try {
    await fetch(integ.config.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(integ.config.secret ? { "X-TradiePro-Secret": integ.config.secret } : {}),
      },
      body: JSON.stringify({ event, timestamp: new Date().toISOString(), data: payload }),
    });
  } catch (err) {
    console.error("Outbound webhook delivery failed:", err);
  }
}
