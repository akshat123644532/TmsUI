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
