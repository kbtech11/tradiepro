import Papa from "papaparse";

export interface CsvLeadRow {
  rowNumber: number;
  name: string;
  email?: string;
  phone?: string;
  address?: string;
  description?: string;
  source?: string;
}

export interface CsvImportValidationResult {
  validRows: CsvLeadRow[];
  errors: Array<{ rowNumber: number; error: string }>;
}

export function parseAndValidateLeadCsv(
  csvText: string,
  mapping: Record<string, string>
): CsvImportValidationResult {
  const parsed = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });

  const validRows: CsvLeadRow[] = [];
  const errors: Array<{ rowNumber: number; error: string }> = [];

  for (let i = 0; i < parsed.data.length; i++) {
    const raw = parsed.data[i];
    const rowNumber = i + 2; // 1-indexed header + row offset

    const getVal = (field: string) => {
      const col = mapping[field] || field;
      return raw[col]?.trim() || "";
    };

    const name = getVal("name");
    const email = getVal("email").toLowerCase();
    const phone = getVal("phone");
    const address = getVal("address");
    const description = getVal("description");
    const source = getVal("source");

    if (!name) {
      errors.push({ rowNumber, error: "Name is required" });
      continue;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push({ rowNumber, error: `Invalid email address: ${email}` });
      continue;
    }
    if (!email && !phone) {
      errors.push({
        rowNumber,
        error: "Either email or phone is required",
      });
      continue;
    }

    validRows.push({
      rowNumber,
      name,
      email: email || undefined,
      phone: phone || undefined,
      address: address || undefined,
      description: description || undefined,
      source: source || undefined,
    });
  }

  return { validRows, errors };
}
