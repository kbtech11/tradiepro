"use client";

import React, { useEffect, useState } from "react";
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
import {
  CalendarPlus,
  Download,
  LayoutGrid,
  List,
  Phone,
  Plus,
  Upload,
  UserCheck,
} from "lucide-react";

const LEAD_STATUSES = [
  "NEW",
  "CONTACTED",
  "FOLLOW_UP",
  "QUOTE_SENT",
  "BOOKED",
  "POSTPONED",
  "WON",
  "LOST",
] as const;

const LEAD_SOURCES = [
  "META",
  "GOOGLE",
  "WEBSITE",
  "WORD_OF_MOUTH",
  "REFERRAL",
  "OTHER",
] as const;

interface LeadItem {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  description: string | null;
  status: (typeof LEAD_STATUSES)[number];
  source: (typeof LEAD_SOURCES)[number];
  utmSource: string | null;
  utmCampaign: string | null;
  gclid: string | null;
  fbclid: string | null;
  nextFollowUpAt: string | null;
  estimatedValueCents: number;
  serviceType: { id: string; name: string; defaultDurationMinutes: number } | null;
  assignedStaff: { id: string; name: string } | null;
  createdAt: string;
}

interface LeadDetail extends LeadItem {
  activities: Array<{
    id: string;
    type: string;
    title: string;
    details: string | null;
    createdAt: string;
    user: { name: string } | null;
  }>;
  bookings: Array<{
    id: string;
    bookingNumber: string;
    startTime: string;
    status: string;
  }>;
}

interface ClientItem {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  source: string;
  _count: { jobs: number; invoices: number; quotes: number };
}

