import { signHmac, verifyHmac } from "./crypto";

export interface TrackingTokenPayload {
  kind: "campaign" | "followup";
  recipientId?: string;
  campaignId?: string;
  followUpRunId?: string;
  contactId?: string;
  leadId?: string;
  email: string;
}

export function encodeTrackingToken(payload: TrackingTokenPayload): string {
  const b64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signHmac(b64);
  return `${b64}.${sig}`;
}

export function decodeTrackingToken(token: string): TrackingTokenPayload | null {
  const dot = token.indexOf(".");
  if (dot < 1) return null;
  const b64 = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!verifyHmac(b64, sig)) return null;
  try {
    return JSON.parse(Buffer.from(b64, "base64url").toString("utf8")) as TrackingTokenPayload;
  } catch {
    return null;
  }
}

export function decorateEmailHtmlWithTracking(params: {
  html: string;
  token: string;
  appUrl: string;
  companyName: string;
  physicalAddress?: string | null;
  includeUnsubscribe?: boolean;
}): string {
  const base = params.appUrl.replace(/\/+$/, "");
  const openUrl = `${base}/api/t/open/${encodeURIComponent(params.token)}`;
  const unsubUrl = `${base}/api/t/unsubscribe/${encodeURIComponent(params.token)}`;

  // Rewrite http/https anchor hrefs through click tracker
  const withClickTracking = params.html.replace(
    /href=(["'])(https?:\/\/[^"']+)\1/gi,
    (_m, quote: string, href: string) => {
      if (href.includes("/api/t/unsubscribe/")) {
        return `href=${quote}${href}${quote}`;
      }
      const tracked = `${base}/api/t/click/${encodeURIComponent(params.token)}?url=${encodeURIComponent(href)}`;
      return `href=${quote}${tracked}${quote}`;
    }
  );

  const addressLine = params.physicalAddress
    ? `<p style="margin:4px 0;color:#64748b;">${params.physicalAddress}</p>`
    : "";

  const footer =
    params.includeUnsubscribe !== false
      ? `<hr style="margin:24px 0;border:none;border-top:1px solid #e2e8f0;" />
<div style="font-size:11px;color:#64748b;line-height:1.5;">
  <p style="margin:4px 0;">Sent by <strong>${params.companyName}</strong></p>
  ${addressLine}
  <p style="margin:4px 0;">No longer wish to receive these emails? <a href="${unsubUrl}" style="color:#0c203e;">Unsubscribe here</a>.</p>
</div>`
      : "";

  const pixel = `<img src="${openUrl}" width="1" height="1" alt="" style="display:none;border:0;" />`;

  return `${withClickTracking}${footer}${pixel}`;
}
