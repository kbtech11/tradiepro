"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Badge, Button, Card, Input, Select, Textarea } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { Camera, CheckCircle2, FileText, MapPin, Play, Receipt, Send } from "lucide-react";

interface JobDetail {
  id: string;
  jobNumber: string;
  title: string;
  description: string | null;
  siteAddress: string;
  status: string;
  priority: string;
  scheduledStart: string | null;
  startedAt: string | null;
  completedAt: string | null;
  materialsRequired: string[] | null;
  materialsUsed: string[] | null;
  client: { id: string; name: string; phone: string | null; email: string | null };
  assignments: Array<{ staff: { id: string; name: string; phone: string | null } }>;
  photos: Array<{
    id: string;
    photoType: "BEFORE" | "AFTER" | "HAZARD" | "OTHER";
    fileName: string;
    caption: string | null;
    clientVisible: boolean;
    uploadedAt: string;
    signedUrl: string;
    uploadedBy: { name: string };
  }>;
  notes: Array<{
    id: string;
    content: string;
    isInternal: boolean;
    createdAt: string;
    author: { name: string; role: string };
  }>;
  statusHistory: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    note: string | null;
    createdAt: string;
    changedBy: { name: string } | null;
  }>;
  invoices: Array<{ id: string; invoiceNumber: string; status: string; totalCents: number }>;
}

