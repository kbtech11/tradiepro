import { describe, expect, it } from "vitest";
import { calculateDocumentTotals } from "./money";

describe("calculateDocumentTotals", () => {
  it("calculates GST on taxable line items after discount", () => {
    const result = calculateDocumentTotals({
      items: [
        { description: "Labour", quantity: 2, unitPriceCents: 10000 },
        { description: "Exempt item", quantity: 1, unitPriceCents: 5000, taxable: false },
      ],
      discountCents: 1500,
      taxRatePercent: 10,
    });

    expect(result.subtotalCents).toBe(25000);
    expect(result.discountCents).toBe(1500);
    expect(result.taxableAmountCents).toBe(18800);
    expect(result.taxCents).toBe(1880);
    expect(result.totalCents).toBe(25380);
  });

  it("caps discounts at subtotal and never returns a negative total", () => {
    const result = calculateDocumentTotals({
      items: [{ description: "Callout", quantity: 1, unitPriceCents: 1200 }],
      discountCents: 5000,
      taxRatePercent: 10,
    });
    expect(result.discountCents).toBe(1200);
    expect(result.taxCents).toBe(0);
    expect(result.totalCents).toBe(0);
  });
});