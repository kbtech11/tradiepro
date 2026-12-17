"use client";

import React, { useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/client-api";
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  Select,
} from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { Download, FileText, Plus, UserPlus } from "lucide-react";

interface StaffMember {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  isActive: boolean;
  staffProfile: {
    staffType: string;
    roleTitle: string;
    payBasis: string;
    rateCents: number;
    abnOrTaxId: string | null;
    documents: Array<{
      id: string;
      title: string;
      docType: string;
      expiresAt: string | null;
    }>;
  } | null;
}

interface LeaveRow {
  id: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  reason: string | null;
  status: string;
  staff: { name: string; email: string };
}

interface TimesheetRow {
  id: string;
  startTime: string;
  endTime: string;
  totalMinutes: number;
  isManual: boolean;
  manualReason: string | null;
  status: string;
  staff: { name: string };
  job: { jobNumber: string; title: string } | null;
}

interface PayRunRow {
  id: string;
  payRunNumber: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  totalCents: number;
  items: Array<{
    id: string;
    baseCents: number;
    bonusCents: number;
    deductionCents: number;
    reimbursementCents: number;
    totalCents: number;
    hoursWorked: number;
    jobsCompleted: number;
    status: string;
    paymentMethod: string | null;
    paymentReference: string | null;
    staff: { id: string; name: string; email: string; staffProfile: { staffType: string } | null };
  }>;
}

