"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Briefcase,
  UserCheck,
  Calendar,
  DollarSign,
  FileText,
  Megaphone,
  Settings,
  Plug,
  ShieldCheck,
  Bell,
  Search,
  LogOut,
  Menu,
  X,
  HardHat,
  Smartphone,
  AlertTriangle,
  Globe,
} from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import type { UserRole } from "@prisma/client";

export interface ShellUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  clientId: string | null;
}

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass?: string;
}

const ADMIN_NAV: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, accentClass: "text-sky-400" },
  { label: "CRM & Leads", href: "/crm", icon: UserCheck, accentClass: "text-teal-400" },
  { label: "Booking Calendar", href: "/calendar", icon: Calendar, accentClass: "text-teal-400" },
  { label: "Jobs", href: "/jobs", icon: Briefcase, accentClass: "text-purple-400" },
  { label: "HR & Payroll", href: "/hr", icon: Users, accentClass: "text-emerald-400" },
  { label: "Accounts", href: "/accounts", icon: DollarSign, accentClass: "text-red-400" },
  { label: "Agreements & Quotes", href: "/documents", icon: FileText, accentClass: "text-amber-400" },
  { label: "Marketing & Follow-Ups", href: "/marketing", icon: Megaphone, accentClass: "text-violet-400" },
  { label: "Integrations", href: "/admin/integrations", icon: Plug, accentClass: "text-slate-300" },
  { label: "Settings", href: "/admin/settings", icon: Settings, accentClass: "text-slate-300" },
  { label: "Audit Log", href: "/admin/audit-log", icon: ShieldCheck, accentClass: "text-slate-300" },
];

const STAFF_NAV: NavItem[] = [
  { label: "My Day (PWA)", href: "/worker", icon: Smartphone, accentClass: "text-purple-400" },
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, accentClass: "text-sky-400" },
  { label: "My Jobs", href: "/jobs", icon: Briefcase, accentClass: "text-purple-400" },
  { label: "My CRM", href: "/crm", icon: UserCheck, accentClass: "text-teal-400" },
  { label: "My Calendar", href: "/calendar", icon: Calendar, accentClass: "text-teal-400" },
  { label: "My HR & Payslips", href: "/worker/hr", icon: Users, accentClass: "text-emerald-400" },
  { label: "Report Hazard", href: "/worker/hazards", icon: AlertTriangle, accentClass: "text-amber-400" },
  { label: "My Profile", href: "/worker/profile", icon: Settings, accentClass: "text-slate-300" },
];

const CLIENT_NAV: NavItem[] = [
  { label: "Client Portal", href: "/portal", icon: Globe, accentClass: "text-orange-400" },
];

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  linkUrl: string | null;
  isRead: boolean;
  createdAt: string;
}

interface SearchHit {
  type: string;
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

export function AppShell({
  user,
  companyName,
  children,
}: {
  user: ShellUser;
  companyName?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);

  const navItems =
    user.role === "ADMIN"
      ? ADMIN_NAV
      : user.role === "STAFF"
      ? STAFF_NAV
      : CLIENT_NAV;

  useEffect(() => {
    let active = true;
    apiFetch<{ items: NotificationItem[]; unreadCount: number }>("/api/notifications")
      .then((res) => {
        if (!active) return;
        setNotifications(res.items);
        setUnreadCount(res.unreadCount);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [pathname]);

  useEffect(() => {
    if (searchQuery.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch<{ results: SearchHit[] }>(
        `/api/search?q=${encodeURIComponent(searchQuery.trim())}`
      )
        .then((res) => {
          setSearchResults(res.results);
          setSearchOpen(true);
        })
        .catch(() => undefined);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  async function handleLogout() {
    await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.push("/login");
    router.refresh();
  }

  async function markAllRead() {
    await apiFetch("/api/notifications", { method: "POST" }).catch(() => undefined);
    setUnreadCount(0);
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  }

  return (
    <div className="min-h-screen flex bg-[#f4f6fa] text-slate-900">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 w-64 bg-navy-900 text-white flex flex-col transition-transform lg:static lg:translate-x-0",
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="flex items-center justify-between px-4 py-4 border-b border-navy-800">
          <Link href={user.role === "CLIENT" ? "/portal" : "/dashboard"} className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy-700 text-white shadow">
              <HardHat className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight">TradiePro</div>
              <div className="text-[11px] text-slate-300 truncate max-w-[140px]">
                {companyName || "Management Platform"}
              </div>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden rounded p-1 text-slate-300 hover:bg-navy-800"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href ||
              (item.href !== "/dashboard" &&
                item.href !== "/worker" &&
                item.href !== "/portal" &&
                pathname.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setSidebarOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-navy-700 text-white shadow-sm"
                    : "text-slate-300 hover:bg-navy-800/70 hover:text-white"
                )}
              >
                <Icon className={cn("h-4 w-4 shrink-0", item.accentClass)} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-navy-800 p-3">
          <div className="rounded-lg bg-navy-800/60 px-3 py-2.5">
            <div className="text-xs font-semibold text-white truncate">{user.name}</div>
            <div className="text-[11px] text-slate-300 truncate">{user.email}</div>
            <div className="mt-1 inline-block rounded bg-navy-700 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sky-200">
              {user.role}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-navy-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-navy-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:px-6">
          <div className="flex items-center gap-3 flex-1 max-w-xl">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => searchResults.length > 0 && setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
                placeholder="Search jobs, leads, clients, bookings..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-navy-600 focus:bg-white focus:outline-none"
              />
              {searchOpen && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 mt-1 rounded-lg border border-slate-200 bg-white shadow-xl z-50 divide-y divide-slate-100 max-h-80 overflow-y-auto">
                  {searchResults.map((hit) => (
                    <Link
                      key={`${hit.type}-${hit.id}`}
                      href={hit.href}
                      className="flex items-center justify-between px-3.5 py-2.5 hover:bg-slate-50 text-sm"
                    >
                      <div>
                        <div className="font-medium text-slate-900">{hit.title}</div>
                        <div className="text-xs text-slate-500">{hit.subtitle}</div>
                      </div>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        {hit.type}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                    <span className="text-xs font-semibold text-slate-800">
                      Notifications
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="text-xs text-navy-700 hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        No notifications yet.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          onClick={async () => {
                            if (!n.isRead) {
                              await apiFetch(`/api/notifications/${n.id}/read`, {
                                method: "POST",
                              }).catch(() => undefined);
                            }
                            setNotifOpen(false);
                            if (n.linkUrl) router.push(n.linkUrl);
                          }}
                          className={cn(
                            "cursor-pointer px-4 py-3 text-xs hover:bg-slate-50",
                            !n.isRead && "bg-sky-50/60"
                          )}
                        >
                          <div className="font-semibold text-slate-900">{n.title}</div>
                          <div className="mt-0.5 text-slate-600">{n.message}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
