import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { getSignedFileUrl, saveUploadedFile } from "@/lib/storage";
import { StaffDocType } from "@prisma/client";

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const docs = await prisma.staffDocument.findMany({
    where: { deletedAt: null },
    include: {
      staffProfile: {
        include: { user: { select: { id: true, name: true, email: true } } },
      },
    },
    orderBy: [{ expiresAt: "asc" }, { createdAt: "desc" }],
  });

  const items = await Promise.all(
    docs.map(async (d) => ({
      ...d,
      signedUrl: await getSignedFileUrl(d.fileKey, 900, d.fileName),
    }))
  );

  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const formData = await req.formData();
  const file = formData.get("file");
  const staffUserId = String(formData.get("staffUserId") || "");
  const title = String(formData.get("title") || "").trim();
  const rawType = String(formData.get("docType") || "LICENCE").toUpperCase();
  const expiresAtRaw = String(formData.get("expiresAt") || "");

  if (!(file instanceof File) || !staffUserId || !title) {
    return NextResponse.json(
      { error: "Staff member, title, and file are required" },
      { status: 400 }
    );
  }

  const profile = await prisma.staffProfile.upsert({
    where: { userId: staffUserId },
    update: {},
    create: { userId: staffUserId },
  });

  const saved = await saveUploadedFile({
    buffer: Buffer.from(await file.arrayBuffer()),
    originalName: file.name,
    mimeType: file.type || "application/octet-stream",
    folder: `staff-docs/${staffUserId}`,
  });

  const docType = Object.values(StaffDocType).includes(rawType as StaffDocType)
    ? (rawType as StaffDocType)
    : StaffDocType.OTHER;

  const doc = await prisma.staffDocument.create({
    data: {
      staffProfileId: profile.id,
      title,
      docType,
      fileKey: saved.fileKey,
      fileName: saved.fileName,
      mimeType: saved.mimeType,
      fileSize: saved.fileSize,
      expiresAt: expiresAtRaw ? new Date(expiresAtRaw) : null,
      uploadedById: auth.user.id,
    },
  });

  return NextResponse.json({ item: doc }, { status: 201 });
}
