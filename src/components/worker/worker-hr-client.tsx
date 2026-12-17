"use client";

import React, { useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Badge, Button, Card, Input, Select, Textarea } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { FileText, Upload } from "lucide-react";

export function WorkerHrClient() {
  const { toast } = useToast();
  const [timesheets, setTimesheets] = useState<
    Array<{
      id: string;
      startTime: string;
      endTime: string;
      totalMinutes: number;
      isManual: boolean;
      manualReason: string | null;
      status: string;
      job: { jobNumber: string } | null;
    }>
  >([]);
  const [leaves, setLeaves] = useState<
    Array<{ id: string; leaveType: string; startDate: string; endDate: string; status: string }>
  >([]);
  const [payslips, setPayslips] = useState<
    Array<{
      id: string;
      totalCents: number;
      status: string;
      payslipPdfUrl: string;
      contractorInvoiceFileName: string | null;
      payRun: { payRunNumber: string; periodStart: string; periodEnd: string };
    }>
  >([]);
  const [docs, setDocs] = useState<
    Array<{ id: string; title: string; docType: string; expiresAt: string | null; signedUrl: string }>
  >([]);

  const [tsForm, setTsForm] = useState({
    startTime: "",
    endTime: "",
    breakMinutes: 0,
    manualReason: "",
  });
  const [leaveForm, setLeaveForm] = useState({
    leaveType: "Annual",
    startDate: "",
    endDate: "",
    reason: "",
  });
  const [docForm, setDocForm] = useState({
    title: "",
    docType: "LICENCE",
    expiresAt: "",
  });
  const [docFile, setDocFile] = useState<File | null>(null);

  async function loadAll() {
    const [t, l, p, d] = await Promise.all([
      apiFetch<{ items: typeof timesheets }>("/api/worker/timesheets"),
      apiFetch<{ items: typeof leaves }>("/api/worker/leave"),
      apiFetch<{ items: typeof payslips }>("/api/worker/payslips"),
      apiFetch<{ items: typeof docs }>("/api/worker/documents"),
    ]);
    setTimesheets(t.items);
    setLeaves(l.items);
    setPayslips(p.items);
    setDocs(d.items);
  }

  useEffect(() => {
    loadAll().catch(() => undefined);
  }, []);

  async function handleManualTimesheet(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/worker/timesheets", {
        method: "POST",
        body: JSON.stringify({
          startTime: new Date(tsForm.startTime).toISOString(),
          endTime: new Date(tsForm.endTime).toISOString(),
          breakMinutes: Number(tsForm.breakMinutes),
          manualReason: tsForm.manualReason,
        }),
      });
      toast({ type: "success", title: "Manual timesheet submitted" });
      setTsForm({ startTime: "", endTime: "", breakMinutes: 0, manualReason: "" });
      loadAll();
    } catch (err) {
      toast({
        type: "error",
        title: "Submission failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleLeaveRequest(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/worker/leave", {
        method: "POST",
        body: JSON.stringify(leaveForm),
      });
      toast({ type: "success", title: "Leave request submitted" });
      setLeaveForm({ leaveType: "Annual", startDate: "", endDate: "", reason: "" });
      loadAll();
    } catch (err) {
      toast({
        type: "error",
        title: "Leave request failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleDocUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!docFile) return;
    const fd = new FormData();
    fd.append("title", docForm.title);
    fd.append("docType", docForm.docType);
    if (docForm.expiresAt) fd.append("expiresAt", docForm.expiresAt);
    fd.append("file", docFile);
    await apiFetch("/api/worker/documents", { method: "POST", body: fd });
    toast({ type: "success", title: "Document uploaded" });
    setDocForm({ title: "", docType: "LICENCE", expiresAt: "" });
    setDocFile(null);
    loadAll();
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <h1 className="text-2xl font-bold text-navy-900">
        My Timesheets, Leave, Payslips & Licences
      </h1>

      {/* Payslips */}
      <Card className="p-5 space-y-3">
        <h2 className="text-base font-semibold text-navy-900">My Payments & Payslips</h2>
        {payslips.length === 0 ? (
          <p className="text-xs text-slate-500">No payslips issued yet.</p>
        ) : (
          <div className="space-y-2">
            {payslips.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 border rounded-lg p-3 text-xs"
              >
                <div>
                  <div className="font-semibold">
                    {p.payRun.payRunNumber} · ${(p.totalCents / 100).toFixed(2)}
                  </div>
                  <div className="text-slate-500">
                    {p.payRun.periodStart.slice(0, 10)} → {p.payRun.periodEnd.slice(0, 10)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={p.status === "PAID" ? "green" : "amber"}>{p.status}</Badge>
                  <a
                    href={p.payslipPdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded border px-2 py-1 text-navy-700"
                  >
                    <FileText className="h-3.5 w-3.5" /> Payslip PDF
                  </a>
                  <label className="cursor-pointer inline-flex items-center gap-1 rounded border px-2 py-1 text-slate-700">
                    <Upload className="h-3.5 w-3.5" />
                    {p.contractorInvoiceFileName ? "Replace Invoice" : "Attach Invoice"}
                    <input
                      type="file"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const fd = new FormData();
                        fd.append("file", file);
                        await apiFetch(`/api/worker/payslips/${p.id}/invoice`, {
                          method: "POST",
                          body: fd,
                        });
                        toast({ type: "success", title: "Contractor invoice attached" });
                        loadAll();
                      }}
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Timesheets */}
      <Card className="p-5 space-y-4">
        <h2 className="text-base font-semibold text-navy-900">My Timesheets</h2>
        <form onSubmit={handleManualTimesheet} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <Input
            type="datetime-local"
            required
            value={tsForm.startTime}
            onChange={(e) => setTsForm({ ...tsForm, startTime: e.target.value })}
          />
          <Input
            type="datetime-local"
            required
            value={tsForm.endTime}
            onChange={(e) => setTsForm({ ...tsForm, endTime: e.target.value })}
          />
          <Input
            required
            placeholder="Reason for manual entry *"
            value={tsForm.manualReason}
            onChange={(e) => setTsForm({ ...tsForm, manualReason: e.target.value })}
          />
          <Button type="submit">Add Manual Entry</Button>
        </form>
        <div className="space-y-1.5 text-xs">
          {timesheets.map((t) => (
            <div key={t.id} className="flex justify-between border-b border-slate-100 py-1.5">
              <span>
                {new Date(t.startTime).toLocaleString()} ({(t.totalMinutes / 60).toFixed(2)}h){" "}
                {t.job ? `· ${t.job.jobNumber}` : `· ${t.manualReason}`}
              </span>
              <Badge variant={t.status === "APPROVED" ? "green" : "amber"}>{t.status}</Badge>
            </div>
          ))}
        </div>
      </Card>

      {/* Leave */}
      <Card className="p-5 space-y-4">
        <h2 className="text-base font-semibold text-navy-900">Request Leave</h2>
        <form onSubmit={handleLeaveRequest} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <Select
            value={leaveForm.leaveType}
            onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value })}
          >
            <option value="Annual">Annual Leave</option>
            <option value="Sick">Sick / Personal</option>
            <option value="Unpaid">Unpaid Leave</option>
          </Select>
          <Input
            type="date"
            required
            value={leaveForm.startDate}
            onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })}
          />
          <Input
            type="date"
            required
            value={leaveForm.endDate}
            onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })}
          />
          <Button type="submit">Submit Request</Button>
        </form>
        <Textarea
          rows={1}
          placeholder="Optional note"
          value={leaveForm.reason}
          onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
        />
        <div className="space-y-1 text-xs">
          {leaves.map((l) => (
            <div key={l.id} className="flex justify-between border-b border-slate-100 py-1">
              <span>
                {l.leaveType}: {l.startDate.slice(0, 10)} → {l.endDate.slice(0, 10)}
              </span>
              <Badge
                variant={
                  l.status === "APPROVED" ? "green" : l.status === "REJECTED" ? "red" : "amber"
                }
              >
                {l.status}
              </Badge>
            </div>
          ))}
        </div>
      </Card>

      {/* My Licences & Documents */}
      <Card className="p-5 space-y-4">
        <h2 className="text-base font-semibold text-navy-900">My Licences & Documents</h2>
        <form onSubmit={handleDocUpload} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <Input
            required
            placeholder="Document title (e.g. Trade Licence)"
            value={docForm.title}
            onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
          />
          <Select
            value={docForm.docType}
            onChange={(e) => setDocForm({ ...docForm, docType: e.target.value })}
          >
            <option value="LICENCE">Licence</option>
            <option value="INSURANCE">Insurance</option>
            <option value="ID">ID</option>
            <option value="OTHER">Other</option>
          </Select>
          <Input
            type="date"
            value={docForm.expiresAt}
            onChange={(e) => setDocForm({ ...docForm, expiresAt: e.target.value })}
          />
          <input
            type="file"
            required
            onChange={(e) => setDocFile(e.target.files?.[0] || null)}
            className="text-xs self-center"
          />
          <Button type="submit">Upload Document</Button>
        </form>
        <div className="space-y-1 text-xs">
          {docs.map((d) => (
            <div key={d.id} className="flex justify-between border-b border-slate-100 py-1.5">
              <span>
                {d.title} ({d.docType}) {d.expiresAt ? `· Exp: ${d.expiresAt.slice(0, 10)}` : ""}
              </span>
              <a href={d.signedUrl} target="_blank" rel="noreferrer" className="text-navy-700 underline">
                Download
              </a>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
