import assert from "node:assert/strict";
import test from "node:test";
import { calculateInvoice } from "./invoiceCalculations.js";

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
