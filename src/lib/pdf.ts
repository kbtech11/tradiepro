import PDFDocument from "pdfkit";
import { prisma } from "./prisma";
import { formatCurrency } from "./timezone";

export async function getDefaultLetterhead() {
  const lh = await prisma.letterhead.findFirst({ where: { isDefault: true } });
  return lh;
}

function renderPdfBuffer(build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    build(doc);
    doc.end();
  });
}

function drawLetterheadHeader(
  doc: PDFKit.PDFDocument,
  title: string,
  subtitle: string,
  letterhead: {
    companyName: string;
    registrationNumber?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    primaryColor?: string | null;
  } | null
) {
  const brandColor = letterhead?.primaryColor || "#0c203e";
  doc.rect(0, 0, doc.page.width, 88).fill(brandColor);

  doc
    .fillColor("#ffffff")
    .fontSize(18)
    .font("Helvetica-Bold")
    .text(letterhead?.companyName || "TradiePro Services", 48, 24);

  doc
    .fontSize(9)
    .font("Helvetica")
    .text(
      [
        letterhead?.registrationNumber ? `ABN/Reg: ${letterhead.registrationNumber}` : "",
        letterhead?.phone || "",
        letterhead?.email || "",
      ]
        .filter(Boolean)
        .join("  |  "),
      48,
      48
    );

  if (letterhead?.address) {
    doc.text(letterhead.address, 48, 62);
  }

  doc
    .fontSize(16)
    .font("Helvetica-Bold")
    .text(title, 350, 26, { align: "right", width: 197 });
  doc
    .fontSize(10)
    .font("Helvetica")
    .text(subtitle, 350, 48, { align: "right", width: 197 });

  doc.fillColor("#0f172a");
  doc.y = 108;
}

export async function generateInvoicePdf(invoiceId: string): Promise<Buffer> {
  const [invoice, letterhead] = await Promise.all([
    prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: {
        client: true,
        items: { orderBy: { sortOrder: "asc" } },
        payments: { where: { status: "SUCCEEDED" } },
      },
    }),
    getDefaultLetterhead(),
  ]);

  if (!invoice) throw new Error("Invoice not found");

  return renderPdfBuffer((doc) => {
    drawLetterheadHeader(
      doc,
      invoice.invoiceType === "CREDIT_NOTE" ? "CREDIT NOTE" : "TAX INVOICE",
      invoice.invoiceNumber,
      letterhead
    );

    doc.fontSize(10).font("Helvetica-Bold").text("Bill To:", 48, 110);
    doc.font("Helvetica").text(invoice.client.name, 48, 125);
    if (invoice.client.companyName) doc.text(invoice.client.companyName);
    if (invoice.client.address) doc.text(invoice.client.address);
    if (invoice.client.email) doc.text(invoice.client.email);

    doc.font("Helvetica-Bold").text("Issue Date:", 360, 110);
    doc.font("Helvetica").text(invoice.issueDate.toISOString().slice(0, 10), 450, 110);
    doc.font("Helvetica-Bold").text("Due Date:", 360, 125);
    doc.font("Helvetica").text(invoice.dueDate.toISOString().slice(0, 10), 450, 125);
    doc.font("Helvetica-Bold").text("Status:", 360, 140);
    doc.font("Helvetica").text(invoice.status, 450, 140);

    let y = 195;
    doc.rect(48, y, 499, 22).fill("#f1f5f9");
    doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(9);
    doc.text("Description", 56, y + 7);
    doc.text("Qty", 320, y + 7, { width: 45, align: "right" });
    doc.text("Unit Price", 375, y + 7, { width: 75, align: "right" });
    doc.text("Total", 460, y + 7, { width: 80, align: "right" });

    y += 28;
    doc.font("Helvetica").fontSize(9);
    for (const item of invoice.items) {
      doc.text(item.description, 56, y, { width: 255 });
      doc.text(String(item.quantity), 320, y, { width: 45, align: "right" });
      doc.text(formatCurrency(item.unitPriceCents), 375, y, { width: 75, align: "right" });
      doc.text(formatCurrency(item.totalCents), 460, y, { width: 80, align: "right" });
      y += 20;
    }

    y += 12;
    doc.moveTo(330, y).lineTo(547, y).stroke("#cbd5e1");
    y += 10;

    const addTotalRow = (label: string, val: string, bold = false) => {
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(10);
      doc.text(label, 330, y, { width: 120, align: "right" });
      doc.text(val, 460, y, { width: 80, align: "right" });
      y += 16;
    };

    addTotalRow("Subtotal:", formatCurrency(invoice.subtotalCents));
    if (invoice.discountCents > 0) {
      addTotalRow("Discount:", `-${formatCurrency(invoice.discountCents)}`);
    }
    addTotalRow(
      `${invoice.taxName} (${invoice.taxRatePercent}%):`,
      formatCurrency(invoice.taxCents)
    );
    addTotalRow("Total:", formatCurrency(invoice.totalCents), true);
    addTotalRow("Paid:", formatCurrency(invoice.amountPaidCents));
    addTotalRow(
      "Balance Due:",
      formatCurrency(Math.max(0, invoice.totalCents - invoice.amountPaidCents)),
      true
    );

    if (invoice.notes) {
      doc.font("Helvetica-Bold").fontSize(9).text("Notes:", 48, y + 20);
      doc.font("Helvetica").text(invoice.notes, 48, y + 34, { width: 499 });
    }
  });
}

