import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/lib/auth";

const { mockPrisma, mockCookies, mockHeaders } = vi.hoisted(() => {
  return {
    mockCookies: vi.fn(),
    mockHeaders: vi.fn(),
    mockPrisma: {
      session: { findUnique: vi.fn(), delete: vi.fn() },
      job: { count: vi.fn(), findUnique: vi.fn() },
      lead: { count: vi.fn(), findUnique: vi.fn() },
      booking: { count: vi.fn(), findUnique: vi.fn() },
      user: { findMany: vi.fn() },
      invoice: { findMany: vi.fn() },
      integration: { findMany: vi.fn() },
    },
  };
});

vi.mock("next/headers", () => ({
  cookies: mockCookies,
  headers: mockHeaders,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

import {
  buildBookingScopeWhere,
  buildClientScopeWhere,
  buildJobScopeWhere,
  buildLeadScopeWhere,
  canStaffAccessRecordOwner,
  canUserAccessJob,
  canUserAccessLead,
} from "@/lib/auth";
import { GET as getJobById } from "@/app/api/jobs/[id]/route";
import { GET as getLeadById } from "@/app/api/crm/leads/[id]/route";
import { GET as getHrStaff } from "@/app/api/hr/staff/route";
import { GET as getAdminIntegrations } from "@/app/api/admin/integrations/route";
import { GET as getAccountsInvoices } from "@/app/api/accounts/invoices/route";

const staffA: SessionUser = {
  id: "staff-a",
  email: "a@tradiepro.local",
  name: "Staff A",
  phone: null,
  avatarKey: null,
  role: "STAFF",
  clientId: null,
  isActive: true,
};

const adminUser: SessionUser = {
  id: "admin-1",
  email: "admin@tradiepro.local",
  name: "Admin",
  phone: null,
  avatarKey: null,
  role: "ADMIN",
  clientId: null,
  isActive: true,
};

const clientUser: SessionUser = {
  id: "client-user-1",
  email: "client@example.com",
  name: "Client One",
  phone: null,
  avatarKey: null,
  role: "CLIENT",
  clientId: "client-1",
  isActive: true,
};

function setSessionFor(user: SessionUser | null) {
  mockCookies.mockResolvedValue({
    get: (name: string) =>
      name === "tp_session" && user ? { value: "raw-session-token" } : undefined,
  });
  mockPrisma.session.findUnique.mockResolvedValue(
    user
      ? {
          id: "sess-1",
          expiresAt: new Date(Date.now() + 60_000),
          user: { ...user, deletedAt: null },
        }
      : null
  );
}

describe("staff data isolation & RBAC", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHeaders.mockResolvedValue(new Headers());
  });

  it("constructs strict object-level scope filters for STAFF vs ADMIN vs CLIENT", () => {
    expect(buildJobScopeWhere(adminUser)).toEqual({ deletedAt: null });
    expect(buildJobScopeWhere(staffA)).toEqual({
      deletedAt: null,
      assignments: { some: { staffId: "staff-a" } },
    });
    expect(buildJobScopeWhere(clientUser)).toEqual({
      deletedAt: null,
      clientId: "client-1",
    });

    expect(buildLeadScopeWhere(staffA)).toEqual({
      deletedAt: null,
      OR: [{ assignedStaffId: "staff-a" }, { createdById: "staff-a" }],
    });
    expect(buildLeadScopeWhere(clientUser)).toEqual({ id: "__forbidden__" });

    expect(buildBookingScopeWhere(staffA)).toEqual({
      deletedAt: null,
      OR: [{ assignedStaffId: "staff-a" }, { createdById: "staff-a" }],
    });
    expect(buildClientScopeWhere(clientUser)).toEqual({
      id: "client-1",
      deletedAt: null,
    });

    expect(canStaffAccessRecordOwner(staffA, ["staff-b"])).toBe(false);
    expect(canStaffAccessRecordOwner(staffA, ["staff-b", "staff-a"])).toBe(true);
  });

  it("blocks Staff A from accessing Staff B's job by URL/API", async () => {
    setSessionFor(staffA);
    mockPrisma.job.count.mockResolvedValue(0);

    const allowed = await canUserAccessJob(staffA, "job-owned-by-staff-b");
    expect(allowed).toBe(false);

    const res = await getJobById(new Request("http://localhost/api/jobs/job-b"), {
      params: Promise.resolve({ id: "job-owned-by-staff-b" }),
    });
    expect(res.status).toBe(404);
    expect(mockPrisma.job.findUnique).not.toHaveBeenCalled();
  });

  it("blocks Staff A from accessing Staff B's lead by URL/API", async () => {
    setSessionFor(staffA);
    mockPrisma.lead.count.mockResolvedValue(0);

    const allowed = await canUserAccessLead(staffA, "lead-owned-by-staff-b");
    expect(allowed).toBe(false);

    const res = await getLeadById(
      new Request("http://localhost/api/crm/leads/lead-b"),
      { params: Promise.resolve({ id: "lead-owned-by-staff-b" }) }
    );
    expect(res.status).toBe(404);
    expect(mockPrisma.lead.findUnique).not.toHaveBeenCalled();
  });

  it("blocks Staff A from all Admin-only HR, Integrations, and Accounts APIs", async () => {
    setSessionFor(staffA);

    const hrRes = await getHrStaff();
    expect(hrRes.status).toBe(403);

    const intRes = await getAdminIntegrations();
    expect(intRes.status).toBe(403);

    const invRes = await getAccountsInvoices(
      new Request("http://localhost/api/accounts/invoices")
    );
    expect(invRes.status).toBe(403);
  });

  it("blocks Client users from CRM leads and internal staff APIs", async () => {
    setSessionFor(clientUser);

    const leadRes = await getLeadById(
      new Request("http://localhost/api/crm/leads/lead-1"),
      { params: Promise.resolve({ id: "lead-1" }) }
    );
    expect(leadRes.status).toBe(403);

    const hrRes = await getHrStaff();
    expect(hrRes.status).toBe(403);
  });
});
