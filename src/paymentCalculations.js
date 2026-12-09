function amount(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function calculatePaymentAmounts(grossValue, deductionValue, balanceValue) {
  const gross = amount(grossValue);
  const deduction = amount(deductionValue);
  const balance = Math.max(0, amount(balanceValue));
  const issues = {};

  if (gross <= 0) issues.gross_amount = "Enter an amount greater than 0";
  else if (gross > balance) issues.gross_amount = "Amount cannot exceed invoice balance";

  if (deduction < 0) issues.deduction_amount = "Deduction cannot be negative";
  else if (deduction > balance) issues.deduction_amount = "Deduction cannot exceed invoice balance";
  else if (deduction > gross) issues.deduction_amount = "Deduction cannot exceed gross amount";

  return {
    gross_amount: gross,
    deduction_amount: deduction,
    net_received_amount: Math.round((gross - deduction + Number.EPSILON) * 100) / 100,
    issues,
  };
}
