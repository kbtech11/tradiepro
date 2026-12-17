import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { getSignedFileUrl, saveUploadedFile } from "@/lib/storage";
import { StaffDocType } from "@prisma/client";

export async function GET() {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const profile = await prisma.staffProfile.findUnique({
    where: { userId: auth.user.id },
    include: {
      documents: {
        where: { deletedAt: null },
        orderBy: { expiresAt: "asc" },
      },
    },
  });

  const items = await Promise.all(
    (profile?.documents || []).map(async (d) => ({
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
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const formData = await req.formData();
  const file = formData.get("file");
  const title = String(formData.get("title") || "").trim();
  const rawType = String(formData.get("docType") || "LICENCE").toUpperCase();
  const expiresAtRaw = String(formData.get("expiresAt") || "");

  if (!(file instanceof File) || !title) {
    return NextResponse.json(
      { error: "Title and file are required" },
      { status: 400 }
    );
  }

  const profile = await prisma.staffProfile.upsert({
    where: { userId: auth.user.id },
    update: {},
    create: { userId: auth.user.id },
  });

  const saved = await saveUploadedFile({
    buffer: Buffer.from(await file.arrayBuffer()),
    originalName: file.name,
    mimeType: file.type || "application/octet-stream",
    folder: `staff-docs/${auth.user.id}`,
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
