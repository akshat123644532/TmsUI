function amount(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundCurrency(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateInvoice(items = []) {
  const itemRows = items.map((item) => ({
    ...item,
    item_total: roundCurrency(
      amount(item.freight)
      + amount(item.detention)
      + amount(item.hamali)
      + amount(item.other_charges)
      + amount(item.touchpoint_charges)
    ),
  }));
  const subtotal = roundCurrency(itemRows.reduce((total, item) => total + item.item_total, 0));
  return { items: itemRows, subtotal };
}

/** Build CGST/SGST or IGST rows from preference + rate. */
export function calculateInvoiceTaxes(subtotal, taxPreference = "AUTO", taxRate = 0) {
  const base = roundCurrency(amount(subtotal));
  const rate = amount(taxRate);
  const preference = String(taxPreference || "AUTO").toUpperCase().replace(/\s+/g, "_");

  if (base <= 0 || rate <= 0 || preference === "EXEMPT") {
    return { taxes: [], tax_amount: 0 };
  }

  if (preference === "INTER_STATE" || preference === "INTER") {
    const igst = roundCurrency((base * rate) / 100);
    return {
      taxes: [{
        tax_type: "IGST",
        tax_rate: rate,
        taxable_amount: base,
        tax_amount: igst,
      }],
      tax_amount: igst,
    };
  }

  const halfRate = roundCurrency(rate / 2);
  const cgst = roundCurrency((base * halfRate) / 100);
  const sgst = roundCurrency((base * halfRate) / 100);
  return {
    taxes: [
      {
        tax_type: "CGST",
        tax_rate: halfRate,
        taxable_amount: base,
        tax_amount: cgst,
      },
      {
        tax_type: "SGST",
        tax_rate: halfRate,
        taxable_amount: base,
        tax_amount: sgst,
      },
    ],
    tax_amount: roundCurrency(cgst + sgst),
  };
}
