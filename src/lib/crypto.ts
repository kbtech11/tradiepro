import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

function getMasterKey(): Buffer {
  const raw = process.env.ENCRYPTION_MASTER_KEY;
  if (!raw) {
    throw new Error("ENCRYPTION_MASTER_KEY environment variable is required.");
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }
  const b64 = Buffer.from(raw, "base64");
  if (b64.length === 32) {
    return b64;
  }
  // Derive deterministic 32-byte key if user provided a passphrase
  return crypto.createHash("sha256").update(raw).digest();
}

export function getSessionSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    process.env.ENCRYPTION_MASTER_KEY ||
    "tradiepro-dev-fallback-secret-change-in-production"
  );
}

/**
 * Encrypts a JSON-serializable object with AES-256-GCM.
 * Returns format: v1:<iv_b64>:<tag_b64>:<ciphertext_b64>
 */
export function encryptSecretPayload(payload: Record<string, unknown>): string {
  const key = getMasterKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const plaintext = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${authTag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts an AES-256-GCM encrypted payload.
 */
export function decryptSecretPayload<T = Record<string, string>>(encryptedText: string): T {
  const parts = encryptedText.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted payload format.");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const key = getMasterKey();
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(tagB64, "base64");
  const encrypted = Buffer.from(dataB64, "base64");
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return JSON.parse(decrypted.toString("utf8")) as T;
}

/**
 * Masks sensitive strings for UI display. Never returns the full secret.
 */
export function maskSecret(value: string | undefined | null): string {
  if (!value) return "";
  const trimmed = value.trim();
  if (trimmed.length <= 4) {
    return "••••";
  }
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 1)}••••${trimmed.slice(-2)}`;
  }
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

const NON_SECRET_KEYS = new Set([
  "provider",
  "host",
  "port",
  "fromName",
  "fromEmail",
  "region",
  "bucket",
  "endpoint",
  "adAccountId",
  "pageId",
  "pixelId",
  "customerId",
  "testEventCode",
  "fromNumber",
  "url",
  "driver",
]);

/**
 * Produces a safe masked preview dictionary from integration config.
 * Secret fields are always masked; non-secret identifiers can be shown safely.
 */
export function buildMaskedPreview(
  config: Record<string, unknown>
): Record<string, string> {
  const preview: Record<string, string> = {};
  for (const [key, val] of Object.entries(config)) {
    if (val === undefined || val === null || val === "") {
      preview[key] = "";
      continue;
    }
    const strVal = String(val);
    if (NON_SECRET_KEYS.has(key)) {
      preview[key] = strVal;
    } else {
      preview[key] = maskSecret(strVal);
    }
  }
  return preview;
}

export function sha256(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function generateRandomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("hex");
}

export function signHmac(data: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(data)
    .digest("hex");
}

export function verifyHmac(data: string, signature: string): boolean {
  const expected = signHmac(data);
  if (expected.length !== signature.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}
