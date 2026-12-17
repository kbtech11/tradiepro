export interface LineItemInput {
  description: string;
  quantity: number;
  unitPriceCents: number;
  taxable?: boolean;
}

export interface CalculatedLineItem extends LineItemInput {
  totalCents: number;
  taxable: boolean;
}

export interface DocumentTotalsResult {
  lineItems: CalculatedLineItem[];
  subtotalCents: number;
  discountCents: number;
  taxableAmountCents: number;
  taxCents: number;
  totalCents: number;
}

/**
 * Computes line item totals, discount, tax, and grand total in integer cents.
 * Discount is applied proportionally before tax on taxable items.
 */
export function calculateDocumentTotals(params: {
  items: LineItemInput[];
  discountCents?: number;
  taxRatePercent: number;
}): DocumentTotalsResult {
  const lineItems: CalculatedLineItem[] = params.items.map((item) => {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const unit = Math.round(Number(item.unitPriceCents) || 0);
    const totalCents = Math.round(qty * unit);
    return {
      description: item.description,
      quantity: qty,
      unitPriceCents: unit,
      taxable: item.taxable !== false,
      totalCents,
    };
  });

  const subtotalCents = lineItems.reduce((sum, li) => sum + li.totalCents, 0);
  const discountCents = Math.min(
    subtotalCents,
    Math.max(0, Math.round(params.discountCents || 0))
  );

  const taxableSubtotal = lineItems
    .filter((li) => li.taxable)
    .reduce((sum, li) => sum + li.totalCents, 0);

  const taxableRatio = subtotalCents > 0 ? taxableSubtotal / subtotalCents : 0;
  const taxableDiscount = Math.round(discountCents * taxableRatio);
  const taxableAmountCents = Math.max(0, taxableSubtotal - taxableDiscount);
  const taxCents = Math.round(
    (taxableAmountCents * (params.taxRatePercent || 0)) / 100
  );
  const totalCents = Math.max(0, subtotalCents - discountCents + taxCents);

  return {
    lineItems,
    subtotalCents,
    discountCents,
    taxableAmountCents,
    taxCents,
    totalCents,
  };
}
