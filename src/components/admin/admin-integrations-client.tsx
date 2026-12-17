"use client";

import React, { useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Badge, Button, Card, Input, Select } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { CheckCircle2, KeyRound, Plug, RefreshCw, Trash2 } from "lucide-react";

interface IntegrationItem {
  id: string;
  provider: string;
  displayName: string;
  isEnabled: boolean;
  configured: boolean;
  maskedPreview: Record<string, string>;
  lastTestedAt: string | null;
  lastTestStatus: string | null;
  lastTestError: string | null;
  lastSyncAt: string | null;
  syncLogs: Array<{
    id: string;
    action: string;
    status: string;
    message: string | null;
    createdAt: string;
  }>;
}

interface ApiKeyItem {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  isActive: boolean;
  lastUsedAt: string | null;
  createdAt: string;
}

const PROVIDER_FIELDS: Record<
  string,
  Array<{ key: string; label: string; secret?: boolean; type?: string; options?: string[] }>
> = {
  EMAIL: [
    { key: "provider", label: "Provider", options: ["smtp", "resend", "sendgrid", "ses"] },
    { key: "host", label: "SMTP / SES Host" },
    { key: "port", label: "SMTP Port" },
    { key: "username", label: "SMTP Username" },
    { key: "password", label: "SMTP Password", secret: true },
    { key: "apiKey", label: "API Key (Resend / SendGrid)", secret: true },
    { key: "fromName", label: "From Name" },
    { key: "fromEmail", label: "From Email" },
  ],
  SMS: [
    { key: "accountSid", label: "Twilio Account SID", secret: true },
    { key: "authToken", label: "Twilio Auth Token", secret: true },
    { key: "fromNumber", label: "From Phone Number (+61...)" },
  ],
  STRIPE: [
    { key: "publishableKey", label: "Publishable Key", secret: true },
    { key: "secretKey", label: "Secret Key", secret: true },
    { key: "webhookSecret", label: "Webhook Signing Secret", secret: true },
  ],
  META: [
    { key: "appId", label: "App ID", secret: true },
    { key: "appSecret", label: "App Secret", secret: true },
    { key: "accessToken", label: "System User Access Token", secret: true },
    { key: "pixelId", label: "Pixel / Dataset ID" },
    { key: "adAccountId", label: "Ad Account ID (act_...)" },
    { key: "pageId", label: "Facebook Page ID" },
    { key: "webhookVerifyToken", label: "Webhook Verify Token", secret: true },
    { key: "testEventCode", label: "Test Event Code (optional)" },
  ],
  GOOGLE_ADS: [
    { key: "developerToken", label: "Developer Token", secret: true },
    { key: "clientId", label: "OAuth Client ID", secret: true },
    { key: "clientSecret", label: "OAuth Client Secret", secret: true },
    { key: "refreshToken", label: "OAuth Refresh Token", secret: true },
    { key: "customerId", label: "Customer ID (digits)" },
    { key: "leadConversionActionId", label: "Lead Conversion Action ID", secret: true },
    { key: "bookingConversionActionId", label: "Booking Conversion Action ID", secret: true },
    { key: "purchaseConversionActionId", label: "Job Paid Conversion Action ID", secret: true },
    { key: "webhookKey", label: "Lead Form Webhook Key", secret: true },
  ],
  STORAGE: [
    { key: "driver", label: "Storage Driver", options: ["local", "s3"] },
    { key: "endpoint", label: "S3 Endpoint URL (leave empty for AWS)" },
    { key: "region", label: "Region" },
    { key: "bucket", label: "Bucket Name" },
    { key: "accessKeyId", label: "Access Key ID", secret: true },
    { key: "secretAccessKey", label: "Secret Access Key", secret: true },
  ],
  OUTBOUND_WEBHOOK: [
    { key: "url", label: "Webhook Target URL" },
    { key: "secret", label: "Signing Secret", secret: true },
  ],
};

