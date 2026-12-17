"use client";

import React, { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client-api";
import { Badge, Button, Card, Input, Select } from "@/components/ui/primitives";

interface AuditItem {
  id: string;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string;
  ipAddress: string | null;
  createdAt: string;
}

export function AuditLogClient() {
  const [items, setItems] = useState<AuditItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [entityType, setEntityType] = useState("");

  async function load() {
    const qs = new URLSearchParams({
      page: String(page),
      pageSize: "25",
      ...(search ? { search } : {}),
      ...(entityType ? { entityType } : {}),
    });
    const res = await apiFetch<{ items: AuditItem[]; total: number }>(
      `/api/admin/audit-log?${qs.toString()}`
    );
    setItems(res.items);
    setTotal(res.total);
  }

  useEffect(() => {
    load().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, entityType]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-navy-900">Audit Log</h1>
        <p className="text-sm text-slate-500">
          Immutable log of status, security, integration, and financial events.
        </p>
      </div>

      <Card className="p-4 flex flex-wrap gap-3 items-center">
        <Input
          placeholder="Search action, actor email, entity ID..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
        <Select
          value={entityType}
          onChange={(e) => {
            setPage(1);
            setEntityType(e.target.value);
          }}
          className="max-w-[180px]"
        >
          <option value="">All entities</option>
          <option value="User">User</option>
          <option value="Lead">Lead</option>
          <option value="Booking">Booking</option>
          <option value="Job">Job</option>
          <option value="Quote">Quote</option>
          <option value="Invoice">Invoice</option>
          <option value="Payment">Payment</option>
          <option value="PayRun">PayRun</option>
          <option value="Integration">Integration</option>
        </Select>
        <Button type="button" onClick={() => { setPage(1); load(); }}>
          Filter
        </Button>
      </Card>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Entity</th>
              <th className="px-4 py-3">IP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">
                  No audit events found.
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                    {new Date(item.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5 text-xs">{item.actorEmail || "System"}</td>
                  <td className="px-4 py-2.5">
                    <Badge variant="navy">{item.action}</Badge>
                  </td>
                  <td className="px-4 py-2.5 text-xs font-mono">
                    {item.entityType} ({item.entityId.slice(0, 12)})
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">
                    {item.ipAddress || "—"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>Total events: {total}</span>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={page * 25 >= total}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
