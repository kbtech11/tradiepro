"use client";

import React, { useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/client-api";
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  Select,
} from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { CreditCard, DollarSign, Download, FileText, Plus, Send } from "lucide-react";

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  invoiceType: string;
  status: string;
  issueDate: string;
  dueDate: string;
  totalCents: number;
  amountPaidCents: number;
  client: { id: string; name: string };
}

export function AccountsClient() {
  const { toast } = useToast();
  const [tab, setTab] = useState<"invoices" | "payments" | "expenses" | "mileage" | "reports">(
    "invoices"
  );

  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [payments, setPayments] = useState<
    Array<{
      id: string;
      receiptNumber: string;
      amountCents: number;
      refundedCents: number;
      method: string;
      status: string;
      paidAt: string;
      invoice: { invoiceNumber: string; client: { name: string } };
    }>
  >([]);
  const [expenses, setExpenses] = useState<
    Array<{
      id: string;
      category: string;
      supplier: string | null;
      description: string;
      amountCents: number;
      expenseDate: string;
      status: string;
      receiptUrl: string | null;
    }>
  >([]);
  const [mileage, setMileage] = useState<
    Array<{
      id: string;
      entryDate: string;
      fromAddress: string;
      toAddress: string;
      distanceKm: number;
      totalCents: number;
      status: string;
      staff: { name: string };
    }>
  >([]);
  const [report, setReport] = useState<{
    summary: Record<string, number>;
    aging: Record<string, number>;
    expensesByCategory: Record<string, number>;
    profitByJob: Array<{ jobNumber: string; title: string; revenueCents: number; expenseCents: number; profitCents: number }>;
  } | null>(null);
  const [clients, setClients] = useState<Array<{ id: string; name: string }>>([]);

  const [newInvOpen, setNewInvOpen] = useState(false);
  const [invForm, setInvForm] = useState({
    clientId: "",
    dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    isRecurring: false,
    recurringInterval: "MONTHLY",
    items: [{ description: "Trade Service", quantity: 1, unitPriceDollars: "200" }],
  });

  const [payModalInv, setPayModalInv] = useState<InvoiceRow | null>(null);
  const [payForm, setPayForm] = useState({
    amountDollars: "0",
    method: "BANK_TRANSFER",
    reference: "",
  });

  const [expForm, setExpForm] = useState({
    category: "Materials",
    supplier: "",
    description: "",
    amountDollars: "0",
    taxDollars: "0",
    expenseDate: new Date().toISOString().slice(0, 10),
  });
  const [expReceipt, setExpReceipt] = useState<File | null>(null);

  const [milForm, setMilForm] = useState({
    entryDate: new Date().toISOString().slice(0, 10),
    fromAddress: "",
    toAddress: "",
    distanceKm: "10",
  });

  async function loadAll() {
    const [inv, pay, exp, mil, rep, cl] = await Promise.all([
      apiFetch<{ items: InvoiceRow[] }>("/api/accounts/invoices"),
      apiFetch<{ items: typeof payments }>("/api/accounts/payments"),
      apiFetch<{ items: typeof expenses }>("/api/accounts/expenses"),
      apiFetch<{ items: typeof mileage }>("/api/accounts/mileage"),
      apiFetch<NonNullable<typeof report>>("/api/accounts/reports"),
      apiFetch<{ items: typeof clients }>("/api/crm/clients?pageSize=100"),
    ]);
    setInvoices(inv.items);
    setPayments(pay.items);
    setExpenses(exp.items);
    setMileage(mil.items);
    setReport(rep);
    setClients(cl.items);
  }

  useEffect(() => {
    loadAll().catch(() => undefined);
  }, []);

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/accounts/invoices", {
        method: "POST",
        body: JSON.stringify({
          clientId: invForm.clientId,
          dueDate: invForm.dueDate,
          isRecurring: invForm.isRecurring,
          recurringInterval: invForm.isRecurring ? invForm.recurringInterval : null,
          items: invForm.items.map((it) => ({
            description: it.description,
            quantity: Number(it.quantity),
            unitPriceCents: Math.round((Number(it.unitPriceDollars) || 0) * 100),
            taxable: true,
          })),
        }),
      });
      toast({ type: "success", title: "Invoice created" });
      setNewInvOpen(false);
      loadAll();
    } catch (err) {
      toast({
        type: "error",
        title: "Failed to create invoice",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleRecordOfflinePayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payModalInv) return;
    try {
      await apiFetch("/api/accounts/payments", {
        method: "POST",
        body: JSON.stringify({
          invoiceId: payModalInv.id,
          amountCents: Math.round((Number(payForm.amountDollars) || 0) * 100),
          method: payForm.method,
          reference: payForm.reference || null,
        }),
      });
      toast({ type: "success", title: "Payment recorded" });
      setPayModalInv(null);
      loadAll();
    } catch (err) {
      toast({
        type: "error",
        title: "Payment failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleStripeCheckout(invoiceId: string) {
    try {
      const res = await apiFetch<{ url: string }>("/api/accounts/stripe/checkout", {
        method: "POST",
        body: JSON.stringify({ invoiceId }),
      });
      if (res.url) window.open(res.url, "_blank");
    } catch (err) {
      toast({
        type: "error",
        title: "Stripe Checkout unavailable",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function handleCreateExpense(e: React.FormEvent) {
    e.preventDefault();
    const fd = new FormData();
    Object.entries(expForm).forEach(([k, v]) => fd.append(k, String(v)));
    if (expReceipt) fd.append("receipt", expReceipt);
    await apiFetch("/api/accounts/expenses", { method: "POST", body: fd });
    toast({ type: "success", title: "Expense saved" });
    setExpForm({ ...expForm, description: "", amountDollars: "0", taxDollars: "0" });
    setExpReceipt(null);
    loadAll();
  }

  async function handleCreateMileage(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch("/api/accounts/mileage", {
      method: "POST",
      body: JSON.stringify({
        ...milForm,
        distanceKm: Number(milForm.distanceKm),
      }),
    });
    toast({ type: "success", title: "Mileage logged" });
    setMilForm({ ...milForm, fromAddress: "", toAddress: "" });
    loadAll();
  }

  return (
    <div className="space-y-5 accent-accounts">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-red-600 inline-block" />
            Accounts, Invoicing & Financials
          </h1>
          <p className="text-sm text-slate-500">
            Invoices, credit notes, Stripe & offline payments, expenses, manual mileage, and reports.
          </p>
        </div>

        <div className="flex gap-2">
          <a href="/api/accounts/invoices?format=csv">
            <Button type="button" variant="outline">
              <Download className="h-4 w-4" /> Export CSV
            </Button>
          </a>
          <Button type="button" onClick={() => setNewInvOpen(true)}>
            <Plus className="h-4 w-4" /> New Invoice
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["invoices", "Invoices"],
            ["payments", "Payments & Receipts"],
            ["expenses", "Expenses"],
            ["mileage", "Travel & Mileage"],
            ["reports", "Financial Reports"],
          ] as const
        ).map(([k, label]) => (
          <Button
            key={k}
            type="button"
            size="sm"
            variant={tab === k ? "primary" : "outline"}
            onClick={() => setTab(k)}
          >
            {label}
          </Button>
        ))}
      </div>

      {tab === "invoices" && (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                <th className="px-4 py-3">Invoice #</th>
                <th className="px-4 py-3">Client</th>
                <th className="px-4 py-3">Due</th>
                <th className="px-4 py-3">Total / Paid</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="px-4 py-3 font-mono text-xs font-bold text-red-700">
                    {inv.invoiceNumber}
                  </td>
                  <td className="px-4 py-3 font-medium">{inv.client.name}</td>
                  <td className="px-4 py-3 text-xs">{inv.dueDate.slice(0, 10)}</td>
                  <td className="px-4 py-3 text-xs">
                    <strong>${(inv.totalCents / 100).toFixed(2)}</strong> / $
                    {(inv.amountPaidCents / 100).toFixed(2)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={
                        inv.status === "PAID"
                          ? "green"
                          : inv.status === "OVERDUE"
                          ? "red"
                          : "amber"
                      }
                    >
                      {inv.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 flex flex-wrap gap-1.5">
                    <a
                      href={`/api/accounts/invoices/${inv.id}/pdf`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Button type="button" size="sm" variant="outline">
                        <FileText className="h-3.5 w-3.5" /> PDF
                      </Button>
                    </a>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await apiFetch(`/api/accounts/invoices/${inv.id}/send`, {
                          method: "POST",
                        });
                        toast({ type: "success", title: "Invoice marked Sent" });
                        loadAll();
                      }}
                    >
                      <Send className="h-3.5 w-3.5" /> Send
                    </Button>
                    {inv.totalCents > inv.amountPaidCents && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setPayModalInv(inv);
                            setPayForm({
                              amountDollars: (
                                (inv.totalCents - inv.amountPaidCents) /
                                100
                              ).toFixed(2),
                              method: "BANK_TRANSFER",
                              reference: "",
                            });
                          }}
                        >
                          <DollarSign className="h-3.5 w-3.5" /> Record Pay
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => handleStripeCheckout(inv.id)}
                        >
                          <CreditCard className="h-3.5 w-3.5" /> Stripe
                        </Button>
                      </>
                    )}
                    {inv.invoiceType !== "CREDIT_NOTE" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          await apiFetch(`/api/accounts/invoices/${inv.id}/credit-note`, {
                            method: "POST",
                          });
                          toast({ type: "info", title: "Credit note created" });
                          loadAll();
                        }}
                      >
                        Credit Note
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === "payments" && (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                <th className="px-4 py-3">Receipt #</th>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-mono text-xs">{p.receiptNumber}</td>
                  <td className="px-4 py-3 text-xs">
                    {p.invoice.invoiceNumber} ({p.invoice.client.name})
                  </td>
                  <td className="px-4 py-3 text-xs">{p.method}</td>
                  <td className="px-4 py-3 font-semibold">
                    ${(p.amountCents / 100).toFixed(2)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={p.status === "SUCCEEDED" ? "green" : "amber"}>
                      {p.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    {p.refundedCents < p.amountCents && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          await apiFetch(`/api/accounts/payments/${p.id}/refund`, {
                            method: "POST",
                            body: JSON.stringify({
                              amountCents: p.amountCents - p.refundedCents,
                              reason: "Admin refund",
                            }),
                          });
                          toast({ type: "info", title: "Payment refunded" });
                          loadAll();
                        }}
                      >
                        Refund
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === "expenses" && (
        <div className="space-y-4">
          <Card className="p-4">
            <form onSubmit={handleCreateExpense} className="grid grid-cols-1 sm:grid-cols-6 gap-3">
              <Select
                value={expForm.category}
                onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              >
                <option value="Materials">Materials</option>
                <option value="Subcontractor">Subcontractor</option>
                <option value="Fuel">Fuel</option>
                <option value="Equipment">Equipment</option>
                <option value="Other">Other</option>
              </Select>
              <Input
                placeholder="Supplier"
                value={expForm.supplier}
                onChange={(e) => setExpForm({ ...expForm, supplier: e.target.value })}
              />
              <Input
                required
                placeholder="Description *"
                value={expForm.description}
                onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
              />
              <Input
                type="number"
                step="0.01"
                placeholder="Amount $"
                value={expForm.amountDollars}
                onChange={(e) => setExpForm({ ...expForm, amountDollars: e.target.value })}
              />
              <input
                type="file"
                onChange={(e) => setExpReceipt(e.target.files?.[0] || null)}
                className="text-xs self-center"
              />
              <Button type="submit">Add Expense</Button>
            </form>
          </Card>

          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Category / Supplier</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.map((ex) => (
                  <tr key={ex.id}>
                    <td className="px-4 py-3 text-xs">{ex.expenseDate.slice(0, 10)}</td>
                    <td className="px-4 py-3 text-xs">
                      {ex.category} {ex.supplier ? `· ${ex.supplier}` : ""}
                    </td>
                    <td className="px-4 py-3">{ex.description}</td>
                    <td className="px-4 py-3 font-semibold">
                      ${(ex.amountCents / 100).toFixed(2)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={ex.status === "APPROVED" ? "green" : "amber"}>
                        {ex.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === "mileage" && (
        <div className="space-y-4">
          <Card className="p-4">
            <form onSubmit={handleCreateMileage} className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              <Input
                type="date"
                value={milForm.entryDate}
                onChange={(e) => setMilForm({ ...milForm, entryDate: e.target.value })}
              />
              <Input
                required
                placeholder="From address (text)"
                value={milForm.fromAddress}
                onChange={(e) => setMilForm({ ...milForm, fromAddress: e.target.value })}
              />
              <Input
                required
                placeholder="To address (text)"
                value={milForm.toAddress}
                onChange={(e) => setMilForm({ ...milForm, toAddress: e.target.value })}
              />
              <Input
                type="number"
                step="0.1"
                placeholder="Distance (km)"
                value={milForm.distanceKm}
                onChange={(e) => setMilForm({ ...milForm, distanceKm: e.target.value })}
              />
              <Button type="submit">Log Manual Mileage</Button>
            </form>
          </Card>

          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Staff</th>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3">Distance</th>
                  <th className="px-4 py-3">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {mileage.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-3 text-xs">{m.entryDate.slice(0, 10)}</td>
                    <td className="px-4 py-3 text-xs">{m.staff.name}</td>
                    <td className="px-4 py-3 text-xs">
                      {m.fromAddress} → {m.toAddress}
                    </td>
                    <td className="px-4 py-3 text-xs">{m.distanceKm} km</td>
                    <td className="px-4 py-3 font-semibold">
                      ${(m.totalCents / 100).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === "reports" && report && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <a href="/api/accounts/reports?format=csv">
              <Button type="button" variant="outline">
                <Download className="h-4 w-4" /> Export Financial Report CSV
              </Button>
            </a>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              ["Invoiced Revenue", report.summary.totalInvoicedCents],
              ["Payments Received", report.summary.totalPaymentsReceivedCents],
              ["Tax Collected", report.summary.totalTaxCollectedCents],
              ["Net Profit", report.summary.netProfitCents],
            ].map(([label, cents]) => (
              <Card key={String(label)} className="p-4">
                <div className="text-xs text-slate-500">{label}</div>
                <div className="text-2xl font-bold text-navy-900 mt-1">
                  ${((Number(cents) || 0) / 100).toFixed(2)}
                </div>
              </Card>
            ))}
          </div>
          <Card className="p-4 space-y-2">
            <h3 className="text-sm font-semibold text-navy-900">Outstanding Aging</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>Current: ${(report.aging.current / 100).toFixed(2)}</div>
              <div>1-30 days: ${(report.aging.days1to30 / 100).toFixed(2)}</div>
              <div>31-60 days: ${(report.aging.days31to60 / 100).toFixed(2)}</div>
              <div>60+ days: ${(report.aging.days60Plus / 100).toFixed(2)}</div>
            </div>
          </Card>
        </div>
      )}

      <Modal open={newInvOpen} onClose={() => setNewInvOpen(false)} title="Create Invoice">
        <form onSubmit={handleCreateInvoice} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Client *</label>
              <Select
                required
                value={invForm.clientId}
                onChange={(e) => setInvForm({ ...invForm, clientId: e.target.value })}
              >
                <option value="">Select client...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Due Date *</label>
              <Input
                type="date"
                required
                value={invForm.dueDate}
                onChange={(e) => setInvForm({ ...invForm, dueDate: e.target.value })}
              />
            </div>
          </div>
          {invForm.items.map((it, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2">
              <Input
                className="col-span-6"
                required
                placeholder="Description"
                value={it.description}
                onChange={(e) => {
                  const next = [...invForm.items];
                  next[idx].description = e.target.value;
                  setInvForm({ ...invForm, items: next });
                }}
              />
              <Input
                className="col-span-2"
                type="number"
                value={it.quantity}
                onChange={(e) => {
                  const next = [...invForm.items];
                  next[idx].quantity = Number(e.target.value);
                  setInvForm({ ...invForm, items: next });
                }}
              />
              <Input
                className="col-span-4"
                type="number"
                step="0.01"
                value={it.unitPriceDollars}
                onChange={(e) => {
                  const next = [...invForm.items];
                  next[idx].unitPriceDollars = e.target.value;
                  setInvForm({ ...invForm, items: next });
                }}
              />
            </div>
          ))}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewInvOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Invoice</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(payModalInv)}
        onClose={() => setPayModalInv(null)}
        title={`Record Payment — ${payModalInv?.invoiceNumber || ""}`}
      >
        <form onSubmit={handleRecordOfflinePayment} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Amount ($)</label>
            <Input
              type="number"
              step="0.01"
              required
              value={payForm.amountDollars}
              onChange={(e) => setPayForm({ ...payForm, amountDollars: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Method</label>
            <Select
              value={payForm.method}
              onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}
            >
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="EFTPOS">EFTPOS</option>
              <option value="CASH">Cash</option>
              <option value="OTHER">Other</option>
            </Select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Reference</label>
            <Input
              value={payForm.reference}
              onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPayModalInv(null)}>
              Cancel
            </Button>
            <Button type="submit">Save Payment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
