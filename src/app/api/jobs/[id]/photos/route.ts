import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  canUserAccessJob,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import { getSignedFileUrl, saveUploadedFile } from "@/lib/storage";
import { JobPhotoType } from "@prisma/client";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!(await canUserAccessJob(auth.user, id))) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  try {
    const formData = await req.formData();
    const files = formData.getAll("files");
    const single = formData.get("file");
    const uploadFiles = (files.length > 0 ? files : single ? [single] : []).filter(
      (f): f is File => f instanceof File
    );

    if (uploadFiles.length === 0) {
      return NextResponse.json({ error: "No image file provided" }, { status: 400 });
    }

    const rawType = String(formData.get("photoType") || "BEFORE").toUpperCase();
    const photoType = Object.values(JobPhotoType).includes(rawType as JobPhotoType)
      ? (rawType as JobPhotoType)
      : JobPhotoType.BEFORE;
    const caption = String(formData.get("caption") || "").trim() || null;

    const created = [];
    for (const file of uploadFiles) {
      const buffer = Buffer.from(await file.arrayBuffer());
      // saveUploadedFile automatically strips EXIF & GPS tags via sharp!
      const saved = await saveUploadedFile({
        buffer,
        originalName: file.name,
        mimeType: file.type || "image/jpeg",
        folder: `jobs/${id}`,
        isImageOnly: true,
      });

      const photo = await prisma.jobPhoto.create({
        data: {
          jobId: id,
          photoType,
          fileKey: saved.fileKey,
          fileName: saved.fileName,
          mimeType: saved.mimeType,
          fileSize: saved.fileSize,
          caption,
          clientVisible: true,
          uploadedById: auth.user.id,
        },
        include: {
          uploadedBy: { select: { id: true, name: true } },
        },
      });
      const signedUrl = await getSignedFileUrl(photo.fileKey, 1800, photo.fileName);
      created.push({ ...photo, signedUrl });
    }

    return NextResponse.json({ items: created }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Photo upload failed";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
