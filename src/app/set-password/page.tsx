"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Button, Card, Input } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";

function SetPasswordForm() {
  const params = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const token = params.get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      await apiFetch("/api/auth/set-password", {
        method: "POST",
        body: JSON.stringify({ token, password }),
      });
      toast({ type: "success", title: "Password set successfully" });
      router.push("/login");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update password");
    } finally {
      setLoading(false);
    }
  }

  if (!token) {
    return (
      <Card className="w-full max-w-md p-6">
        <h1 className="text-lg font-bold text-red-700">Invalid link</h1>
        <p className="mt-2 text-sm text-slate-600">
          No verification token was provided.
        </p>
        <Link href="/login" className="mt-4 inline-block text-sm text-navy-700 underline">
          Go to sign in
        </Link>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-md p-6">
      <h1 className="text-lg font-bold text-navy-900">Set your password</h1>
      <p className="mt-1 text-xs text-slate-500">
        Choose a strong password (minimum 8 characters).
      </p>
      {error && (
        <div className="mt-3 rounded border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
          {error}
        </div>
      )}
      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            New password
          </label>
          <Input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 8 characters"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Confirm password
          </label>
          <Input
            type="password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Re-enter password"
          />
        </div>
        <Button type="submit" disabled={loading} className="w-full">
          {loading ? "Saving..." : "Save Password"}
        </Button>
      </form>
    </Card>
  );
}

export default function SetPasswordPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-navy-900 px-4">
      <Suspense fallback={<div className="text-white text-sm">Loading...</div>}>
        <SetPasswordForm />
      </Suspense>
    </div>
  );
}