export function JobDetailClient({
  jobId,
  userRole,
}: {
  jobId: string;
  userRole: "ADMIN" | "STAFF" | "CLIENT";
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [job, setJob] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(true);

  const [photoType, setPhotoType] = useState<"BEFORE" | "AFTER">("BEFORE");
  const [caption, setCaption] = useState("");
  const [uploading, setUploading] = useState(false);

  const [noteContent, setNoteContent] = useState("");
  const [noteInternal, setNoteInternal] = useState(true);
  const [materialsText, setMaterialsText] = useState("");

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch<{ item: JobDetail }>(`/api/jobs/${jobId}`);
      setJob(res.item);
      setMaterialsText((res.item.materialsUsed || []).join(", "));
    } catch {
      setJob(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  async function handleStart() {
    try {
      await apiFetch(`/api/jobs/${jobId}/start`, { method: "POST" });
      toast({ type: "success", title: "Job started & timestamp recorded" });
      load();
    } catch (err) {
      toast({
        type: "error",
        title: "Unable to start job",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleFinish() {
    try {
      await apiFetch(`/api/jobs/${jobId}/finish`, { method: "POST" });
      toast({ type: "success", title: "Job completed & timesheet generated" });
      load();
    } catch (err) {
      toast({
        type: "error",
        title: "Completion blocked",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleStatusChange(newStatus: string) {
    try {
      await apiFetch(`/api/jobs/${jobId}/status`, {
        method: "POST",
        body: JSON.stringify({ status: newStatus }),
      });
      toast({ type: "success", title: `Status updated to ${newStatus}` });
      load();
    } catch (err) {
      toast({
        type: "error",
        title: "Status update blocked",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("photoType", photoType);
      fd.append("caption", caption);
      Array.from(files).forEach((f) => fd.append("files", f));
      await apiFetch(`/api/jobs/${jobId}/photos`, {
        method: "POST",
        body: fd,
      });
      setCaption("");
      toast({ type: "success", title: `${photoType} photo uploaded (EXIF stripped)` });
      load();
    } catch (err) {
      toast({
        type: "error",
        title: "Upload failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setUploading(false);
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteContent.trim()) return;
    await apiFetch(`/api/jobs/${jobId}/notes`, {
      method: "POST",
      body: JSON.stringify({ content: noteContent, isInternal: noteInternal }),
    });
    setNoteContent("");
    toast({ type: "success", title: "Field note added" });
    load();
  }

  async function handleSaveMaterials() {
    const arr = materialsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    await apiFetch(`/api/jobs/${jobId}`, {
      method: "PATCH",
      body: JSON.stringify({ materialsUsed: arr }),
    });
    toast({ type: "success", title: "Materials saved" });
    load();
  }

  async function handleCreateInvoice() {
    try {
      const res = await apiFetch<{ item: { id: string; invoiceNumber: string } }>(
        `/api/jobs/${jobId}/create-invoice`,
        { method: "POST" }
      );
      toast({ type: "success", title: `Invoice ${res.item.invoiceNumber} created` });
      if (userRole === "ADMIN") {
        router.push("/accounts");
      } else {
        load();
      }
    } catch (err) {
      toast({
        type: "error",
        title: "Could not create invoice",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  if (loading) return <div className="p-6 text-sm text-slate-500">Loading job...</div>;
  if (!job) return <div className="p-6 text-sm text-red-600">Job not found or access denied.</div>;

  const beforePhotos = job.photos.filter((p) => p.photoType === "BEFORE");
  const afterPhotos = job.photos.filter((p) => p.photoType === "AFTER");
  const photoGateMet = beforePhotos.length >= 1 && afterPhotos.length >= 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-bold text-purple-700">
              {job.jobNumber}
            </span>
            <Badge variant="purple">{job.status}</Badge>
            <Badge variant="slate">{job.priority}</Badge>
          </div>
          <h1 className="text-2xl font-bold text-navy-900 mt-1">{job.title}</h1>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 mt-1">
            <span>Client: <strong>{job.client.name}</strong></span>
            {job.client.phone && (
              <a href={`tel:${job.client.phone}`} className="text-navy-700 underline">
                {job.client.phone}
              </a>
            )}
            <a
              href={`https://maps.google.com/?q=${encodeURIComponent(job.siteAddress)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-teal-700 underline"
            >
              <MapPin className="h-3.5 w-3.5" /> {job.siteAddress}
            </a>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {job.status === "SCHEDULED" && (
            <Button type="button" onClick={handleStart}>
              <Play className="h-4 w-4" /> Start Job
            </Button>
          )}
          {(job.status === "IN_PROGRESS" || job.status === "SCHEDULED") && (
            <Button
              type="button"
              variant={photoGateMet ? "primary" : "outline"}
              onClick={handleFinish}
            >
              <CheckCircle2 className="h-4 w-4" /> Finish & Complete
            </Button>
          )}
          <Select
            value={job.status}
            onChange={(e) => handleStatusChange(e.target.value)}
            className="w-40"
          >
            {["SCHEDULED", "IN_PROGRESS", "ON_HOLD", "COMPLETED", "INVOICED", "PAID", "CANCELLED"].map(
              (s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              )
            )}
          </Select>
          {(job.status === "COMPLETED" || job.status === "IN_PROGRESS") && (
            <Button type="button" variant="secondary" onClick={handleCreateInvoice}>
              <Receipt className="h-4 w-4" /> 1-Click Invoice
            </Button>
          )}
        </div>
      </div>

      {/* Photo Gate Banner */}
      <Card
        className={`p-4 border ${
          photoGateMet
            ? "border-emerald-300 bg-emerald-50/60"
            : "border-amber-300 bg-amber-50/70"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <strong>Completion Photo Gate:</strong>{" "}
            {photoGateMet
              ? `Ready to complete (${beforePhotos.length} Before, ${afterPhotos.length} After photos uploaded).`
              : `Requires at least 1 BEFORE photo (currently ${beforePhotos.length}) and 1 AFTER photo (currently ${afterPhotos.length}) before marking Completed.`}
          </div>
          <div className="text-slate-500">EXIF / GPS metadata is automatically stripped on upload.</div>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Photos Column */}
        <div className="lg:col-span-2 space-y-6">
          <Card className="p-5 space-y-4">
            <h2 className="text-base font-semibold text-navy-900 flex items-center gap-2">
              <Camera className="h-4 w-4 text-purple-600" /> Before & After Photos
            </h2>

            <div className="flex flex-wrap items-center gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
              <Select
                value={photoType}
                onChange={(e) => setPhotoType(e.target.value as "BEFORE" | "AFTER")}
                className="w-32"
              >
                <option value="BEFORE">BEFORE</option>
                <option value="AFTER">AFTER</option>
              </Select>
              <Input
                placeholder="Caption (optional)"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                className="flex-1 min-w-[160px]"
              />
              <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-md bg-navy-800 px-3.5 py-2 text-xs font-medium text-white hover:bg-navy-700">
                <Camera className="h-4 w-4" />
                {uploading ? "Uploading..." : "Take / Upload Photo"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  multiple
                  disabled={uploading}
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
            </div>

            {job.photos.length === 0 ? (
              <p className="text-xs text-slate-500">No job photos uploaded yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {job.photos.map((p) => (
                  <div key={p.id} className="rounded-lg border border-slate-200 overflow-hidden bg-white">
                    <img
                      src={p.signedUrl}
                      alt={p.caption || p.photoType}
                      className="h-44 w-full object-cover bg-slate-100"
                    />
                    <div className="p-2.5 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <Badge variant={p.photoType === "BEFORE" ? "amber" : "green"}>
                          {p.photoType}
                        </Badge>
                        <span className="text-slate-400">
                          {new Date(p.uploadedAt).toLocaleString()}
                        </span>
                      </div>
                      {p.caption && <div className="text-slate-700">{p.caption}</div>}
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>By {p.uploadedBy.name}</span>
                        {userRole === "ADMIN" && (
                          <label className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={p.clientVisible}
                              onChange={async (e) => {
                                await apiFetch(`/api/jobs/${jobId}/photos/${p.id}`, {
                                  method: "PATCH",
                                  body: JSON.stringify({ clientVisible: e.target.checked }),
                                });
                                load();
                              }}
                            />
                            Client visible
                          </label>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Field Notes */}
          <Card className="p-5 space-y-4">
            <h2 className="text-base font-semibold text-navy-900 flex items-center gap-2">
              <FileText className="h-4 w-4 text-purple-600" /> Field Notes Timeline
            </h2>

            <form onSubmit={handleAddNote} className="space-y-2">
              <Textarea
                rows={2}
                placeholder="Write a field note or client update..."
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
              />
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={!noteInternal}
                    onChange={(e) => setNoteInternal(!e.target.checked)}
                  />
                  Visible to client in Client Portal
                </label>
                <Button type="submit" size="sm">
                  <Send className="h-3.5 w-3.5" /> Add Note
                </Button>
              </div>
            </form>

            <div className="space-y-2">
              {job.notes.map((n) => (
                <div key={n.id} className="rounded border border-slate-200 p-3 text-xs">
                  <div className="flex justify-between">
                    <span className="font-semibold text-navy-900">
                      {n.author.name}{" "}
                      <Badge variant={n.isInternal ? "slate" : "orange"}>
                        {n.isInternal ? "Internal" : "Client Visible"}
                      </Badge>
                    </span>
                    <span className="text-slate-400">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-700 whitespace-pre-wrap">{n.content}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* Side Column */}
        <div className="space-y-5">
          <Card className="p-4 space-y-3 text-xs">
            <h3 className="font-semibold text-sm text-navy-900">Job Info & Materials</h3>
            <div>
              <span className="text-slate-500">Assigned Staff:</span>{" "}
              <strong>{job.assignments.map((a) => a.staff.name).join(", ") || "None"}</strong>
            </div>
            <div>
              <span className="text-slate-500">Started:</span>{" "}
              {job.startedAt ? new Date(job.startedAt).toLocaleString() : "Not started"}
            </div>
            <div>
              <span className="text-slate-500">Completed:</span>{" "}
              {job.completedAt ? new Date(job.completedAt).toLocaleString() : "—"}
            </div>
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <label className="block font-medium text-slate-700">
                Materials Used (comma-separated)
              </label>
              <Input
                value={materialsText}
                onChange={(e) => setMaterialsText(e.target.value)}
                placeholder="e.g. Copper pipe 2m, Valve x1"
              />
              <Button type="button" size="sm" variant="outline" onClick={handleSaveMaterials}>
                Save Materials
              </Button>
            </div>
          </Card>

          {job.invoices.length > 0 && (
            <Card className="p-4 space-y-2 text-xs">
              <h3 className="font-semibold text-sm text-navy-900">Linked Invoices</h3>
              {job.invoices.map((inv) => (
                <div key={inv.id} className="flex justify-between items-center">
                  <Link href="/accounts" className="font-mono text-red-700 underline">
                    {inv.invoiceNumber}
                  </Link>
                  <Badge variant="slate">{inv.status}</Badge>
                </div>
              ))}
            </Card>
          )}

          <Card className="p-4 space-y-2 text-xs">
            <h3 className="font-semibold text-sm text-navy-900">Status Audit History</h3>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {job.statusHistory.map((h) => (
                <div key={h.id} className="border-b border-slate-100 pb-1.5">
                  <div className="font-semibold">
                    {h.fromStatus ? `${h.fromStatus} → ` : ""}
                    {h.toStatus}
                  </div>
                  {h.note && <div className="text-slate-600">{h.note}</div>}
                  <div className="text-[10px] text-slate-400">
                    {h.changedBy?.name || "System"} · {new Date(h.createdAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
