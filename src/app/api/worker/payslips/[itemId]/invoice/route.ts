import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { saveUploadedFile } from "@/lib/storage";

export async function POST(
  req: Request,
  context: { params: Promise<{ itemId: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { itemId } = await context.params;
  const item = await prisma.payItem.findUnique({ where: { id: itemId } });
  if (!item || item.staffId !== auth.user.id) {
    return NextResponse.json({ error: "Pay item not found" }, { status: 404 });
  }

  const formData = await req.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Invoice file is required" }, { status: 400 });
  }

  const saved = await saveUploadedFile({
    buffer: Buffer.from(await file.arrayBuffer()),
    originalName: file.name,
    mimeType: file.type || "application/pdf",
    folder: `contractor-invoices/${auth.user.id}`,
  });

  const updated = await prisma.payItem.update({
    where: { id: itemId },
    data: {
      contractorInvoiceFileKey: saved.fileKey,
      contractorInvoiceFileName: saved.fileName,
    },
  });

  return NextResponse.json({ item: updated });
}
