import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { getSignedFileUrl, saveUploadedFile } from "@/lib/storage";

export async function GET(req: Request) {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const folder = url.searchParams.get("folder")?.trim() || "";
  const search = url.searchParams.get("search")?.trim() || "";

  const items = await prisma.documentRecord.findMany({
    where: {
      deletedAt: null,
      ...(folder ? { folder } : {}),
      ...(auth.user.role === "STAFF"
        ? {
            isStaffConfidential: false,
            OR: [{ staffId: auth.user.id }, { createdById: auth.user.id }],
          }
        : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" as const } },
              { folder: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    },
    include: {
      client: { select: { id: true, name: true } },
      job: { select: { id: true, jobNumber: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const withUrls = await Promise.all(
    items.map(async (d) => ({
      ...d,
      signedUrl: d.fileKey
        ? await getSignedFileUrl(d.fileKey, 900, d.fileName || d.title)
        : null,
    }))
  );

  return NextResponse.json({ items: withUrls });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data")) {
    const fd = await req.formData();
    const file = fd.get("file");
    const title = String(fd.get("title") || "").trim();
    const folder = String(fd.get("folder") || "General").trim();
    const category = String(fd.get("category") || "GENERAL").trim();
    const clientId = String(fd.get("clientId") || "").trim() || null;
    const jobId = String(fd.get("jobId") || "").trim() || null;
    const isStaffConfidential =
      auth.user.role === "ADMIN" && fd.get("isStaffConfidential") === "true";

    if (!(file instanceof File) || !title) {
      return NextResponse.json(
        { error: "Title and file are required" },
        { status: 400 }
      );
    }

    const saved = await saveUploadedFile({
      buffer: Buffer.from(await file.arrayBuffer()),
      originalName: file.name,
      mimeType: file.type || "application/octet-stream",
      folder: `documents/${folder}`,
    });

    const doc = await prisma.documentRecord.create({
      data: {
        title,
        folder,
        category,
        clientId,
        jobId,
        isStaffConfidential,
        fileKey: saved.fileKey,
        fileName: saved.fileName,
        mimeType: saved.mimeType,
        fileSize: saved.fileSize,
        createdById: auth.user.id,
      },
    });

    return NextResponse.json({ item: doc }, { status: 201 });
  }

  const body = (await req.json()) as {
    title: string;
    folder?: string;
    category?: string;
    clientId?: string | null;
    jobId?: string | null;
    renderedHtml?: string;
    isStaffConfidential?: boolean;
  };
  if (!body.title) {
    return NextResponse.json({ error: "Title is required" }, { status: 400 });
  }

  const doc = await prisma.documentRecord.create({
    data: {
      title: body.title,
      folder: body.folder || "Agreements",
      category: body.category || "SERVICE_AGREEMENT",
      clientId: body.clientId || null,
      jobId: body.jobId || null,
      renderedHtml: body.renderedHtml || null,
      isStaffConfidential:
        auth.user.role === "ADMIN" ? Boolean(body.isStaffConfidential) : false,
      createdById: auth.user.id,
    },
  });

  return NextResponse.json({ item: doc }, { status: 201 });
}
