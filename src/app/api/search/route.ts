import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  buildBookingScopeWhere,
  buildClientScopeWhere,
  buildJobScopeWhere,
  buildLeadScopeWhere,
  requireAuth,
} from "@/lib/auth";

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() || "";
  if (q.length < 2) {
    return NextResponse.json({ results: [] });
  }

  const user = auth.user;
  const [jobs, leads, clients, bookings] = await Promise.all([
    prisma.job.findMany({
      where: {
        ...buildJobScopeWhere(user),
        OR: [
          { jobNumber: { contains: q, mode: "insensitive" } },
          { title: { contains: q, mode: "insensitive" } },
          { siteAddress: { contains: q, mode: "insensitive" } },
        ],
      },
      select: { id: true, jobNumber: true, title: true, status: true },
      take: 5,
    }),
    user.role === "CLIENT"
      ? Promise.resolve([])
      : prisma.lead.findMany({
          where: {
            ...buildLeadScopeWhere(user),
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
            ],
          },
          select: { id: true, name: true, status: true },
          take: 5,
        }),
    prisma.client.findMany({
      where: {
        ...buildClientScopeWhere(user),
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { email: { contains: q, mode: "insensitive" } },
        ],
      },
      select: { id: true, name: true, email: true },
      take: 5,
    }),
    prisma.booking.findMany({
      where: {
        ...buildBookingScopeWhere(user),
        OR: [
          { bookingNumber: { contains: q, mode: "insensitive" } },
          { name: { contains: q, mode: "insensitive" } },
        ],
      },
      select: { id: true, bookingNumber: true, name: true, startTime: true },
      take: 5,
    }),
  ]);

  const results = [
    ...jobs.map((j) => ({
      type: "Job",
      id: j.id,
      title: `${j.jobNumber} — ${j.title}`,
      subtitle: j.status,
      href: user.role === "CLIENT" ? `/portal/jobs/${j.id}` : `/jobs/${j.id}`,
    })),
    ...leads.map((l) => ({
      type: "Lead",
      id: l.id,
      title: l.name,
      subtitle: l.status,
      href: `/crm?lead=${l.id}`,
    })),
    ...clients.map((c) => ({
      type: "Client",
      id: c.id,
      title: c.name,
      subtitle: c.email || "Client",
      href: `/crm?client=${c.id}`,
    })),
    ...bookings.map((b) => ({
      type: "Booking",
      id: b.id,
      title: `${b.bookingNumber} — ${b.name}`,
      subtitle: new Date(b.startTime).toLocaleDateString(),
      href: `/calendar`,
    })),
  ];

  return NextResponse.json({ results });
}
