"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Badge, Button, Card, EmptyState } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { Camera, CheckCircle2, MapPin, Phone, Play, Smartphone } from "lucide-react";

interface WorkerJob {
  id: string;
  jobNumber: string;
  title: string;
  description: string | null;
  siteAddress: string;
  status: string;
  scheduledStart: string | null;
  materialsRequired: string[] | null;
  client: { name: string; phone: string | null };
  photos: Array<{ id: string; photoType: string }>;
}

export function WorkerDayClient() {
  const { toast } = useToast();
  const [data, setData] = useState<{
    jobsToday: WorkerJob[];
    myJobs: WorkerJob[];
    jobsMissingPhotos: WorkerJob[];
    myFollowUps: Array<{ id: string; name: string; phone: string | null; nextFollowUpAt: string | null }>;
    myPayItems: Array<{ id: string; totalCents: number; status: string; payRun: { payRunNumber: string } }>;
  } | null>(null);

  async function load() {
    const res = await apiFetch<NonNullable<typeof data>>("/api/worker/day");
    setData(res);
  }

  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    load().catch(() => undefined);
  }, []);

  async function handleAction(jobId: string, action: "start" | "finish") {
    try {
      await apiFetch(`/api/jobs/${jobId}/${action}`, { method: "POST" });
      toast({
        type: "success",
        title: action === "start" ? "Job started" : "Job completed & timesheet logged",
      });
      load();
    } catch (err) {
      toast({
        type: "error",
        title: action === "finish" ? "Cannot complete job" : "Action failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  if (!data) {
    return <div className="p-4 text-sm text-slate-500">Loading My Day...</div>;
  }

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-navy-900 flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-purple-600" /> My Day
          </h1>
          <p className="text-xs text-slate-500">
            Assigned jobs, field actions, follow-ups, and photo checklist.
          </p>
        </div>
        <Link href="/worker/hazards">
          <Button type="button" size="sm" variant="outline">
            Report Issue
          </Button>
        </Link>
      </div>

      {data.jobsMissingPhotos.length > 0 && (
        <Card className="border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900">
          <strong>{data.jobsMissingPhotos.length} job(s)</strong> are missing required Before or After photos.
        </Card>
      )}

      <div className="space-y-3">
        <h2 className="text-sm font-bold text-navy-900">
          Assigned Jobs ({data.myJobs.length})
        </h2>
        {data.myJobs.length === 0 ? (
          <EmptyState
            title="No assigned jobs"
            description="When you are booked or assigned to a job, it will appear here."
          />
        ) : (
          data.myJobs.map((job) => {
            const beforeCount = job.photos.filter((p) => p.photoType === "BEFORE").length;
            const afterCount = job.photos.filter((p) => p.photoType === "AFTER").length;
            return (
              <Card key={job.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-purple-700">
                        {job.jobNumber}
                      </span>
                      <Badge variant="purple">{job.status}</Badge>
                    </div>
                    <Link
                      href={`/jobs/${job.id}`}
                      className="block text-base font-semibold text-navy-900 mt-1 hover:underline"
                    >
                      {job.title}
                    </Link>
                    <div className="text-xs text-slate-600 mt-0.5">
                      Client: <strong>{job.client.name}</strong>
                    </div>
                  </div>
                  <div className="text-right text-xs text-slate-500">
                    {job.scheduledStart
                      ? new Date(job.scheduledStart).toLocaleString()
                      : "Unscheduled"}
                  </div>
                </div>

                {job.description && (
                  <p className="text-xs text-slate-600 bg-slate-50 p-2 rounded">
                    {job.description}
                  </p>
                )}

                <div className="flex flex-wrap gap-2 text-xs">
                  {job.client.phone && (
                    <a
                      href={`tel:${job.client.phone}`}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 font-medium text-navy-800 bg-white"
                    >
                      <Phone className="h-3.5 w-3.5" /> Call {job.client.phone}
                    </a>
                  )}
                  <a
                    href={`https://maps.google.com/?q=${encodeURIComponent(job.siteAddress)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 font-medium text-teal-800 bg-white"
                  >
                    <MapPin className="h-3.5 w-3.5" /> Open in Maps: {job.siteAddress}
                  </a>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="text-[11px] text-slate-500">
                    Photos: <strong>{beforeCount}</strong> Before ·{" "}
                    <strong>{afterCount}</strong> After
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link href={`/jobs/${job.id}`}>
                      <Button type="button" size="sm" variant="outline">
                        <Camera className="h-3.5 w-3.5" /> Photos & Notes
                      </Button>
                    </Link>
                    {job.status === "SCHEDULED" && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleAction(job.id, "start")}
                      >
                        <Play className="h-3.5 w-3.5" /> Start
                      </Button>
                    )}
                    {(job.status === "IN_PROGRESS" || job.status === "SCHEDULED") && (
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        onClick={() => handleAction(job.id, "finish")}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Finish
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })
        )}
      </div>

      {data.myFollowUps.length > 0 && (
        <Card className="p-4 space-y-2">
          <h2 className="text-sm font-bold text-navy-900">Follow-Ups Due</h2>
          {data.myFollowUps.map((f) => (
            <div key={f.id} className="flex justify-between text-xs border-b border-slate-100 pb-1.5">
              <Link href="/crm" className="font-medium text-teal-700 underline">
                {f.name}
              </Link>
              <span className="text-slate-500">
                {f.nextFollowUpAt ? new Date(f.nextFollowUpAt).toLocaleString() : "Due"}
              </span>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
