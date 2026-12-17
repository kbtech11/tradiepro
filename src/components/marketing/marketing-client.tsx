"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  Download,
  Mail,
  Megaphone,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Upload,
  Users,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Badge, Button, Card, EmptyState, Input, Select, Textarea } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";

type TabId = "performance" | "campaigns" | "contacts" | "followups" | "ads";

interface PerformanceData {
  totals: {
    leads: number;
    prevLeads: number;
    bookings: number;
    jobsWon: number;
    revenueCents: number;
    spendCents: number;
    cplCents: number;
    costPerBookedCents: number;
    roiPercent: number;
  };
  bySource: Array<{
    source: string;
    leads: number;
    bookings: number;
    jobsWon: number;
    revenueCents: number;
    spendCents: number;
    cplCents: number;
    costPerBookedCents: number;
    roiPercent: number;
  }>;
  byCampaign: Array<{
    provider: string;
    campaignId: string;
    campaignName: string;
    impressions: number;
    clicks: number;
    spendCents: number;
    leads: number;
    bookings: number;
    revenueCents: number;
    cplCents: number;
    roiPercent: number;
  }>;
  emailSummary: {
    campaignsCount: number;
    sentCount: number;
    openCount: number;
    clickCount: number;
    unsubscribeCount: number;
  };
}

interface CampaignItem {
  id: string;
  name: string;
  subject: string;
  preheader: string | null;
  fromName: string;
  fromEmail: string;
  bodyHtml: string;
  status: string;
  totalRecipients: number;
  sentCount: number;
  deliveredCount: number;
  openCount: number;
  clickCount: number;
  bounceCount: number;
  unsubscribeCount: number;
  list: { id: string; name: string } | null;
  segment: { id: string; name: string } | null;
}

interface ContactItem {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  company: string | null;
  source: string | null;
  tags: string[];
  unsubscribedAt: string | null;
}

interface FollowUpRuleItem {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  triggerStatuses: string[];
  delayMinutesFirst: number;
  quietHoursStart: string;
  quietHoursEnd: string;
  maxAttempts: number;
  steps: Array<{
    id: string;
    stepOrder: number;
    channel: string;
    delayHours: number;
    subject: string | null;
    bodyTemplate: string;
  }>;
  performance: {
    totalRuns: number;
    activeRuns: number;
    recoveredLeads: number;
    recoveredRevenueCents: number;
    nurtureCompleted: number;
    sent: number;
    opened: number;
    clicked: number;
    replied: number;
  };
}

const fmtMoney = (c: number) => `$${(c / 100).toFixed(2)}`;

