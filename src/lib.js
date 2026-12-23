import { useCallback, useEffect, useState } from "react";

export function useResource(loader, deps) {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState({
    loading: true,
    error: "",
    data: null,
  });

  useEffect(() => {
    let live = true;
    setState((current) => ({ ...current, loading: true, error: "" }));

    loader()
      .then((data) => {
        if (live) setState({ loading: false, error: "", data });
      })
      .catch((error) => {
        if (live) {
          setState({
            loading: false,
            error: error.message || "Something went wrong",
            data: null,
          });
        }
      });

    return () => {
      live = false;
    };
  }, [...deps, version]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);

  return { ...state, reload };
}

export function normalizeRole(type) {
  return String(type || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "_");
}

export function isAdminRole(type) {
  return ["SUPER_ADMIN", "COMPANY_ADMIN"].includes(normalizeRole(type));
}

export function isSuperAdminRole(type) {
  return normalizeRole(type) === "SUPER_ADMIN";
}

/** Driver / Helper — same Desk shell, limited modules (BRD §17). */
export function isMobileCrewRole(type) {
  return ["DRIVER", "HELPER"].includes(normalizeRole(type));
}

export function isDriverRole(type) {
  return normalizeRole(type) === "DRIVER";
}

export function isHelperRole(type) {
  return normalizeRole(type) === "HELPER";
}

export function homePathForUser(type) {
  if (isMobileCrewRole(type)) return "/routes";
  return "/";
}

/** Desk paths Driver/Helper may open inside the shared Shell. */
export function isCrewAllowedPath(pathname) {
  if (!pathname) return false;
  if (pathname === "/routes" || pathname.startsWith("/routes/")) return true;
  if (pathname === "/fleet" || pathname.startsWith("/fleet/")) return true;
  if (pathname === "/profile" || pathname.startsWith("/profile/")) return true;
  return false;
}

export function roleLabel(type) {
  const normalized = normalizeRole(type);
  if (normalized === "SUPER_ADMIN") return "System Administrator";
  if (normalized === "COMPANY_ADMIN") return "Company Administrator";
  if (normalized === "COMPANY_USER") return "Company User";
  if (normalized === "DRIVER") return "Driver";
  if (normalized === "HELPER") return "Helper";
  return String(type || "User")
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function initials(name) {
  const parts = String(name || "U")
    .trim()
    .split(/\s+/)
    .slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() || "").join("") || "U";
}

export function formatDate(value) {
  if (!value) return "—";
  const date = parseIsoDateOnly(value);
  if (!date) return "—";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function money(value) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
}

export function compactMoney(value) {
  const amount = Number(value) || 0;
  if (Math.abs(amount) >= 10000000) return `₹${(amount / 10000000).toFixed(1)}Cr`;
  if (Math.abs(amount) >= 100000) return `₹${(amount / 100000).toFixed(1)}L`;
  if (Math.abs(amount) >= 1000) return `₹${Math.round(amount / 1000)}k`;
  return `₹${Math.round(amount)}`;
}

export function statusTone(status) {
  const value = String(status ?? "").toUpperCase();

  if (["DELIVERED", "COMPLETED", "PAID", "VERIFIED", "APPROVED", "CONFIRMED", "SETTLED", "ACTIVE", "CLOSED", "USED", "1"].includes(value)) {
    return "good";
  }

  if (["CANCELLED", "REJECTED", "INACTIVE", "0"].includes(value)) {
    return "bad";
  }

  if (["IN_TRANSIT", "DISPATCHED", "SENT", "PARTIAL", "OVERDUE", "PENDING", "RESERVED", "SUBMITTED", "CARRY_FORWARD", "BILTY_LINKED", "READY_FOR_DISPATCH", "FINAL_REPORT_SUBMITTED", "2"].includes(value)) {
    return "warn";
  }

  return "mute";
}

export function monthKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${date.getMonth()}`;
}

export function lastMonths(count = 6) {
  const now = new Date();
  const items = [];

  for (let index = count - 1; index >= 0; index -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
    items.push({
      key: `${date.getFullYear()}-${date.getMonth()}`,
      label: date.toLocaleString("en-US", { month: "short" }),
    });
  }

  return items;
}

export function periodTrend(rows, dateKey, valueFn = () => 1) {
  const now = Date.now();
  const day = 86400000;
  let current = 0;
  let previous = 0;

  for (const row of rows || []) {
    const time = new Date(row[dateKey] || 0).getTime();
    if (!time) continue;
    const value = Number(valueFn(row)) || 0;

    if (time >= now - 30 * day) current += value;
    else if (time >= now - 60 * day) previous += value;
  }

  if (previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

export function byId(rows) {
  const map = new Map();
  for (const row of rows || []) map.set(String(row.id), row);
  return map;
}

export function lookup(map, id, field = "name") {
  if (id === undefined || id === null || id === "") return "—";
  const row = map.get(String(id));
  return row?.[field] || `#${id}`;
}

