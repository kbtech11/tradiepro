"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Briefcase,
  CalendarClock,
  CreditCard,
  Download,
  FileText,
  MessageSquare,
  PenTool,
  Receipt,
  Send,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Badge, Button, Card, EmptyState, Input, Textarea } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";

interface PortalOverview {
  client: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    address: string | null;
  } | null;
  stripeConnected: boolean;
  quotes: Array<{
    id: string;
    quoteNumber: string;
    title: string;
    description: string | null;
    status: string;
    subtotalCents: number;
    discountCents: number;
    taxName: string;
    taxRatePercent: number;
    taxCents: number;
    totalCents: number;
    depositCents: number;
    validUntil: string | null;
    signedByName: string | null;
    signedAt: string | null;
    publicSignPath: string | null;
    items: Array<{
      id: string;
      description: string;
      quantity: number;
      unitPriceCents: number;
      totalCents: number;
    }>;
  }>;
  jobs: Array<{
    id: string;
    jobNumber: string;
    title: string;
    description: string | null;
    siteAddress: string;
    status: string;
    scheduledStart: string | null;
    scheduledEnd: string | null;
    totalHours: number;
    serviceType: { name: string } | null;
    assignments: Array<{ staff: { name: string } }>;
    photos: Array<{
      id: string;
      photoType: string;
      caption: string | null;
      signedUrl: string;
      uploadedAt: string;
    }>;
    notes: Array<{ id: string; content: string; createdAt: string }>;
    messages: Array<{
      id: string;
      senderRole: string;
      senderName: string;
      content: string;
      createdAt: string;
    }>;
  }>;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    invoiceType: string;
    status: string;
    issueDate: string;
    dueDate: string;
    subtotalCents: number;
    discountCents: number;
    taxName: string;
    taxRatePercent: number;
    taxCents: number;
    totalCents: number;
    amountPaidCents: number;
    payments: Array<{
      id: string;
      receiptNumber: string;
      amountCents: number;
      method: string;
      status: string;
      paidAt: string;
      reference: string | null;
    }>;
  }>;
  documents: Array<{
    id: string;
    title: string;
    folder: string;
    category: string;
    renderedHtml: string | null;
    signedUrl: string | null;
    createdAt: string;
  }>;
  upcomingBookings: Array<{
    id: string;
    bookingNumber: string;
    startTime: string;
    durationMinutes: number;
    address: string;
    serviceType: { name: string } | null;
    assignedStaff: { name: string };
  }>;
}

