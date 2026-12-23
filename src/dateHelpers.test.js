import assert from "node:assert/strict";
import test from "node:test";
import {
  daysUntilExpiry,
  formatDate,
  formatExpiryLabel,
  parseIsoDateOnly,
  today,
} from "./lib.js";

function localYmd(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

test("today uses the local calendar date", () => {
  assert.equal(today(), localYmd(new Date()));
});

test("date-only strings stay on the same calendar day", () => {
  const parsed = parseIsoDateOnly("2026-12-26");
  assert.equal(localYmd(parsed), "2026-12-26");
  assert.equal(daysUntilExpiry("2026-12-26", "2026-12-21"), 5);
});

test("UTC datetime stamps use the local calendar day for expiry math", () => {
  const stamp = "2026-12-25T18:30:00.000Z";
  const local = new Date(stamp);
  const expected = localYmd(local);
  assert.equal(localYmd(parseIsoDateOnly(stamp)), expected);

  const from = "2026-12-21";
  const end = parseIsoDateOnly(stamp);
  const start = parseIsoDateOnly(from);
  const expectedDays = Math.round((end.getTime() - start.getTime()) / 86400000);
  assert.equal(daysUntilExpiry(stamp, from), expectedDays);
  assert.match(formatDate(stamp), new RegExp(String(local.getDate()).padStart(2, "0")));
});

test("remaining days prefer local expiry_date over API days_left", () => {
  const stamp = "2026-12-25T18:30:00.000Z";
  const computed = daysUntilExpiry(stamp);
  const wrongApiDays = computed == null ? 3 : computed - 1;
  const label = formatExpiryLabel({ expiry_date: stamp, days_left: wrongApiDays });
  assert.equal(label, formatExpiryLabel(computed));
  assert.notEqual(wrongApiDays, computed);
});