export function blankIssues(fields) {
  const issues = {};

  for (const [key, value, message] of fields) {
    if (!String(value ?? "").trim()) issues[key] = message;
  }

  return issues;
}

export function hasIssues(issues) {
  return Object.values(issues || {}).some(Boolean);
}

export function useSearchFocus(params, items, setPage, pageSize = 8) {
  const focus = params.get("focus") || "";

  useEffect(() => {
    if (!focus) return;
    const index = (items || []).findIndex((row) => String(row.id) === String(focus));
    if (index >= 0) setPage(Math.floor(index / pageSize) + 1);
  }, [focus, items, setPage, pageSize]);

  return focus;
}

export function includesQuery(row, query, fields) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return fields.some((field) => String(row[field] ?? "").toLowerCase().includes(needle));
}

export function prettyStatus(value) {
  return String(value ?? "—").replaceAll("_", " ");
}

export function statusList(rows, key = "status") {
  return [...new Set((rows || []).map((row) => row[key]).filter((value) => value !== undefined && value !== null && value !== ""))].map(String);
}

export function usePaged(items, pageSize = 10) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil((items?.length || 0) / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;

  return {
    page: safePage,
    totalPages,
    rows: (items || []).slice(start, start + pageSize),
    setPage,
    rangeLabel: items?.length
      ? `${start + 1}–${Math.min(start + pageSize, items.length)} of ${items.length}`
      : "0 records",
  };
}

