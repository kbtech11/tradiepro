import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { runPeriodicMaintenanceTick } from "@/lib/queue";

async function authorizeCron(req: Request): Promise<boolean> {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  const headerSecret = req.headers.get("x-cron-secret");

  if (cronSecret) {
    if (headerSecret === cronSecret || authHeader === `Bearer ${cronSecret}`) {
      return true;
    }
  }

  const user = await getSessionUser();
  return user?.role === "ADMIN";
}

export async function POST(req: Request) {
  if (!(await authorizeCron(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runPeriodicMaintenanceTick();
  return NextResponse.json({ ok: true, ...result });
}

export async function GET(req: Request) {
  if (!(await authorizeCron(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runPeriodicMaintenanceTick();
  return NextResponse.json({ ok: true, ...result });
}
