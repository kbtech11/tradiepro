import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { generateRandomToken, sha256 } from "@/lib/crypto";
import { recordAuditLog } from "@/lib/audit";
import { formatZodError } from "@/lib/utils";

const createKeySchema = z.object({
  name: z.string().min(2, "Key name is required"),
  scopes: z.array(z.string()).default(["leads:write"]),
});

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const keys = await prisma.apiKey.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      keyPrefix: true,
      scopes: true,
      isActive: true,
      lastUsedAt: true,
      revokedAt: true,
      createdAt: true,
    },
  });

  return NextResponse.json({ items: keys });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = createKeySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const rawKey = `tp_live_${generateRandomToken(24)}`;
  const keyPrefix = `${rawKey.slice(0, 12)}••••${rawKey.slice(-4)}`;
  const keyHash = sha256(rawKey);

  const created = await prisma.apiKey.create({
    data: {
      name: parsed.data.name.trim(),
      keyPrefix,
      keyHash,
      scopes: parsed.data.scopes,
      createdById: auth.user.id,
    },
  });

  await recordAuditLog({
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    action: "API_KEY_CREATED",
    entityType: "ApiKey",
    entityId: created.id,
    afterData: { name: created.name, keyPrefix: created.keyPrefix },
  });

  // Raw key returned ONCE upon creation
  return NextResponse.json(
    {
      item: {
        id: created.id,
        name: created.name,
        keyPrefix: created.keyPrefix,
        scopes: created.scopes,
        isActive: created.isActive,
        createdAt: created.createdAt,
      },
      rawKey,
    },
    { status: 201 }
  );
}