export function downloadCsv(filename, rows) {
  const csv = rows
    .map((row) => row.map((cell) => `"${String(cell ?? "").replaceAll('"', '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function today() {
  return toIsoDateOnly(new Date());
}

/** Fixed “Expires in” options for document upload forms. */
export const EXPIRES_IN_OPTIONS = [
  { label: "5 days", value: 5 },
  { label: "7 days", value: 7 },
  { label: "15 days", value: 15 },
  { label: "30 days", value: 30 },
  { label: "90 days", value: 90 },
];

export const DEFAULT_EXPIRES_IN_DAYS = 30;

function localCalendarDate(year, monthIndex, day) {
  const date = new Date(year, monthIndex, day);
  if (
    Number.isNaN(date.getTime())
    || date.getFullYear() !== year
    || date.getMonth() !== monthIndex
    || date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function calendarDateFromInstant(value) {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return localCalendarDate(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

/** YYYY-MM-DD or datetime → local calendar Date at midnight; invalid → null. */
export function parseIsoDateOnly(value) {
  if (value instanceof Date) return calendarDateFromInstant(value);
  const raw = String(value || "").trim();
  if (!raw) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split("-").map(Number);
    return localCalendarDate(y, m - 1, d);
  }

  if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(raw)) {
    return calendarDateFromInstant(raw) || (() => {
      const [y, m, d] = raw.slice(0, 10).split("-").map(Number);
      return localCalendarDate(y, m - 1, d);
    })();
  }

  return calendarDateFromInstant(raw);
}

/** Backend isoDate payload: exact YYYY-MM-DD, or null if empty/invalid. */
export function toIsoDatePayload(value) {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const parsed = parseIsoDateOnly(value);
  if (!parsed) return null;
  return toIsoDateOnly(parsed);
}

function toIsoDateOnly(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** expiry_date = (issue_date || today) + days, as YYYY-MM-DD. */
export function calcExpiryDate(issueDate, days, fallbackBase = today()) {
  const base = parseIsoDateOnly(issueDate) || parseIsoDateOnly(fallbackBase) || parseIsoDateOnly(today());
  if (!base) return "";
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  next.setDate(next.getDate() + Number(days || 0));
  return toIsoDateOnly(next);
}

/** Exact option match from issue→expiry day gap; otherwise null. */
export function matchExpiresInDays(issueDate, expiryDate) {
  const start = parseIsoDateOnly(issueDate) || parseIsoDateOnly(today());
  const end = parseIsoDateOnly(expiryDate);
  if (!start || !end) return null;
  const diff = Math.round((end.getTime() - start.getTime()) / 86400000);
  return EXPIRES_IN_OPTIONS.some((row) => row.value === diff) ? diff : null;
}

/** Closest fixed option for an existing expiry (edit forms). */
export function nearestExpiresInDays(issueDate, expiryDate, fallback = DEFAULT_EXPIRES_IN_DAYS) {
  const exact = matchExpiresInDays(issueDate, expiryDate);
  if (exact != null) return exact;
  const start = parseIsoDateOnly(issueDate) || parseIsoDateOnly(today());
  const end = parseIsoDateOnly(expiryDate);
  if (!start || !end) return fallback;
  const diff = Math.round((end.getTime() - start.getTime()) / 86400000);
  let best = fallback;
  let bestGap = Infinity;
  for (const row of EXPIRES_IN_OPTIONS) {
    const gap = Math.abs(row.value - diff);
    if (gap < bestGap) {
      best = row.value;
      bestGap = gap;
    }
  }
  return best;
}

/** Remaining calendar days until expiry (negative if expired). */
export function daysUntilExpiry(expiryDate, fromDate = today()) {
  const end = parseIsoDateOnly(expiryDate);
  const start = parseIsoDateOnly(fromDate) || parseIsoDateOnly(today());
  if (!end || !start) return null;
  return Math.round((end.getTime() - start.getTime()) / 86400000);
}

/** Alias for Field expiry helpers — date-only diff vs today. */
export function daysUntil(expiryDate) {
  return daysUntilExpiry(expiryDate);
}

function resolveDaysLeft(docOrDays) {
  if (typeof docOrDays === "number" && Number.isFinite(docOrDays)) return docOrDays;
  if (docOrDays && typeof docOrDays === "object") {
    if (docOrDays.expiry_date) {
      const computed = daysUntilExpiry(docOrDays.expiry_date);
      if (computed != null) return computed;
    }
    if (typeof docOrDays.days_left === "number" && Number.isFinite(docOrDays.days_left)) {
      return docOrDays.days_left;
    }
  }
  return null;
}

/** e.g. “Expired 2 days ago”, “Expires in 5 days”. */
export function formatExpiryLabel(doc) {
  const days = resolveDaysLeft(doc);
  if (days == null) return "";
  if (days < 0) {
    const ago = Math.abs(days);
    return ago === 1 ? "Expired 1 day ago" : `Expired ${ago} days ago`;
  }
  if (days === 0) return "Expires today";
  if (days === 1) return "Expires in 1 day";
  return `Expires in ${days} days`;
}

/** Compact list badge: Expired / Today / Nd left. */
export function shortExpiryLabel(daysLeft) {
  const days = resolveDaysLeft(daysLeft);
  if (days == null) return "";
  if (days < 0) return "Expired";
  if (days === 0) return "Today";
  return `${days}d left`;
}

/** CSS helper class for urgency: danger / warn / info / muted. */
export function expiryBadgeClass(daysLeft) {
  const days = resolveDaysLeft(daysLeft);
  if (days == null) return "muted";
  if (days < 0) return "danger";
  if (days <= 7) return "danger";
  if (days <= 30) return "warn";
  return "info";
}

export function expiryUrgency(daysLeft) {
  const days = resolveDaysLeft(daysLeft);
  if (days == null) return "";
  if (days < 0) return "expired";
  if (days <= 7) return "critical";
  if (days <= 30) return "warning";
  return "";
}

export function expiryBadgeInfo(expiryDate) {
  const days = daysUntilExpiry(expiryDate);
  if (days == null) return { tone: "mute", label: "" };
  if (days < 0) return { tone: "bad", label: "Expired" };
  if (days === 0) return { tone: "bad", label: "Expires today" };
  if (days === 1) return { tone: "warn", label: "Expires in 1 day" };
  if (days <= 7) return { tone: "bad", label: `Expires in ${days} days` };
  if (days <= 30) return { tone: "warn", label: `Expires in ${days} days` };
  return { tone: "good", label: `Expires in ${days} days` };
}

export function tripLabel(trip) {
  if (!trip) return "—";
  return `${trip.source || "?"} → ${trip.destination || "?"}`;
}

export const PAYMENT_METHODS = ["UPI", "BANK_TRANSFER", "CHEQUE", "CASH", "NEFT", "RTGS", "IMPS", "CARD", "OTHER"];
export const EXPENSE_TYPES = ["FUEL", "TOLL", "PARKING", "FOOD", "REPAIR", "OTHER"];
export const DEDUCTION_TYPES = ["TDS", "OTHER"];

/** Create-form required fields from phpMyAdmin `tms` dump (NOT NULL, no useful default). */
export const TABLE_REQUIRED = {
  clients: ["name"],
  drivers: ["name", "mobile", "password"],
  helpers: ["name", "mobile", "password"],
  vehicles: ["vehicle_type_id", "registration_no"],
  vehicle_types: ["name"],
  vehicle_assignments: ["vehicle_id", "start_date"],
  documents: ["owner_id", "document_type"],
  bilties: ["bilty_number"],
  trips: ["vehicle_id", "driver_id", "source", "destination"],
  trip_advances: ["trip_id", "amount"],
  trip_expenses: ["trip_id", "expense_type", "requested_amount"],
  trip_settlements: ["trip_id"],
  trip_final_reports: ["trip_id", "report_no"],
  invoices: ["client_id", "invoice_number", "invoice_date"],
  invoice_payments: ["invoice_id", "payment_date", "gross_amount"],
  invoice_payment_deductions: ["invoice_payment_id", "deduction_type", "amount"],
  users: ["name", "mobile", "password", "user_type"],
};

export const BILTY_STATUSES = ["RESERVED", "DRAFT", "CONFIRMED", "USED", "CANCELLED"];
export const TRIP_STATUSES = [
  "DRAFT",
  "BILTY_LINKED",
  "READY_FOR_DISPATCH",
  "DISPATCHED",
  "IN_TRANSIT",
  "DELIVERED",
  "FINAL_REPORT_SUBMITTED",
  "VERIFIED",
  "CLOSED",
  "CANCELLED",
];
export const DOCUMENT_TYPES = ["RC", "INSURANCE", "FITNESS", "PERMIT", "PUC", "ROAD_TAX", "LICENSE", "AADHAAR", "PAN"];

export const NEXT_STATUS = {
  bilty: {
    RESERVED: ["DRAFT", "CANCELLED"],
    DRAFT: ["CONFIRMED", "CANCELLED"],
    CREATED: ["CONFIRMED", "DRAFT", "CANCELLED"],
    CONFIRMED: ["USED", "CANCELLED"],
    USED: [],
    COMPLETED: [],
    CANCELLED: [],
  },
  trip: {
    DRAFT: ["BILTY_LINKED", "READY_FOR_DISPATCH", "DISPATCHED", "CANCELLED"],
    CREATED: ["BILTY_LINKED", "READY_FOR_DISPATCH", "DISPATCHED", "CANCELLED"],
    BILTY_LINKED: ["READY_FOR_DISPATCH", "DISPATCHED", "CANCELLED"],
    READY_FOR_DISPATCH: ["DISPATCHED", "CANCELLED"],
    DISPATCHED: ["IN_TRANSIT", "CANCELLED"],
    IN_TRANSIT: ["DELIVERED", "CANCELLED"],
    DELIVERED: ["FINAL_REPORT_SUBMITTED", "COMPLETED", "CANCELLED"],
    FINAL_REPORT_SUBMITTED: ["VERIFIED", "CANCELLED"],
    VERIFIED: ["CLOSED", "COMPLETED"],
    COMPLETED: ["CLOSED"],
    CLOSED: [],
    CANCELLED: [],
  },
  invoice: {
    DRAFT: ["APPROVED", "SENT", "CANCELLED"],
    APPROVED: ["SENT", "CANCELLED"],
    SENT: ["PARTIAL", "PAID", "CANCELLED"],
    PARTIAL: ["PAID", "CANCELLED"],
    PAID: ["CANCELLED"],
    OVERDUE: ["PARTIAL", "PAID", "CANCELLED"],
    CANCELLED: [],
  },
  payment: {
    PENDING: ["CONFIRMED", "CANCELLED"],
    CONFIRMED: ["CANCELLED"],
    CANCELLED: [],
  },
  advance: {
    PENDING: ["APPROVED", "CANCELLED"],
    APPROVED: ["PAID", "CANCELLED"],
    PAID: [],
    CANCELLED: [],
  },
  expense: {
    PENDING: ["APPROVED", "REJECTED"],
    APPROVED: [],
    REJECTED: [],
  },
  settlement: {
    PENDING: ["SETTLED", "CARRY_FORWARD"],
    SETTLED: [],
    CARRY_FORWARD: ["SETTLED"],
  },
  report: {
    SUBMITTED: ["VERIFIED", "REJECTED"],
    VERIFIED: [],
    REJECTED: [],
  },
};

export function num(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}
