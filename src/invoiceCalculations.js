function amount(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundCurrency(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

const TAX_TYPES = [
  { type: "CGST", rateKey: "cgst_rate", amountKey: "cgst_amount" },
  { type: "SGST", rateKey: "sgst_rate", amountKey: "sgst_amount" },
  { type: "IGST", rateKey: "igst_rate", amountKey: "igst_amount" },
];

export function calculateInvoice(items, header = {}, paidAmount = 0) {
  const itemRows = (items || []).map((item) => {
    const base = item.unit_price !== "" && item.unit_price !== null && item.unit_price !== undefined
      ? amount(item.quantity || 1) * amount(item.unit_price)
      : amount(item.freight);
    const taxable = roundCurrency(Math.max(0, base + amount(item.detention) + amount(item.hamali) + amount(item.other_charges)));
    const rates = Object.fromEntries(TAX_TYPES.map(({ rateKey }) => [
      rateKey,
      item[rateKey] !== "" && item[rateKey] !== null && item[rateKey] !== undefined
        ? amount(item[rateKey])
        : amount(header[rateKey]),
    ]));
    const taxes = Object.fromEntries(TAX_TYPES.map(({ rateKey, amountKey }) => [
      amountKey,
      roundCurrency(taxable * rates[rateKey] / 100),
    ]));
    const taxRate = TAX_TYPES.reduce((sum, { rateKey }) => sum + rates[rateKey], 0);
    const lineTax = TAX_TYPES.reduce((sum, { amountKey }) => sum + taxes[amountKey], 0);

    return {
      ...item,
      ...rates,
      ...taxes,
      taxable_amount: taxable,
      tax_rate: taxRate,
      line_total: roundCurrency(taxable + lineTax),
      item_total: taxable,
    };
  });
  const subtotal = roundCurrency(itemRows.reduce((sum, item) => sum + item.taxable_amount, 0));
  const taxAmounts = Object.fromEntries(TAX_TYPES.map(({ amountKey }) => [
    amountKey,
    roundCurrency(itemRows.reduce((sum, item) => sum + item[amountKey], 0)),
  ]));
  const taxAmount = roundCurrency(TAX_TYPES.reduce((sum, { amountKey }) => sum + taxAmounts[amountKey], 0));
  const deductionAmount = amount(header.deduction_amount);
  const total = roundCurrency(subtotal + taxAmount - deductionAmount);

  return {
    items: itemRows,
    subtotal,
    taxable_amount: subtotal,
    ...taxAmounts,
    taxes: TAX_TYPES.map(({ type, rateKey, amountKey }) => ({
      tax_type: type,
      tax_rate: amount(header[rateKey]),
      taxable_amount: subtotal,
      tax_amount: taxAmounts[amountKey],
    })).filter((tax) => tax.tax_rate > 0 || tax.tax_amount > 0),
    tax_amount: taxAmount,
    deduction_amount: deductionAmount,
    total_amount: total,
    balance_amount: roundCurrency(total - amount(paidAmount)),
  };
}
