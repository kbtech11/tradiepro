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
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Plus } from "lucide-react";

interface BookingItem {
  id: string;
  bookingNumber: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string;
  description: string | null;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  status: "CONFIRMED" | "RESCHEDULED" | "CANCELLED" | "COMPLETED";
  cancelReason: string | null;
  assignedStaff: { id: string; name: string };
  serviceType: { id: string; name: string } | null;
  job: { id: string; jobNumber: string; status: string } | null;
  history: Array<{
    id: string;
    action: string;
    reason: string | null;
    createdAt: string;
    changedBy: { name: string } | null;
  }>;
}

export function CalendarClient({
  userRole,
  currentUserId,
}: {
  userRole: "ADMIN" | "STAFF" | "CLIENT";
  currentUserId: string;
}) {
  const { toast } = useToast();
  const [view, setView] = useState<"day" | "week" | "month">("week");
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [staffFilter, setStaffFilter] = useState("");
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [staffOptions, setStaffOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [serviceTypes, setServiceTypes] = useState<Array<{ id: string; name: string }>>([]);

  const [selected, setSelected] = useState<BookingItem | null>(null);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleForm, setRescheduleForm] = useState({
    newStartLocal: "",
    durationMinutes: 60,
    reason: "",
  });

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelForm, setCancelForm] = useState({
    reason: "",
    leadReturnStatus: "FOLLOW_UP" as "FOLLOW_UP" | "LOST",
  });

  const [newOpen, setNewOpen] = useState(false);
  const [newBooking, setNewBooking] = useState({
    name: "",
    phone: "",
    email: "",
    address: "",
    serviceTypeId: "",
    description: "",
    startLocal: "",
    durationMinutes: 60,
    assignedStaffId: currentUserId,
  });

  function getRange() {
    const start = new Date(anchorDate);
    const end = new Date(anchorDate);
    if (view === "day") {
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
    } else if (view === "week") {
      const day = start.getDay();
      const diff = day === 0 ? -6 : 1 - day; // Monday start
      start.setDate(start.getDate() + diff);
      start.setHours(0, 0, 0, 0);
      end.setTime(start.getTime() + 7 * 24 * 60 * 60 * 1000 - 1);
    } else {
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      end.setMonth(end.getMonth() + 1, 0);
      end.setHours(23, 59, 59, 999);
    }
    return { start, end };
  }

  async function loadBookings() {
    const { start, end } = getRange();
    const qs = new URLSearchParams({
      start: start.toISOString(),
      end: end.toISOString(),
      ...(userRole === "ADMIN" && staffFilter ? { staffId: staffFilter } : {}),
    });
    const res = await apiFetch<{ items: BookingItem[] }>(`/api/bookings?${qs.toString()}`);
    setBookings(res.items);
  }

  useEffect(() => {
    Promise.all([
      apiFetch<{ items: typeof staffOptions }>("/api/staff/options"),
      apiFetch<{ items: typeof serviceTypes }>("/api/admin/service-types"),
    ])
      .then(([s, st]) => {
        setStaffOptions(s.items);
        setServiceTypes(st.items);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadBookings().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, anchorDate, staffFilter]);

  function shiftDate(dir: -1 | 1) {
    const next = new Date(anchorDate);
    if (view === "day") next.setDate(next.getDate() + dir);
    else if (view === "week") next.setDate(next.getDate() + dir * 7);
    else next.setMonth(next.getMonth() + dir);
    setAnchorDate(next);
  }

  async function handleCreateBooking(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/bookings", {
        method: "POST",
        body: JSON.stringify({
          ...newBooking,
          serviceTypeId: newBooking.serviceTypeId || null,
          startTime: new Date(newBooking.startLocal).toISOString(),
          durationMinutes: Number(newBooking.durationMinutes),
        }),
      });
      toast({ type: "success", title: "Booking created & Job scheduled" });
      setNewOpen(false);
      loadBookings();
    } catch (err) {
      toast({
        type: "error",
        title: "Cannot create booking",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleReschedule(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    try {
      await apiFetch(`/api/bookings/${selected.id}/reschedule`, {
        method: "POST",
        body: JSON.stringify({
          newStartTime: new Date(rescheduleForm.newStartLocal).toISOString(),
          durationMinutes: Number(rescheduleForm.durationMinutes),
          reason: rescheduleForm.reason,
        }),
      });
      toast({ type: "success", title: "Booking rescheduled" });
      setRescheduleOpen(false);
      setSelected(null);
      loadBookings();
    } catch (err) {
      toast({
        type: "error",
        title: "Reschedule blocked",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleCancel(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    try {
      await apiFetch(`/api/bookings/${selected.id}/cancel`, {
        method: "POST",
        body: JSON.stringify(cancelForm),
      });
      toast({ type: "info", title: "Booking cancelled & slot freed" });
      setCancelOpen(false);
      setSelected(null);
      loadBookings();
    } catch (err) {
      toast({
        type: "error",
        title: "Cancel failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  const { start } = getRange();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-teal-500 inline-block" />
            Booking Calendar
          </h1>
          <p className="text-sm text-slate-500">
            Double-booking protection, instant slot release on cancel, and auto-linked jobs.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => {
            setNewBooking({
              ...newBooking,
              startLocal: new Date(Date.now() + 2 * 60 * 60 * 1000)
                .toISOString()
                .slice(0, 16),
            });
            setNewOpen(true);
          }}
        >
          <Plus className="h-4 w-4" /> New Booking
        </Button>
      </div>

      <Card className="p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => shiftDate(-1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setAnchorDate(new Date())}
          >
            Today
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => shiftDate(1)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <span className="ml-2 text-sm font-semibold text-navy-900">
            {anchorDate.toLocaleDateString(undefined, {
              month: "long",
              year: "numeric",
              ...(view === "day" ? { day: "numeric" } : {}),
            })}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {userRole === "ADMIN" && (
            <Select
              value={staffFilter}
              onChange={(e) => setStaffFilter(e.target.value)}
              className="w-44"
            >
              <option value="">All Staff</option>
              {staffOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
          {(["day", "week", "month"] as const).map((m) => (
            <Button
              key={m}
              type="button"
              size="sm"
              variant={view === m ? "primary" : "outline"}
              onClick={() => setView(m)}
            >
              {m.charAt(0).toUpperCase() + m.slice(1)}
            </Button>
          ))}
        </div>
      </Card>

      {bookings.length === 0 ? (
        <EmptyState
          icon={<CalendarIcon className="h-6 w-6" />}
          title="No bookings in this period"
          description="Create a booking or move to another date range."
        />
      ) : view === "month" ? (
        <div className="grid grid-cols-7 gap-2">
          {Array.from({ length: 35 }).map((_, idx) => {
            const cellDate = new Date(start);
            cellDate.setDate(1 + idx - ((start.getDay() + 6) % 7));
            const dayBookings = bookings.filter((b) => {
              const bd = new Date(b.startTime);
              return (
                bd.getFullYear() === cellDate.getFullYear() &&
                bd.getMonth() === cellDate.getMonth() &&
                bd.getDate() === cellDate.getDate()
              );
            });
            return (
              <Card key={idx} className="min-h-24 p-2 space-y-1">
                <div className="text-[11px] font-semibold text-slate-500">
                  {cellDate.getDate()}
                </div>
                {dayBookings.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelected(b)}
                    className={`w-full text-left rounded px-1.5 py-1 text-[10px] font-medium truncate ${
                      b.status === "CANCELLED"
                        ? "bg-red-50 text-red-600 line-through"
                        : "bg-teal-50 text-teal-900 border border-teal-200"
                    }`}
                  >
                    {new Date(b.startTime).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}{" "}
                    {b.name}
                  </button>
                ))}
              </Card>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2.5">
          {bookings.map((b) => (
            <Card
              key={b.id}
              onClick={() => setSelected(b)}
              className="p-4 cursor-pointer hover:border-teal-500 transition-colors flex flex-wrap items-center justify-between gap-4"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-navy-700">
                    {b.bookingNumber}
                  </span>
                  <Badge
                    variant={
                      b.status === "CANCELLED"
                        ? "red"
                        : b.status === "RESCHEDULED"
                        ? "amber"
                        : "teal"
                    }
                  >
                    {b.status}
                  </Badge>
                  {b.job && (
                    <Badge variant="purple">Job {b.job.jobNumber}</Badge>
                  )}
                </div>
                <div className="font-semibold text-navy-900 mt-1">{b.name}</div>
                <div className="text-xs text-slate-500">{b.address}</div>
              </div>
              <div className="text-right text-xs">
                <div className="font-semibold text-slate-900">
                  {new Date(b.startTime).toLocaleString()}
                </div>
                <div className="text-slate-500">
                  {b.durationMinutes} mins · {b.assignedStaff.name}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Booking Detail Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Booking ${selected.bookingNumber}` : "Booking"}
      >
        {selected && (
          <div className="space-y-4 text-sm">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Badge variant={selected.status === "CANCELLED" ? "red" : "teal"}>
                  {selected.status}
                </Badge>
                {selected.job && (
                  <Link
                    href={`/jobs/${selected.job.id}`}
                    className="text-xs font-semibold text-purple-700 hover:underline"
                  >
                    Open Linked Job ({selected.job.jobNumber}) →
                  </Link>
                )}
              </div>
              <div className="font-semibold text-lg text-navy-900">{selected.name}</div>
              <div className="text-xs text-slate-600">
                Address: {selected.address}
              </div>
              <div className="text-xs text-slate-600">
                When: {new Date(selected.startTime).toLocaleString()} ({selected.durationMinutes} mins)
              </div>
              <div className="text-xs text-slate-600">
                Assigned Staff: {selected.assignedStaff.name}
              </div>
              {selected.cancelReason && (
                <div className="rounded bg-red-50 p-2 text-xs text-red-700 mt-2">
                  Cancelled: {selected.cancelReason}
                </div>
              )}
            </div>

            {selected.status !== "CANCELLED" && (
              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setRescheduleForm({
                      newStartLocal: new Date(selected.startTime)
                        .toISOString()
                        .slice(0, 16),
                      durationMinutes: selected.durationMinutes,
                      reason: "",
                    });
                    setRescheduleOpen(true);
                  }}
                >
                  Reschedule
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  onClick={() => {
                    setCancelForm({ reason: "", leadReturnStatus: "FOLLOW_UP" });
                    setCancelOpen(true);
                  }}
                >
                  Cancel Booking
                </Button>
              </div>
            )}

            <div className="space-y-1.5 pt-2 border-t border-slate-100">
              <div className="text-xs font-semibold text-navy-900">History</div>
              {selected.history.map((h) => (
                <div key={h.id} className="text-xs text-slate-600 flex justify-between">
                  <span>
                    <strong>{h.action}</strong> {h.reason ? `— ${h.reason}` : ""}
                  </span>
                  <span className="text-slate-400">
                    {new Date(h.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* New Booking Modal */}
      <Modal open={newOpen} onClose={() => setNewOpen(false)} title="New Booking">
        <form onSubmit={handleCreateBooking} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Client Name *</label>
              <Input
                required
                value={newBooking.name}
                onChange={(e) => setNewBooking({ ...newBooking, name: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone</label>
              <Input
                value={newBooking.phone}
                onChange={(e) => setNewBooking({ ...newBooking, phone: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email</label>
              <Input
                type="email"
                value={newBooking.email}
                onChange={(e) => setNewBooking({ ...newBooking, email: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Service Type</label>
              <Select
                value={newBooking.serviceTypeId}
                onChange={(e) =>
                  setNewBooking({ ...newBooking, serviceTypeId: e.target.value })
                }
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
            <label className="block text-xs font-medium mb-1">Site Address *</label>
            <Input
              required
              value={newBooking.address}
              onChange={(e) => setNewBooking({ ...newBooking, address: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Start Date & Time *</label>
              <Input
                type="datetime-local"
                required
                value={newBooking.startLocal}
                onChange={(e) =>
                  setNewBooking({ ...newBooking, startLocal: e.target.value })
                }
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Duration (mins)</label>
              <Input
                type="number"
                min={15}
                step={15}
                value={newBooking.durationMinutes}
                onChange={(e) =>
                  setNewBooking({
                    ...newBooking,
                    durationMinutes: Number(e.target.value),
                  })
                }
              />
            </div>
          </div>
          {userRole === "ADMIN" && (
            <div>
              <label className="block text-xs font-medium mb-1">Assign Staff *</label>
              <Select
                value={newBooking.assignedStaffId}
                onChange={(e) =>
                  setNewBooking({ ...newBooking, assignedStaffId: e.target.value })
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
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setNewOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Confirm Booking</Button>
          </div>
        </form>
      </Modal>

      {/* Reschedule Modal */}
      <Modal
        open={rescheduleOpen}
        onClose={() => setRescheduleOpen(false)}
        title="Reschedule Booking"
      >
        <form onSubmit={handleReschedule} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">New Start Date & Time *</label>
            <Input
              type="datetime-local"
              required
              value={rescheduleForm.newStartLocal}
              onChange={(e) =>
                setRescheduleForm({ ...rescheduleForm, newStartLocal: e.target.value })
              }
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Duration (mins)</label>
            <Input
              type="number"
              min={15}
              value={rescheduleForm.durationMinutes}
              onChange={(e) =>
                setRescheduleForm({
                  ...rescheduleForm,
                  durationMinutes: Number(e.target.value),
                })
              }
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Reason for Reschedule *</label>
            <Textarea
              required
              value={rescheduleForm.reason}
              onChange={(e) =>
                setRescheduleForm({ ...rescheduleForm, reason: e.target.value })
              }
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRescheduleOpen(false)}>
              Back
            </Button>
            <Button type="submit">Confirm Reschedule</Button>
          </div>
        </form>
      </Modal>

      {/* Cancel Modal */}
      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel Booking">
        <form onSubmit={handleCancel} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Cancellation Reason *</label>
            <Textarea
              required
              value={cancelForm.reason}
              onChange={(e) => setCancelForm({ ...cancelForm, reason: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Return Linked Lead To</label>
            <Select
              value={cancelForm.leadReturnStatus}
              onChange={(e) =>
                setCancelForm({
                  ...cancelForm,
                  leadReturnStatus: e.target.value as "FOLLOW_UP" | "LOST",
                })
              }
            >
              <option value="FOLLOW_UP">Follow-up (keep active)</option>
              <option value="LOST">Lost</option>
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCancelOpen(false)}>
              Back
            </Button>
            <Button type="submit" variant="danger">
              Confirm Cancel & Free Slot
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
