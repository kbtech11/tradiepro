"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Globe, HardHat, Lock, Mail, Sparkles } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Button, Card, Input } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";

function PortalLoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { toast } = useToast();
  const urlError = params.get("error");

  const [mode, setMode] = useState<"magic" | "password">("magic");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [sentMessage, setSentMessage] = useState("");
  const [error, setError] = useState(
    urlError === "expired"
      ? "That sign-in link has expired or was already used. Request a new link below."
      : urlError === "missing"
      ? "Sign-in token is missing. Request a new link below."
      : ""
  );

  async function handleMagicSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSentMessage("");
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>("/api/portal/auth/magic-link", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setSentMessage(res.message);
      toast({ type: "success", title: "Sign-in link sent" });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not send link";
      setError(msg);
      toast({ type: "error", title: "Request failed", description: msg });
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await apiFetch<{ user: { role: string } }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      toast({ type: "success", title: "Signed in to Client Portal" });
      if (res.user.role === "CLIENT") {
        router.push("/portal");
      } else if (res.user.role === "STAFF") {
        router.push("/worker");
      } else {
        router.push("/dashboard");
      }
      router.refresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Invalid credentials";
      setError(msg);
      toast({ type: "error", title: "Sign-in failed", description: msg });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-navy-900 via-navy-800 to-slate-900 px-4 py-10">
      <div className="mb-6 flex items-center gap-3 text-white">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-orange-600 shadow-lg">
          <Globe className="h-7 w-7" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">TradiePro Client Portal</h1>
          <p className="text-xs text-slate-300">
            Quotes, job progress, photos, invoices & messages
          </p>
        </div>
      </div>

      <Card className="w-full max-w-md p-6 shadow-2xl">
        <div className="flex gap-2 rounded-lg bg-slate-100 p-1 mb-5">
          <button
            type="button"
            onClick={() => {
              setMode("magic");
              setError("");
            }}
            className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition ${
              mode === "magic"
                ? "bg-white text-orange-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Email Sign-In Link
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("password");
              setError("");
            }}
            className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition ${
              mode === "password"
                ? "bg-white text-orange-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Password Login
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        {sentMessage && (
          <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800">
            {sentMessage}
          </div>
        )}

        {mode === "magic" ? (
          <form onSubmit={handleMagicSubmit} className="space-y-4">
            <p className="text-xs text-slate-500">
              Enter the email address on your quote, booking, or invoice and we will send you a secure one-click sign-in link.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Email address
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="client@example.com"
                  className="pl-9"
                />
              </div>
            </div>
            <Button type="submit" disabled={loading} className="w-full bg-orange-600 hover:bg-orange-700">
              <Sparkles className="h-4 w-4" />
              {loading ? "Sending link..." : "Send Sign-In Link"}
            </Button>
          </form>
        ) : (
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Email address
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="client@example.com"
                  className="pl-9"
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-slate-700">
                  Password
                </label>
                <Link href="/forgot-password" className="text-xs text-orange-700 hover:underline">
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="pl-9"
                />
              </div>
            </div>
            <Button type="submit" disabled={loading} className="w-full bg-orange-600 hover:bg-orange-700">
              {loading ? "Signing in..." : "Sign In"}
            </Button>
          </form>
        )}

        <div className="mt-5 border-t border-slate-100 pt-4 text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
          <HardHat className="h-3.5 w-3.5" />
          <span>Staff or Admin?</span>
          <Link href="/login" className="font-medium text-navy-700 hover:underline">
            Team Sign-In
          </Link>
        </div>
      </Card>
    </div>
  );
}

export default function PortalLoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading...</div>}>
      <PortalLoginInner />
    </Suspense>
  );
}
