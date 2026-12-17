"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, ApiError } from "@/lib/client-api";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  Textarea,
} from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { Briefcase, Plus } from "lucide-react";

interface JobRow {
  id: string;
  jobNumber: string;
  title: string;
  siteAddress: string;
  status: string;
  priority: string;
  scheduledStart: string | null;
  client: { id: string; name: string; phone: string | null };
  serviceType: { id: string; name: string } | null;
  assignments: Array<{ staff: { id: string; name: string } }>;
  _count: { photos: number; notes: number; invoices: number };
}

export function JobsClient({
  userRole,
  currentUserId,
}: {
  userRole: "ADMIN" | "STAFF" | "CLIENT";
  currentUserId: string;
}) {
  const { toast } = useToast();
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [clients, setClients] = useState<Array<{ id: string; name: string; address: string | null }>>([]);
  const [serviceTypes, setServiceTypes] = useState<Array<{ id: string; name: string }>>([]);
  const [staffOptions, setStaffOptions] = useState<Array<{ id: string; name: string }>>([]);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [staffFilter, setStaffFilter] = useState("");
  const [loading, setLoading] = useState(true);

  const [newOpen, setNewOpen] = useState(false);
  const [form, setForm] = useState({
    clientId: "",
    serviceTypeId: "",
    title: "",
    description: "",
    siteAddress: "",
    scheduledLocal: "",
    estimatedDurationMinutes: 60,
    priority: "MEDIUM",
    assignedStaffIds: [currentUserId],
  });

  async function loadAll() {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        ...(search ? { search } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(userRole === "ADMIN" && staffFilter ? { staffId: staffFilter } : {}),
      });
      const res = await apiFetch<{ items: JobRow[] }>(`/api/jobs?${qs.toString()}`);
      setJobs(res.items);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    Promise.all([
      apiFetch<{ items: typeof clients }>("/api/crm/clients?pageSize=100"),
      apiFetch<{ items: typeof serviceTypes }>("/api/admin/service-types"),
      apiFetch<{ items: typeof staffOptions }>("/api/staff/options"),
    ])
      .then(([c, st, s]) => {
        setClients(c.items);
        setServiceTypes(st.items);
        setStaffOptions(s.items);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadAll().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, staffFilter]);

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/jobs", {
        method: "POST",
        body: JSON.stringify({
          clientId: form.clientId,
          serviceTypeId: form.serviceTypeId || null,
          title: form.title,
          description: form.description || null,
          siteAddress: form.siteAddress,
          scheduledStart: form.scheduledLocal
            ? new Date(form.scheduledLocal).toISOString()
            : null,
          estimatedDurationMinutes: Number(form.estimatedDurationMinutes),
          priority: form.priority,
          assignedStaffIds:
            userRole === "ADMIN" ? form.assignedStaffIds : [currentUserId],
        }),
      });
      toast({ type: "success", title: "Job created" });
      setNewOpen(false);
      loadAll();
    } catch (err) {
      toast({
        type: "error",
        title: "Failed to create job",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-purple-600 inline-block" />
            Job Management
          </h1>
          <p className="text-sm text-slate-500">
            Schedule jobs, assign staff, enforce Before/After photos, and invoice in one click.
          </p>
        </div>

        <Button type="button" onClick={() => setNewOpen(true)}>
          <Plus className="h-4 w-4" /> Create Job
        </Button>
      </div>

      <Card className="p-3.5 flex flex-wrap gap-3 items-center">
        <Input
          placeholder="Search job #, title, address, client..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="max-w-[170px]"
        >
          <option value="">All Statuses</option>
          {["SCHEDULED", "IN_PROGRESS", "COMPLETED", "INVOICED", "PAID", "ON_HOLD", "CANCELLED"].map(
            (s) => (
              <option key={s} value={s}>
                {s.replace("_", " ")}
              </option>
            )
          )}
        </Select>
        {userRole === "ADMIN" && (
          <Select
            value={staffFilter}
            onChange={(e) => setStaffFilter(e.target.value)}
            className="max-w-[170px]"
          >
            <option value="">All Staff</option>
            {staffOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
        <Button type="button" variant="secondary" onClick={loadAll}>
          Filter
        </Button>
      </Card>

      {loading ? (
        <div className="text-sm text-slate-500 p-6">Loading jobs...</div>
      ) : jobs.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="h-6 w-6" />}
          title="No jobs found"
          description="Jobs are created automatically from bookings, accepted quotes, or manually here."
          action={
            <Button type="button" onClick={() => setNewOpen(true)}>
              <Plus className="h-4 w-4" /> Create First Job
            </Button>
          }
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                <th className="px-4 py-3">Job #</th>
                <th className="px-4 py-3">Title & Client</th>
                <th className="px-4 py-3">Site Address</th>
                <th className="px-4 py-3">Scheduled</th>
                <th className="px-4 py-3">Assigned</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Photos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {jobs.map((j) => (
                <tr key={j.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs font-semibold">
                    <Link href={`/jobs/${j.id}`} className="text-purple-700 hover:underline">
                      {j.jobNumber}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/jobs/${j.id}`} className="font-medium text-navy-900 hover:underline">
                      {j.title}
                    </Link>
                    <div className="text-xs text-slate-500">{j.client.name}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{j.siteAddress}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {j.scheduledStart ? new Date(j.scheduledStart).toLocaleString() : "Unscheduled"}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {j.assignments.map((a) => a.staff.name).join(", ") || "Unassigned"}
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={
                        j.status === "COMPLETED" || j.status === "PAID"
                          ? "green"
                          : j.status === "IN_PROGRESS"
                          ? "purple"
                          : j.status === "CANCELLED"
                          ? "red"
                          : "navy"
                      }
                    >
                      {j.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-xs">{j._count.photos}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Modal open={newOpen} onClose={() => setNewOpen(false)} title="Create New Job">
        <form onSubmit={handleCreateJob} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Client *</label>
              <Select
                required
                value={form.clientId}
                onChange={(e) => {
                  const cid = e.target.value;
                  const c = clients.find((x) => x.id === cid);
                  setForm({
                    ...form,
                    clientId: cid,
                    siteAddress: form.siteAddress || c?.address || "",
                  });
                }}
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
              <label className="block text-xs font-medium mb-1">Service Type</label>
              <Select
                value={form.serviceTypeId}
                onChange={(e) => setForm({ ...form, serviceTypeId: e.target.value })}
              >
                <option value="">Select...</option>
                {serviceTypes.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Job Title *</label>
            <Input
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g. Hot water unit replacement"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Site Address *</label>
            <Input
              required
              value={form.siteAddress}
              onChange={(e) => setForm({ ...form, siteAddress: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Scheduled Start</label>
              <Input
                type="datetime-local"
                value={form.scheduledLocal}
                onChange={(e) => setForm({ ...form, scheduledLocal: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Est. Minutes</label>
              <Input
                type="number"
                min={15}
                value={form.estimatedDurationMinutes}
                onChange={(e) =>
                  setForm({ ...form, estimatedDurationMinutes: Number(e.target.value) })
                }
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Priority</label>
              <Select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
              >
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH</option>
                <option value="URGENT">URGENT</option>
              </Select>
            </div>
          </div>
          {userRole === "ADMIN" && (
            <div>
              <label className="block text-xs font-medium mb-1">Assign Staff</label>
              <div className="flex flex-wrap gap-2">
                {staffOptions.map((s) => (
                  <label key={s.id} className="flex items-center gap-1.5 text-xs border rounded px-2 py-1">
                    <input
                      type="checkbox"
                      checked={form.assignedStaffIds.includes(s.id)}
                      onChange={(e) => {
                        setForm({
                          ...form,
                          assignedStaffIds: e.target.checked
                            ? [...form.assignedStaffIds, s.id]
                            : form.assignedStaffIds.filter((id) => id !== s.id),
                        });
                      }}
                    />
                    {s.name}
                  </label>
                ))}
              </div>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium mb-1">Description</label>
            <Textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Job</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
