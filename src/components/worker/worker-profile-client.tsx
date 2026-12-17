"use client";

import React, { useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Button, Card, Input } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";

export function WorkerProfileClient() {
  const { toast } = useToast();
  const [form, setForm] = useState({
    name: "",
    phone: "",
    emergencyContactName: "",
    emergencyContactPhone: "",
    emergencyContactRelation: "",
    bankAccountName: "",
    bankBsb: "",
    bankAccountNumber: "",
    currentPassword: "",
    newPassword: "",
  });

  useEffect(() => {
    apiFetch<{
      profile: {
        name: string;
        phone: string | null;
        staffProfile: {
          emergencyContactName: string | null;
          emergencyContactPhone: string | null;
          emergencyContactRelation: string | null;
          bankAccountName: string | null;
          bankBsb: string | null;
          bankAccountNumber: string | null;
        } | null;
      };
    }>("/api/worker/profile")
      .then((res) => {
        setForm((prev) => ({
          ...prev,
          name: res.profile.name || "",
          phone: res.profile.phone || "",
          emergencyContactName: res.profile.staffProfile?.emergencyContactName || "",
          emergencyContactPhone: res.profile.staffProfile?.emergencyContactPhone || "",
          emergencyContactRelation:
            res.profile.staffProfile?.emergencyContactRelation || "",
          bankAccountName: res.profile.staffProfile?.bankAccountName || "",
          bankBsb: res.profile.staffProfile?.bankBsb || "",
          bankAccountNumber: res.profile.staffProfile?.bankAccountNumber || "",
        }));
      })
      .catch(() => undefined);
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/worker/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name: form.name,
          phone: form.phone,
          emergencyContactName: form.emergencyContactName,
          emergencyContactPhone: form.emergencyContactPhone,
          emergencyContactRelation: form.emergencyContactRelation,
          bankAccountName: form.bankAccountName,
          bankBsb: form.bankBsb,
          bankAccountNumber: form.bankAccountNumber,
          ...(form.newPassword
            ? {
                currentPassword: form.currentPassword,
                newPassword: form.newPassword,
              }
            : {}),
        }),
      });
      setForm((prev) => ({ ...prev, currentPassword: "", newPassword: "" }));
      toast({ type: "success", title: "Profile updated" });
    } catch (err) {
      toast({
        type: "error",
        title: "Update failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  return (
    <div className="space-y-5 max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold text-navy-900">My Profile & Bank Details</h1>
      <Card className="p-5">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Full Name</label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone</label>
              <Input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
          </div>
          <h3 className="text-sm font-semibold text-navy-900 pt-2">Emergency Contact</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              placeholder="Contact Name"
              value={form.emergencyContactName}
              onChange={(e) =>
                setForm({ ...form, emergencyContactName: e.target.value })
              }
            />
            <Input
              placeholder="Phone"
              value={form.emergencyContactPhone}
              onChange={(e) =>
                setForm({ ...form, emergencyContactPhone: e.target.value })
              }
            />
            <Input
              placeholder="Relationship"
              value={form.emergencyContactRelation}
              onChange={(e) =>
                setForm({ ...form, emergencyContactRelation: e.target.value })
              }
            />
          </div>
          <h3 className="text-sm font-semibold text-navy-900 pt-2">Bank / Payment Details</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              placeholder="Account Name"
              value={form.bankAccountName}
              onChange={(e) => setForm({ ...form, bankAccountName: e.target.value })}
            />
            <Input
              placeholder="BSB"
              value={form.bankBsb}
              onChange={(e) => setForm({ ...form, bankBsb: e.target.value })}
            />
            <Input
              placeholder="Account Number"
              value={form.bankAccountNumber}
              onChange={(e) =>
                setForm({ ...form, bankAccountNumber: e.target.value })
              }
            />
          </div>
          <h3 className="text-sm font-semibold text-navy-900 pt-2">Change Password</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              type="password"
              placeholder="Current Password"
              value={form.currentPassword}
              onChange={(e) =>
                setForm({ ...form, currentPassword: e.target.value })
              }
            />
            <Input
              type="password"
              placeholder="New Password (min 8 chars)"
              value={form.newPassword}
              onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
            />
          </div>
          <Button type="submit">Save Changes</Button>
        </form>
      </Card>
    </div>
  );
}
