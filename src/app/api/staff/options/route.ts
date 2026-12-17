import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin } from "@/lib/auth";

export async function GET() {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  // Staff can ONLY see themselves in dropdowns to enforce strict isolation
  if (auth.user.role === "STAFF") {
    return NextResponse.json({
      items: [{ id: auth.user.id, name: auth.user.name, role: auth.user.role }],
    });
  }

  const items = await prisma.user.findMany({
    where: {
      isActive: true,
      deletedAt: null,
      role: { in: ["ADMIN", "STAFF"] },
    },
    select: { id: true, name: true, role: true },
    orderBy: { name: "asc" },
  });

  return NextResponse.json({ items });
}
