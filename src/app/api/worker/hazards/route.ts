import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { getSignedFileUrl, saveUploadedFile } from "@/lib/storage";
import { notifyAdmins } from "@/lib/notifications";
import { HazardSeverity } from "@prisma/client";

export async function GET() {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const where =
    auth.user.role === "ADMIN" ? {} : { reportedById: auth.user.id };

  const items = await prisma.hazardReport.findMany({
    where,
    include: {
      job: { select: { id: true, jobNumber: true, title: true } },
      reportedBy: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const withUrls = await Promise.all(
    items.map(async (item) => ({
      ...item,
      photoUrl: item.photoFileKey
        ? await getSignedFileUrl(item.photoFileKey, 900, item.photoFileName || "hazard.jpg")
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

  const formData = await req.formData();
  const title = String(formData.get("title") || "").trim();
  const description = String(formData.get("description") || "").trim();
  const rawSeverity = String(formData.get("severity") || "MEDIUM").toUpperCase();
  const jobId = String(formData.get("jobId") || "").trim() || null;
  const file = formData.get("file");

  if (!title || !description) {
    return NextResponse.json(
      { error: "Title and description are required" },
      { status: 400 }
    );
  }

  let photoFileKey: string | null = null;
  let photoFileName: string | null = null;

  if (file instanceof File && file.size > 0) {
    const saved = await saveUploadedFile({
      buffer: Buffer.from(await file.arrayBuffer()),
      originalName: file.name,
      mimeType: file.type || "image/jpeg",
      folder: "hazards",
      isImageOnly: true,
    });
    photoFileKey = saved.fileKey;
    photoFileName = saved.fileName;
  }

  const severity = Object.values(HazardSeverity).includes(rawSeverity as HazardSeverity)
    ? (rawSeverity as HazardSeverity)
    : HazardSeverity.MEDIUM;

  const created = await prisma.hazardReport.create({
    data: {
      jobId,
      reportedById: auth.user.id,
      title,
      description,
      severity,
      photoFileKey,
      photoFileName,
    },
  });

  await notifyAdmins({
    type: "HAZARD_REPORTED",
    title: `[${severity}] Issue Reported by ${auth.user.name}`,
    message: `${title}: ${description.slice(0, 120)}`,
    linkUrl: "/hr",
    sendEmail: true,
  }).catch(() => undefined);

  return NextResponse.json({ item: created }, { status: 201 });
}
