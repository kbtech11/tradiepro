import { NextResponse } from "next/server";
import { requireAuth, verifyCsrfRequest } from "@/lib/auth";
import { getSignedFileUrl, saveUploadedFile } from "@/lib/storage";

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAuth(["ADMIN", "STAFF"]);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const folder = String(formData.get("folder") || "uploads");
    const isImageOnly = formData.get("imageOnly") === "true";

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const saved = await saveUploadedFile({
      buffer,
      originalName: file.name,
      mimeType: file.type || "application/octet-stream",
      folder,
      isImageOnly,
    });

    const signedUrl = await getSignedFileUrl(
      saved.fileKey,
      900,
      saved.fileName
    );

    return NextResponse.json({ ...saved, signedUrl });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "File upload failed";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