export async function generateQuotePdf(quoteId: string): Promise<Buffer> {
  const [quote, defaultLh] = await Promise.all([
    prisma.quote.findUnique({
      where: { id: quoteId },
      include: {
        client: true,
        letterhead: true,
        items: { orderBy: { sortOrder: "asc" } },
      },
    }),
    getDefaultLetterhead(),
  ]);

  if (!quote) throw new Error("Quote not found");
  const lh = quote.letterhead || defaultLh;

  return renderPdfBuffer((doc) => {
    drawLetterheadHeader(doc, "QUOTATION", quote.quoteNumber, lh);

    doc.fontSize(11).font("Helvetica-Bold").text(quote.title, 48, 110);
    doc.fontSize(10).font("Helvetica").text(`Prepared for: ${quote.client.name}`, 48, 128);
    if (quote.client.address) doc.text(quote.client.address);
    if (quote.validUntil) {
      doc.text(`Valid Until: ${quote.validUntil.toISOString().slice(0, 10)}`);
    }

    let y = 190;
    doc.rect(48, y, 499, 22).fill("#f1f5f9");
    doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(9);
    doc.text("Description", 56, y + 7);
    doc.text("Qty", 320, y + 7, { width: 45, align: "right" });
    doc.text("Unit Price", 375, y + 7, { width: 75, align: "right" });
    doc.text("Total", 460, y + 7, { width: 80, align: "right" });

    y += 28;
    doc.font("Helvetica").fontSize(9);
    for (const item of quote.items) {
      doc.text(item.description, 56, y, { width: 255 });
      doc.text(String(item.quantity), 320, y, { width: 45, align: "right" });
      doc.text(formatCurrency(item.unitPriceCents), 375, y, { width: 75, align: "right" });
      doc.text(formatCurrency(item.totalCents), 460, y, { width: 80, align: "right" });
      y += 20;
    }

    y += 14;
    doc.font("Helvetica-Bold").fontSize(10);
    doc.text("Subtotal:", 340, y, { width: 110, align: "right" });
    doc.text(formatCurrency(quote.subtotalCents), 460, y, { width: 80, align: "right" });
    y += 16;
    doc.text(`${quote.taxName} (${quote.taxRatePercent}%):`, 340, y, { width: 110, align: "right" });
    doc.text(formatCurrency(quote.taxCents), 460, y, { width: 80, align: "right" });
    y += 16;
    doc.text("Total:", 340, y, { width: 110, align: "right" });
    doc.text(formatCurrency(quote.totalCents), 460, y, { width: 80, align: "right" });

    if (quote.signedByName && quote.signedAt) {
      y += 36;
      doc.font("Helvetica-Bold").text("Client Acceptance & E-Signature:", 48, y);
      doc
        .font("Helvetica")
        .text(
          `Signed by ${quote.signedByName} (${quote.signatureType}) on ${quote.signedAt.toISOString()}`,
          48,
          y + 16
        );
    }
  });
}

