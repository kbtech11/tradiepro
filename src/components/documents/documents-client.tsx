"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/client-api";
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  Select,
  Textarea,
} from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { TipTapEditor } from "@/components/editor/tiptap-editor";
import { Briefcase, Copy, FileText, Plus, Send, Upload } from "lucide-react";

interface QuoteRow {
  id: string;
  quoteNumber: string;
  title: string;
  status: string;
  totalCents: number;
  depositCents: number;
  signedByName: string | null;
  client: { id: string; name: string; email: string | null };
  job: { id: string; jobNumber: string } | null;
}

interface TemplateRow {
  id: string;
  name: string;
  category: string;
  contentHtml: string;
  version: number;
}

interface DocRow {
  id: string;
  title: string;
  folder: string;
  category: string;
  signedUrl: string | null;
  createdAt: string;
}

export function DocumentsClient({ userRole }: { userRole: "ADMIN" | "STAFF" | "CLIENT" }) {
  const router = useRouter();
  const { toast } = useToast();
  const [tab, setTab] = useState<"quotes" | "templates" | "library" | "letterhead">("quotes");

  const [quotes, setQuotes] = useState<QuoteRow[]>([]);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [clients, setClients] = useState<Array<{ id: string; name: string }>>([]);

  const [newQuoteOpen, setNewQuoteOpen] = useState(false);
  const [quoteForm, setQuoteForm] = useState({
    clientId: "",
    title: "",
    description: "",
    depositPercent: 20,
    discountDollars: "0",
    validUntil: "",
    items: [{ description: "Trade Labour & Materials", quantity: 1, unitPriceDollars: "250" }],
  });

  const [tplOpen, setTplOpen] = useState(false);
  const [tplForm, setTplForm] = useState({
    id: "",
    name: "",
    category: "SERVICE_AGREEMENT",
    contentHtml: "<p>Dear {{client.name}},</p><p>Scope of work at {{job.address}}...</p>",
  });

  const [letterhead, setLetterhead] = useState({
    name: "Primary Company Letterhead",
    companyName: "",
    registrationNumber: "",
    address: "",
    phone: "",
    email: "",
    website: "",
    primaryColor: "#0c203e",
    accentColor: "#1a3f73",
    footerHtml: "",
    signatureBlockHtml: "",
  });

  const [docUpload, setDocUpload] = useState({ title: "", folder: "General" });
  const [docFile, setDocFile] = useState<File | null>(null);

  async function loadAll() {
    const [q, t, d, lh, c] = await Promise.all([
      apiFetch<{ items: QuoteRow[] }>("/api/quotes"),
      apiFetch<{ items: TemplateRow[] }>("/api/documents/templates"),
      apiFetch<{ items: DocRow[] }>("/api/documents/library"),
      apiFetch<{ item: typeof letterhead | null }>("/api/documents/letterhead"),
      apiFetch<{ items: Array<{ id: string; name: string }> }>("/api/crm/clients?pageSize=100"),
    ]);
    setQuotes(q.items);
    setTemplates(t.items);
    setDocs(d.items);
    if (lh.item) setLetterhead((prev) => ({ ...prev, ...lh.item }));
    setClients(c.items);
  }

  useEffect(() => {
    loadAll().catch(() => undefined);
  }, []);

  async function handleCreateQuote(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/quotes", {
        method: "POST",
        body: JSON.stringify({
          clientId: quoteForm.clientId,
          title: quoteForm.title,
          description: quoteForm.description || null,
          depositPercent: Number(quoteForm.depositPercent),
          discountCents: Math.round((Number(quoteForm.discountDollars) || 0) * 100),
          validUntil: quoteForm.validUntil || null,
          items: quoteForm.items.map((it) => ({
            description: it.description,
            quantity: Number(it.quantity),
            unitPriceCents: Math.round((Number(it.unitPriceDollars) || 0) * 100),
            taxable: true,
          })),
        }),
      });
      toast({ type: "success", title: "Quote created" });
      setNewQuoteOpen(false);
      loadAll();
    } catch (err) {
      toast({
        type: "error",
        title: "Failed to create quote",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleSendQuote(id: string) {
    const res = await apiFetch<{ quoteUrl: string; emailSent: boolean }>(
      `/api/quotes/${id}/send`,
      { method: "POST" }
    );
    await navigator.clipboard?.writeText(res.quoteUrl).catch(() => undefined);
    toast({
      type: "success",
      title: res.emailSent ? "Quote emailed & link copied" : "Quote link ready & copied",
      description: res.quoteUrl,
    });
    loadAll();
  }

  async function handleConvertQuote(id: string) {
    const res = await apiFetch<{ job: { id: string; jobNumber: string } }>(
      `/api/quotes/${id}/convert-to-job`,
      { method: "POST", body: JSON.stringify({ createDepositInvoice: true }) }
    );
    toast({ type: "success", title: `Converted to Job ${res.job.jobNumber}` });
    router.push(`/jobs/${res.job.id}`);
  }

  async function handleSaveTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (tplForm.id) {
      await apiFetch("/api/documents/templates", {
        method: "PUT",
        body: JSON.stringify({ ...tplForm, createNewVersion: true }),
      });
      toast({ type: "success", title: "Saved new template version" });
    } else {
      await apiFetch("/api/documents/templates", {
        method: "POST",
        body: JSON.stringify(tplForm),
      });
      toast({ type: "success", title: "Template created" });
    }
    setTplOpen(false);
    loadAll();
  }

  async function handleSaveLetterhead(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch("/api/documents/letterhead", {
      method: "PUT",
      body: JSON.stringify(letterhead),
    });
    toast({ type: "success", title: "Company letterhead saved" });
  }

  async function handleUploadDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!docFile) return;
    const fd = new FormData();
    fd.append("title", docUpload.title);
    fd.append("folder", docUpload.folder);
    fd.append("file", docFile);
    await apiFetch("/api/documents/library", { method: "POST", body: fd });
    toast({ type: "success", title: "Document uploaded" });
    setDocUpload({ title: "", folder: "General" });
    setDocFile(null);
    loadAll();
  }

  return (
    <div className="space-y-5 accent-agreements">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-amber-500 inline-block" />
            Agreements, Quotes & Documents
          </h1>
          <p className="text-sm text-slate-500">
            Branded letterhead PDFs, TipTap templates with merge fields, e-signed quotes, and private document library.
          </p>
        </div>

        <Button type="button" onClick={() => setNewQuoteOpen(true)}>
          <Plus className="h-4 w-4" /> New Quote
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["quotes", "Quotes & E-Sign"],
            ["templates", "Template Library"],
            ["library", "Document Library"],
            ...(userRole === "ADMIN" ? ([["letterhead", "Company Letterhead"]] as const) : []),
          ] as const
        ).map(([k, label]) => (
          <Button
            key={k}
            type="button"
            size="sm"
            variant={tab === k ? "primary" : "outline"}
            onClick={() => setTab(k)}
          >
            {label}
          </Button>
        ))}
      </div>

      {tab === "quotes" && (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                <th className="px-4 py-3">Quote #</th>
                <th className="px-4 py-3">Title & Client</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {quotes.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">
                    No quotes created yet.
                  </td>
                </tr>
              ) : (
                quotes.map((q) => (
                  <tr key={q.id}>
                    <td className="px-4 py-3 font-mono text-xs font-bold text-amber-700">
                      {q.quoteNumber}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-navy-900">{q.title}</div>
                      <div className="text-xs text-slate-500">{q.client.name}</div>
                    </td>
                    <td className="px-4 py-3 font-semibold">
                      ${(q.totalCents / 100).toFixed(2)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          q.status === "ACCEPTED"
                            ? "green"
                            : q.status === "DECLINED"
                            ? "red"
                            : "amber"
                        }
                      >
                        {q.status}
                      </Badge>
                      {q.signedByName && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Signed: {q.signedByName}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 flex flex-wrap gap-2">
                      <a href={`/api/quotes/${q.id}/pdf`} target="_blank" rel="noreferrer">
                        <Button type="button" size="sm" variant="outline">
                          <FileText className="h-3.5 w-3.5" /> PDF
                        </Button>
                      </a>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleSendQuote(q.id)}
                      >
                        <Send className="h-3.5 w-3.5" /> Send / Link
                      </Button>
                      {q.status === "ACCEPTED" && !q.job && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleConvertQuote(q.id)}
                        >
                          <Briefcase className="h-3.5 w-3.5" /> Convert to Job
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </Card>
      )}

      {tab === "templates" && (
        <div className="space-y-4">
          {userRole === "ADMIN" && (
            <Button
              type="button"
              onClick={() => {
                setTplForm({
                  id: "",
                  name: "",
                  category: "SERVICE_AGREEMENT",
                  contentHtml:
                    "<p>Dear {{client.name}},</p><p>Agreement for services at {{job.address}} totaling {{quote.total}}.</p>",
                });
                setTplOpen(true);
              }}
            >
              <Plus className="h-4 w-4" /> New Template
            </Button>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {templates.map((t) => (
              <Card key={t.id} className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-navy-900">{t.name}</div>
                    <div className="text-xs text-slate-500">
                      {t.category} · v{t.version}
                    </div>
                  </div>
                  {userRole === "ADMIN" && (
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setTplForm({
                            id: t.id,
                            name: t.name,
                            category: t.category,
                            contentHtml: t.contentHtml,
                          });
                          setTplOpen(true);
                        }}
                      >
                        Edit (New Version)
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setTplForm({
                            id: "",
                            name: `${t.name} (Copy)`,
                            category: t.category,
                            contentHtml: t.contentHtml,
                          });
                          setTplOpen(true);
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {tab === "library" && (
        <div className="space-y-4">
          <Card className="p-4">
            <form onSubmit={handleUploadDoc} className="flex flex-wrap gap-3 items-end">
              <div>
                <label className="block text-xs font-medium mb-1">Title *</label>
                <Input
                  required
                  value={docUpload.title}
                  onChange={(e) => setDocUpload({ ...docUpload, title: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Folder</label>
                <Input
                  value={docUpload.folder}
                  onChange={(e) => setDocUpload({ ...docUpload, folder: e.target.value })}
                />
              </div>
              <input
                type="file"
                required
                onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                className="text-xs"
              />
              <Button type="submit">
                <Upload className="h-4 w-4" /> Upload File
              </Button>
            </form>
          </Card>
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3">Folder</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {docs.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3 font-medium">{d.title}</td>
                    <td className="px-4 py-3 text-xs">{d.folder}</td>
                    <td className="px-4 py-3 text-xs">
                      {new Date(d.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {d.signedUrl ? (
                        <a
                          href={d.signedUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-navy-700 underline"
                        >
                          Signed Download
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === "letterhead" && userRole === "ADMIN" && (
        <Card className="p-5">
          <form onSubmit={handleSaveLetterhead} className="space-y-4">
            <h2 className="text-base font-semibold text-navy-900">
              Company Letterhead (Applied to all PDFs)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Company Name</label>
                <Input
                  required
                  value={letterhead.companyName}
                  onChange={(e) =>
                    setLetterhead({ ...letterhead, companyName: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">ABN / Tax Reg #</label>
                <Input
                  value={letterhead.registrationNumber}
                  onChange={(e) =>
                    setLetterhead({
                      ...letterhead,
                      registrationNumber: e.target.value,
                    })
                  }
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Primary Brand Color</label>
                <Input
                  type="color"
                  value={letterhead.primaryColor}
                  onChange={(e) =>
                    setLetterhead({ ...letterhead, primaryColor: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Phone</label>
                <Input
                  value={letterhead.phone}
                  onChange={(e) =>
                    setLetterhead({ ...letterhead, phone: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Email</label>
                <Input
                  value={letterhead.email}
                  onChange={(e) =>
                    setLetterhead({ ...letterhead, email: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Address</label>
                <Input
                  value={letterhead.address}
                  onChange={(e) =>
                    setLetterhead({ ...letterhead, address: e.target.value })
                  }
                />
              </div>
            </div>
            <Button type="submit">Save Letterhead</Button>
          </form>
        </Card>
      )}

      {/* New Quote Modal */}
      <Modal
        open={newQuoteOpen}
        onClose={() => setNewQuoteOpen(false)}
        title="Create Quote"
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleCreateQuote} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Client *</label>
              <Select
                required
                value={quoteForm.clientId}
                onChange={(e) => setQuoteForm({ ...quoteForm, clientId: e.target.value })}
              >
                <option value="">Select client...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Quote Title *</label>
              <Input
                required
                value={quoteForm.title}
                onChange={(e) => setQuoteForm({ ...quoteForm, title: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Deposit (%)</label>
              <Input
                type="number"
                min={0}
                max={100}
                value={quoteForm.depositPercent}
                onChange={(e) =>
                  setQuoteForm({ ...quoteForm, depositPercent: Number(e.target.value) })
                }
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Valid Until</label>
              <Input
                type="date"
                value={quoteForm.validUntil}
                onChange={(e) =>
                  setQuoteForm({ ...quoteForm, validUntil: e.target.value })
                }
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Line Items</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setQuoteForm({
                    ...quoteForm,
                    items: [
                      ...quoteForm.items,
                      { description: "", quantity: 1, unitPriceDollars: "0" },
                    ],
                  })
                }
              >
                Add Item
              </Button>
            </div>
            {quoteForm.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2">
                <Input
                  className="col-span-6"
                  required
                  placeholder="Description"
                  value={it.description}
                  onChange={(e) => {
                    const next = [...quoteForm.items];
                    next[idx].description = e.target.value;
                    setQuoteForm({ ...quoteForm, items: next });
                  }}
                />
                <Input
                  className="col-span-2"
                  type="number"
                  step="0.5"
                  value={it.quantity}
                  onChange={(e) => {
                    const next = [...quoteForm.items];
                    next[idx].quantity = Number(e.target.value);
                    setQuoteForm({ ...quoteForm, items: next });
                  }}
                />
                <Input
                  className="col-span-4"
                  type="number"
                  step="0.01"
                  placeholder="Unit $"
                  value={it.unitPriceDollars}
                  onChange={(e) => {
                    const next = [...quoteForm.items];
                    next[idx].unitPriceDollars = e.target.value;
                    setQuoteForm({ ...quoteForm, items: next });
                  }}
                />
              </div>
            ))}
          </div>

          <Textarea
            rows={2}
            placeholder="Scope / Notes"
            value={quoteForm.description}
            onChange={(e) => setQuoteForm({ ...quoteForm, description: e.target.value })}
          />

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewQuoteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Quote</Button>
          </div>
        </form>
      </Modal>

      {/* Template Modal */}
      <Modal
        open={tplOpen}
        onClose={() => setTplOpen(false)}
        title="Document Template Editor"
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSaveTemplate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              required
              placeholder="Template Name"
              value={tplForm.name}
              onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })}
            />
            <Select
              value={tplForm.category}
              onChange={(e) => setTplForm({ ...tplForm, category: e.target.value })}
            >
              <option value="QUOTE">Quote</option>
              <option value="SERVICE_AGREEMENT">Service Agreement</option>
              <option value="CONTRACT">Contract</option>
              <option value="STAFF_CONTRACT">Staff Contract (Admin-only)</option>
              <option value="COVER_LETTER">Cover Letter</option>
              <option value="GENERAL_LETTER">General Letter</option>
            </Select>
          </div>
          <div className="text-[11px] text-slate-500">
            Merge tags: <code>{"{{client.name}}"}</code>, <code>{"{{job.address}}"}</code>,{" "}
            <code>{"{{quote.total}}"}</code>, <code>{"{{company.name}}"}</code>
          </div>
          <TipTapEditor
            value={tplForm.contentHtml}
            onChange={(html) => setTplForm({ ...tplForm, contentHtml: html })}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setTplOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Template</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
