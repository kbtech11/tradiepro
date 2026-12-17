"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { HardHat, Lock, Mail } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Button, Card, Input } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";

export default function LoginPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await apiFetch<{
        user: { role: "ADMIN" | "STAFF" | "CLIENT" };
      }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      toast({ type: "success", title: "Signed in successfully" });
      if (res.user.role === "CLIENT") {
        router.push("/portal");
      } else if (res.user.role === "STAFF") {
        router.push("/worker");
      } else {
        router.push("/dashboard");
      }
      router.refresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Unable to sign in";
      setError(msg);
      toast({ type: "error", title: "Sign-in failed", description: msg });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-navy-900 via-navy-800 to-navy-900 px-4 py-10">
      <div className="mb-6 flex items-center gap-3 text-white">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy-700 shadow-lg">
          <HardHat className="h-7 w-7" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">TradiePro</h1>
          <p className="text-xs text-slate-300">
            One Platform. Total Control.
          </p>
        </div>
      </div>

      <Card className="w-full max-w-md p-6 shadow-2xl">
        <h2 className="text-lg font-bold text-navy-900">Sign in to your account</h2>
        <p className="mt-1 text-xs text-slate-500">
          Enter your email and password to access your workspace.
        </p>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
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
                placeholder="you@company.com"
                className="pl-9"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-slate-700">
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-xs text-navy-700 hover:underline"
              >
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

          <Button type="submit" disabled={loading} className="w-full">
            {loading ? "Signing in..." : "Sign In"}
          </Button>
        </form>

        <div className="mt-5 border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
          Are you a client?{" "}
          <Link href="/portal/login" className="font-medium text-orange-600 hover:underline">
            Sign in to Client Portal
          </Link>
        </div>
      </Card>
    </div>
  );
}
