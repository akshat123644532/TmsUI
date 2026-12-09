import assert from "node:assert/strict";
import test from "node:test";
import { calculatePaymentAmounts } from "./paymentCalculations.js";

test("blocks gross payments above the invoice balance", () => {
  const result = calculatePaymentAmounts(100.01, 0, 100);
  assert.match(result.issues.gross_amount, /cannot exceed invoice balance/);
});

test("blocks deductions above either the balance or gross amount", () => {
  assert.match(calculatePaymentAmounts(80, 101, 100).issues.deduction_amount, /cannot exceed invoice balance/);
  assert.match(calculatePaymentAmounts(80, 81, 100).issues.deduction_amount, /cannot exceed gross amount/);
});

test("computes a valid net payment to paise precision", () => {
  const result = calculatePaymentAmounts(100, 2.35, 100);
  assert.equal(result.net_received_amount, 97.65);
  assert.deepEqual(result.issues, {});
});