export function AdminIntegrationsClient() {
  const { toast } = useToast();
  const [items, setItems] = useState<IntegrationItem[]>([]);
  const [forms, setForms] = useState<Record<string, Record<string, string>>>({});
  const [enabledMap, setEnabledMap] = useState<Record<string, boolean>>({});
  const [testing, setTesting] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [newKeyName, setNewKeyName] = useState("");
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);

  async function loadAll() {
    const [integRes, keyRes] = await Promise.all([
      apiFetch<{ items: IntegrationItem[] }>("/api/admin/integrations"),
      apiFetch<{ items: ApiKeyItem[] }>("/api/admin/api-keys"),
    ]);
    setItems(integRes.items);
    const nextForms: Record<string, Record<string, string>> = {};
    const nextEnabled: Record<string, boolean> = {};
    for (const item of integRes.items) {
      nextForms[item.provider] = { ...item.maskedPreview };
      nextEnabled[item.provider] = item.isEnabled;
    }
    setForms(nextForms);
    setEnabledMap(nextEnabled);
    setApiKeys(keyRes.items);
  }

  useEffect(() => {
    loadAll().catch(() => undefined);
  }, []);

  async function handleSave(provider: string) {
    setSaving(provider);
    try {
      await apiFetch("/api/admin/integrations", {
        method: "PUT",
        body: JSON.stringify({
          provider,
          isEnabled: Boolean(enabledMap[provider]),
          config: forms[provider] || {},
        }),
      });
      toast({ type: "success", title: `${provider} settings saved securely` });
      await loadAll();
    } catch (err) {
      toast({
        type: "error",
        title: "Failed to save integration",
        description: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSaving(null);
    }
  }

  async function handleTest(provider: string) {
    setTesting(provider);
    try {
      const res = await apiFetch<{ ok: boolean; status: string; message: string }>(
        `/api/admin/integrations/${provider}/test`,
        { method: "POST" }
      );
      toast({
        type: res.ok ? "success" : "error",
        title: res.ok ? `${provider} connected` : `${provider} test failed`,
        description: res.message,
      });
      await loadAll();
    } catch (err) {
      toast({
        type: "error",
        title: "Test failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setTesting(null);
    }
  }

  async function handleCreateApiKey(e: React.FormEvent) {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    try {
      const res = await apiFetch<{ rawKey: string }>("/api/admin/api-keys", {
        method: "POST",
        body: JSON.stringify({ name: newKeyName, scopes: ["leads:write"] }),
      });
      setNewlyCreatedKey(res.rawKey);
      setNewKeyName("");
      toast({ type: "success", title: "API key created" });
      await loadAll();
    } catch (err) {
      toast({
        type: "error",
        title: "Could not create API key",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleRevokeKey(id: string) {
    await apiFetch(`/api/admin/api-keys/${id}`, { method: "DELETE" });
    toast({ type: "info", title: "API key revoked" });
    await loadAll();
  }

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://your-domain.com";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-navy-900">
          Integrations & API Management
        </h1>
        <p className="text-sm text-slate-500">
          Credentials are encrypted at rest with AES-256-GCM and masked after saving.
        </p>
      </div>

      {/* Inbound Website Lead API Keys */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-teal-600" />
          <h2 className="text-base font-semibold text-navy-900">
            Inbound Website Lead API Keys & Embed Snippet
          </h2>
        </div>

        <form onSubmit={handleCreateApiKey} className="flex flex-wrap gap-3">
          <Input
            placeholder="Key label (e.g. Main Website Contact Form)"
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            className="max-w-sm"
          />
          <Button type="submit">Generate API Key</Button>
        </form>

        {newlyCreatedKey && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs space-y-1">
            <div className="font-semibold text-amber-900">
              Copy this API key now — it will not be shown again:
            </div>
            <code className="block rounded bg-white p-2 font-mono text-slate-900 border border-amber-200 select-all">
              {newlyCreatedKey}
            </code>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="py-2 pr-4">Name</th>
                <th className="py-2 pr-4">Key Prefix</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {apiKeys.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-4 text-xs text-slate-500">
                    No inbound API keys created yet.
                  </td>
                </tr>
              ) : (
                apiKeys.map((k) => (
                  <tr key={k.id}>
                    <td className="py-2 pr-4 font-medium">{k.name}</td>
                    <td className="py-2 pr-4 font-mono text-xs">{k.keyPrefix}</td>
                    <td className="py-2 pr-4">
                      <Badge variant={k.isActive ? "green" : "red"}>
                        {k.isActive ? "Active" : "Revoked"}
                      </Badge>
                    </td>
                    <td className="py-2">
                      {k.isActive && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleRevokeKey(k.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Revoke
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="rounded-lg bg-slate-900 p-3 text-xs text-slate-100 overflow-x-auto">
          <div className="mb-1 font-semibold text-sky-300">
            Website Lead Capture Endpoint & Embed Snippet:
          </div>
          <pre className="whitespace-pre-wrap font-mono text-[11px]">{`POST ${origin}/api/webhooks/website-lead
Headers: { "Content-Type": "application/json", "x-api-key": "YOUR_API_KEY" }
Body: { "name": "Jane Doe", "phone": "0400000000", "email": "jane@example.com", "address": "123 High St", "description": "Hot water repair", "utmSource": "google", "gclid": "..." }`}</pre>
        </div>
      </Card>

      {/* External Provider Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {items.map((item) => {
          const fields = PROVIDER_FIELDS[item.provider] || [];
          const formValues = forms[item.provider] || {};
          return (
            <Card key={item.id} className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Plug className="h-5 w-5 text-navy-700" />
                  <div>
                    <h3 className="text-base font-semibold text-navy-900">
                      {item.displayName}
                    </h3>
                    <div className="flex items-center gap-2 mt-1">
                      <Badge variant={item.configured && item.isEnabled ? "green" : "slate"}>
                        {item.configured && item.isEnabled
                          ? "Configured & Enabled"
                          : "Not connected"}
                      </Badge>
                      {item.lastTestStatus && (
                        <Badge
                          variant={item.lastTestStatus === "SUCCESS" ? "green" : "red"}
                        >
                          Last test: {item.lastTestStatus}
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(enabledMap[item.provider])}
                    onChange={(e) =>
                      setEnabledMap({
                        ...enabledMap,
                        [item.provider]: e.target.checked,
                      })
                    }
                  />
                  Enabled
                </label>
              </div>

              {item.lastTestError && (
                <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {item.lastTestError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {fields.map((f) => (
                  <div key={f.key}>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {f.label}
                    </label>
                    {f.options ? (
                      <Select
                        value={formValues[f.key] || f.options[0]}
                        onChange={(e) =>
                          setForms({
                            ...forms,
                            [item.provider]: {
                              ...formValues,
                              [f.key]: e.target.value,
                            },
                          })
                        }
                      >
                        {f.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Input
                        type={f.secret ? "password" : "text"}
                        placeholder={
                          formValues[f.key]?.includes("••••")
                            ? formValues[f.key]
                            : `Enter ${f.label}`
                        }
                        value={formValues[f.key] || ""}
                        onChange={(e) =>
                          setForms({
                            ...forms,
                            [item.provider]: {
                              ...formValues,
                              [f.key]: e.target.value,
                            },
                          })
                        }
                      />
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div className="text-[11px] text-slate-500">
                  {item.lastTestedAt
                    ? `Tested ${new Date(item.lastTestedAt).toLocaleString()}`
                    : "Not tested yet"}
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={testing === item.provider}
                    onClick={() => handleTest(item.provider)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {testing === item.provider ? "Testing..." : "Test Connection"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={saving === item.provider}
                    onClick={() => handleSave(item.provider)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {saving === item.provider ? "Saving..." : "Save"}
                  </Button>
                </div>
              </div>

              {item.syncLogs.length > 0 && (
                <div className="rounded bg-slate-50 p-2.5 text-[11px] space-y-1">
                  <div className="font-semibold text-slate-700">Recent Sync / Test Log</div>
                  {item.syncLogs.slice(0, 3).map((log) => (
                    <div key={log.id} className="flex justify-between gap-2 text-slate-600">
                      <span className="truncate">
                        [{log.status}] {log.action}: {log.message || "—"}
                      </span>
                      <span className="shrink-0 text-slate-400">
                        {new Date(log.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