const fmtMoney = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export function ClientPortalClient() {
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const [data, setData] = useState<PortalOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"jobs" | "quotes" | "invoices">("jobs");

  // Message & reschedule state per job
  const [msgInputs, setMsgInputs] = useState<Record<string, string>>({});
  const [rescheduleJobId, setRescheduleJobId] = useState<string | null>(null);
  const [preferredDate, setPreferredDate] = useState("");
  const [rescheduleReason, setRescheduleReason] = useState("");

  // Quote signing state
  const [signingQuoteId, setSigningQuoteId] = useState<string | null>(null);
  const [signerName, setSignerName] = useState("");
  const [sigMode, setSigMode] = useState<"TYPED" | "DRAWN">("TYPED");
  const [declineReason, setDeclineReason] = useState("");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);

  // Document HTML preview
  const [previewDoc, setPreviewDoc] = useState<{ title: string; html: string } | null>(null);
  const [payingInvoiceId, setPayingInvoiceId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<PortalOverview>("/api/portal/overview");
      setData(res);
      if (res.client?.name && !signerName) {
        setSignerName(res.client.name);
      }
    } catch (err) {
      toast({
        type: "error",
        title: "Could not load Client Portal",
        description: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [signerName, toast]);

  useEffect(() => {
    void load();
    const paidInv = searchParams.get("paid");
    if (paidInv) {
      toast({
        type: "success",
        title: `Payment submitted for ${paidInv}`,
        description: "Your payment receipt will appear once Stripe confirms.",
      });
      setTab("invoices");
    }
  }, [load, searchParams, toast]);

  async function sendMessage(jobId: string) {
    const content = (msgInputs[jobId] || "").trim();
    if (!content) return;
    try {
      await apiFetch(`/api/portal/jobs/${jobId}/messages`, {
        method: "POST",
        body: JSON.stringify({ content }),
      });
      setMsgInputs((prev) => ({ ...prev, [jobId]: "" }));
      toast({ type: "success", title: "Message sent to the team" });
      await load();
    } catch (err) {
      toast({
        type: "error",
        title: "Message failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function submitReschedule(e: React.FormEvent, jobId: string) {
    e.preventDefault();
    try {
      await apiFetch(`/api/portal/jobs/${jobId}/reschedule-request`, {
        method: "POST",
        body: JSON.stringify({ preferredDate, reason: rescheduleReason }),
      });
      toast({
        type: "success",
        title: "Reschedule request sent",
        description: "Our team has been notified and will confirm a new time.",
      });
      setRescheduleJobId(null);
      setPreferredDate("");
      setRescheduleReason("");
      await load();
    } catch (err) {
      toast({
        type: "error",
        title: "Could not submit request",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleQuoteDecision(quoteId: string, decision: "ACCEPT" | "DECLINE") {
    try {
      let signatureData = signerName;
      if (decision === "ACCEPT" && sigMode === "DRAWN" && canvasRef.current) {
        signatureData = canvasRef.current.toDataURL("image/png");
      }
      await apiFetch(`/api/portal/quotes/${quoteId}/respond`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          signedByName: signerName,
          signatureType: sigMode,
          signatureData,
          declineReason: declineReason || undefined,
        }),
      });
      toast({
        type: "success",
        title: decision === "ACCEPT" ? "Quote accepted & signed" : "Quote declined",
      });
      setSigningQuoteId(null);
      setDeclineReason("");
      await load();
    } catch (err) {
      toast({
        type: "error",
        title: "Could not update quote",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function startStripePay(invoiceId: string) {
    setPayingInvoiceId(invoiceId);
    try {
      const res = await apiFetch<{ url: string }>("/api/accounts/stripe/checkout", {
        method: "POST",
        body: JSON.stringify({ invoiceId }),
      });
      if (res.url) {
        window.location.href = res.url;
      }
    } catch (err) {
      toast({
        type: "error",
        title: "Online payment unavailable",
        description: err instanceof ApiError ? err.message : "Could not initiate payment",
      });
    } finally {
      setPayingInvoiceId(null);
    }
  }

  if (loading && !data) {
    return <div className="p-8 text-center text-sm text-slate-500">Loading your Client Portal...</div>;
  }

  if (!data) {
    return (
      <EmptyState
        title="Client profile unavailable"
        description="Please sign out and sign back in with your client link."
      />
    );
  }

  const outstandingBalanceCents = data.invoices.reduce(
    (sum, inv) => sum + Math.max(0, inv.totalCents - inv.amountPaidCents),
    0
  );
  const pendingQuotes = data.quotes.filter((q) => ["SENT", "VIEWED"].includes(q.status)).length;
  const allPayments = data.invoices.flatMap((inv) =>
    inv.payments.map((p) => ({ ...p, invoiceNumber: inv.invoiceNumber }))
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-semibold text-orange-800">
            Client Portal
          </span>
          <h1 className="mt-1 text-2xl font-bold text-navy-900">
            Welcome, {data.client?.name || "Client"}
          </h1>
          <p className="text-xs text-slate-500">
            Track your jobs, view before & after photos, sign quotes, pay invoices, and message your team.
          </p>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 border-l-4 border-l-orange-500">
          <div className="text-xs text-slate-500">Active & Past Jobs</div>
          <div className="mt-1 text-2xl font-bold text-navy-900">{data.jobs.length}</div>
        </Card>
        <Card className="p-4 border-l-4 border-l-amber-500">
          <div className="text-xs text-slate-500">Quotes Awaiting Review</div>
          <div className="mt-1 text-2xl font-bold text-navy-900">{pendingQuotes}</div>
        </Card>
        <Card className="p-4 border-l-4 border-l-red-500">
          <div className="text-xs text-slate-500">Balance Due</div>
          <div className="mt-1 text-2xl font-bold text-navy-900">
            {fmtMoney(outstandingBalanceCents)}
          </div>
        </Card>
        <Card className="p-4 border-l-4 border-l-teal-500">
          <div className="text-xs text-slate-500">Upcoming Appointments</div>
          <div className="mt-1 text-2xl font-bold text-navy-900">
            {data.upcomingBookings.length}
          </div>
        </Card>
      </div>

      {/* Upcoming Appointments Banner */}
      {data.upcomingBookings.length > 0 && (
        <Card className="p-4 bg-orange-50/70 border-orange-200">
          <div className="flex items-center gap-2 text-sm font-semibold text-orange-900 mb-2">
            <CalendarClock className="h-4 w-4" /> Upcoming Scheduled Visits
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {data.upcomingBookings.map((b) => (
              <div key={b.id} className="rounded-lg bg-white border border-orange-200 p-3 text-xs">
                <div className="font-semibold text-navy-900">
                  {b.serviceType?.name || "Service Visit"} ({b.bookingNumber})
                </div>
                <div className="text-slate-600 mt-0.5">
                  {new Date(b.startTime).toLocaleString()} · {b.durationMinutes} mins
                </div>
                <div className="text-slate-500 mt-0.5">
                  {b.address} · Assigned: {b.assignedStaff.name}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          { id: "jobs" as const, label: `Jobs & Photos (${data.jobs.length})`, icon: Briefcase },
          {
            id: "quotes" as const,
            label: `Quotes & Agreements (${data.quotes.length + data.documents.length})`,
            icon: FileText,
          },
          { id: "invoices" as const, label: `Invoices & Payments (${data.invoices.length})`, icon: CreditCard },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                active
                  ? "bg-orange-600 text-white shadow-sm"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: JOBS & MESSAGES */}
      {tab === "jobs" && (
        <div className="space-y-5">
          {data.jobs.length === 0 ? (
            <EmptyState
              title="No jobs yet"
              description="Once a booking or quote is scheduled, your job progress, photos, and messages will appear here."
            />
          ) : (
            data.jobs.map((job) => (
              <Card key={job.id} className="p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-orange-700">
                        {job.jobNumber}
                      </span>
                      <Badge variant={job.status === "COMPLETED" || job.status === "PAID" ? "green" : "amber"}>
                        {job.status.replaceAll("_", " ")}
                      </Badge>
                      {job.serviceType && <Badge variant="slate">{job.serviceType.name}</Badge>}
                    </div>
                    <h2 className="mt-1 text-lg font-bold text-navy-900">{job.title}</h2>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Site: {job.siteAddress} ·{" "}
                      {job.scheduledStart
                        ? `Scheduled: ${new Date(job.scheduledStart).toLocaleString()}`
                        : "Schedule TBD"}{" "}
                      · Hours logged: <strong>{job.totalHours.toFixed(2)} hrs</strong>
                    </div>
                    {job.assignments.length > 0 && (
                      <div className="text-xs text-slate-500 mt-0.5">
                        Assigned team: {job.assignments.map((a) => a.staff.name).join(", ")}
                      </div>
                    )}
                  </div>
                  {["SCHEDULED", "ON_HOLD"].includes(job.status) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setRescheduleJobId(rescheduleJobId === job.id ? null : job.id)
                      }
                    >
                      <CalendarClock className="h-3.5 w-3.5" /> Request Reschedule
                    </Button>
                  )}
                </div>

                {job.description && (
                  <p className="text-xs text-slate-700 bg-slate-50 rounded-lg p-3">
                    {job.description}
                  </p>
                )}

                {rescheduleJobId === job.id && (
                  <form
                    onSubmit={(e) => submitReschedule(e, job.id)}
                    className="rounded-lg border border-orange-200 bg-orange-50/70 p-4 space-y-3"
                  >
                    <div className="text-xs font-semibold text-orange-900">
                      Request a new date & time
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <Input
                        placeholder="Preferred date & time (e.g. Friday 2pm)"
                        value={preferredDate}
                        onChange={(e) => setPreferredDate(e.target.value)}
                        required
                      />
                      <Input
                        placeholder="Reason for reschedule *"
                        value={rescheduleReason}
                        onChange={(e) => setRescheduleReason(e.target.value)}
                        required
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button type="submit" size="sm" className="bg-orange-600 hover:bg-orange-700">
                        Send Request
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setRescheduleJobId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                )}

                {/* Photos */}
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Site Photos ({job.photos.length})
                  </h3>
                  {job.photos.length === 0 ? (
                    <p className="text-xs text-slate-400">No client-visible photos uploaded yet.</p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {job.photos.map((p) => (
                        <a
                          key={p.id}
                          href={p.signedUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="group block rounded-lg border border-slate-200 overflow-hidden bg-slate-50"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={p.signedUrl}
                            alt={p.caption || p.photoType}
                            className="h-28 w-full object-cover group-hover:opacity-90"
                          />
                          <div className="p-2 text-[11px]">
                            <Badge variant={p.photoType === "BEFORE" ? "amber" : "green"}>
                              {p.photoType}
                            </Badge>
                            {p.caption && (
                              <div className="mt-1 text-slate-600 truncate">{p.caption}</div>
                            )}
                          </div>
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                {/* Public Updates / Notes */}
                {job.notes.length > 0 && (
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Work Updates
                    </h3>
                    <div className="space-y-1.5">
                      {job.notes.map((n) => (
                        <div key={n.id} className="rounded bg-slate-50 px-3 py-2 text-xs text-slate-700">
                          <div>{n.content}</div>
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {new Date(n.createdAt).toLocaleString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Team Message Thread */}
                <div className="border-t border-slate-100 pt-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-navy-900">
                    <MessageSquare className="h-3.5 w-3.5 text-orange-600" /> Messages with Team
                  </div>
                  <div className="max-h-52 overflow-y-auto space-y-2 bg-slate-50 rounded-lg p-3">
                    {job.messages.length === 0 ? (
                      <div className="text-xs text-slate-400">
                        No messages yet. Ask a question about this job below.
                      </div>
                    ) : (
                      job.messages.map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-lg px-3 py-2 text-xs ${
                            m.senderRole === "CLIENT"
                              ? "bg-orange-100 text-orange-950 ml-8"
                              : "bg-white border border-slate-200 text-slate-800 mr-8"
                          }`}
                        >
                          <div className="font-semibold text-[11px]">
                            {m.senderName}{" "}
                            <span className="font-normal text-slate-400">
                              · {new Date(m.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <div className="mt-0.5">{m.content}</div>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Input
                      placeholder="Write a message to your TradiePro team..."
                      value={msgInputs[job.id] || ""}
                      onChange={(e) =>
                        setMsgInputs((prev) => ({ ...prev, [job.id]: e.target.value }))
                      }
                    />
                    <Button type="button" size="sm" onClick={() => sendMessage(job.id)}>
                      <Send className="h-3.5 w-3.5" /> Send
                    </Button>
                  </div>
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {/* TAB 2: QUOTES & AGREEMENTS */}
      {tab === "quotes" && (
        <div className="space-y-6">
          <div className="space-y-4">
            <h2 className="text-base font-bold text-navy-900">Quotes & Proposals</h2>
            {data.quotes.length === 0 ? (
              <EmptyState title="No quotes yet" description="Quotes sent to you will appear here." />
            ) : (
              data.quotes.map((q) => (
                <Card key={q.id} className="p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-amber-700">
                          {q.quoteNumber}
                        </span>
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
                      </div>
                      <h3 className="mt-1 text-lg font-bold text-navy-900">{q.title}</h3>
                      {q.validUntil && (
                        <p className="text-xs text-slate-500">
                          Valid until {new Date(q.validUntil).toLocaleDateString()}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <a href={`/api/quotes/${q.id}/pdf`} target="_blank" rel="noreferrer">
                        <Button type="button" size="sm" variant="outline">
                          <Download className="h-3.5 w-3.5" /> Download PDF
                        </Button>
                      </a>
                      {q.status !== "ACCEPTED" && q.status !== "DECLINED" && (
                        <Button
                          type="button"
                          size="sm"
                          className="bg-orange-600 hover:bg-orange-700"
                          onClick={() =>
                            setSigningQuoteId(signingQuoteId === q.id ? null : q.id)
                          }
                        >
                          <PenTool className="h-3.5 w-3.5" /> Review & Sign
                        </Button>
                      )}
                    </div>
                  </div>

                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-slate-500">
                        <th className="py-1.5">Description</th>
                        <th className="py-1.5 text-right">Qty</th>
                        <th className="py-1.5 text-right">Unit</th>
                        <th className="py-1.5 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {q.items.map((it) => (
                        <tr key={it.id}>
                          <td className="py-2">{it.description}</td>
                          <td className="py-2 text-right">{it.quantity}</td>
                          <td className="py-2 text-right">{fmtMoney(it.unitPriceCents)}</td>
                          <td className="py-2 text-right font-medium">{fmtMoney(it.totalCents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="text-right text-xs space-y-0.5 border-t border-slate-100 pt-2">
                    <div>Subtotal: {fmtMoney(q.subtotalCents)}</div>
                    {q.discountCents > 0 && <div>Discount: -{fmtMoney(q.discountCents)}</div>}
                    <div>
                      {q.taxName} ({q.taxRatePercent}%): {fmtMoney(q.taxCents)}
                    </div>
                    <div className="text-base font-bold text-navy-900">
                      Total: {fmtMoney(q.totalCents)}
                    </div>
                  </div>

                  {q.status === "ACCEPTED" && q.signedByName && (
                    <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900">
                      Accepted & signed by <strong>{q.signedByName}</strong>{" "}
                      {q.signedAt ? `on ${new Date(q.signedAt).toLocaleString()}` : ""}
                    </div>
                  )}

                  {signingQuoteId === q.id && (
                    <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-4 space-y-3">
                      <div className="text-xs font-bold text-navy-900">
                        E-Signature & Acceptance
                      </div>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant={sigMode === "TYPED" ? "primary" : "outline"}
                          onClick={() => setSigMode("TYPED")}
                        >
                          Type Signature
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={sigMode === "DRAWN" ? "primary" : "outline"}
                          onClick={() => setSigMode("DRAWN")}
                        >
                          Draw Signature
                        </Button>
                      </div>
                      <Input
                        placeholder="Your Full Legal Name *"
                        value={signerName}
                        onChange={(e) => setSignerName(e.target.value)}
                      />
                      {sigMode === "DRAWN" && (
                        <div className="space-y-1">
                          <canvas
                            ref={canvasRef}
                            width={480}
                            height={130}
                            className="border border-slate-300 rounded bg-white touch-none w-full max-w-md"
                            onPointerDown={(e) => {
                              drawing.current = true;
                              const ctx = canvasRef.current?.getContext("2d");
                              if (!ctx || !canvasRef.current) return;
                              const rect = canvasRef.current.getBoundingClientRect();
                              ctx.beginPath();
                              ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
                            }}
                            onPointerMove={(e) => {
                              if (!drawing.current || !canvasRef.current) return;
                              const ctx = canvasRef.current.getContext("2d");
                              if (!ctx) return;
                              const rect = canvasRef.current.getBoundingClientRect();
                              ctx.lineWidth = 2;
                              ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
                              ctx.stroke();
                            }}
                            onPointerUp={() => {
                              drawing.current = false;
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const ctx = canvasRef.current?.getContext("2d");
                              if (ctx && canvasRef.current) {
                                ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
                              }
                            }}
                            className="text-xs text-slate-500 underline"
                          >
                            Clear signature
                          </button>
                        </div>
                      )}
                      <Textarea
                        placeholder="Optional decline reason (only needed if declining)"
                        rows={2}
                        value={declineReason}
                        onChange={(e) => setDeclineReason(e.target.value)}
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleQuoteDecision(q.id, "ACCEPT")}
                        >
                          Accept & Sign Quote
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={() => handleQuoteDecision(q.id, "DECLINE")}
                        >
                          Decline Quote
                        </Button>
                      </div>
                    </div>
                  )}
                </Card>
              ))
            )}
          </div>

          <div className="space-y-3">
            <h2 className="text-base font-bold text-navy-900">Agreements & Shared Documents</h2>
            {data.documents.length === 0 ? (
              <EmptyState
                title="No shared documents"
                description="Service agreements and client documents will appear here."
              />
            ) : (
              <Card className="divide-y divide-slate-100">
                {data.documents.map((d) => (
                  <div key={d.id} className="flex items-center justify-between p-4 text-sm">
                    <div>
                      <div className="font-semibold text-navy-900">{d.title}</div>
                      <div className="text-xs text-slate-500">
                        {d.folder} · {d.category} · {new Date(d.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      {d.signedUrl && (
                        <a href={d.signedUrl} target="_blank" rel="noreferrer">
                          <Button type="button" size="sm" variant="outline">
                            <Download className="h-3.5 w-3.5" /> Download
                          </Button>
                        </a>
                      )}
                      {d.renderedHtml && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setPreviewDoc({ title: d.title, html: d.renderedHtml! })}
                        >
                          View Agreement
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </Card>
            )}
          </div>

          {previewDoc && (
            <Card className="p-5 space-y-3 border-orange-300">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <h3 className="font-bold text-navy-900">{previewDoc.title}</h3>
                <Button type="button" size="sm" variant="outline" onClick={() => setPreviewDoc(null)}>
                  Close
                </Button>
              </div>
              <div
                className="prose prose-sm max-w-none text-slate-700"
                dangerouslySetInnerHTML={{ __html: previewDoc.html }}
              />
            </Card>
          )}
        </div>
      )}

      {/* TAB 3: INVOICES & PAYMENTS */}
      {tab === "invoices" && (
        <div className="space-y-6">
          <div className="space-y-3">
            <h2 className="text-base font-bold text-navy-900">Invoices</h2>
            {data.invoices.length === 0 ? (
              <EmptyState
                title="No invoices yet"
                description="Issued invoices for your account will appear here."
              />
            ) : (
              data.invoices.map((inv) => {
                const balance = Math.max(0, inv.totalCents - inv.amountPaidCents);
                return (
                  <Card key={inv.id} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-bold text-navy-900">
                            {inv.invoiceNumber}
                          </span>
                          <Badge
                            variant={
                              inv.status === "PAID"
                                ? "green"
                                : inv.status === "OVERDUE"
                                ? "red"
                                : "amber"
                            }
                          >
                            {inv.status}
                          </Badge>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          Issued {new Date(inv.issueDate).toLocaleDateString()} · Due{" "}
                          {new Date(inv.dueDate).toLocaleDateString()}
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="text-xs text-slate-500">
                          Total {fmtMoney(inv.totalCents)} · Paid {fmtMoney(inv.amountPaidCents)}
                        </div>
                        <div className="text-lg font-bold text-navy-900">
                          Balance Due: {fmtMoney(balance)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <a href={`/api/accounts/invoices/${inv.id}/pdf`} target="_blank" rel="noreferrer">
                        <Button type="button" size="sm" variant="outline">
                          <Download className="h-3.5 w-3.5" /> Invoice PDF
                        </Button>
                      </a>
                      {balance > 0 && inv.invoiceType !== "CREDIT_NOTE" && (
                        data.stripeConnected ? (
                          <Button
                            type="button"
                            size="sm"
                            className="bg-orange-600 hover:bg-orange-700"
                            disabled={payingInvoiceId === inv.id}
                            onClick={() => startStripePay(inv.id)}
                          >
                            <CreditCard className="h-3.5 w-3.5" />
                            {payingInvoiceId === inv.id ? "Redirecting to Stripe..." : `Pay ${fmtMoney(balance)} Online`}
                          </Button>
                        ) : (
                          <span className="text-xs text-slate-500 italic">
                            Online card payment not connected (configure Stripe in Admin &gt; Integrations)
                          </span>
                        )
                      )}
                    </div>
                  </Card>
                );
              })
            )}
          </div>

          <div className="space-y-3">
            <h2 className="text-base font-bold text-navy-900">Payment History & Receipts</h2>
            {allPayments.length === 0 ? (
              <EmptyState
                title="No payments recorded"
                description="Completed card and bank payments with downloadable receipts will appear here."
              />
            ) : (
              <Card className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs text-slate-500 bg-slate-50">
                      <th className="py-2.5 px-4">Receipt #</th>
                      <th className="py-2.5 px-4">Invoice</th>
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4">Method</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                      <th className="py-2.5 px-4 text-right">Receipt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {allPayments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 px-4 font-mono text-xs font-semibold">
                          {p.receiptNumber}
                        </td>
                        <td className="py-2.5 px-4 text-xs">{p.invoiceNumber}</td>
                        <td className="py-2.5 px-4 text-xs">
                          {new Date(p.paidAt).toLocaleDateString()}
                        </td>
                        <td className="py-2.5 px-4 text-xs">{p.method.replaceAll("_", " ")}</td>
                        <td className="py-2.5 px-4 text-right font-semibold text-emerald-700">
                          {fmtMoney(p.amountCents)}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <a
                            href={`/api/portal/payments/${p.id}/receipt`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-orange-700 hover:underline"
                          >
                            <Receipt className="h-3.5 w-3.5" /> PDF
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