export async function generatePayslipPdf(payItemId: string): Promise<Buffer> {
  const [item, letterhead] = await Promise.all([
    prisma.payItem.findUnique({
      where: { id: payItemId },
      include: {
        payRun: true,
        staff: { include: { staffProfile: true } },
      },
    }),
    getDefaultLetterhead(),
  ]);

  if (!item) throw new Error("Pay item not found");

  const isContractor = item.staff.staffProfile?.staffType === "CONTRACTOR";

  return renderPdfBuffer((doc) => {
    drawLetterheadHeader(
      doc,
      isContractor ? "REMITTANCE ADVICE" : "PAYSLIP",
      item.payRun.payRunNumber,
      letterhead
    );

    doc.fontSize(10).font("Helvetica-Bold").text("Payee:", 48, 112);
    doc.font("Helvetica").text(item.staff.name, 48, 128);
    doc.text(item.staff.email);
    if (item.staff.staffProfile?.roleTitle) {
      doc.text(`Role: ${item.staff.staffProfile.roleTitle} (${item.staff.staffProfile.staffType})`);
    }
    if (item.staff.staffProfile?.abnOrTaxId) {
      doc.text(`ABN / Tax ID: ${item.staff.staffProfile.abnOrTaxId}`);
    }

    doc.font("Helvetica-Bold").text("Pay Period:", 350, 112);
    doc
      .font("Helvetica")
      .text(
        `${item.payRun.periodStart.toISOString().slice(0, 10)} to ${item.payRun.periodEnd
          .toISOString()
          .slice(0, 10)}`,
        350,
        128
      );
    doc.text(`Status: ${item.status}`, 350, 144);
    if (item.paymentReference) {
      doc.text(`Reference: ${item.paymentReference}`, 350, 160);
    }

    let y = 210;
    const row = (label: string, val: string, bold = false) => {
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(10);
      doc.text(label, 48, y);
      doc.text(val, 400, y, { width: 147, align: "right" });
      y += 20;
    };

    row("Hours Worked:", `${item.hoursWorked.toFixed(2)} hrs`);
    row("Jobs Completed:", String(item.jobsCompleted));
    row("Base Pay:", formatCurrency(item.baseCents));
    row("Bonuses:", formatCurrency(item.bonusCents));
    row("Reimbursements:", formatCurrency(item.reimbursementCents));
    row("Deductions:", `-${formatCurrency(item.deductionCents)}`);
    doc.moveTo(48, y).lineTo(547, y).stroke("#cbd5e1");
    y += 10;
    row("Net Total Paid:", formatCurrency(item.totalCents), true);
  });
}

export async function generateDocumentPdf(params: {
  title: string;
  bodyText: string;
  signedByName?: string | null;
  signedAt?: Date | null;
}): Promise<Buffer> {
  const letterhead = await getDefaultLetterhead();
  const plainText = params.bodyText
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");

  return renderPdfBuffer((doc) => {
    drawLetterheadHeader(doc, params.title, "", letterhead);
    doc.font("Helvetica").fontSize(10).text(plainText, 48, 115, { width: 499 });
    if (params.signedByName && params.signedAt) {
      doc.moveDown(2);
      doc
        .font("Helvetica-Bold")
        .text(`Signed by: ${params.signedByName} on ${params.signedAt.toISOString()}`);
    }
  });
}

export async function generatePaymentReceiptPdf(paymentId: string): Promise<Buffer> {
  const [payment, letterhead] = await Promise.all([
    prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        invoice: {
          include: {
            client: true,
          },
        },
      },
    }),
    getDefaultLetterhead(),
  ]);

  if (!payment) throw new Error("Payment not found");

  return renderPdfBuffer((doc) => {
    drawLetterheadHeader(doc, "PAYMENT RECEIPT", payment.receiptNumber, letterhead);

    doc.fontSize(10).font("Helvetica-Bold").text("Received From:", 48, 112);
    doc.font("Helvetica").text(payment.invoice.client.name, 48, 128);
    if (payment.invoice.client.companyName) doc.text(payment.invoice.client.companyName);
    if (payment.invoice.client.email) doc.text(payment.invoice.client.email);

    doc.font("Helvetica-Bold").text("Payment Date:", 350, 112);
    doc.font("Helvetica").text(payment.paidAt.toISOString().slice(0, 10), 445, 112);
    doc.font("Helvetica-Bold").text("Invoice #:", 350, 128);
    doc.font("Helvetica").text(payment.invoice.invoiceNumber, 445, 128);
    doc.font("Helvetica-Bold").text("Method:", 350, 144);
    doc.font("Helvetica").text(payment.method.replaceAll("_", " "), 445, 144);

    let y = 200;
    doc.rect(48, y, 499, 24).fill("#f1f5f9");
    doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(10);
    doc.text("Description", 56, y + 7);
    doc.text("Amount", 430, y + 7, { width: 110, align: "right" });

    y += 32;
    doc.font("Helvetica").fontSize(10);
    doc.text(`Payment towards Invoice ${payment.invoice.invoiceNumber}`, 56, y);
    doc.text(formatCurrency(payment.amountCents), 430, y, { width: 110, align: "right" });

    if (payment.reference) {
      y += 22;
      doc.fontSize(9).fillColor("#475569").text(`Reference: ${payment.reference}`, 56, y);
    }

    y += 32;
    doc.moveTo(330, y).lineTo(547, y).stroke("#cbd5e1");
    y += 12;
    doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(11);
    doc.text("Total Paid:", 330, y, { width: 100, align: "right" });
    doc.text(formatCurrency(payment.amountCents), 430, y, { width: 110, align: "right" });
  });
}
