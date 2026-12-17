import Papa from "papaparse";
import ExcelJS from "exceljs";

export interface ContactImportRow {
  rowNumber: number;
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  company?: string;
  source?: string;
  tags: string[];
  customFields?: Record<string, string>;
}

export interface ContactImportValidationResult {
  headers: string[];
  validRows: ContactImportRow[];
  errors: Array<{ rowNumber: number; error: string }>;
}

export async function parseSpreadsheetToObjects(params: {
  fileName: string;
  buffer: Buffer;
}): Promise<{ headers: string[]; rows: Array<Record<string, string>> }> {
  const lower = params.fileName.toLowerCase();
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(params.buffer as unknown as ArrayBuffer);
    const sheet = wb.worksheets[0];
    if (!sheet) return { headers: [], rows: [] };

    const headers: string[] = [];
    const rows: Array<Record<string, string>> = [];

    sheet.eachRow((row, rowNumber) => {
      const values = (row.values as Array<unknown>).slice(1).map((v) => {
        if (v === null || v === undefined) return "";
        if (typeof v === "object" && "text" in v) return String((v as { text: unknown }).text ?? "");
        return String(v).trim();
      });
      if (rowNumber === 1) {
        for (const h of values) headers.push(h.trim());
      } else {
        const obj: Record<string, string> = {};
        headers.forEach((h, idx) => {
          if (h) obj[h] = values[idx] ?? "";
        });
        if (Object.values(obj).some((v) => v !== "")) {
          rows.push(obj);
        }
      }
    });
    return { headers: headers.filter(Boolean), rows };
  }

  const text = params.buffer.toString("utf8");
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });
  return {
    headers: parsed.meta.fields || [],
    rows: parsed.data,
  };
}

export function validateMappedContactRows(
  rows: Array<Record<string, string>>,
  headers: string[],
  mapping: Record<string, string>
): ContactImportValidationResult {
  const validRows: ContactImportRow[] = [];
  const errors: Array<{ rowNumber: number; error: string }> = [];

  const mappedCols = new Set(Object.values(mapping).filter(Boolean));

  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i];
    const rowNumber = i + 2;

    const getVal = (field: string) => {
      const col = mapping[field] || field;
      return (raw[col] ?? "").trim();
    };

    const email = getVal("email").toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push({
        rowNumber,
        error: email ? `Invalid email: ${email}` : "Email is required",
      });
      continue;
    }

    const firstName = getVal("firstName") || undefined;
    const lastName = getVal("lastName") || undefined;
    const phone = getVal("phone") || undefined;
    const company = getVal("company") || undefined;
    const source = getVal("source") || undefined;
    const rawTags = getVal("tags");
    const tags = rawTags
      ? rawTags
          .split(/[,;|]/)
          .map((t) => t.trim())
          .filter(Boolean)
      : [];

    const customFields: Record<string, string> = {};
    for (const [col, val] of Object.entries(raw)) {
      if (!mappedCols.has(col) && val && val.trim()) {
        customFields[col] = val.trim();
      }
    }

    validRows.push({
      rowNumber,
      email,
      firstName,
      lastName,
      phone,
      company,
      source,
      tags,
      customFields: Object.keys(customFields).length > 0 ? customFields : undefined,
    });
  }

  return { headers, validRows, errors };
}
