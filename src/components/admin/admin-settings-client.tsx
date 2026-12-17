"use client";

import React, { useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Button, Card, Input, Select, Badge } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { Plus, Save } from "lucide-react";

interface ServiceTypeItem {
  id: string;
  name: string;
  description: string | null;
  defaultDurationMinutes: number;
  defaultPriceCents: number;
  isActive: boolean;
  sortOrder: number;
}

export function AdminSettingsClient() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [company, setCompany] = useState({
    companyName: "",
    tradingName: "",
    registrationNumber: "",
    phone: "",
    email: "",
    website: "",
    address: "",
    physicalAddressFooter: "",
  });

  const [localization, setLocalization] = useState({
    currency: "AUD",
    currencySymbol: "$",
    taxName: "GST",
    taxRatePercent: 10,
    timezone: "Australia/Sydney",
    dateFormat: "DD/MM/YYYY" as "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD",
  });

  const [mileageRateCents, setMileageRateCents] = useState(85);
  const [notifications, setNotifications] = useState({
    notifyOnNewLead: true,
    notifyOnAssignment: true,
    notifyOnReschedule: true,
    notifyOnCancel: true,
    notifyOnQuoteAccepted: true,
    notifyOnPaymentReceived: true,
    notifyOnDocumentExpiryDays: 30,
    notifyOnFollowUpDue: true,
  });

  const [serviceTypes, setServiceTypes] = useState<ServiceTypeItem[]>([]);
  const [newService, setNewService] = useState({
    name: "",
    description: "",
    defaultDurationMinutes: 60,
    defaultPriceDollars: "0",
  });

  async function loadAll() {
    setLoading(true);
    try {
      const data = await apiFetch<{
        settings: Record<string, unknown>;
        serviceTypes: ServiceTypeItem[];
      }>("/api/admin/settings");
      if (data.settings.company_profile) {
        setCompany((prev) => ({
          ...prev,
          ...(data.settings.company_profile as typeof prev),
        }));
      }
      if (data.settings.localization) {
        setLocalization((prev) => ({
          ...prev,
          ...(data.settings.localization as typeof prev),
        }));
      }
      if (data.settings.mileage_settings) {
        const m = data.settings.mileage_settings as { rateCentsPerKm?: number };
        setMileageRateCents(m.rateCentsPerKm ?? 85);
      }
      if (data.settings.notification_settings) {
        setNotifications((prev) => ({
          ...prev,
          ...(data.settings.notification_settings as typeof prev),
        }));
      }
      setServiceTypes(data.serviceTypes);
    } catch (err) {
      toast({
        type: "error",
        title: "Failed to load settings",
        description: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({
          company_profile: company,
          localization: {
            ...localization,
            taxRatePercent: Number(localization.taxRatePercent),
          },
          mileage_settings: {
            rateCentsPerKm: Number(mileageRateCents),
          },
          notification_settings: {
            ...notifications,
            notifyOnDocumentExpiryDays: Number(
              notifications.notifyOnDocumentExpiryDays
            ),
          },
        }),
      });
      toast({ type: "success", title: "Settings saved" });
    } catch (err) {
      toast({
        type: "error",
        title: "Could not save settings",
        description: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleAddServiceType(e: React.FormEvent) {
    e.preventDefault();
    if (!newService.name.trim()) return;
    try {
      await apiFetch("/api/admin/service-types", {
        method: "POST",
        body: JSON.stringify({
          name: newService.name,
          description: newService.description || null,
          defaultDurationMinutes: Number(newService.defaultDurationMinutes) || 60,
          defaultPriceCents: Math.round(
            (Number(newService.defaultPriceDollars) || 0) * 100
          ),
          isActive: true,
          sortOrder: serviceTypes.length + 1,
        }),
      });
      toast({ type: "success", title: "Service type added" });
      setNewService({
        name: "",
        description: "",
        defaultDurationMinutes: 60,
        defaultPriceDollars: "0",
      });
      loadAll();
    } catch (err) {
      toast({
        type: "error",
        title: "Failed to add service type",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  async function toggleServiceType(st: ServiceTypeItem) {
    try {
      await apiFetch("/api/admin/service-types", {
        method: "PUT",
        body: JSON.stringify({ ...st, isActive: !st.isActive }),
      });
      loadAll();
    } catch (err) {
      toast({
        type: "error",
        title: "Failed to update service type",
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  if (loading) {
    return <div className="text-sm text-slate-500 p-6">Loading settings...</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-navy-900">Admin Settings</h1>
        <p className="text-sm text-slate-500">
          Configure company profile, tax & currency, service types, and notifications.
        </p>
      </div>

      <form onSubmit={handleSaveSettings} className="space-y-6">
        <Card className="p-5 space-y-4">
          <h2 className="text-base font-semibold text-navy-900">Company Profile</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Company Legal Name
              </label>
              <Input
                required
                value={company.companyName}
                onChange={(e) => setCompany({ ...company, companyName: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                ABN / Registration Number
              </label>
              <Input
                value={company.registrationNumber}
                onChange={(e) =>
                  setCompany({ ...company, registrationNumber: e.target.value })
                }
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Phone
              </label>
              <Input
                value={company.phone}
                onChange={(e) => setCompany({ ...company, phone: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Email
              </label>
              <Input
                type="email"
                value={company.email}
                onChange={(e) => setCompany({ ...company, email: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Website
              </label>
              <Input
                value={company.website}
                onChange={(e) => setCompany({ ...company, website: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Street Address (used on invoices & marketing footer)
              </label>
              <Input
                value={company.address}
                onChange={(e) => setCompany({ ...company, address: e.target.value })}
              />
            </div>
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <h2 className="text-base font-semibold text-navy-900">
            Currency, Tax, Timezone & Mileage
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Currency Code
              </label>
              <Input
                value={localization.currency}
                maxLength={3}
                onChange={(e) =>
                  setLocalization({
                    ...localization,
                    currency: e.target.value.toUpperCase(),
                  })
                }
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tax Name
              </label>
              <Input
                value={localization.taxName}
                onChange={(e) =>
                  setLocalization({ ...localization, taxName: e.target.value })
                }
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Default Tax Rate (%)
              </label>
              <Input
                type="number"
                step="0.1"
                value={localization.taxRatePercent}
                onChange={(e) =>
                  setLocalization({
                    ...localization,
                    taxRatePercent: Number(e.target.value),
                  })
                }
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Company Timezone
              </label>
              <Input
                value={localization.timezone}
                onChange={(e) =>
                  setLocalization({ ...localization, timezone: e.target.value })
                }
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Date Format
              </label>
              <Select
                value={localization.dateFormat}
                onChange={(e) =>
                  setLocalization({
                    ...localization,
                    dateFormat: e.target.value as typeof localization.dateFormat,
                  })
                }
              >
                <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Mileage Reimbursement Rate (cents / km)
              </label>
              <Input
                type="number"
                value={mileageRateCents}
                onChange={(e) => setMileageRateCents(Number(e.target.value))}
              />
            </div>
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <h2 className="text-base font-semibold text-navy-900">
            Notification Preferences
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
            {[
              ["notifyOnNewLead", "Notify on new lead"],
              ["notifyOnAssignment", "Notify staff on job assignment"],
              ["notifyOnReschedule", "Notify on booking reschedule"],
              ["notifyOnCancel", "Notify on booking cancellation"],
              ["notifyOnQuoteAccepted", "Notify on quote accepted"],
              ["notifyOnPaymentReceived", "Notify on payment received"],
              ["notifyOnFollowUpDue", "Notify on follow-up tasks due"],
            ].map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(notifications[key as keyof typeof notifications])}
                  onChange={(e) =>
                    setNotifications({
                      ...notifications,
                      [key]: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300"
                />
                <span className="text-xs text-slate-700">{label}</span>
              </label>
            ))}
          </div>
          <div className="max-w-xs">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Staff Document Expiry Alert Window (days before expiry)
            </label>
            <Input
              type="number"
              value={notifications.notifyOnDocumentExpiryDays}
              onChange={(e) =>
                setNotifications({
                  ...notifications,
                  notifyOnDocumentExpiryDays: Number(e.target.value),
                })
              }
            />
          </div>
          <div className="pt-2">
            <Button type="submit" disabled={saving}>
              <Save className="h-4 w-4" />
              {saving ? "Saving..." : "Save Settings"}
            </Button>
          </div>
        </Card>
      </form>

      <Card className="p-5 space-y-4">
        <h2 className="text-base font-semibold text-navy-900">Service Types</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="py-2 pr-4">Name</th>
                <th className="py-2 pr-4">Duration</th>
                <th className="py-2 pr-4">Default Price</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {serviceTypes.map((st) => (
                <tr key={st.id}>
                  <td className="py-2.5 pr-4 font-medium">
                    <div>{st.name}</div>
                    {st.description && (
                      <div className="text-xs text-slate-500">{st.description}</div>
                    )}
                  </td>
                  <td className="py-2.5 pr-4 text-xs">{st.defaultDurationMinutes} mins</td>
                  <td className="py-2.5 pr-4 text-xs">
                    ${(st.defaultPriceCents / 100).toFixed(2)}
                  </td>
                  <td className="py-2.5 pr-4">
                    <Badge variant={st.isActive ? "green" : "slate"}>
                      {st.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </td>
                  <td className="py-2.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => toggleServiceType(st)}
                    >
                      {st.isActive ? "Disable" : "Enable"}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form
          onSubmit={handleAddServiceType}
          className="grid grid-cols-1 sm:grid-cols-5 gap-3 pt-3 border-t border-slate-100"
        >
          <Input
            required
            placeholder="Service name"
            value={newService.name}
            onChange={(e) => setNewService({ ...newService, name: e.target.value })}
          />
          <Input
            placeholder="Description"
            value={newService.description}
            onChange={(e) =>
              setNewService({ ...newService, description: e.target.value })
            }
          />
          <Input
            type="number"
            placeholder="Minutes"
            value={newService.defaultDurationMinutes}
            onChange={(e) =>
              setNewService({
                ...newService,
                defaultDurationMinutes: Number(e.target.value),
              })
            }
          />
          <Input
            type="number"
            step="0.01"
            placeholder="Default Price ($)"
            value={newService.defaultPriceDollars}
            onChange={(e) =>
              setNewService({
                ...newService,
                defaultPriceDollars: e.target.value,
              })
            }
          />
          <Button type="submit">
            <Plus className="h-4 w-4" /> Add Service
          </Button>
        </form>
      </Card>
    </div>
  );
}
