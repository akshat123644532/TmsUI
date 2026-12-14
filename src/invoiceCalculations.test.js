import assert from "node:assert/strict";
import test from "node:test";
import { calculateInvoice, calculateInvoiceTaxes } from "./invoiceCalculations.js";

test("adds every billable charge into the line total and invoice subtotal", () => {
  const result = calculateInvoice([
    { freight: 500, detention: 50, hamali: 25, other_charges: 10, touchpoint_charges: 15 },
    { freight: 100.25, detention: 0, hamali: 0, other_charges: 0, touchpoint_charges: 0 },
  ]);
  assert.equal(result.items[0].item_total, 600);
  assert.equal(result.items[1].item_total, 100.25);
  assert.equal(result.subtotal, 700.25);
});

test("treats omitted and invalid optional charges as zero", () => {
  const result = calculateInvoice([{ freight: "10.10", detention: "", hamali: "invalid" }]);
  assert.equal(result.items[0].item_total, 10.1);
  assert.equal(calculateInvoice([]).subtotal, 0);
});

test("splits intra-state tax into CGST and SGST", () => {
  const result = calculateInvoiceTaxes(1000, "INTRA_STATE", 18);
  assert.equal(result.tax_amount, 180);
  assert.equal(result.taxes.length, 2);
  assert.equal(result.taxes[0].tax_type, "CGST");
  assert.equal(result.taxes[1].tax_type, "SGST");
  assert.equal(result.taxes[0].tax_amount, 90);
  assert.equal(result.taxes[1].tax_amount, 90);
});

test("uses IGST for inter-state preference", () => {
  const result = calculateInvoiceTaxes(1000, "INTER_STATE", 18);
  assert.equal(result.tax_amount, 180);
  assert.equal(result.taxes.length, 1);
  assert.equal(result.taxes[0].tax_type, "IGST");
});

test("exempt preference yields zero tax", () => {
  const result = calculateInvoiceTaxes(1000, "EXEMPT", 18);
  assert.equal(result.tax_amount, 0);
  assert.equal(result.taxes.length, 0);
});
