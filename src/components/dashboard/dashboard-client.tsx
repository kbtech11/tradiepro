"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Activity, AlertCircle, ArrowRight, BriefcaseBusiness, CalendarDays, CheckCircle2, Clock3, DollarSign, FileWarning, Plus, Users } from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import { Badge, Button, Card, EmptyState, Input } from "@/components/ui/primitives";
import type { UserRole } from "@prisma/client";

type DashboardData = {
  role: "ADMIN" | "STAFF";
  revenueCents?: number;
  outstandingCents?: number;
  overdueCents?: number;
  jobsByStatus?: { status: string; count: number }[];
  newLeads?: number;
  bookingsToday?: number;
  bookingsWeek?: number;
  followUpsDue?: number;
  activeStaff?: { id: string; name: string }[];
  recentActivity?: { id: string; action: string; entityType: string; createdAt: string; actorName: string }[];
  leadsBySource?: { source: string; count: number }[];
  myJobsToday?: { id: string; jobNumber: string; title: string; scheduledStart: string | null; client: { name: string; phone: string | null } }[];
  upcomingBookings?: { id: string; bookingNumber: string; name: string; address: string; startTime: string; durationMinutes: number }[];
  activeLeads?: number;
  missingPhotos?: { id: string; jobNumber: string; title: string }[];
  recentPayItems?: { id: string; totalCents: number; status: string; payRun: { periodStart: string; periodEnd: string; status: string } }[];
};

const money = (cents: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "AUD" }).format(cents / 100);
const dateTime = (value: string | null) => value ? new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "Time not set";