export function CrmClient({
  userRole,
  currentUserId,
}: {
  userRole: "ADMIN" | "STAFF" | "CLIENT";
  currentUserId: string;
}) {
  const { toast } = useToast();
  const [tab, setTab] = useState<"leads" | "clients">("leads");
  const [viewMode, setViewMode] = useState<"kanban" | "list">("kanban");

  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [serviceTypes, setServiceTypes] = useState<
    Array<{ id: string; name: string; defaultDurationMinutes: number }>
  >([]);
  const [staffOptions, setStaffOptions] = useState<Array<{ id: string; name: string }>>([]);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [loading, setLoading] = useState(true);

  const [newLeadOpen, setNewLeadOpen] = useState(false);
  const [newLead, setNewLead] = useState({
    name: "",
    phone: "",
    email: "",
    address: "",
    serviceTypeId: "",
    description: "",
    source: "OTHER",
    assignedStaffId: currentUserId,
    estimatedValueDollars: "0",
  });

  const [newClientOpen, setNewClientOpen] = useState(false);
  const [newClient, setNewClient] = useState({
    name: "",
    email: "",
    phone: "",
    companyName: "",
    address: "",
    notes: "",
  });

  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [importResult, setImportResult] = useState<{
    created: number;
    merged: number;
    errorCount: number;
    errors: Array<{ rowNumber: number; error: string }>;
  } | null>(null);

  const [selectedLead, setSelectedLead] = useState<LeadDetail | null>(null);
  const [noteText, setNoteText] = useState("");
  const [noteType, setNoteType] = useState<"CALL" | "NOTE">("CALL");
  const [statusUpdate, setStatusUpdate] = useState("");
  const [nextFollowUp, setNextFollowUp] = useState("");
  const [statusNote, setStatusNote] = useState("");

  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [bookingForm, setBookingForm] = useState({
    startLocal: "",
    durationMinutes: 60,
    assignedStaffId: currentUserId,
    address: "",
    description: "",
  });

  async function loadLookups() {
    const [stRes, staffRes] = await Promise.all([
      apiFetch<{ items: typeof serviceTypes }>("/api/admin/service-types"),
      apiFetch<{ items: typeof staffOptions }>("/api/staff/options"),
    ]);
    setServiceTypes(stRes.items);
    setStaffOptions(staffRes.items);
  }

  async function loadData() {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        pageSize: "150",
        ...(search ? { search } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(sourceFilter ? { source: sourceFilter } : {}),
      });
      const [leadRes, clientRes] = await Promise.all([
        apiFetch<{ items: LeadItem[] }>(`/api/crm/leads?${qs.toString()}`),
        apiFetch<{ items: ClientItem[] }>(
          `/api/crm/clients?${new URLSearchParams(search ? { search } : {}).toString()}`
        ),
      ]);
      setLeads(leadRes.items);
      setClients(clientRes.items);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadLookups().catch(() => undefined);
  }, []);

  useEffect(() => {
    loadData().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, sourceFilter]);

  async function openLeadDetail(id: string) {
    const res = await apiFetch<{ item: LeadDetail }>(`/api/crm/leads/${id}`);
    setSelectedLead(res.item);
    setStatusUpdate(res.item.status);
    setNextFollowUp(
      res.item.nextFollowUpAt
        ? new Date(res.item.nextFollowUpAt).toISOString().slice(0, 16)
        : ""
    );
    setStatusNote("");
  }

  async function handleCreateLead(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/crm/leads", {
        method: "POST",
        body: JSON.stringify({
          name: newLead.name,
          phone: newLead.phone || null,
          email: newLead.email || null,
          address: newLead.address || null,
          serviceTypeId: newLead.serviceTypeId || null,
          description: newLead.description || null,
          source: newLead.source,
          assignedStaffId:
            userRole === "ADMIN" ? newLead.assignedStaffId || null : currentUserId,
          estimatedValueCents: Math.round(
            (Number(newLead.estimatedValueDollars) || 0) * 100
          ),
        }),
      });
      toast({ type: "success", title: "Lead created" });
      setNewLeadOpen(false);
      setNewLead({
        name: "",
        phone: "",
        email: "",
        address: "",
        serviceTypeId: "",
        description: "",
        source: "OTHER",
        assignedStaffId: currentUserId,
        estimatedValueDollars: "0",
      });
      loadData();
    } catch (err) {
      toast({
        type: "error",
        title: "Failed to create lead",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleCreateClient(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/crm/clients", {
        method: "POST",
        body: JSON.stringify(newClient),
      });
      toast({ type: "success", title: "Client created" });
      setNewClientOpen(false);
      setNewClient({
        name: "",
        email: "",
        phone: "",
        companyName: "",
        address: "",
        notes: "",
      });
      loadData();
    } catch (err) {
      toast({
        type: "error",
        title: "Failed to create client",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleUpdateLeadStatus() {
    if (!selectedLead) return;
    try {
      await apiFetch(`/api/crm/leads/${selectedLead.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: statusUpdate,
          nextFollowUpAt: nextFollowUp ? new Date(nextFollowUp).toISOString() : null,
          statusNote: statusNote || undefined,
          postponedReason:
            statusUpdate === "POSTPONED" ? statusNote || "Client said not now" : undefined,
        }),
      });
      toast({ type: "success", title: "Lead updated" });
      await openLeadDetail(selectedLead.id);
      loadData();
    } catch (err) {
      toast({
        type: "error",
        title: "Update failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleAddActivity(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLead || !noteText.trim()) return;
    await apiFetch(`/api/crm/leads/${selectedLead.id}/activities`, {
      method: "POST",
      body: JSON.stringify({
        type: noteType,
        title: noteType === "CALL" ? "Phone call logged" : "Note added",
        details: noteText.trim(),
      }),
    });
    setNoteText("");
    toast({ type: "success", title: "Activity logged" });
    await openLeadDetail(selectedLead.id);
  }

  async function handleBookLead(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLead) return;
    try {
      await apiFetch("/api/bookings", {
        method: "POST",
        body: JSON.stringify({
          leadId: selectedLead.id,
          name: selectedLead.name,
          phone: selectedLead.phone,
          email: selectedLead.email,
          address: bookingForm.address || selectedLead.address || "TBD",
          serviceTypeId: selectedLead.serviceType?.id || null,
          description: bookingForm.description || selectedLead.description,
          startTime: new Date(bookingForm.startLocal).toISOString(),
          durationMinutes: Number(bookingForm.durationMinutes),
          assignedStaffId: bookingForm.assignedStaffId,
        }),
      });
      toast({ type: "success", title: "Booking confirmed & Job created!" });
      setBookModalOpen(false);
      await openLeadDetail(selectedLead.id);
      loadData();
    } catch (err) {
      toast({
        type: "error",
        title: "Booking conflict or error",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleCsvImport(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{
        created: number;
        merged: number;
        errorCount: number;
        errors: Array<{ rowNumber: number; error: string }>;
      }>("/api/crm/leads/import", {
        method: "POST",
        body: JSON.stringify({ csvText }),
      });
      setImportResult(res);
      toast({
        type: "success",
        title: `Imported ${res.created} leads (${res.merged} merged)`,
      });
      loadData();
    } catch (err) {
      toast({
        type: "error",
        title: "CSV import failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  return (
    <div className="space-y-5 accent-crm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-teal-500 inline-block" />
            CRM & Lead Pipeline
          </h1>
          <p className="text-sm text-slate-500">
            Track leads, follow-ups, client records, and convert enquiries to bookings.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={tab === "leads" ? "primary" : "outline"}
            onClick={() => setTab("leads")}
          >
            Leads ({leads.length})
          </Button>
          <Button
            type="button"
            variant={tab === "clients" ? "primary" : "outline"}
            onClick={() => setTab("clients")}
          >
            Clients ({clients.length})
          </Button>
          {tab === "leads" ? (
            <>
              <Button type="button" variant="outline" onClick={() => setImportOpen(true)}>
                <Upload className="h-4 w-4" /> Import CSV
              </Button>
              <Button type="button" variant="outline" onClick={() => window.location.assign("/api/crm/leads?format=csv")}>
                <Download className="h-4 w-4" /> Export CSV
              </Button>
              <Button type="button" onClick={() => setNewLeadOpen(true)}>
                <Plus className="h-4 w-4" /> New Lead
              </Button>
            </>
          ) : (
            <Button type="button" onClick={() => setNewClientOpen(true)}>
              <Plus className="h-4 w-4" /> New Client
            </Button>
          )}
        </div>
      </div>

      {/* Filters Bar */}
      <Card className="p-3.5 flex flex-wrap items-center gap-3">
        <Input
          placeholder="Search name, phone, email, address..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
        {tab === "leads" && (
          <>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="max-w-[160px]"
            >
              <option value="">All Statuses</option>
              {LEAD_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.replace("_", " ")}
                </option>
              ))}
            </Select>
            <Select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="max-w-[160px]"
            >
              <option value="">All Sources</option>
              {LEAD_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, " ")}
                </option>
              ))}
            </Select>
          </>
        )}
        <Button type="button" variant="secondary" onClick={loadData}>
          Apply
        </Button>

        {tab === "leads" && (
          <div className="ml-auto flex gap-1">
            <Button
              type="button"
              size="sm"
              variant={viewMode === "kanban" ? "primary" : "outline"}
              onClick={() => setViewMode("kanban")}
            >
              <LayoutGrid className="h-4 w-4" /> Kanban
            </Button>
            <Button
              type="button"
              size="sm"
              variant={viewMode === "list" ? "primary" : "outline"}
              onClick={() => setViewMode("list")}
            >
              <List className="h-4 w-4" /> List
            </Button>
          </div>
        )}
      </Card>

      {loading ? (
        <div className="text-sm text-slate-500 p-6">Loading CRM records...</div>
      ) : tab === "leads" ? (
        leads.length === 0 ? (
          <EmptyState
            icon={<UserCheck className="h-6 w-6" />}
            title="No leads yet"
            description="Create a new lead manually, import a CSV, or connect your website/Meta/Google forms in Integrations."
            action={
              <Button type="button" onClick={() => setNewLeadOpen(true)}>
                <Plus className="h-4 w-4" /> Add First Lead
              </Button>
            }
          />
        ) : viewMode === "kanban" ? (
          <div className="flex gap-3 overflow-x-auto pb-4">
            {LEAD_STATUSES.map((colStatus) => {
              const colLeads = leads.filter((l) => l.status === colStatus);
              return (
                <div
                  key={colStatus}
                  className="w-72 shrink-0 rounded-xl border border-slate-200 bg-slate-100/70 p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between px-1">
                    <span className="text-xs font-bold text-navy-900">
                      {colStatus.replace("_", " ")}
                    </span>
                    <Badge variant="teal">{colLeads.length}</Badge>
                  </div>
                  <div className="space-y-2">
                    {colLeads.map((lead) => (
                      <div
                        key={lead.id}
                        onClick={() => openLeadDetail(lead.id)}
                        className="cursor-pointer rounded-lg border border-slate-200 bg-white p-3 shadow-sm hover:border-teal-500 transition-colors"
                      >
                        <div className="font-semibold text-sm text-navy-900 truncate">
                          {lead.name}
                        </div>
                        <div className="text-xs text-slate-500 truncate mt-0.5">
                          {lead.phone || lead.email || "No contact"}
                        </div>
                        {lead.serviceType && (
                          <div className="mt-1.5">
                            <Badge variant="slate">{lead.serviceType.name}</Badge>
                          </div>
                        )}
                        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                          <span>{lead.source}</span>
                          <span>{lead.assignedStaff?.name || "Unassigned"}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Service</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Assigned</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leads.map((l) => (
                  <tr
                    key={l.id}
                    onClick={() => openLeadDetail(l.id)}
                    className="cursor-pointer hover:bg-slate-50"
                  >
                    <td className="px-4 py-3 font-medium text-navy-900">{l.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {l.phone || l.email || "—"}
                    </td>
                    <td className="px-4 py-3 text-xs">{l.serviceType?.name || "—"}</td>
                    <td className="px-4 py-3">
                      <Badge variant="teal">{l.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs">{l.source}</td>
                    <td className="px-4 py-3 text-xs">
                      {l.assignedStaff?.name || "Unassigned"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )
      ) : clients.length === 0 ? (
        <EmptyState
          title="No clients yet"
          description="Clients are created automatically when leads book or can be added manually."
          action={
            <Button type="button" onClick={() => setNewClientOpen(true)}>
              <Plus className="h-4 w-4" /> Add Client
            </Button>
          }
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                <th className="px-4 py-3">Client Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Address</th>
                <th className="px-4 py-3">Jobs / Quotes / Invoices</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {clients.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-medium text-navy-900">{c.name}</td>
                  <td className="px-4 py-3 text-xs">{c.email || "—"}</td>
                  <td className="px-4 py-3 text-xs">{c.phone || "—"}</td>
                  <td className="px-4 py-3 text-xs">{c.address || "—"}</td>
                  <td className="px-4 py-3 text-xs">
                    {c._count.jobs} jobs · {c._count.quotes} quotes ·{" "}
                    {c._count.invoices} invoices
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {/* New Lead Modal */}
      <Modal open={newLeadOpen} onClose={() => setNewLeadOpen(false)} title="Create New Lead">
        <form onSubmit={handleCreateLead} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Full Name *</label>
              <Input
                required
                value={newLead.name}
                onChange={(e) => setNewLead({ ...newLead, name: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone</label>
              <Input
                value={newLead.phone}
                onChange={(e) => setNewLead({ ...newLead, phone: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email</label>
              <Input
                type="email"
                value={newLead.email}
                onChange={(e) => setNewLead({ ...newLead, email: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Source</label>
              <Select
                value={newLead.source}
                onChange={(e) => setNewLead({ ...newLead, source: e.target.value })}
              >
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {s.replace(/_/g, " ")}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Service Type</label>
              <Select
                value={newLead.serviceTypeId}
                onChange={(e) =>
                  setNewLead({ ...newLead, serviceTypeId: e.target.value })
                }
              >
                <option value="">Select service...</option>
                {serviceTypes.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </Select>
            </div>
            {userRole === "ADMIN" && (
              <div>
                <label className="block text-xs font-medium mb-1">Assign Staff</label>
                <Select
                  value={newLead.assignedStaffId}
                  onChange={(e) =>
                    setNewLead({ ...newLead, assignedStaffId: e.target.value })
                  }
                >
                  <option value="">Unassigned</option>
                  {staffOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Site Address (plain text)</label>
            <Input
              value={newLead.address}
              onChange={(e) => setNewLead({ ...newLead, address: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Job Description / Notes</label>
            <Textarea
              rows={3}
              value={newLead.description}
              onChange={(e) => setNewLead({ ...newLead, description: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewLeadOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Lead</Button>
          </div>
        </form>
      </Modal>

      {/* New Client Modal */}
      <Modal open={newClientOpen} onClose={() => setNewClientOpen(false)} title="Create Client">
        <form onSubmit={handleCreateClient} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Client Name *</label>
              <Input
                required
                value={newClient.name}
                onChange={(e) => setNewClient({ ...newClient, name: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Company</label>
              <Input
                value={newClient.companyName}
                onChange={(e) =>
                  setNewClient({ ...newClient, companyName: e.target.value })
                }
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email</label>
              <Input
                type="email"
                value={newClient.email}
                onChange={(e) => setNewClient({ ...newClient, email: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone</label>
              <Input
                value={newClient.phone}
                onChange={(e) => setNewClient({ ...newClient, phone: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Address</label>
            <Input
              value={newClient.address}
              onChange={(e) => setNewClient({ ...newClient, address: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewClientOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Client</Button>
          </div>
        </form>
      </Modal>

      {/* CSV Import Modal */}
      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Import Leads from CSV">
        <form onSubmit={handleCsvImport} className="space-y-4">
          <p className="text-xs text-slate-600">
            Paste CSV with headers: <code>name,email,phone,address,description,source</code>
          </p>
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) setCsvText(await file.text());
            }}
            className="text-xs"
          />
          <Textarea
            rows={6}
            placeholder="name,email,phone,address,description,source"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
          />
          {importResult && (
            <div className="rounded border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              <div>
                Created: <strong>{importResult.created}</strong> · Merged duplicates:{" "}
                <strong>{importResult.merged}</strong> · Errors:{" "}
                <strong>{importResult.errorCount}</strong>
              </div>
              {importResult.errors.map((err) => (
                <div key={err.rowNumber} className="text-red-600">
                  Row {err.rowNumber}: {err.error}
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setImportOpen(false)}>
              Close
            </Button>
            <Button type="submit">Run Import</Button>
          </div>
        </form>
      </Modal>

      {/* Lead Detail Modal */}
      <Modal
        open={Boolean(selectedLead)}
        onClose={() => setSelectedLead(null)}
        title={selectedLead ? `Lead: ${selectedLead.name}` : "Lead Detail"}
        maxWidth="max-w-3xl"
      >
        {selectedLead && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div className="space-y-1 text-sm">
                <div className="flex items-center gap-2">
                  <Badge variant="teal">{selectedLead.status}</Badge>
                  <Badge variant="slate">{selectedLead.source}</Badge>
                  {selectedLead.gclid && <Badge variant="navy">gclid</Badge>}
                  {selectedLead.fbclid && <Badge variant="navy">fbclid</Badge>}
                </div>
                <div className="text-xs text-slate-600 mt-1">
                  {selectedLead.phone && <span className="mr-3">Phone: {selectedLead.phone}</span>}
                  {selectedLead.email && <span>Email: {selectedLead.email}</span>}
                </div>
                {selectedLead.address && (
                  <div className="text-xs text-slate-600">Address: {selectedLead.address}</div>
                )}
                {selectedLead.description && (
                  <p className="text-xs text-slate-700 mt-2">{selectedLead.description}</p>
                )}
              </div>

              <Button
                type="button"
                onClick={() => {
                  setBookingForm({
                    startLocal: new Date(Date.now() + 24 * 60 * 60 * 1000)
                      .toISOString()
                      .slice(0, 16),
                    durationMinutes:
                      selectedLead.serviceType?.defaultDurationMinutes ?? 60,
                    assignedStaffId:
                      selectedLead.assignedStaff?.id || currentUserId,
                    address: selectedLead.address || "",
                    description: selectedLead.description || "",
                  });
                  setBookModalOpen(true);
                }}
              >
                <CalendarPlus className="h-4 w-4" /> Book Now
              </Button>
            </div>

            {/* Status & Next Follow-Up */}
            <div className="rounded-lg bg-slate-50 p-3.5 border border-slate-200 space-y-3">
              <div className="text-xs font-semibold text-navy-900">
                Update Status & Follow-Up
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Select
                  value={statusUpdate}
                  onChange={(e) => setStatusUpdate(e.target.value)}
                >
                  {LEAD_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
                <Input
                  type="datetime-local"
                  value={nextFollowUp}
                  onChange={(e) => setNextFollowUp(e.target.value)}
                />
                <Input
                  placeholder="Note / reason (optional)"
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                />
              </div>
              <div className="flex justify-end">
                <Button type="button" size="sm" onClick={handleUpdateLeadStatus}>
                  Save Status Update
                </Button>
              </div>
            </div>

            {/* Log Call / Note */}
            <form onSubmit={handleAddActivity} className="flex flex-wrap gap-2">
              <Select
                value={noteType}
                onChange={(e) => setNoteType(e.target.value as "CALL" | "NOTE")}
                className="w-32"
              >
                <option value="CALL">Call</option>
                <option value="NOTE">Note</option>
              </Select>
              <Input
                placeholder="Log call summary or internal note..."
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                className="flex-1"
              />
              <Button type="submit" size="sm">
                <Phone className="h-3.5 w-3.5" /> Log
              </Button>
            </form>

            {/* Activity Timeline */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-navy-900">Activity Timeline</div>
              <div className="max-h-60 overflow-y-auto space-y-2">
                {selectedLead.activities.map((a) => (
                  <div
                    key={a.id}
                    className="rounded border border-slate-200 px-3 py-2 text-xs"
                  >
                    <div className="flex justify-between">
                      <span className="font-semibold text-navy-900">{a.title}</span>
                      <span className="text-slate-400">
                        {new Date(a.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {a.details && <div className="text-slate-600 mt-0.5">{a.details}</div>}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Book Lead Modal */}
      <Modal
        open={bookModalOpen}
        onClose={() => setBookModalOpen(false)}
        title="Confirm Booking & Create Job"
      >
        <form onSubmit={handleBookLead} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Site Address *</label>
            <Input
              required
              value={bookingForm.address}
              onChange={(e) =>
                setBookingForm({ ...bookingForm, address: e.target.value })
              }
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Date & Start Time *</label>
              <Input
                type="datetime-local"
                required
                value={bookingForm.startLocal}
                onChange={(e) =>
                  setBookingForm({ ...bookingForm, startLocal: e.target.value })
                }
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Duration (minutes)</label>
              <Input
                type="number"
                min={15}
                step={15}
                value={bookingForm.durationMinutes}
                onChange={(e) =>
                  setBookingForm({
                    ...bookingForm,
                    durationMinutes: Number(e.target.value),
                  })
                }
              />
            </div>
          </div>
          {userRole === "ADMIN" && (
            <div>
              <label className="block text-xs font-medium mb-1">Assigned Staff *</label>
              <Select
                value={bookingForm.assignedStaffId}
                onChange={(e) =>
                  setBookingForm({ ...bookingForm, assignedStaffId: e.target.value })
                }
              >
                {staffOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium mb-1">Job Instructions</label>
            <Textarea
              rows={2}
              value={bookingForm.description}
              onChange={(e) =>
                setBookingForm({ ...bookingForm, description: e.target.value })
              }
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setBookModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Confirm Booking</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
