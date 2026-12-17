import { afterEach, describe, expect, it } from "vitest";
import { buildMaskedPreview, decryptSecretPayload, encryptSecretPayload, maskSecret } from "./crypto";

const originalKey = process.env.ENCRYPTION_MASTER_KEY;

afterEach(() => {
  if (originalKey === undefined) delete process.env.ENCRYPTION_MASTER_KEY;
  else process.env.ENCRYPTION_MASTER_KEY = originalKey;
});

describe("integration secret protection", () => {
  it("encrypts and decrypts credentials with AES-GCM", () => {
    process.env.ENCRYPTION_MASTER_KEY = "a".repeat(64);
    const secret = { accessToken: "real-token-value", accountId: "12345" };
    const encrypted = encryptSecretPayload(secret);
    expect(encrypted).not.toContain(secret.accessToken);
    expect(decryptSecretPayload(encrypted)).toEqual(secret);
  });

  it("masks secrets while retaining explicitly safe identifiers", () => {
    expect(maskSecret("sk_live_1234567890")).not.toContain("sk_live_1234567890");
    expect(buildMaskedPreview({ accessToken: "sk_live_1234567890", adAccountId: "12345", pageId: "page-7" })).toEqual({
      accessToken: "sk_l••••••••7890",
      adAccountId: "12345",
      pageId: "page-7",
    });
  });
});