export function DashboardClient({ role }: { role: UserRole }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [from, setFrom] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const isAdmin = role === "ADMIN";

  async function load() {
    setLoading(true);
    setError("");
    try {
      const query = isAdmin ? `?from=${encodeURIComponent(new Date(`${from}T00:00:00`).toISOString())}&to=${encodeURIComponent(new Date(`${to}T23:59:59`).toISOString())}` : "";
      setData(await apiFetch<DashboardData>(`/api/dashboard${query}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load dashboard.");
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  const jobTotal = useMemo(() => data?.jobsByStatus?.reduce((sum, item) => sum + item.count, 0) ?? 0, [data]);
  const metrics = isAdmin ? [
    { label: "Revenue received", value: money(data?.revenueCents ?? 0), icon: DollarSign, tone: "text-emerald-700 bg-emerald-50" },
    { label: "Outstanding invoices", value: money(data?.outstandingCents ?? 0), icon: FileWarning, tone: "text-amber-700 bg-amber-50" },
    { label: "Overdue amount", value: money(data?.overdueCents ?? 0), icon: AlertCircle, tone: "text-red-700 bg-red-50" },
    { label: "New leads", value: String(data?.newLeads ?? 0), icon: Users, tone: "text-teal-700 bg-teal-50" },
    { label: "Bookings today", value: String(data?.bookingsToday ?? 0), icon: CalendarDays, tone: "text-blue-700 bg-blue-50" },
    { label: "Bookings this week", value: String(data?.bookingsWeek ?? 0), icon: BriefcaseBusiness, tone: "text-purple-700 bg-purple-50" },
    { label: "Follow-ups due", value: String(data?.followUpsDue ?? 0), icon: Clock3, tone: "text-violet-700 bg-violet-50" },
    { label: "Staff on jobs", value: String(data?.activeStaff?.length ?? 0), icon: Users, tone: "text-sky-700 bg-sky-50" },
  ] : [];

  return <div className="space-y-6">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Overview</p><h1 className="mt-1 text-2xl font-bold text-slate-950">{isAdmin ? "Business dashboard" : "My dashboard"}</h1><p className="mt-1 text-sm text-slate-500">{isAdmin ? "A live view of your jobs, cash flow and pipeline." : "Your workday, upcoming bookings and follow-ups."}</p></div>
      <div className="flex flex-wrap gap-2">
        {isAdmin && <><label className="text-xs text-slate-500">From<Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1" /></label><label className="text-xs text-slate-500">To<Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1" /></label></>}
        <Link href="/crm"><Button><Plus className="h-4 w-4" /> New lead</Button></Link>
      </div>
    </div>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    {loading && <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading live dashboard data…</div>}
    {!loading && data && isAdmin && <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{metrics.map((metric) => { const Icon = metric.icon; return <Card key={metric.label} className="p-4"><div className="flex items-center justify-between"><span className="text-xs font-medium text-slate-500">{metric.label}</span><span className={`rounded-lg p-2 ${metric.tone}`}><Icon className="h-4 w-4" /></span></div><p className="mt-3 text-2xl font-bold tracking-tight text-slate-950">{metric.value}</p></Card>; })}</div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2"><div className="flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">Jobs by status</h2><p className="text-xs text-slate-500">{jobTotal} active and historical jobs</p></div><Link className="text-xs font-medium text-navy-700 hover:underline" href="/jobs">View jobs <ArrowRight className="inline h-3 w-3" /></Link></div>{jobTotal === 0 ? <div className="py-8"><EmptyState title="No jobs yet" description="Create a booking or add a job to see your workflow here." /></div> : <div className="mt-5 space-y-3">{(data.jobsByStatus ?? []).map((item) => <div key={item.status}><div className="mb-1 flex justify-between text-xs"><span className="font-medium text-slate-700">{item.status.replaceAll("_", " ")}</span><span className="tabular-nums text-slate-500">{item.count}</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-navy-700" style={{ width: `${Math.max(2, item.count / jobTotal * 100)}%` }} /></div></div>)}</div>}</Card>
        <Card className="p-5"><h2 className="font-semibold text-slate-900">Leads by source</h2><p className="text-xs text-slate-500">Selected date range</p>{(data.leadsBySource ?? []).length === 0 ? <p className="py-8 text-center text-sm text-slate-400">No leads in this period.</p> : <div className="mt-4 space-y-3">{data.leadsBySource?.map((item) => <div className="flex items-center justify-between text-sm" key={item.source}><span className="text-slate-600">{item.source.replaceAll("_", " ")}</span><Badge variant="teal">{item.count}</Badge></div>)}</div>}</Card>
      </div>
      <Card className="p-5"><div className="mb-3 flex items-center gap-2"><Activity className="h-4 w-4 text-slate-500" /><h2 className="font-semibold text-slate-900">Recent activity</h2></div>{!data.recentActivity?.length ? <p className="py-6 text-center text-sm text-slate-400">No activity recorded yet.</p> : <div className="divide-y divide-slate-100">{data.recentActivity.map((item) => <div key={item.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span className="text-slate-700"><strong>{item.actorName}</strong> · {item.action.replaceAll("_", " ")} ({item.entityType})</span><time className="text-xs text-slate-400">{dateTime(item.createdAt)}</time></div>)}</div>}</Card>
    </>}
    {!loading && data && !isAdmin && <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[{ label: "Open leads", value: data.activeLeads ?? 0 }, { label: "Follow-ups due", value: data.followUpsDue ?? 0 }, { label: "Jobs today", value: data.myJobsToday?.length ?? 0 }, { label: "Missing before photos", value: data.missingPhotos?.length ?? 0 }].map((item) => <Card className="p-4" key={item.label}><p className="text-xs font-medium text-slate-500">{item.label}</p><p className="mt-2 text-2xl font-bold text-slate-950">{item.value}</p></Card>)}</div>
      <div className="grid gap-4 xl:grid-cols-2"><Card className="p-5"><h2 className="font-semibold">My jobs today</h2>{!data.myJobsToday?.length ? <div className="py-6"><EmptyState icon={<CheckCircle2 />} title="Nothing scheduled today" description="Your assigned jobs will appear here." /></div> : <div className="mt-3 divide-y divide-slate-100">{data.myJobsToday.map((job) => <Link href={`/jobs/${job.id}`} key={job.id} className="block py-3 hover:bg-slate-50"><div className="flex justify-between gap-2"><span className="font-medium text-slate-800">{job.jobNumber} · {job.title}</span><Badge variant="purple">{dateTime(job.scheduledStart)}</Badge></div><p className="mt-1 text-xs text-slate-500">{job.client.name}{job.client.phone ? ` · ${job.client.phone}` : ""}</p></Link>)}</div>}</Card>
      <Card className="p-5"><h2 className="font-semibold">Upcoming bookings</h2>{!data.upcomingBookings?.length ? <p className="py-8 text-center text-sm text-slate-400">No upcoming bookings assigned to you.</p> : <div className="mt-3 divide-y divide-slate-100">{data.upcomingBookings.map((booking) => <div key={booking.id} className="py-3"><div className="font-medium text-slate-800">{booking.name} · {booking.bookingNumber}</div><p className="mt-1 text-xs text-slate-500">{dateTime(booking.startTime)} · {booking.durationMinutes} min · {booking.address}</p></div>)}</div>}</Card></div>
      <div className="grid gap-4 xl:grid-cols-2"><Card className="p-5"><div className="flex items-center gap-2"><FileWarning className="h-4 w-4 text-amber-600" /><h2 className="font-semibold">Jobs needing before photos</h2></div>{!data.missingPhotos?.length ? <p className="py-6 text-sm text-slate-400">No jobs are missing before photos.</p> : data.missingPhotos.map((job) => <Link key={job.id} href={`/jobs/${job.id}`} className="block border-b py-2 text-sm text-navy-800 hover:underline">{job.jobNumber} · {job.title}</Link>)}</Card><Card className="p-5"><h2 className="font-semibold">Latest payments</h2>{!data.recentPayItems?.length ? <p className="py-6 text-sm text-slate-400">No payment advice available yet.</p> : data.recentPayItems.map((item) => <div key={item.id} className="flex justify-between border-b py-2 text-sm"><span>{new Date(item.payRun.periodStart).toLocaleDateString()} to {new Date(item.payRun.periodEnd).toLocaleDateString()}</span><strong>{money(item.totalCents)}</strong></div>)}</Card></div>
    </>}
  </div>;
}