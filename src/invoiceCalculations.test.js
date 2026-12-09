import assert from "node:assert/strict";
import test from "node:test";
import { calculateInvoice } from "./invoiceCalculations.js";

test("calculates component taxes, deductions, and balance for mixed line items", () => {
  const result = calculateInvoice([
    { description: "Freight", freight: 1000 },
    { description: "Handling", quantity: 2, unit_price: 50, detention: 0, hamali: 0, other_charges: 0 },
  ], {
    cgst_rate: 9,
    sgst_rate: 9,
    igst_rate: 18,
    deduction_amount: 100,
  }, 250);

  assert.equal(result.subtotal, 1100);
  assert.equal(result.cgst_amount, 99);
  assert.equal(result.sgst_amount, 99);
  assert.equal(result.igst_amount, 198);
  assert.equal(result.tax_amount, 396);
  assert.equal(result.total_amount, 1396);
  assert.equal(result.balance_amount, 1146);
});

test("rounds fractional tax per line and handles empty invoices", () => {
  const line = calculateInvoice([{ freight: 10.01 }], { cgst_rate: 5 });
  assert.equal(line.items[0].cgst_amount, 0.5);
  assert.equal(line.items[0].line_total, 10.51);
  assert.equal(calculateInvoice([]).total_amount, 0);
});

test("an explicit zero line tax overrides an invoice default", () => {
  const result = calculateInvoice([{ freight: 100, cgst_rate: 0 }], { cgst_rate: 9 });
  assert.equal(result.cgst_amount, 0);
});