export function HrAdminClient() {
  const { toast } = useToast();
  const [tab, setTab] = useState<
    "staff" | "allocation" | "leave" | "timesheets" | "payruns" | "documents"
  >("staff");

  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [timesheets, setTimesheets] = useState<TimesheetRow[]>([]);
  const [payRuns, setPayRuns] = useState<PayRunRow[]>([]);
  const [docs, setDocs] = useState<
    Array<{
      id: string;
      title: string;
      docType: string;
      expiresAt: string | null;
      signedUrl: string;
      staffProfile: { user: { name: string } };
    }>
  >([]);
  const [allocData, setAllocData] = useState<{
    jobs: Array<{ id: string; jobNumber: string; title: string; scheduledStart: string | null; assignments: Array<{ staffId: string }> }>;
    leaves: Array<{ staffId: string; leaveType: string; startDate: string; endDate: string }>;
  }>({ jobs: [], leaves: [] });

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteUrlResult, setInviteUrlResult] = useState<string | null>(null);
  const [inviteForm, setInviteForm] = useState({
    name: "",
    email: "",
    phone: "",
    staffType: "EMPLOYEE",
    roleTitle: "Technician",
    payBasis: "HOURLY",
    rateDollars: "55",
  });

  const [payRunForm, setPayRunForm] = useState({
    periodStart: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    periodEnd: new Date().toISOString().slice(0, 10),
  });

  async function loadAll() {
    const [s, l, t, p, d, a] = await Promise.all([
      apiFetch<{ items: StaffMember[] }>("/api/hr/staff"),
      apiFetch<{ items: LeaveRow[] }>("/api/hr/leave"),
      apiFetch<{ items: TimesheetRow[] }>("/api/hr/timesheets"),
      apiFetch<{ items: PayRunRow[] }>("/api/hr/pay-runs"),
      apiFetch<{ items: typeof docs }>("/api/hr/documents"),
      apiFetch<typeof allocData>("/api/hr/allocation"),
    ]);
    setStaff(s.items);
    setLeaves(l.items);
    setTimesheets(t.items);
    setPayRuns(p.items);
    setDocs(d.items);
    setAllocData(a);
  }

  useEffect(() => {
    loadAll().catch(() => undefined);
  }, []);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{ inviteUrl: string; emailSent: boolean }>(
        "/api/hr/staff",
        {
          method: "POST",
          body: JSON.stringify({
            name: inviteForm.name,
            email: inviteForm.email,
            phone: inviteForm.phone || null,
            staffType: inviteForm.staffType,
            roleTitle: inviteForm.roleTitle,
            payBasis: inviteForm.payBasis,
            rateCents: Math.round((Number(inviteForm.rateDollars) || 0) * 100),
          }),
        }
      );
      setInviteUrlResult(res.inviteUrl);
      toast({
        type: "success",
        title: res.emailSent ? "Staff invited & email sent" : "Staff created (copy invite link)",
      });
      loadAll();
    } catch (err) {
      toast({
        type: "error",
        title: "Invite failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleCreatePayRun(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch("/api/hr/pay-runs", {
      method: "POST",
      body: JSON.stringify(payRunForm),
    });
    toast({ type: "success", title: "Pay run generated" });
    loadAll();
  }

  return (
    <div className="space-y-5 accent-hr">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-emerald-600 inline-block" />
            HR, Allocation & Payroll
          </h1>
          <p className="text-sm text-slate-500">
            Admin-only directory, licences, leave approvals, timesheets, and contractor/staff pay runs.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => {
            setInviteUrlResult(null);
            setInviteOpen(true);
          }}
        >
          <UserPlus className="h-4 w-4" /> Invite Staff
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["staff", "Staff Directory"],
            ["allocation", "Allocation & Conflicts"],
            ["leave", "Leave Requests"],
            ["timesheets", "Timesheets"],
            ["payruns", "Pay Runs & Payslips"],
            ["documents", "Documents & Expiries"],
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

      {tab === "staff" && (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Type / Role</th>
                <th className="px-4 py-3">Pay Basis & Rate</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staff.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-navy-900">{m.name}</div>
                    <div className="text-xs text-slate-500">{m.email}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <Badge variant="green">{m.staffProfile?.staffType || "EMPLOYEE"}</Badge>{" "}
                    <span className="ml-1">{m.staffProfile?.roleTitle || m.role}</span>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {m.staffProfile?.payBasis || "HOURLY"} · $
                    {((m.staffProfile?.rateCents || 0) / 100).toFixed(2)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={m.isActive ? "green" : "red"}>
                      {m.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await apiFetch(`/api/hr/staff/${m.id}`, {
                          method: "PATCH",
                          body: JSON.stringify({ isActive: !m.isActive }),
                        });
                        toast({ type: "success", title: "Account status updated" });
                        loadAll();
                      }}
                    >
                      {m.isActive ? "Deactivate" : "Reactivate"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        const res = await apiFetch<{ resetUrl: string }>(
                          `/api/hr/staff/${m.id}`,
                          {
                            method: "PATCH",
                            body: JSON.stringify({ sendResetLink: true }),
                          }
                        );
                        toast({
                          type: "info",
                          title: "Reset link created",
                          description: res.resetUrl,
                        });
                      }}
                    >
                      Reset Access
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === "allocation" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {staff
            .filter((s) => s.isActive)
            .map((member) => {
              const memberJobs = allocData.jobs.filter((j) =>
                j.assignments.some((a) => a.staffId === member.id)
              );
              const memberLeaves = allocData.leaves.filter(
                (l) => l.staffId === member.id
              );
              return (
                <Card key={member.id} className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-navy-900">{member.name}</div>
                      <div className="text-xs text-slate-500">
                        {member.staffProfile?.roleTitle || "Staff"}
                      </div>
                    </div>
                    <Badge variant={memberLeaves.length > 0 ? "amber" : "green"}>
                      {memberLeaves.length > 0 ? "Leave Scheduled" : "Available"}
                    </Badge>
                  </div>
                  {memberLeaves.map((lv, idx) => (
                    <div key={idx} className="rounded bg-amber-50 p-2 text-xs text-amber-900">
                      Approved {lv.leaveType}: {lv.startDate.slice(0, 10)} →{" "}
                      {lv.endDate.slice(0, 10)}
                    </div>
                  ))}
                  <div className="space-y-1.5">
                    {memberJobs.length === 0 ? (
                      <div className="text-xs text-slate-400">No upcoming jobs assigned.</div>
                    ) : (
                      memberJobs.map((j) => (
                        <div key={j.id} className="rounded border border-slate-200 p-2 text-xs">
                          <div className="font-semibold text-purple-700">{j.jobNumber}</div>
                          <div>{j.title}</div>
                          <div className="text-slate-400">
                            {j.scheduledStart
                              ? new Date(j.scheduledStart).toLocaleString()
                              : "Unscheduled"}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </Card>
              );
            })}
        </div>
      )}

      {tab === "leave" && (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                <th className="px-4 py-3">Staff</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Dates</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {leaves.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-500">
                    No leave requests submitted.
                  </td>
                </tr>
              ) : (
                leaves.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-3 font-medium">{l.staff.name}</td>
                    <td className="px-4 py-3 text-xs">{l.leaveType}</td>
                    <td className="px-4 py-3 text-xs">
                      {l.startDate.slice(0, 10)} → {l.endDate.slice(0, 10)}
                    </td>
                    <td className="px-4 py-3 text-xs">{l.reason || "—"}</td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          l.status === "APPROVED"
                            ? "green"
                            : l.status === "REJECTED"
                            ? "red"
                            : "amber"
                        }
                      >
                        {l.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 flex gap-2">
                      {l.status === "PENDING" && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            onClick={async () => {
                              await apiFetch(`/api/hr/leave/${l.id}`, {
                                method: "PATCH",
                                body: JSON.stringify({ status: "APPROVED" }),
                              });
                              loadAll();
                            }}
                          >
                            Approve
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="danger"
                            onClick={async () => {
                              await apiFetch(`/api/hr/leave/${l.id}`, {
                                method: "PATCH",
                                body: JSON.stringify({ status: "REJECTED" }),
                              });
                              loadAll();
                            }}
                          >
                            Reject
                          </Button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </Card>
      )}

      {tab === "timesheets" && (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                <th className="px-4 py-3">Staff</th>
                <th className="px-4 py-3">Job</th>
                <th className="px-4 py-3">Start → Finish</th>
                <th className="px-4 py-3">Duration</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {timesheets.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-xs text-slate-500">
                    No timesheets recorded yet.
                  </td>
                </tr>
              ) : (
                timesheets.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-3 font-medium">{t.staff.name}</td>
                    <td className="px-4 py-3 text-xs">{t.job?.jobNumber || "Manual"}</td>
                    <td className="px-4 py-3 text-xs">
                      {new Date(t.startTime).toLocaleString()} →{" "}
                      {new Date(t.endTime).toLocaleTimeString()}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {(t.totalMinutes / 60).toFixed(2)} hrs
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {t.isManual ? `Manual (${t.manualReason || ""})` : "Job Clock"}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          t.status === "APPROVED"
                            ? "green"
                            : t.status === "REJECTED"
                            ? "red"
                            : "amber"
                        }
                      >
                        {t.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 flex gap-2">
                      {t.status !== "APPROVED" && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={async () => {
                            await apiFetch(`/api/hr/timesheets/${t.id}`, {
                              method: "PATCH",
                              body: JSON.stringify({ status: "APPROVED" }),
                            });
                            loadAll();
                          }}
                        >
                          Approve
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

      {tab === "payruns" && (
        <div className="space-y-4">
          <Card className="p-4">
            <form onSubmit={handleCreatePayRun} className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Period Start</label>
                <Input
                  type="date"
                  value={payRunForm.periodStart}
                  onChange={(e) =>
                    setPayRunForm({ ...payRunForm, periodStart: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Period End</label>
                <Input
                  type="date"
                  value={payRunForm.periodEnd}
                  onChange={(e) =>
                    setPayRunForm({ ...payRunForm, periodEnd: e.target.value })
                  }
                />
              </div>
              <Button type="submit">
                <Plus className="h-4 w-4" /> Generate Pay Run
              </Button>
            </form>
          </Card>

          {payRuns.map((pr) => (
            <Card key={pr.id} className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold text-navy-900">
                    {pr.payRunNumber}
                  </span>{" "}
                  <Badge variant={pr.status === "PAID" ? "green" : "amber"}>
                    {pr.status}
                  </Badge>
                  <div className="text-xs text-slate-500">
                    {pr.periodStart.slice(0, 10)} to {pr.periodEnd.slice(0, 10)} · Total: $
                    {(pr.totalCents / 100).toFixed(2)}
                  </div>
                </div>
                <div className="flex gap-2">
                  <a href={`/api/hr/pay-runs/${pr.id}/csv`}>
                    <Button type="button" size="sm" variant="outline">
                      <Download className="h-3.5 w-3.5" /> CSV
                    </Button>
                  </a>
                  {pr.status === "PENDING" && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={async () => {
                        await apiFetch(`/api/hr/pay-runs/${pr.id}`, {
                          method: "PATCH",
                          body: JSON.stringify({ status: "APPROVED" }),
                        });
                        loadAll();
                      }}
                    >
                      Approve Run
                    </Button>
                  )}
                  {pr.status !== "PAID" && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={async () => {
                        await apiFetch(`/api/hr/pay-runs/${pr.id}`, {
                          method: "PATCH",
                          body: JSON.stringify({ status: "PAID" }),
                        });
                        loadAll();
                      }}
                    >
                      Mark Paid
                    </Button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-slate-500">
                      <th className="py-2 pr-3">Payee</th>
                      <th className="py-2 pr-3">Hours / Jobs</th>
                      <th className="py-2 pr-3">Base</th>
                      <th className="py-2 pr-3">Bonus / Reimb / Ded</th>
                      <th className="py-2 pr-3">Total</th>
                      <th className="py-2">Payslip</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pr.items.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2 pr-3 font-medium">
                          {item.staff.name} ({item.staff.staffProfile?.staffType || "EMPLOYEE"})
                        </td>
                        <td className="py-2 pr-3">
                          {item.hoursWorked.toFixed(1)}h · {item.jobsCompleted} jobs
                        </td>
                        <td className="py-2 pr-3">${(item.baseCents / 100).toFixed(2)}</td>
                        <td className="py-2 pr-3">
                          +${(item.bonusCents / 100).toFixed(2)} / +$
                          {(item.reimbursementCents / 100).toFixed(2)} / -$
                          {(item.deductionCents / 100).toFixed(2)}
                        </td>
                        <td className="py-2 pr-3 font-bold">
                          ${(item.totalCents / 100).toFixed(2)}
                        </td>
                        <td className="py-2">
                          <a
                            href={`/api/hr/pay-runs/${pr.id}/payslip/${item.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-navy-700 underline"
                          >
                            <FileText className="h-3.5 w-3.5" /> PDF
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === "documents" && (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                <th className="px-4 py-3">Staff</th>
                <th className="px-4 py-3">Document</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Expires</th>
                <th className="px-4 py-3">File</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {docs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                    No staff documents uploaded yet.
                  </td>
                </tr>
              ) : (
                docs.map((d) => {
                  const expiringSoon =
                    d.expiresAt &&
                    new Date(d.expiresAt).getTime() - Date.now() < 30 * 24 * 60 * 60 * 1000;
                  return (
                    <tr key={d.id}>
                      <td className="px-4 py-3 font-medium">{d.staffProfile.user.name}</td>
                      <td className="px-4 py-3">{d.title}</td>
                      <td className="px-4 py-3 text-xs">{d.docType}</td>
                      <td className="px-4 py-3 text-xs">
                        {d.expiresAt ? (
                          <Badge variant={expiringSoon ? "red" : "slate"}>
                            {d.expiresAt.slice(0, 10)}
                          </Badge>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <a
                          href={d.signedUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-navy-700 underline"
                        >
                          View
                        </a>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </Card>
      )}

      <Modal open={inviteOpen} onClose={() => setInviteOpen(false)} title="Invite Staff Member">
        <form onSubmit={handleInvite} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Full Name *</label>
              <Input
                required
                value={inviteForm.name}
                onChange={(e) => setInviteForm({ ...inviteForm, name: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email *</label>
              <Input
                type="email"
                required
                value={inviteForm.email}
                onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Employment Type</label>
              <Select
                value={inviteForm.staffType}
                onChange={(e) =>
                  setInviteForm({ ...inviteForm, staffType: e.target.value })
                }
              >
                <option value="EMPLOYEE">Employee</option>
                <option value="CONTRACTOR">Contractor</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Role Title</label>
              <Input
                value={inviteForm.roleTitle}
                onChange={(e) =>
                  setInviteForm({ ...inviteForm, roleTitle: e.target.value })
                }
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Pay Basis</label>
              <Select
                value={inviteForm.payBasis}
                onChange={(e) =>
                  setInviteForm({ ...inviteForm, payBasis: e.target.value })
                }
              >
                <option value="HOURLY">Hourly</option>
                <option value="DAILY">Daily</option>
                <option value="FIXED_JOB">Fixed per job</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Rate ($)</label>
              <Input
                type="number"
                step="0.01"
                value={inviteForm.rateDollars}
                onChange={(e) =>
                  setInviteForm({ ...inviteForm, rateDollars: e.target.value })
                }
              />
            </div>
          </div>
          {inviteUrlResult && (
            <div className="rounded bg-emerald-50 border border-emerald-200 p-3 text-xs space-y-1">
              <div className="font-semibold text-emerald-900">
                Set-password link generated:
              </div>
              <code className="block break-all bg-white p-1.5 rounded border select-all">
                {inviteUrlResult}
              </code>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
              Close
            </Button>
            <Button type="submit">Send Invite</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
