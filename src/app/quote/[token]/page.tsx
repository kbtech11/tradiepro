"use client";

import React, { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Badge, Button, Card, Input } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";

interface PublicQuote {
  id: string;
  quoteNumber: string;
  title: string;
  description: string | null;
  status: string;
  subtotalCents: number;
  taxName: string;
  taxRatePercent: number;
  taxCents: number;
  totalCents: number;
  validUntil: string | null;
  signedByName: string | null;
  signedAt: string | null;
  client: { name: string; address: string | null };
  letterhead: { companyName: string } | null;
  items: Array<{
    id: string;
    description: string;
    quantity: number;
    unitPriceCents: number;
    totalCents: number;
  }>;
}

export default function PublicQuoteSignPage() {
  const { token } = useParams<{ token: string }>();
  const { toast } = useToast();
  const [quote, setQuote] = useState<PublicQuote | null>(null);
  const [loading, setLoading] = useState(true);
  const [signerName, setSignerName] = useState("");
  const [sigMode, setSigMode] = useState<"TYPED" | "DRAWN">("TYPED");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch<{ item: PublicQuote }>(`/api/public/quotes/${token}`);
      setQuote(res.item);
    } catch {
      setQuote(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function submitDecision(decision: "ACCEPT" | "DECLINE") {
    try {
      let signatureData = signerName;
      if (decision === "ACCEPT" && sigMode === "DRAWN" && canvasRef.current) {
        signatureData = canvasRef.current.toDataURL("image/png");
      }
      await apiFetch(`/api/public/quotes/${token}`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          signedByName: signerName,
          signatureType: sigMode,
          signatureData,
        }),
      });
      toast({
        type: "success",
        title: decision === "ACCEPT" ? "Quote accepted & signed!" : "Quote declined",
      });
      load();
    } catch (err) {
      toast({
        type: "error",
        title: "Submission failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  if (loading) return <div className="p-8 text-center text-sm">Loading quote...</div>;
  if (!quote) return <div className="p-8 text-center text-sm text-red-600">Quote link invalid or expired.</div>;

  return (
    <div className="min-h-screen bg-slate-100 py-8 px-4">
      <Card className="max-w-3xl mx-auto p-6 space-y-6">
        <div className="flex flex-wrap justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <div className="text-xs font-bold uppercase text-navy-700">
              {quote.letterhead?.companyName || "TradiePro Quote"}
            </div>
            <h1 className="text-2xl font-bold text-navy-900">
              {quote.quoteNumber}: {quote.title}
            </h1>
            <div className="text-xs text-slate-500 mt-1">
              Prepared for <strong>{quote.client.name}</strong>
            </div>
          </div>
          <Badge variant={quote.status === "ACCEPTED" ? "green" : "amber"}>
            {quote.status}
          </Badge>
        </div>

        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
              <th className="py-2">Description</th>
              <th className="py-2 text-right">Qty</th>
              <th className="py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {quote.items.map((it) => (
              <tr key={it.id}>
                <td className="py-2.5">{it.description}</td>
                <td className="py-2.5 text-right">{it.quantity}</td>
                <td className="py-2.5 text-right">${(it.totalCents / 100).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="text-right space-y-1 text-sm border-t pt-3">
          <div>Subtotal: ${(quote.subtotalCents / 100).toFixed(2)}</div>
          <div>
            {quote.taxName} ({quote.taxRatePercent}%): ${(quote.taxCents / 100).toFixed(2)}
          </div>
          <div className="text-lg font-bold text-navy-900">
            Total: ${(quote.totalCents / 100).toFixed(2)}
          </div>
        </div>

        {quote.status === "ACCEPTED" ? (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-900">
            Accepted and signed by <strong>{quote.signedByName}</strong> on{" "}
            {quote.signedAt ? new Date(quote.signedAt).toLocaleString() : ""}.
          </div>
        ) : quote.status === "DECLINED" ? (
          <div className="rounded-lg bg-red-50 border border-red-200 p-4 text-sm text-red-900">
            This quote has been declined.
          </div>
        ) : (
          <div className="border-t pt-4 space-y-4">
            <h2 className="text-base font-semibold text-navy-900">E-Signature & Acceptance</h2>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={sigMode === "TYPED" ? "primary" : "outline"}
                onClick={() => setSigMode("TYPED")}
              >
                Type Signature
              </Button>
              <Button
                type="button"
                size="sm"
                variant={sigMode === "DRAWN" ? "primary" : "outline"}
                onClick={() => setSigMode("DRAWN")}
              >
                Draw Signature
              </Button>
            </div>
            <Input
              placeholder="Full Legal Name *"
              value={signerName}
              onChange={(e) => setSignerName(e.target.value)}
            />
            {sigMode === "DRAWN" && (
              <div className="space-y-1">
                <canvas
                  ref={canvasRef}
                  width={480}
                  height={140}
                  className="border border-slate-300 rounded bg-white touch-none w-full max-w-md"
                  onPointerDown={(e) => {
                    drawing.current = true;
                    const ctx = canvasRef.current?.getContext("2d");
                    if (!ctx || !canvasRef.current) return;
                    const rect = canvasRef.current.getBoundingClientRect();
                    ctx.beginPath();
                    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
                  }}
                  onPointerMove={(e) => {
                    if (!drawing.current || !canvasRef.current) return;
                    const ctx = canvasRef.current.getContext("2d");
                    if (!ctx) return;
                    const rect = canvasRef.current.getBoundingClientRect();
                    ctx.lineWidth = 2;
                    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
                    ctx.stroke();
                  }}
                  onPointerUp={() => {
                    drawing.current = false;
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const ctx = canvasRef.current?.getContext("2d");
                    if (ctx && canvasRef.current) {
                      ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
                    }
                  }}
                  className="text-xs text-slate-500 underline"
                >
                  Clear signature
                </button>
              </div>
            )}
            <div className="flex gap-3">
              <Button type="button" onClick={() => submitDecision("ACCEPT")}>
                Accept & Sign Quote
              </Button>
              <Button type="button" variant="danger" onClick={() => submitDecision("DECLINE")}>
                Decline
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