export function MarketingClient() {
  const { toast } = useToast();
  const [tab, setTab] = useState<TabId>("performance");

  // Date filters for Performance
  const [from, setFrom] = useState(() =>
    new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10)
  );
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [perf, setPerf] = useState<PerformanceData | null>(null);

  // Campaigns
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [lists, setLists] = useState<Array<{ id: string; name: string; _count: { members: number } }>>([]);
  const [segments, setSegments] = useState<Array<{ id: string; name: string; matchCount: number }>>([]);
  const [newCamp, setNewCamp] = useState({
    name: "",
    subject: "",
    preheader: "",
    listId: "",
    segmentId: "",
    bodyHtml:
      "<h2>Special Offer from {{company.name}}</h2><p>Hi {{contact.firstName}},</p><p>Need maintenance or a quote this month? Reply to book your slot.</p><p><a href=\"https://example.com\">Book Online</a></p>",
  });
  const [testEmails, setTestEmails] = useState<Record<string, string>>({});

  // Contacts & Import
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [contactSearch, setContactSearch] = useState("");
  const [suppressions, setSuppressions] = useState<Array<{ id: string; email: string; reason: string; createdAt: string }>>([]);
  const [newListName, setNewListName] = useState("");
  const [newSeg, setNewSeg] = useState({ name: "", source: "", leadStatus: "", nurtureOnly: false });
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importHeaders, setImportHeaders] = useState<string[]>([]);
  const [colMap, setColMap] = useState<Record<string, string>>({
    email: "email",
    firstName: "firstName",
    lastName: "lastName",
    phone: "phone",
    company: "company",
    tags: "tags",
  });
  const [importListId, setImportListId] = useState("");
  const [importResult, setImportResult] = useState<{
    created: number;
    merged: number;
    errorCount: number;
    errors: Array<{ rowNumber: number; error: string }>;
  } | null>(null);

  // Follow-ups
  const [rules, setRules] = useState<FollowUpRuleItem[]>([]);
  const [runs, setRuns] = useState<Array<{
    id: string;
    status: string;
    attemptsCount: number;
    nextRunAt: string | null;
    stopReason: string | null;
    rule: { name: string };
    lead: { name: string; email: string | null; status: string } | null;
  }>>([]);
  const [newRuleName, setNewRuleName] = useState("");
  const [newRuleSubject, setNewRuleSubject] = useState("Checking in from {{company.name}}");
  const [newRuleBody, setNewRuleBody] = useState("<p>Hi {{lead.name}}, let us know when works best for your {{service.name}} job.</p>");

  // Ads & Conversions
  const [adStats, setAdStats] = useState<Array<{
    id: string;
    provider: string;
    campaignName: string;
    adSetName: string | null;
    adName: string | null;
    date: string;
    impressions: number;
    clicks: number;
    spendCents: number;
    leadsCount: number;
  }>>([]);
  const [conversions, setConversions] = useState<Array<{
    id: string;
    provider: string;
    eventName: string;
    eventId: string;
    status: string;
    attempts: number;
    responseCode: number | null;
    responseBody: string | null;
    createdAt: string;
  }>>([]);
  const [syncMessages, setSyncMessages] = useState<Array<{ provider: string; ok: boolean; notConnected?: boolean; message: string }>>([]);

  const loadPerformance = useCallback(async () => {
    const res = await apiFetch<PerformanceData>(
      `/api/marketing/performance?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
    );
    setPerf(res);
  }, [from, to]);

  const loadMarketingData = useCallback(async () => {
    const [campRes, listRes, segRes, contRes, supRes, ruleRes, runRes, adRes, convRes] =
      await Promise.all([
        apiFetch<{ items: CampaignItem[] }>("/api/marketing/campaigns"),
        apiFetch<{ items: typeof lists }>("/api/marketing/lists"),
        apiFetch<{ items: typeof segments }>("/api/marketing/segments"),
        apiFetch<{ items: ContactItem[] }>(
          `/api/marketing/contacts?search=${encodeURIComponent(contactSearch)}`
        ),
        apiFetch<{ items: typeof suppressions }>("/api/marketing/suppressions"),
        apiFetch<{ items: FollowUpRuleItem[] }>("/api/follow-ups/rules"),
        apiFetch<{ items: typeof runs }>("/api/follow-ups/runs"),
        apiFetch<{ items: typeof adStats }>("/api/marketing/ads/sync"),
        apiFetch<{ items: typeof conversions }>("/api/marketing/conversions"),
      ]);

    setCampaigns(campRes.items);
    setLists(listRes.items);
    setSegments(segRes.items);
    setContacts(contRes.items);
    setSuppressions(supRes.items);
    setRules(ruleRes.items);
    setRuns(runRes.items);
    setAdStats(adRes.items);
    setConversions(convRes.items);
  }, [contactSearch]);

  useEffect(() => {
    void loadPerformance().catch(() => undefined);
  }, [loadPerformance]);

  useEffect(() => {
    void loadMarketingData().catch(() => undefined);
  }, [loadMarketingData]);

  async function createCampaign(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/marketing/campaigns", {
        method: "POST",
        body: JSON.stringify({
          ...newCamp,
          listId: newCamp.listId || null,
          segmentId: newCamp.segmentId || null,
        }),
      });
      toast({ type: "success", title: "Campaign draft created" });
      setNewCamp((c) => ({ ...c, name: "", subject: "", preheader: "" }));
      await loadMarketingData();
    } catch (err) {
      toast({
        type: "error",
        title: "Failed to create campaign",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function campaignAction(
    id: string,
    action: "TEST" | "SEND" | "PAUSE" | "RESUME" | "PROCESS_NOW"
  ) {
    try {
      await apiFetch(`/api/marketing/campaigns/${id}/actions`, {
        method: "POST",
        body: JSON.stringify({
          action,
          ...(action === "TEST" ? { testEmail: testEmails[id] } : {}),
        }),
      });
      toast({ type: "success", title: `Campaign action (${action}) completed` });
      await loadMarketingData();
    } catch (err) {
      toast({
        type: "error",
        title: "Campaign action failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handlePreviewFile(file: File) {
    setImportFile(file);
    setImportResult(null);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("mode", "preview");
    try {
      const res = await apiFetch<{ headers: string[] }>("/api/marketing/contacts/import", {
        method: "POST",
        body: fd,
      });
      setImportHeaders(res.headers);
      const autoMap: Record<string, string> = {};
      for (const field of ["email", "firstName", "lastName", "phone", "company", "tags"]) {
        const match = res.headers.find(
          (h) => h.toLowerCase().replace(/[^a-z]/g, "") === field.toLowerCase()
        );
        autoMap[field] = match || res.headers[0] || field;
      }
      setColMap(autoMap);
    } catch (err) {
      toast({
        type: "error",
        title: "Could not read file",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleExecuteImport() {
    if (!importFile) return;
    const fd = new FormData();
    fd.append("file", importFile);
    fd.append("mode", "import");
    fd.append("mapping", JSON.stringify(colMap));
    if (importListId) fd.append("listId", importListId);
    try {
      const res = await apiFetch<NonNullable<typeof importResult>>(
        "/api/marketing/contacts/import",
        { method: "POST", body: fd }
      );
      setImportResult(res);
      toast({
        type: "success",
        title: `Imported ${res.created} created, ${res.merged} merged`,
      });
      await loadMarketingData();
    } catch (err) {
      toast({
        type: "error",
        title: "Import failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function createList(e: React.FormEvent) {
    e.preventDefault();
    if (!newListName.trim()) return;
    await apiFetch("/api/marketing/lists", {
      method: "POST",
      body: JSON.stringify({ name: newListName }),
    });
    setNewListName("");
    toast({ type: "success", title: "Contact list created" });
    await loadMarketingData();
  }

  async function createSegment(e: React.FormEvent) {
    e.preventDefault();
    if (!newSeg.name.trim()) return;
    await apiFetch("/api/marketing/segments", {
      method: "POST",
      body: JSON.stringify({
        name: newSeg.name,
        filterRules: {
          ...(newSeg.source ? { source: newSeg.source } : {}),
          ...(newSeg.leadStatus ? { leadStatus: newSeg.leadStatus } : {}),
          ...(newSeg.nurtureOnly ? { nurtureOnly: true } : {}),
        },
      }),
    });
    setNewSeg({ name: "", source: "", leadStatus: "", nurtureOnly: false });
    toast({ type: "success", title: "Dynamic segment created" });
    await loadMarketingData();
  }

  async function createRule(e: React.FormEvent) {
    e.preventDefault();
    if (!newRuleName.trim()) return;
    await apiFetch("/api/follow-ups/rules", {
      method: "POST",
      body: JSON.stringify({
        name: newRuleName,
        triggerStatuses: ["NEW", "CONTACTED", "FOLLOW_UP", "POSTPONED"],
        delayMinutesFirst: 60,
        quietHoursStart: "20:00",
        quietHoursEnd: "08:00",
        maxAttempts: 3,
        steps: [
          {
            stepOrder: 1,
            channel: "EMAIL",
            delayHours: 1,
            subject: newRuleSubject,
            bodyTemplate: newRuleBody,
          },
          {
            stepOrder: 2,
            channel: "TASK",
            delayHours: 48,
            bodyTemplate: "Call {{lead.name}} ({{lead.phone}}) to follow up.",
            taskTitleTemplate: "Follow-up call: {{lead.name}}",
          },
        ],
      }),
    });
    setNewRuleName("");
    toast({ type: "success", title: "Follow-up rule created" });
    await loadMarketingData();
  }

  async function toggleRule(rule: FollowUpRuleItem) {
    await apiFetch(`/api/follow-ups/rules/${rule.id}`, {
      method: "PATCH",
      body: JSON.stringify({ isActive: !rule.isActive }),
    });
    await loadMarketingData();
  }

  async function runFollowUpTick() {
    const res = await apiFetch<{ summary: { processed: number; completedNurture: number } }>(
      "/api/follow-ups/runs",
      { method: "POST" }
    );
    toast({
      type: "success",
      title: `Processed ${res.summary.processed} due follow-up(s)`,
      description: `${res.summary.completedNurture} moved to Nurture`,
    });
    await loadMarketingData();
  }

  async function syncAds() {
    const res = await apiFetch<{ results: typeof syncMessages }>("/api/marketing/ads/sync", {
      method: "POST",
      body: JSON.stringify({ provider: "ALL" }),
    });
    setSyncMessages(res.results);
    await loadMarketingData();
    await loadPerformance();
  }

  async function retryConversions() {
    const res = await apiFetch<{ retried: number }>("/api/marketing/conversions", {
      method: "POST",
    });
    toast({ type: "info", title: `Retried ${res.retried} conversion event(s)` });
    await loadMarketingData();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <Megaphone className="h-6 w-6 text-violet-600" />
            Marketing, Follow-Ups & Ad Attribution
          </h1>
          <p className="text-xs text-slate-500">
            Email campaigns, bulk contact lists, automated unbooked lead recovery, Meta & Google Ads tracking.
          </p>
        </div>
        <Link href="/admin/integrations">
          <Button type="button" size="sm" variant="outline">
            Configure Integrations
          </Button>
        </Link>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          { id: "performance" as const, label: "Performance & ROI", icon: BarChart3 },
          { id: "campaigns" as const, label: "Email Campaigns", icon: Mail },
          { id: "contacts" as const, label: "Contacts & Lists", icon: Users },
          { id: "followups" as const, label: "Auto Follow-Up Engine", icon: Sparkles },
          { id: "ads" as const, label: "Meta & Google Ads", icon: Megaphone },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                tab === t.id
                  ? "bg-violet-600 text-white shadow-sm"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: PERFORMANCE & ATTRIBUTION */}
      {tab === "performance" && (
        <div className="space-y-5">
          <Card className="p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap gap-3 items-end">
              <label className="text-xs text-slate-600">
                From
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1" />
              </label>
              <label className="text-xs text-slate-600">
                To
                <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1" />
              </label>
            </div>
            <a href={`/api/marketing/performance?from=${from}&to=${to}&format=csv`}>
              <Button type="button" size="sm" variant="outline">
                <Download className="h-3.5 w-3.5" /> Export CSV
              </Button>
            </a>
          </Card>

          {perf && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <Card className="p-4">
                  <div className="text-xs text-slate-500">Leads (vs prev: {perf.totals.prevLeads})</div>
                  <div className="mt-1 text-2xl font-bold text-navy-900">{perf.totals.leads}</div>
                </Card>
                <Card className="p-4">
                  <div className="text-xs text-slate-500">Booked Jobs</div>
                  <div className="mt-1 text-2xl font-bold text-teal-700">{perf.totals.bookings}</div>
                </Card>
                <Card className="p-4">
                  <div className="text-xs text-slate-500">Jobs Won</div>
                  <div className="mt-1 text-2xl font-bold text-purple-700">{perf.totals.jobsWon}</div>
                </Card>
                <Card className="p-4">
                  <div className="text-xs text-slate-500">Attributed Revenue</div>
                  <div className="mt-1 text-2xl font-bold text-emerald-700">
                    {fmtMoney(perf.totals.revenueCents)}
                  </div>
                </Card>
                <Card className="p-4">
                  <div className="text-xs text-slate-500">Ad Spend / ROI</div>
                  <div className="mt-1 text-lg font-bold text-violet-700">
                    {fmtMoney(perf.totals.spendCents)} ({perf.totals.roiPercent}%)
                  </div>
                </Card>
              </div>

              <Card className="overflow-x-auto">
                <div className="px-4 py-3 border-b border-slate-100 font-semibold text-sm text-navy-900">
                  Channel & Source Attribution Funnel
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                      <th className="py-2.5 px-4">Source</th>
                      <th className="py-2.5 px-4 text-right">Leads</th>
                      <th className="py-2.5 px-4 text-right">Bookings</th>
                      <th className="py-2.5 px-4 text-right">Jobs Won</th>
                      <th className="py-2.5 px-4 text-right">Spend</th>
                      <th className="py-2.5 px-4 text-right">CPL</th>
                      <th className="py-2.5 px-4 text-right">Cost / Booked</th>
                      <th className="py-2.5 px-4 text-right">Revenue</th>
                      <th className="py-2.5 px-4 text-right">ROI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {perf.bySource.map((r) => (
                      <tr key={r.source}>
                        <td className="py-2.5 px-4 font-semibold">{r.source.replaceAll("_", " ")}</td>
                        <td className="py-2.5 px-4 text-right">{r.leads}</td>
                        <td className="py-2.5 px-4 text-right">{r.bookings}</td>
                        <td className="py-2.5 px-4 text-right">{r.jobsWon}</td>
                        <td className="py-2.5 px-4 text-right">{fmtMoney(r.spendCents)}</td>
                        <td className="py-2.5 px-4 text-right">{fmtMoney(r.cplCents)}</td>
                        <td className="py-2.5 px-4 text-right">{fmtMoney(r.costPerBookedCents)}</td>
                        <td className="py-2.5 px-4 text-right font-semibold text-emerald-700">
                          {fmtMoney(r.revenueCents)}
                        </td>
                        <td className="py-2.5 px-4 text-right">{r.roiPercent}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </>
          )}
        </div>
      )}

      {/* TAB 2: EMAIL CAMPAIGNS */}
      {tab === "campaigns" && (
        <div className="grid lg:grid-cols-3 gap-6">
          <Card className="p-5 space-y-3 lg:col-span-1">
            <h2 className="text-base font-bold text-navy-900">Create Email Campaign</h2>
            <form onSubmit={createCampaign} className="space-y-3">
              <Input
                placeholder="Campaign Name *"
                value={newCamp.name}
                onChange={(e) => setNewCamp({ ...newCamp, name: e.target.value })}
                required
              />
              <Input
                placeholder="Email Subject *"
                value={newCamp.subject}
                onChange={(e) => setNewCamp({ ...newCamp, subject: e.target.value })}
                required
              />
              <Input
                placeholder="Preheader (optional)"
                value={newCamp.preheader}
                onChange={(e) => setNewCamp({ ...newCamp, preheader: e.target.value })}
              />
              <Select
                value={newCamp.listId}
                onChange={(e) =>
                  setNewCamp({ ...newCamp, listId: e.target.value, segmentId: "" })
                }
              >
                <option value="">All Consented Contacts (or select list)</option>
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    List: {l.name} ({l._count.members})
                  </option>
                ))}
              </Select>
              <Select
                value={newCamp.segmentId}
                onChange={(e) =>
                  setNewCamp({ ...newCamp, segmentId: e.target.value, listId: "" })
                }
              >
                <option value="">No dynamic segment</option>
                {segments.map((s) => (
                  <option key={s.id} value={s.id}>
                    Segment: {s.name} ({s.matchCount})
                  </option>
                ))}
              </Select>
              <div className="text-[11px] text-slate-500">
                Merge tags: <code>{"{{contact.firstName}}"}</code>, <code>{"{{company.name}}"}</code>. Unsubscribe footer is added automatically.
              </div>
              <Textarea
                rows={7}
                value={newCamp.bodyHtml}
                onChange={(e) => setNewCamp({ ...newCamp, bodyHtml: e.target.value })}
                required
              />
              <Button type="submit" className="w-full">
                <Plus className="h-4 w-4" /> Save Campaign Draft
              </Button>
            </form>
          </Card>

          <div className="lg:col-span-2 space-y-4">
            {campaigns.length === 0 ? (
              <EmptyState
                title="No email campaigns yet"
                description="Create your first bulk email campaign on the left."
              />
            ) : (
              campaigns.map((c) => (
                <Card key={c.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-navy-900">{c.name}</span>
                        <Badge variant={c.status === "COMPLETED" ? "green" : "violet"}>
                          {c.status}
                        </Badge>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Subject: {c.subject}{" "}
                        {c.list ? `· List: ${c.list.name}` : c.segment ? `· Segment: ${c.segment.name}` : "· All contacts"}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {c.status === "DRAFT" && (
                        <Button type="button" size="sm" onClick={() => campaignAction(c.id, "SEND")}>
                          <Send className="h-3.5 w-3.5" /> Send Now
                        </Button>
                      )}
                      {c.status === "SENDING" && (
                        <>
                          <Button type="button" size="sm" variant="outline" onClick={() => campaignAction(c.id, "PAUSE")}>
                            <Pause className="h-3.5 w-3.5" /> Pause
                          </Button>
                          <Button type="button" size="sm" onClick={() => campaignAction(c.id, "PROCESS_NOW")}>
                            Send Next Batch
                          </Button>
                        </>
                      )}
                      {c.status === "PAUSED" && (
                        <Button type="button" size="sm" onClick={() => campaignAction(c.id, "RESUME")}>
                          <Play className="h-3.5 w-3.5" /> Resume
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center text-xs bg-slate-50 rounded-lg p-2.5">
                    <div>
                      <div className="text-slate-500">Target</div>
                      <div className="font-bold">{c.totalRecipients}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Sent</div>
                      <div className="font-bold">{c.sentCount}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Opens</div>
                      <div className="font-bold text-teal-700">{c.openCount}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Clicks</div>
                      <div className="font-bold text-violet-700">{c.clickCount}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Bounces</div>
                      <div className="font-bold text-red-600">{c.bounceCount}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Unsubs</div>
                      <div className="font-bold text-amber-700">{c.unsubscribeCount}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 items-center pt-1">
                    <Input
                      placeholder="Test email address..."
                      value={testEmails[c.id] || ""}
                      onChange={(e) => setTestEmails({ ...testEmails, [c.id]: e.target.value })}
                      className="max-w-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => campaignAction(c.id, "TEST")}
                    >
                      Send Test
                    </Button>
                  </div>
                </Card>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: CONTACTS, BULK IMPORT, LISTS & SEGMENTS */}
      {tab === "contacts" && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-2 gap-6">
            {/* Bulk CSV / XLSX Importer */}
            <Card className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-navy-900 flex items-center gap-2">
                  <Upload className="h-4 w-4 text-violet-600" /> Bulk Contact Import (CSV / XLSX)
                </h2>
                <a href="/api/marketing/contacts?format=csv">
                  <Button type="button" size="sm" variant="outline">
                    <Download className="h-3.5 w-3.5" /> Export CSV
                  </Button>
                </a>
              </div>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handlePreviewFile(f);
                }}
                className="text-xs"
              />
              {importHeaders.length > 0 && (
                <div className="space-y-3 border-t border-slate-100 pt-3">
                  <div className="text-xs font-semibold text-slate-700">Map Columns:</div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {["email", "firstName", "lastName", "phone", "company", "tags"].map((field) => (
                      <label key={field} className="space-y-1">
                        <span className="font-medium text-slate-600">{field}</span>
                        <Select
                          value={colMap[field] || ""}
                          onChange={(e) => setColMap({ ...colMap, [field]: e.target.value })}
                        >
                          <option value="">(skip)</option>
                          {importHeaders.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </Select>
                      </label>
                    ))}
                  </div>
                  <Select value={importListId} onChange={(e) => setImportListId(e.target.value)}>
                    <option value="">Do not assign to a list</option>
                    {lists.map((l) => (
                      <option key={l.id} value={l.id}>
                        Add to list: {l.name}
                      </option>
                    ))}
                  </Select>
                  <Button type="button" size="sm" onClick={handleExecuteImport}>
                    Run Import & Merge Duplicates
                  </Button>
                </div>
              )}
              {importResult && (
                <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1">
                  <div>
                    Created: <strong>{importResult.created}</strong> · Merged:{" "}
                    <strong>{importResult.merged}</strong> · Errors:{" "}
                    <strong>{importResult.errorCount}</strong>
                  </div>
                  {importResult.errors.slice(0, 5).map((e, i) => (
                    <div key={i} className="text-red-600">
                      Row {e.rowNumber}: {e.error}
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Lists & Segments */}
            <Card className="p-5 space-y-4">
              <h2 className="text-base font-bold text-navy-900">Lists & Dynamic Segments</h2>
              <form onSubmit={createList} className="flex gap-2">
                <Input
                  placeholder="New Contact List name..."
                  value={newListName}
                  onChange={(e) => setNewListName(e.target.value)}
                />
                <Button type="submit" size="sm">Add List</Button>
              </form>
              <div className="flex flex-wrap gap-2">
                {lists.map((l) => (
                  <Badge key={l.id} variant="violet">
                    {l.name} ({l._count.members})
                  </Badge>
                ))}
              </div>

              <form onSubmit={createSegment} className="border-t border-slate-100 pt-3 space-y-2">
                <div className="text-xs font-semibold text-slate-700">New Dynamic Segment</div>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    placeholder="Segment name *"
                    value={newSeg.name}
                    onChange={(e) => setNewSeg({ ...newSeg, name: e.target.value })}
                  />
                  <Select
                    value={newSeg.source}
                    onChange={(e) => setNewSeg({ ...newSeg, source: e.target.value })}
                  >
                    <option value="">Any Source</option>
                    <option value="META">META</option>
                    <option value="GOOGLE">GOOGLE</option>
                    <option value="WEBSITE">WEBSITE</option>
                    <option value="WORD_OF_MOUTH">WORD OF MOUTH</option>
                  </Select>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={newSeg.nurtureOnly}
                      onChange={(e) => setNewSeg({ ...newSeg, nurtureOnly: e.target.checked })}
                    />
                    Nurture contacts only
                  </label>
                  <Button type="submit" size="sm" variant="outline">
                    Create Segment
                  </Button>
                </div>
              </form>
              <div className="flex flex-wrap gap-2">
                {segments.map((s) => (
                  <Badge key={s.id} variant="teal">
                    {s.name} ({s.matchCount} matching)
                  </Badge>
                ))}
              </div>
            </Card>
          </div>

          {/* Contacts Table */}
          <Card className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-navy-900">
                Contacts ({contacts.length}) · Suppressed ({suppressions.length})
              </h2>
              <Input
                placeholder="Search contacts..."
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                className="max-w-xs"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500">
                    <th className="py-2 pr-4">Email</th>
                    <th className="py-2 pr-4">Name</th>
                    <th className="py-2 pr-4">Source</th>
                    <th className="py-2 pr-4">Tags</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {contacts.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400">
                        No contacts yet. Import a CSV/XLSX or capture leads.
                      </td>
                    </tr>
                  ) : (
                    contacts.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2 pr-4 font-medium">{c.email}</td>
                        <td className="py-2 pr-4">
                          {[c.firstName, c.lastName].filter(Boolean).join(" ") || "—"}
                        </td>
                        <td className="py-2 pr-4">{c.source || "—"}</td>
                        <td className="py-2 pr-4">
                          <div className="flex flex-wrap gap-1">
                            {c.tags.map((t) => (
                              <Badge key={t} variant={t === "Nurture" ? "violet" : "slate"}>
                                {t}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="py-2">
                          <Badge variant={c.unsubscribedAt ? "red" : "green"}>
                            {c.unsubscribedAt ? "Unsubscribed" : "Subscribed"}
                          </Badge>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 4: AUTO FOLLOW-UP ENGINE */}
      {tab === "followups" && (
        <div className="space-y-6">
          <div className="flex justify-between items-center">
            <div className="text-xs text-slate-500">
              Automatically follows up unbooked leads/quotes, respects quiet hours, stops on booking/reply/unsubscribe, and tags unfinished sequences as <strong>Nurture</strong>.
            </div>
            <Button type="button" size="sm" onClick={runFollowUpTick}>
              <RefreshCw className="h-3.5 w-3.5" /> Process Due Follow-Ups Now
            </Button>
          </div>

          <div className="grid lg:grid-cols-3 gap-6">
            <Card className="p-5 space-y-3">
              <h2 className="text-base font-bold text-navy-900">New Follow-Up Rule</h2>
              <form onSubmit={createRule} className="space-y-3">
                <Input
                  placeholder="Rule Name *"
                  value={newRuleName}
                  onChange={(e) => setNewRuleName(e.target.value)}
                  required
                />
                <Input
                  placeholder="Step 1 Email Subject"
                  value={newRuleSubject}
                  onChange={(e) => setNewRuleSubject(e.target.value)}
                />
                <Textarea
                  rows={4}
                  value={newRuleBody}
                  onChange={(e) => setNewRuleBody(e.target.value)}
                />
                <Button type="submit" size="sm" className="w-full">
                  Create Rule (Email + Task)
                </Button>
              </form>
            </Card>

            <div className="lg:col-span-2 space-y-3">
              {rules.map((r) => (
                <Card key={r.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-navy-900">{r.name}</span>
                        <Badge variant={r.isActive ? "green" : "slate"}>
                          {r.isActive ? "Active" : "Paused"}
                        </Badge>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Triggers: {r.triggerStatuses.join(", ")} · Quiet Hours: {r.quietHoursStart}–{r.quietHoursEnd} · Max Attempts: {r.maxAttempts}
                      </div>
                    </div>
                    <Button type="button" size="sm" variant="outline" onClick={() => toggleRule(r)}>
                      {r.isActive ? "Disable" : "Enable"}
                    </Button>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center text-xs bg-slate-50 rounded-lg p-2.5">
                    <div><div className="text-slate-500">Runs</div><div className="font-bold">{r.performance.totalRuns}</div></div>
                    <div><div className="text-slate-500">Sent</div><div className="font-bold">{r.performance.sent}</div></div>
                    <div><div className="text-slate-500">Opened</div><div className="font-bold">{r.performance.opened}</div></div>
                    <div><div className="text-slate-500">Clicked</div><div className="font-bold">{r.performance.clicked}</div></div>
                    <div><div className="text-slate-500">Recovered</div><div className="font-bold text-emerald-700">{r.performance.recoveredLeads}</div></div>
                    <div><div className="text-slate-500">Revenue</div><div className="font-bold text-emerald-700">{fmtMoney(r.performance.recoveredRevenueCents)}</div></div>
                  </div>
                </Card>
              ))}
            </div>
          </div>

          <Card className="p-4">
            <h3 className="text-sm font-bold text-navy-900 mb-3">Recent Follow-Up Runs ({runs.length})</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500">
                    <th className="py-2 pr-4">Lead</th>
                    <th className="py-2 pr-4">Rule</th>
                    <th className="py-2 pr-4">Attempts</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2">Stop Reason / Next Run</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {runs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-5 text-center text-slate-400">
                        No follow-up runs triggered yet.
                      </td>
                    </tr>
                  ) : (
                    runs.map((run) => (
                      <tr key={run.id}>
                        <td className="py-2 pr-4 font-medium">{run.lead?.name || "—"}</td>
                        <td className="py-2 pr-4">{run.rule.name}</td>
                        <td className="py-2 pr-4">{run.attemptsCount}</td>
                        <td className="py-2 pr-4">
                          <Badge variant={run.status === "ACTIVE" ? "teal" : run.status === "STOPPED_BOOKED" ? "green" : "slate"}>
                            {run.status}
                          </Badge>
                        </td>
                        <td className="py-2 text-slate-500">
                          {run.stopReason || (run.nextRunAt ? new Date(run.nextRunAt).toLocaleString() : "—")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 5: META & GOOGLE ADS + CONVERSIONS */}
      {tab === "ads" && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={syncAds}>
              <RefreshCw className="h-3.5 w-3.5" /> Sync Meta & Google Ads
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={retryConversions}>
              Retry Failed Conversion Events
            </Button>
          </div>

          {syncMessages.length > 0 && (
            <div className="grid sm:grid-cols-2 gap-3">
              {syncMessages.map((m) => (
                <Card
                  key={m.provider}
                  className={`p-3 text-xs ${
                    m.ok
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : "border-amber-200 bg-amber-50 text-amber-900"
                  }`}
                >
                  <strong>{m.provider}:</strong> {m.message}
                </Card>
              ))}
            </div>
          )}

          <Card className="overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-100 font-semibold text-sm text-navy-900">
              Synced Ad Campaign Performance ({adStats.length})
            </div>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                  <th className="py-2 px-4">Provider</th>
                  <th className="py-2 px-4">Campaign / Ad</th>
                  <th className="py-2 px-4">Date</th>
                  <th className="py-2 px-4 text-right">Impressions</th>
                  <th className="py-2 px-4 text-right">Clicks</th>
                  <th className="py-2 px-4 text-right">Leads</th>
                  <th className="py-2 px-4 text-right">Spend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {adStats.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-slate-400">
                      No ad campaign stats synced yet. Configure Meta or Google Ads in Admin &gt; Integrations.
                    </td>
                  </tr>
                ) : (
                  adStats.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2 px-4 font-semibold">{s.provider}</td>
                      <td className="py-2 px-4">
                        {s.campaignName}
                        {s.adName ? ` / ${s.adName}` : ""}
                      </td>
                      <td className="py-2 px-4">{new Date(s.date).toISOString().slice(0, 10)}</td>
                      <td className="py-2 px-4 text-right">{s.impressions}</td>
                      <td className="py-2 px-4 text-right">{s.clicks}</td>
                      <td className="py-2 px-4 text-right">{s.leadsCount}</td>
                      <td className="py-2 px-4 text-right">{fmtMoney(s.spendCents)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </Card>

          <Card className="overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-100 font-semibold text-sm text-navy-900">
              Conversion API Event Log ({conversions.length})
            </div>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                  <th className="py-2 px-4">Provider</th>
                  <th className="py-2 px-4">Event</th>
                  <th className="py-2 px-4">Event ID</th>
                  <th className="py-2 px-4">Status</th>
                  <th className="py-2 px-4">Response</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {conversions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      No conversion events logged yet.
                    </td>
                  </tr>
                ) : (
                  conversions.map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-2 px-4 font-semibold">{ev.provider}</td>
                      <td className="py-2 px-4">{ev.eventName}</td>
                      <td className="py-2 px-4 font-mono">{ev.eventId}</td>
                      <td className="py-2 px-4">
                        <Badge variant={ev.status === "SENT" ? "green" : ev.status === "FAILED" ? "red" : "amber"}>
                          {ev.status} ({ev.attempts})
                        </Badge>
                      </td>
                      <td className="py-2 px-4 truncate max-w-xs text-slate-500">
                        {ev.responseCode ? `HTTP ${ev.responseCode}: ` : ""}
                        {ev.responseBody || "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </div>
  );
}
