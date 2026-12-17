"use client";

import React, { useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Badge, Button, Card, Input, Select, Textarea } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { AlertTriangle } from "lucide-react";

export function WorkerHazardsClient() {
  const { toast } = useToast();
  const [items, setItems] = useState<
    Array<{
      id: string;
      title: string;
      description: string;
      severity: string;
      status: string;
      photoUrl: string | null;
      createdAt: string;
    }>
  >([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState("MEDIUM");
  const [file, setFile] = useState<File | null>(null);

  async function load() {
    const res = await apiFetch<{ items: typeof items }>("/api/worker/hazards");
    setItems(res.items);
  }

  useEffect(() => {
    load().catch(() => undefined);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const fd = new FormData();
      fd.append("title", title);
      fd.append("description", description);
      fd.append("severity", severity);
      if (file) fd.append("file", file);
      await apiFetch("/api/worker/hazards", { method: "POST", body: fd });
      toast({ type: "success", title: "Issue reported & admin notified" });
      setTitle("");
      setDescription("");
      setFile(null);
      load();
    } catch (err) {
      toast({
        type: "error",
        title: "Report failed",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  return (
    <div className="space-y-6 max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
        <AlertTriangle className="h-5 w-5 text-amber-500" /> Report Issue / Hazard
      </h1>

      <Card className="p-5">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Issue Title *</label>
            <Input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Damaged ladder / exposed wiring on site"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Severity</label>
            <Select value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
              <option value="CRITICAL">Critical</option>
            </Select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Description *</label>
            <Textarea
              required
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Photo (optional, EXIF stripped)</label>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="text-xs"
            />
          </div>
          <Button type="submit">Submit Report</Button>
        </form>
      </Card>

      <div className="space-y-2">
        {items.map((item) => (
          <Card key={item.id} className="p-4 flex items-start justify-between gap-3">
            <div className="text-xs space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm text-navy-900">{item.title}</span>
                <Badge variant={item.severity === "CRITICAL" ? "red" : "amber"}>
                  {item.severity}
                </Badge>
              </div>
              <p className="text-slate-600">{item.description}</p>
              <div className="text-slate-400">
                {new Date(item.createdAt).toLocaleString()}
              </div>
            </div>
            {item.photoUrl && (
              <img src={item.photoUrl} alt={item.title} className="h-16 w-16 rounded object-cover" />
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}
