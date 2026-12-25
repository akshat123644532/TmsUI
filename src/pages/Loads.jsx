import { Fragment, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, fetchAll, getActiveCompany } from "../api";
import { endpoints } from "../api/endpoints";
import { useAuth } from "../auth";
import {
  Banner,
  ChipFilter,
  DataTable,
  DetailList,
  Field,
  FormActions,
  FormLegend,
  Modal,
  PageHeader,
  Pager,
  SearchField,
  Select,
  StatusPill,
  ViewButton,
} from "../components/ui";
import {
  BILTY_STATUSES,
  blankIssues,
  formatDate,
  hasIssues,
  includesQuery,
  money,
  statusList,
  usePaged,
  useResource,
  today,
  useSearchFocus,
} from "../lib";
import { useToast } from "../toast";

const STATUSES = BILTY_STATUSES;
const MAX_RANGE = 200;
const READONLY_STATUSES = new Set(["CONFIRMED", "USED", "COMPLETED", "CANCELLED"]);

const COPY_TYPES = ["CONSIGNOR", "CONSIGNEE", "DRIVER", "TRANSPORT"];
const PAYMENT_MODES = ["TO_PAY", "PAID", "TO_BE_BILLED"];
const GST_PAYERS = ["CONSIGNOR", "CONSIGNEE", "TRANSPORT_OPERATOR"];
const DELIVERY_TYPES = ["DOOR_DELIVERY", "GODOWN"];
const INSURANCE_AT_RISK = ["CARRIER", "OWNER"];
const CHARGE_TYPES = ["FREIGHT", "LABOUR", "SURCHARGE", "ST_CHARGE", "RISK_CHARGE", "GR_CHARGE"];

function defaultCharges() {
  return CHARGE_TYPES.map((charge_type) => emptyCharge(charge_type));
}

function isBiltyReadonly(status) {
  return READONLY_STATUSES.has(String(status || "").toUpperCase());
}

const DEFAULT_COPY_SETTINGS = [
  { copy_type: "CONSIGNOR", label: "Consignor Copy", color_hex: "#FFFFFF", color_name: "White", sort_order: 1 },
  { copy_type: "CONSIGNEE", label: "Consignee Copy", color_hex: "#F8C8DC", color_name: "Pink", sort_order: 2 },
  { copy_type: "DRIVER", label: "Driver Copy", color_hex: "#FFF59D", color_name: "Yellow", sort_order: 3 },
  { copy_type: "TRANSPORT", label: "Transport Copy", color_hex: "#C8E6C9", color_name: "Green", sort_order: 4 },
];

function normalizeCopySettings(raw) {
  const rows = raw?.copies || raw?.settings || (Array.isArray(raw) ? raw : null) || DEFAULT_COPY_SETTINGS;
  return [...rows]
    .map((row, index) => ({
      copy_type: row.copy_type || COPY_TYPES[index] || `COPY_${index + 1}`,
      label: row.label || `${prettyLabel(row.copy_type || COPY_TYPES[index])} Copy`,
      color_hex: normalizeHex(row.color_hex) || DEFAULT_COPY_SETTINGS[index]?.color_hex || "#FFFFFF",
      color_name: row.color_name || "Custom",
      sort_order: Number(row.sort_order) || index + 1,
    }))
    .sort((a, b) => a.sort_order - b.sort_order);
}

function normalizeHex(value) {
  const raw = String(value || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(raw)) return `#${raw.toUpperCase()}`;
  return "";
}

function prettyLabel(value) {
  return String(value || "")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function extractBilty(data, fallback = {}) {
  const bilty = data?.bilty || data?.data || data;
  if (!bilty || typeof bilty !== "object") return fallback;
  return {
    ...fallback,
    ...bilty,
    id: bilty.id || data?.id || fallback.id,
    charges: data?.charges || bilty.charges || fallback.charges,
  };
}

function todayIso() {
  return today();
}

function emptyCharge(charge_type = "FREIGHT") {
  return { charge_type, amount: "" };
}

function emptyForm(overrides = {}) {
  return {
    bilty_number: "",
    bilty_date: todayIso(),
    status: "DRAFT",
    trip_id: "",
    consignor: "",
    consignor_address: "",
    consignee: "",
    consignee_address: "",
    pickup_location: "",
    drop_location: "",
    delivery_type: "DOOR_DELIVERY",
    delivery_office_address: "",
    truck_no: "",
    vehicle_id: "",
    packages: "",
    packages_label: "CBOX",
    goods_description: "",
    weight_kg: "",
    charged_weight_kg: "",
    rate_remark: "",
    invoice_no: "",
    invoice_value: "",
    eway_bill_no: "",
    from_no: "",
    payment_mode: "TO_BE_BILLED",
    gst_payer: "CONSIGNOR",
    insurance_at_risk: "OWNER",
    insurance_company: "",
    insurance_policy_no: "",
    insurance_date: "",
    insurance_amount: "",
    charges: defaultCharges(),
    ...overrides,
  };
}

function formFromBilty(bilty) {
  const incoming = Array.isArray(bilty?.charges) ? bilty.charges : [];
  const byType = new Map(incoming.map((row) => [row.charge_type, row]));
  const charges = CHARGE_TYPES.map((charge_type) => {
    const row = byType.get(charge_type);
    return {
      charge_type,
      amount: row && row.amount !== null && row.amount !== undefined ? String(row.amount) : "",
    };
  });

  return emptyForm({
    bilty_number: bilty.bilty_number || "",
    bilty_date: bilty.bilty_date ? String(bilty.bilty_date).slice(0, 10) : todayIso(),
    status: bilty.status || "DRAFT",
    trip_id: bilty.trip_id ? String(bilty.trip_id) : "",
    consignor: bilty.consignor || "",
    consignor_address: bilty.consignor_address || "",
    consignee: bilty.consignee || "",
    consignee_address: bilty.consignee_address || "",
    pickup_location: bilty.pickup_location || "",
    drop_location: bilty.drop_location || "",
    delivery_type: bilty.delivery_type || "DOOR_DELIVERY",
    delivery_office_address: bilty.delivery_office_address || "",
    truck_no: bilty.truck_no || "",
    vehicle_id: bilty.vehicle_id ? String(bilty.vehicle_id) : "",
    packages: bilty.packages === null || bilty.packages === undefined ? "" : String(bilty.packages),
    packages_label: bilty.packages_label || "CBOX",
    goods_description: bilty.goods_description || "",
    weight_kg: bilty.weight_kg === null || bilty.weight_kg === undefined ? "" : String(bilty.weight_kg),
    charged_weight_kg: bilty.charged_weight_kg === null || bilty.charged_weight_kg === undefined ? "" : String(bilty.charged_weight_kg),
    rate_remark: bilty.rate_remark || "",
    invoice_no: bilty.invoice_no || "",
    invoice_value: bilty.invoice_value || "",
    eway_bill_no: bilty.eway_bill_no || "",
    from_no: bilty.from_no || "",
    payment_mode: bilty.payment_mode || "TO_BE_BILLED",
    gst_payer: bilty.gst_payer || "CONSIGNOR",
    insurance_at_risk: bilty.insurance_at_risk || "OWNER",
    insurance_company: bilty.insurance_company || "",
    insurance_policy_no: bilty.insurance_policy_no || "",
    insurance_date: bilty.insurance_date ? String(bilty.insurance_date).slice(0, 10) : "",
    insurance_amount: bilty.insurance_amount === null || bilty.insurance_amount === undefined ? "" : String(bilty.insurance_amount),
    charges,
  });
}

function numOrNull(value) {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function strOrNull(value) {
  const next = String(value ?? "").trim();
  return next || null;
}

function chargesTotal(charges) {
  return (charges || []).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
}

function SectionCard({ step, title, hint, children }) {
  return (
    <section className="bilty-section">
      <header className="bilty-section-head">
        <span className="bilty-section-step">{step}</span>
        <div>
          <h3>{title}</h3>
          {hint ? <p className="muted">{hint}</p> : null}
        </div>
      </header>
      <div className="form-grid">{children}</div>
    </section>
  );
}

function buildPayload(form, { status } = {}) {
  const payload = {
    bilty_date: form.bilty_date || null,
    trip_id: form.trip_id ? Number(form.trip_id) : null,
    consignor: strOrNull(form.consignor),
    consignor_address: strOrNull(form.consignor_address),
    consignee: strOrNull(form.consignee),
    consignee_address: strOrNull(form.consignee_address),
    pickup_location: strOrNull(form.pickup_location),
    drop_location: strOrNull(form.drop_location),
    delivery_type: form.delivery_type,
    delivery_office_address: strOrNull(form.delivery_office_address),
    truck_no: strOrNull(form.truck_no),
    vehicle_id: form.vehicle_id ? Number(form.vehicle_id) : null,
    packages: numOrNull(form.packages),
    packages_label: strOrNull(form.packages_label),
    goods_description: strOrNull(form.goods_description),
    weight_kg: numOrNull(form.weight_kg),
    charged_weight_kg: numOrNull(form.charged_weight_kg),
    rate_remark: strOrNull(form.rate_remark),
    invoice_no: strOrNull(form.invoice_no),
    invoice_value: strOrNull(form.invoice_value),
    eway_bill_no: strOrNull(form.eway_bill_no),
    from_no: strOrNull(form.from_no),
    payment_mode: form.payment_mode,
    gst_payer: form.gst_payer,
    insurance_at_risk: form.insurance_at_risk,
    insurance_company: strOrNull(form.insurance_company),
    insurance_policy_no: strOrNull(form.insurance_policy_no),
    insurance_date: form.insurance_date || null,
    insurance_amount: numOrNull(form.insurance_amount),
    charges: (form.charges || [])
      .filter((row) => row.charge_type)
      .map((row) => ({
        charge_type: row.charge_type,
        amount: Number(row.amount) || 0,
      })),
  };
  if (form.bilty_number?.trim()) payload.bilty_number = form.bilty_number.trim();
  if (status) payload.status = status;
  return payload;
}

function confirmIssues(form) {
  const nextIssues = blankIssues([
    ["consignor", form.consignor, "Enter consignor"],
    ["consignee", form.consignee, "Enter consignee"],
    ["pickup_location", form.pickup_location, "Enter from location"],
    ["drop_location", form.drop_location, "Enter to location"],
    ["truck_no", form.truck_no, "Enter truck number"],
    ["packages", form.packages, "Enter packages"],
    ["goods_description", form.goods_description, "Enter goods description"],
    ["payment_mode", form.payment_mode, "Select payment mode"],
    ["gst_payer", form.gst_payer, "Select GST payer"],
  ]);
  for (const key of ["packages", "weight_kg", "charged_weight_kg", "insurance_amount"]) {
    if (form[key] !== "" && (!Number.isFinite(Number(form[key])) || Number(form[key]) < 0)) {
      nextIssues[key] = "Enter a valid number";
    }
  }
  const hasCharge = (form.charges || []).some((row) => Number(row.amount) > 0 || row.charge_type === "FREIGHT");
  if (!hasCharge) nextIssues.charges = "Add freight / charges before confirm";
  form.charges.forEach((row, index) => {
    if (row.amount !== "" && (!Number.isFinite(Number(row.amount)) || Number(row.amount) < 0)) {
      nextIssues[`charge_${index}`] = "Enter a valid amount";
    }
  });
  return nextIssues;
}

export function ShipmentForm({
  onClose,
  onCreated,
  initial = null,
  biltyId = null,
  readOnly = false,
  onConfirm = null,
  onPrint = null,
}) {
  const { company, user } = useAuth();
  const companyName = company?.name || user?.company_name || getActiveCompany()?.name || "";
  const [vehicles, setVehicles] = useState([]);
  const [trips, setTrips] = useState([]);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState({});
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(() => !biltyId && !initial);
  const [recordId, setRecordId] = useState(() => biltyId || initial?.id || null);
  const [form, setForm] = useState(() => (initial ? formFromBilty(initial) : emptyForm({ status: "RESERVED" })));
  const locked = readOnly || isBiltyReadonly(form.status || initial?.status);
  const editing = Boolean(recordId);

  useEffect(() => {
    api(`${endpoints.vehicles}?limit=100`)
      .then((data) => setVehicles(data.vehicles || data.rows || []))
      .catch(() => {});
    api(`${endpoints.trips}?limit=100`)
      .then((data) => setTrips(data.trips || data.rows || []))
      .catch(() => {});
  }, []);

  // Existing reserved / edit: load by id when initial not passed.
  useEffect(() => {
    if (!biltyId || initial) return;
    let alive = true;
    api(endpoints.bilty(biltyId))
      .then((data) => {
        if (!alive) return;
        const bilty = extractBilty(data, data);
        setRecordId(bilty.id || biltyId);
        setForm(formFromBilty({ ...bilty, charges: data.charges || bilty.charges || [] }));
      })
      .catch((err) => alive && setError(err.message));
    return () => { alive = false; };
  }, [biltyId, initial]);

  // New form: prepare reserved number immediately.
  useEffect(() => {
    if (biltyId || initial) return undefined;
    let alive = true;
    setPreparing(true);
    setError("");
    api(endpoints.biltyPrepareForm, {
      method: "POST",
      body: { bilty_date: todayIso() },
    })
      .then((data) => {
        if (!alive) return;
        const bilty = extractBilty(data, data);
        if (!bilty?.id || !bilty?.bilty_number) {
          throw new Error("Prepare form did not return bilty number");
        }
        setRecordId(bilty.id);
        setForm((current) => ({
          ...current,
          ...formFromBilty({
            ...current,
            ...bilty,
            status: bilty.status || "RESERVED",
            bilty_date: bilty.bilty_date || current.bilty_date,
            charges: current.charges,
          }),
          bilty_number: bilty.bilty_number,
          status: bilty.status || "RESERVED",
        }));
      })
      .catch((err) => {
        if (!alive) return;
        setError(err.message || "Could not get bilty number");
      })
      .finally(() => {
        if (alive) setPreparing(false);
      });
    return () => { alive = false; };
  }, [biltyId, initial]);

  const set = (key) => (event) => {
    if (locked || preparing) return;
    const value = event?.target ? event.target.value : event;
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (key === "vehicle_id" && value) {
        const vehicle = vehicles.find((row) => String(row.id) === String(value));
        if (vehicle?.registration_no && !current.truck_no) {
          next.truck_no = vehicle.registration_no;
        }
      }
      return next;
    });
    setIssues((current) => ({ ...current, [key]: "" }));
  };

  const setCharge = (index, key, value) => {
    if (locked || preparing) return;
    setForm((current) => ({
      ...current,
      charges: current.charges.map((row, i) => (i === index ? { ...row, [key]: value } : row)),
    }));
    setIssues((current) => ({ ...current, charges: "", [`charge_${index}`]: "" }));
  };

  const total = chargesTotal(form.charges);
  const canConfirm = editing && !preparing && ["DRAFT", "CREATED", "RESERVED"].includes(String(form.status || "").toUpperCase());

  const save = async ({ confirm = false } = {}) => {
    if (!recordId) {
      setError("Bilty number is not ready yet");
      return;
    }
    const nextIssues = confirm
      ? confirmIssues(form)
      : (() => {
          const soft = {};
          for (const key of ["packages", "weight_kg", "charged_weight_kg", "insurance_amount"]) {
            if (form[key] !== "" && (!Number.isFinite(Number(form[key])) || Number(form[key]) < 0)) {
              soft[key] = "Enter a valid number";
            }
          }
          return soft;
        })();
    setIssues(nextIssues);
    if (hasIssues(nextIssues)) {
      if (confirm) setError("Fill mandatory fields and charges before confirm");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const currentStatus = String(form.status || "").toUpperCase();
      const status = confirm
        ? "CONFIRMED"
        : currentStatus === "RESERVED"
          ? "DRAFT"
          : undefined;
      const body = buildPayload(form, status ? { status } : {});
      const data = await api(endpoints.bilty(recordId), { method: "PUT", body });
      const bilty = extractBilty(data, {
        ...body,
        id: recordId,
        bilty_number: form.bilty_number,
        status: status || data.bilty?.status || form.status,
      });
      if (confirm) onConfirm?.(bilty);
      else onCreated?.("Bilty saved", bilty);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (locked || preparing) return;
    await save({ confirm: false });
  };

  return (
    <form onSubmit={submit} className={`bilty-form${locked ? " is-readonly" : ""}`} noValidate>
      <FormLegend />
      {preparing ? <p className="form-hint">Getting number…</p> : null}
      {locked ? (
        <p className="form-hint">Confirmed / used bilties are read-only — Print or POD only.</p>
      ) : null}

      <SectionCard step="1" title="Identity" hint="Company header prints from settings — not edited here">
        <Field label="Company" hint="Print header uses company name / PAN / GSTIN">
          <input value={companyName || "—"} readOnly className="readonly-input" />
        </Field>
        <Field label="Bilty number" hint="Assigned on open · read-only">
          <input
            value={preparing ? "" : form.bilty_number}
            readOnly
            className="readonly-input"
            placeholder={preparing ? "Getting number…" : "—"}
          />
        </Field>
        <Field label="Bilty date">
          <input type="date" value={form.bilty_date} onChange={set("bilty_date")} disabled={locked} />
        </Field>
        <Field label="Status">
          <input value={form.status || "—"} readOnly className="readonly-input" />
        </Field>
        <Field label="Truck no" error={issues.truck_no}>
          <input value={form.truck_no} onChange={set("truck_no")} placeholder="HR68C9561" disabled={locked} />
        </Field>
        <Field label="Vehicle">
          <Select value={form.vehicle_id} onChange={set("vehicle_id")} disabled={locked}>
            <option value="">Optional</option>
            {vehicles.map((row) => (
              <option key={row.id} value={row.id}>
                {row.registration_no || `Vehicle #${row.id}`}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Trip link" className="span-2">
          <Select value={form.trip_id} onChange={set("trip_id")} disabled={locked}>
            <option value="">None</option>
            {trips.map((trip) => (
              <option key={trip.id} value={trip.id}>
                #{trip.id} · {trip.source || "?"} → {trip.destination || "?"}
              </option>
            ))}
          </Select>
        </Field>
      </SectionCard>

      <SectionCard step="2" title="Parties" hint="Consignor, consignee, route and delivery">
        <Field label="Consignor" error={issues.consignor}>
          <input value={form.consignor} onChange={set("consignor")} placeholder="Symphony Limited" disabled={locked} />
        </Field>
        <Field label="Consignee" error={issues.consignee}>
          <input value={form.consignee} onChange={set("consignee")} placeholder="Gupta Electronics" disabled={locked} />
        </Field>
        <Field label="Consignor address" className="span-2">
          <textarea rows={2} value={form.consignor_address} onChange={set("consignor_address")} disabled={locked} />
        </Field>
        <Field label="Consignee address" className="span-2">
          <textarea rows={2} value={form.consignee_address} onChange={set("consignee_address")} disabled={locked} />
        </Field>
        <Field label="From" error={issues.pickup_location}>
          <input value={form.pickup_location} onChange={set("pickup_location")} disabled={locked} />
        </Field>
        <Field label="To" error={issues.drop_location}>
          <input value={form.drop_location} onChange={set("drop_location")} disabled={locked} />
        </Field>
        <Field label="Delivery type">
          <Select value={form.delivery_type} onChange={set("delivery_type")} disabled={locked}>
            {DELIVERY_TYPES.map((value) => (
              <option key={value} value={value}>{value === "DOOR_DELIVERY" ? "Door" : "Godown"}</option>
            ))}
          </Select>
        </Field>
        <Field label="Delivery office address" className="span-2">
          <textarea rows={2} value={form.delivery_office_address} onChange={set("delivery_office_address")} disabled={locked} />
        </Field>
      </SectionCard>

      <SectionCard step="3" title="Goods" hint="Packages, weights, invoice and e-way">
        <Field label="Packages" error={issues.packages}>
          <input type="number" min="0" step="1" value={form.packages} onChange={set("packages")} disabled={locked} />
        </Field>
        <Field label="Packages label">
          <input value={form.packages_label} onChange={set("packages_label")} placeholder="CBOX" disabled={locked} />
        </Field>
        <Field label="Goods description" className="span-2" error={issues.goods_description}>
          <input value={form.goods_description} onChange={set("goods_description")} disabled={locked} />
        </Field>
        <Field label="Weight (kg)" error={issues.weight_kg}>
          <input type="number" min="0" step="0.01" value={form.weight_kg} onChange={set("weight_kg")} disabled={locked} />
        </Field>
        <Field label="Charged weight (kg)" error={issues.charged_weight_kg}>
          <input type="number" min="0" step="0.01" value={form.charged_weight_kg} onChange={set("charged_weight_kg")} disabled={locked} />
        </Field>
        <Field label="Rate / remark" className="span-2">
          <input value={form.rate_remark} onChange={set("rate_remark")} disabled={locked} />
        </Field>
        <Field label="Invoice value">
          <input value={form.invoice_value} onChange={set("invoice_value")} placeholder="AS PER INVOICE" disabled={locked} />
        </Field>
        <Field label="Invoice no">
          <input value={form.invoice_no} onChange={set("invoice_no")} disabled={locked} />
        </Field>
        <Field label="E-way bill no">
          <input value={form.eway_bill_no} onChange={set("eway_bill_no")} disabled={locked} />
        </Field>
        <Field label="From no" hint="Optional">
          <input value={form.from_no} onChange={set("from_no")} disabled={locked} />
        </Field>
      </SectionCard>

      <SectionCard step="4" title="Risk" hint="Insurance at carrier / owner risk">
        <Field label="Insurance at risk">
          <Select value={form.insurance_at_risk} onChange={set("insurance_at_risk")} disabled={locked}>
            {INSURANCE_AT_RISK.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </Select>
        </Field>
        <Field label="Insurance company">
          <input value={form.insurance_company} onChange={set("insurance_company")} disabled={locked} />
        </Field>
        <Field label="Policy no">
          <input value={form.insurance_policy_no} onChange={set("insurance_policy_no")} disabled={locked} />
        </Field>
        <Field label="Insurance date">
          <input type="date" value={form.insurance_date} onChange={set("insurance_date")} disabled={locked} />
        </Field>
        <Field label="Insurance amount" error={issues.insurance_amount}>
          <input type="number" min="0" step="0.01" value={form.insurance_amount} onChange={set("insurance_amount")} disabled={locked} />
        </Field>
      </SectionCard>

      <SectionCard step="5" title="Charges" hint="Freight and other LR charges">
        <div className="span-2 bilty-charges">
          {issues.charges ? <p className="form-error">{issues.charges}</p> : null}
          {form.charges.map((row, index) => (
            <div className="bilty-charge-row" key={row.charge_type}>
              <Field label={index === 0 ? "Charge type" : ""}>
                <input value={row.charge_type.replaceAll("_", " ")} readOnly className="readonly-input" />
              </Field>
              <Field label={index === 0 ? "Amount" : ""} error={issues[`charge_${index}`]}>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={row.amount}
                  onChange={(event) => setCharge(index, "amount", event.target.value)}
                  disabled={locked}
                />
              </Field>
            </div>
          ))}
          <div className="bilty-charges-foot">
            <p className="total-line">Total amount · {money(total)}</p>
          </div>
        </div>
        <Field label="Payment mode" error={issues.payment_mode}>
          <Select value={form.payment_mode} onChange={set("payment_mode")} disabled={locked}>
            {PAYMENT_MODES.map((value) => (
              <option key={value} value={value}>{value.replaceAll("_", " ")}</option>
            ))}
          </Select>
        </Field>
        <Field label="GST payer" error={issues.gst_payer}>
          <Select value={form.gst_payer} onChange={set("gst_payer")} disabled={locked}>
            {GST_PAYERS.map((value) => (
              <option key={value} value={value}>{value.replaceAll("_", " ")}</option>
            ))}
          </Select>
        </Field>
      </SectionCard>

      {error ? <p className="form-error">{error}</p> : null}
      <div className="form-actions">
        <button className="btn btn-ghost" type="button" onClick={onClose}>Close</button>
        {locked ? (
          onPrint ? (
            <button className="btn btn-primary" type="button" onClick={onPrint}>Print copies</button>
          ) : null
        ) : (
          <>
            <button className="btn btn-primary" type="submit" disabled={busy || preparing || !recordId}>
              {preparing ? "Getting number…" : busy ? "Saving..." : "Save details"}
            </button>
            {canConfirm ? (
              <button
                className="btn btn-primary"
                type="button"
                disabled={busy || preparing || !recordId}
                onClick={() => save({ confirm: true })}
              >
                Confirm
              </button>
            ) : null}
          </>
        )}
      </div>
    </form>
  );
}

function ReserveForm({ onClose, onReserved }) {
  const [biltyDate, setBiltyDate] = useState(todayIso());
  const [count, setCount] = useState("10");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [lastNumbers, setLastNumbers] = useState([]);

  const reserveNext = async () => {
    setBusy(true);
    setError("");
    try {
      const data = await api(endpoints.biltyReserve, {
        method: "POST",
        body: { bilty_date: biltyDate },
      });
      const bilty = extractBilty(data, data);
      const number = bilty.bilty_number || data.bilty_number || data.reserved?.[0];
      setLastNumbers(number ? [number] : []);
      onReserved(number ? `Reserved ${number}` : "Bilty number reserved", bilty);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const reserveRange = async () => {
    const n = Number(count);
    if (!Number.isInteger(n) || n < 1) {
      setError("Enter a count of at least 1");
      return;
    }
    if (n > MAX_RANGE) {
      setError(`Reserve at most ${MAX_RANGE} at a time`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = await api(endpoints.biltyReserveRange, {
        method: "POST",
        body: { count: n, bilty_date: biltyDate },
      });
      const numbers = (data.reserved || data.bilties || [])
        .map((row) => (typeof row === "string" ? row : row.bilty_number))
        .filter(Boolean);
      setLastNumbers(numbers);
      const done = numbers.length || data.count || 0;
      if (done) onReserved(`${done} bilty number${done === 1 ? "" : "s"} reserved`);
      else setError("No numbers reserved");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bilty-reserve stack">
      <p className="muted">Reserve numbers only — fill LR details after opening a reserved bilty.</p>
      <div className="form-grid">
        <Field label="Bilty date">
          <input type="date" value={biltyDate} onChange={(event) => setBiltyDate(event.target.value)} />
        </Field>
        <Field label="Range count" hint={`Up to ${MAX_RANGE}`}>
          <input type="number" min="1" max={MAX_RANGE} value={count} onChange={(event) => setCount(event.target.value)} />
        </Field>
      </div>

      <div className="page-actions bilty-reserve-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>Close</button>
        <div className="bilty-reserve-actions-end">
          <button type="button" className="btn btn-ghost" onClick={reserveRange} disabled={busy}>
            {Number.isInteger(Number(count)) && Number(count) > 0
              ? `Reserve ${Number(count)} number${Number(count) === 1 ? "" : "s"}`
              : "Reserve numbers"}
          </button>
          <button type="button" className="btn btn-primary" onClick={reserveNext} disabled={busy}>
            {busy ? "Reserving..." : "Reserve next number"}
          </button>
        </div>
      </div>

      {lastNumbers.length ? (
        <div className="bilty-reserve-result">
          <strong>Reserved</strong>
          <p>{lastNumbers.join(", ")}</p>
        </div>
      ) : null}

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}

function CancelBiltyForm({ bilty, onClose, onCancelled }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (!reason.trim()) {
      setError("Cancel reason is required");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(endpoints.bilty(bilty.id), {
        method: "DELETE",
        body: { cancel_reason: reason.trim() },
      });
      onCancelled();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="stack" noValidate>
      <p className="muted">Cancel bilty <strong>{bilty.bilty_number}</strong>. Reason is required.</p>
      <Field label="Cancel reason" required error={error && !reason.trim() ? error : ""}>
        <textarea rows={3} value={reason} onChange={(event) => { setReason(event.target.value); setError(""); }} placeholder="Wrong booking / duplicate / customer cancelled" />
      </Field>
      {error && reason.trim() ? <p className="form-error">{error}</p> : null}
      <FormActions onCancel={onClose} busy={busy} submitLabel="Cancel bilty" />
    </form>
  );
}

const SECTION_TITLES = {
  header: "Bilty details",
  party_route: "Party & Route",
  goods: "Goods",
  freight: "Freight / Charges",
  insurance_terms: "Insurance / Terms",
  delivery_note: "Delivery note",
};

const DRIVER_HIDDEN_SECTIONS = new Set(["freight", "insurance_terms"]);
const HEADER_BRANDING_FIELDS = new Set([
  "address",
  "biltydate",
  "biltynumber",
  "color",
  "colorhex",
  "colorname",
  "company",
  "companyaddress",
  "companygstin",
  "companyname",
  "companypan",
  "companyphone",
  "copy",
  "copytype",
  "email",
  "gstin",
  "mobile",
  "pan",
  "phone",
  "title",
  "transporteraddress",
  "transportergstin",
  "transportername",
  "transporterpan",
]);

function isEmptyField(value) {
  if (value === null || value === undefined) return true;
  if (typeof value === "string" && value.trim() === "") return true;
  if (Array.isArray(value) && value.length === 0) return true;
  return false;
}

function sectionEntries(section, { hideEmpty = true } = {}) {
  if (!section || typeof section !== "object") return [];
  if (Array.isArray(section)) {
    return section.flatMap((row, index) => {
      if (row && typeof row === "object") {
        const label = row.label || row.key || row.charge_type || `Item ${index + 1}`;
        const value = row.value ?? row.amount ?? row.text
          ?? Object.entries(row)
            .filter(([k]) => !["label", "key", "charge_type"].includes(k))
            .map(([, v]) => v)
            .filter((v) => typeof v !== "object")
            .join(" · ");
        if (hideEmpty && isEmptyField(value)) return [];
        return [[label, value]];
      }
      if (hideEmpty && isEmptyField(row)) return [];
      return [[`Item ${index + 1}`, row]];
    });
  }
  return Object.entries(section).flatMap(([key, value]) => {
    if (key === "charges") return [];
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const nested = Object.entries(value)
        .filter(([, v]) => !(hideEmpty && isEmptyField(v)))
        .map(([k, v]) => `${prettyLabel(k)}: ${v ?? "—"}`)
        .join(" · ");
      if (hideEmpty && !nested) return [];
      return [[key, nested || "—"]];
    }
    if (Array.isArray(value)) {
      if (hideEmpty && !value.length) return [];
      return [[key, value.map((item) => (typeof item === "object" ? JSON.stringify(item) : item)).join(", ")]];
    }
    if (hideEmpty && isEmptyField(value)) return [];
    return [[key, value]];
  });
}

function prettyKey(key) {
  return prettyLabel(key);
}

function sectionValue(section, keys) {
  for (const key of keys) {
    if (!isEmptyField(section?.[key])) return section[key];
  }
  return "";
}

function normalizeCopyType(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/[\s-]+/g, "_")
    .replace(/_COPY$/, "");
}

function resolveVisibleSections(page) {
  const sections = page?.sections && typeof page.sections === "object" ? page.sections : {};
  const copyType = String(page?.copy_type || "").toUpperCase();
  const isDriver = copyType === "DRIVER";

  let keys = Array.isArray(page?.visible_sections) && page.visible_sections.length
    ? page.visible_sections.map(String)
    : Object.keys(sections);

  // Never invent sections that are not present on this page payload.
  keys = keys.filter((key) => Object.prototype.hasOwnProperty.call(sections, key));

  // Driver copy: never render freight / insurance blocks.
  if (isDriver) {
    keys = keys.filter((key) => !DRIVER_HIDDEN_SECTIONS.has(key));
  }

  return keys;
}

function freightChargeRows(block) {
  if (!block || typeof block !== "object") return [];
  if (Array.isArray(block.charges)) return block.charges;
  if (Array.isArray(block)) return block;
  return [];
}

function BiltyPrintSection({ sectionKey, block, color, entries: suppliedEntries }) {
  const title = SECTION_TITLES[sectionKey] || prettyLabel(sectionKey);
  const allEntries = suppliedEntries || sectionEntries(block, { hideEmpty: true });
  const entries = sectionKey === "freight"
    ? allEntries.filter(([key]) => String(key).toLowerCase() !== "total_amount")
    : allEntries;
  const chargeRows = sectionKey === "freight" ? freightChargeRows(block) : [];
  const total = sectionKey === "freight" && block && typeof block === "object" && !Array.isArray(block)
    ? block.total_amount
    : null;
  const entryRows = [];
  for (let index = 0; index < entries.length; index += 2) {
    entryRows.push(entries.slice(index, index + 2));
  }

  if (!entries.length && !chargeRows.length && total == null) {
    if (sectionKey === "delivery_note" && (typeof block === "string" || block == null)) {
      return (
        <Fragment>
          <tr className="bilty-form-section-title" style={{ "--copy-color": color }}>
            <th colSpan={4}>{title}</th>
          </tr>
          <tr><td colSpan={4}>{block ? String(block) : "—"}</td></tr>
        </Fragment>
      );
    }
    return null;
  }

  return (
    <Fragment>
      <tr className="bilty-form-section-title" style={{ "--copy-color": color }}>
        <th colSpan={4}>{title}</th>
      </tr>
      {chargeRows.map((row, index) => (
        <tr key={`charge-${index}`}>
          <th scope="row">Charge</th>
          <td>{prettyKey(row.charge_type || row.label || `Charge ${index + 1}`)}</td>
          <th scope="row">Amount</th>
          <td>{isEmptyField(row.amount ?? row.value) ? "—" : money(row.amount ?? row.value)}</td>
        </tr>
      ))}
      {entryRows.map((row, rowIndex) => (
        <tr key={`entry-${rowIndex}`}>
          {row.map(([entryKey, value]) => (
            <Fragment key={String(entryKey)}>
              <th scope="row">{prettyKey(entryKey)}</th>
              <td>{isEmptyField(value) ? "—" : String(value)}</td>
            </Fragment>
          ))}
          {row.length === 1 ? <td colSpan={2} aria-hidden="true" /> : null}
        </tr>
      ))}
      {total != null && total !== "" ? (
        <tr className="bilty-form-total">
          <th colSpan={3}>Total freight</th>
          <td>{money(total)}</td>
        </tr>
      ) : null}
    </Fragment>
  );
}

function BiltyPrintPage({ page, pageBreakAfter, companyName, companyLogo }) {
  const sections = page?.sections && typeof page.sections === "object" ? page.sections : {};
  const color = normalizeHex(page?.color_hex) || "#FFFFFF";
  const visible = resolveVisibleSections(page);
  const isDriver = String(page?.copy_type || "").toUpperCase() === "DRIVER";
  const header = sections.header && typeof sections.header === "object" ? sections.header : {};
  const biltyNo = header.bilty_number || page?.bilty_number || "Bilty";
  const biltyDate = header.bilty_date || page?.bilty_date;
  const companyTitle = sectionValue(header, ["company_name", "transporter_name", "company"])
    || page?.company_name
    || companyName
    || "—";
  const companyAddress = sectionValue(header, ["company_address", "transporter_address", "address"]);
  const companyGstin = sectionValue(header, ["company_gstin", "transporter_gstin", "gstin"]);
  const companyPan = sectionValue(header, ["company_pan", "transporter_pan", "pan"]);
  const companyContact = sectionValue(header, ["company_phone", "phone", "mobile", "contact_no"]);
  const headerEntries = sectionEntries(header, { hideEmpty: true }).filter(([key]) => (
    !HEADER_BRANDING_FIELDS.has(String(key).toLowerCase().replace(/[^a-z0-9]/g, ""))
  ));

  return (
    <article
      className={`bilty-print-sheet bilty-print-page${pageBreakAfter ? " break-after" : ""}${isDriver ? " is-driver" : ""}`}
      data-copy-type={page?.copy_type || ""}
      style={{
        "--copy-color": color,
        borderColor: "#555",
      }}
    >
      <header className="bilty-form-brand">
        <div className="bilty-form-brand-main">
          {companyLogo ? <img className="bilty-form-logo" src={companyLogo} alt={`${companyTitle} logo`} /> : null}
          <div className="bilty-form-company">
            <p className="bilty-print-kicker">GOODS CONSIGNMENT NOTE / LORRY RECEIPT</p>
            <h1>{companyTitle}</h1>
            {companyAddress ? <p>{String(companyAddress)}</p> : null}
            {(companyGstin || companyPan || companyContact) ? (
              <p className="bilty-form-contact">
                {[
                  companyGstin ? `GSTIN: ${companyGstin}` : "",
                  companyPan ? `PAN: ${companyPan}` : "",
                  companyContact ? `Contact: ${companyContact}` : "",
                ].filter(Boolean).join(" · ")}
              </p>
            ) : null}
          </div>
        </div>
        <div className="bilty-form-copy" style={{ borderColor: color }}>
          <strong>{page?.title || prettyLabel(page?.copy_type)}</strong>
          <span>{isDriver ? "Limited fields" : "Lorry receipt"}</span>
        </div>
      </header>

      <table className="bilty-print-table bilty-form-meta">
        <tbody>
          <tr>
            <th scope="row">Bilty No.</th>
            <td>{biltyNo}</td>
            <th scope="row">Date</th>
            <td>{biltyDate ? formatDate(biltyDate) : "—"}</td>
          </tr>
        </tbody>
      </table>

      <table className="bilty-print-table bilty-form-table">
        <tbody>
          {visible.map((sectionKey) => (
            <BiltyPrintSection
              key={sectionKey}
              sectionKey={sectionKey}
              block={sections[sectionKey]}
              entries={sectionKey === "header" ? headerEntries : undefined}
              color={color}
            />
          ))}
        </tbody>
      </table>

      <footer className="bilty-print-sign">
        <div><span>Consignor</span><em /></div>
        <div><span>Driver</span><em /></div>
        <div><span>Authorised signatory</span><em /></div>
      </footer>
    </article>
  );
}

function CopySettingsForm({ copies, onClose, onSaved }) {
  const [rows, setRows] = useState(() => normalizeCopySettings({ copies }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const setRow = (index, key, value) => {
    setRows((current) => current.map((row, i) => {
      if (i !== index) return row;
      const next = { ...row, [key]: value };
      if (key === "color_hex") next.color_hex = normalizeHex(value) || value;
      return next;
    }));
  };

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = {
        copies: rows.map((row, index) => ({
          copy_type: row.copy_type,
          label: row.label.trim() || `${prettyLabel(row.copy_type)} Copy`,
          color_hex: normalizeHex(row.color_hex) || "#FFFFFF",
          color_name: row.color_name.trim() || "Custom",
          sort_order: Number(row.sort_order) || index + 1,
        })),
      };
      const data = await api(endpoints.biltyCopySettings, { method: "PUT", body: payload });
      onSaved(normalizeCopySettings(data.copies ? data : payload));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="bilty-copy-settings" noValidate>
      <p className="muted">Confirm final colours with sir — these defaults are fine until then.</p>
      {rows.map((row, index) => (
        <div className="bilty-copy-settings-row" key={row.copy_type}>
          <div className="bilty-copy-swatch" style={{ background: normalizeHex(row.color_hex) || "#fff" }} />
          <Field label="Copy">
            <input value={row.label} onChange={(event) => setRow(index, "label", event.target.value)} />
          </Field>
          <Field label="Color name">
            <input value={row.color_name} onChange={(event) => setRow(index, "color_name", event.target.value)} />
          </Field>
          <Field label="Picker">
            <input
              type="color"
              value={normalizeHex(row.color_hex) || "#FFFFFF"}
              onChange={(event) => setRow(index, "color_hex", event.target.value)}
            />
          </Field>
          <Field label="Hex">
            <input
              value={row.color_hex}
              onChange={(event) => setRow(index, "color_hex", event.target.value)}
              placeholder="#FFFFFF"
            />
          </Field>
        </div>
      ))}
      {error ? <p className="form-error">{error}</p> : null}
      <FormActions onCancel={onClose} busy={busy} submitLabel="Save colours" />
    </form>
  );
}

function PrintScreen({ bilty, onClose }) {
  const { company, user } = useAuth();
  const companyName = company?.name || user?.company_name || getActiveCompany()?.name || "";
  const companyId = company?.id || user?.company_id || getActiveCompany()?.id || "default";
  const logoStorageKey = `tms_bilty_logo_${companyId}`;
  const biltyId = bilty?.id;
  const [copies, setCopies] = useState(DEFAULT_COPY_SETTINGS);
  const [selected, setSelected] = useState(() => new Set([COPY_TYPES[0]]));
  const [companyLogo, setCompanyLogo] = useState("");
  const [logoError, setLogoError] = useState("");
  const [print, setPrint] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setLoadingSettings(true);
    api(endpoints.biltyCopySettings)
      .then((data) => {
        if (!alive) return;
        const next = normalizeCopySettings(data);
        setCopies(next);
        setSelected(new Set(next[0] ? [next[0].copy_type] : []));
      })
      .catch(() => {
        if (!alive) return;
        setCopies(DEFAULT_COPY_SETTINGS);
        setSelected(new Set([DEFAULT_COPY_SETTINGS[0].copy_type]));
      })
      .finally(() => alive && setLoadingSettings(false));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    try {
      setCompanyLogo(localStorage.getItem(logoStorageKey) || "");
      setLogoError("");
    } catch (err) {
      setLogoError(`Could not load saved logo: ${err.message}`);
    }
  }, [logoStorageKey]);

  const selectedList = copies
    .filter((row) => selected.has(row.copy_type))
    .map((row) => row.copy_type);

  const toggleCopy = (copyType) => {
    setSelected(new Set([copyType]));
    setPrint(null);
    setError("");
  };

  const uploadCompanyLogo = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setLogoError("Choose an image file for the company logo.");
      return;
    }
    if (file.size > 1024 * 1024) {
      setLogoError("Logo image must be 1 MB or smaller.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        setLogoError("Could not read this logo image.");
        return;
      }
      try {
        localStorage.setItem(logoStorageKey, reader.result);
        setCompanyLogo(reader.result);
        setLogoError("");
      } catch (err) {
        setLogoError(`Could not save logo: ${err.message}`);
      }
    };
    reader.onerror = () => setLogoError("Could not read this logo image.");
    reader.readAsDataURL(file);
  };

  const removeCompanyLogo = () => {
    try {
      localStorage.removeItem(logoStorageKey);
      setCompanyLogo("");
      setLogoError("");
    } catch (err) {
      setLogoError(`Could not remove logo: ${err.message}`);
    }
  };

  const loadPreview = async () => {
    if (!biltyId) {
      setError("Missing bilty id");
      return null;
    }
    if (!selectedList.length) {
      setError("Select at least one copy");
      return null;
    }
    setLoadingPreview(true);
    setError("");
    try {
      let data;
      try {
        data = await api(endpoints.biltyPrint(biltyId), {
          method: "POST",
          body: { copies: selectedList },
        });
      } catch (postError) {
        const query = selectedList.join(",");
        try {
          data = await api(`${endpoints.biltyPrint(biltyId)}?copies=${encodeURIComponent(query)}`);
        } catch {
          throw postError;
        }
      }

      const result = data.print || data;
      const pages = Array.isArray(result.pages) ? result.pages : [];
      const selectedType = normalizeCopyType(selectedList[0]);
      let selectedPages = pages.filter((page) => normalizeCopyType(
        page.copy_type
          || page.copyType
          || page.copy_name
          || page.copyName
          || page.copy?.copy_type
          || page.title
      ) === selectedType);
      if (!selectedPages.length && pages.length === 1 && !pages[0].copy_type) {
        selectedPages = pages;
      }
      if (!selectedPages.length) {
        throw new Error(`No print page was returned for ${prettyLabel(selectedList[0])} copy.`);
      }
      const nextPrint = { ...result, pages: selectedPages, page_count: selectedPages.length };
      setPrint(nextPrint);
      if (selectedPages.length > 1) {
        setError(`Selected copy has ${selectedPages.length} pages. Only 1 page can be printed.`);
      }
      return nextPrint;
    } catch (err) {
      setPrint(null);
      setError(err.message);
      return null;
    } finally {
      setLoadingPreview(false);
    }
  };

  const handlePrint = async () => {
    const ready = print?.pages?.length ? print : await loadPreview();
    if (!ready?.pages?.length) return;
    if (ready.pages.length > 1) {
      setError(`This copy needs ${ready.pages.length} pages. Printing is limited to 1 page.`);
      return;
    }
    window.setTimeout(() => window.print(), 50);
  };

  const pages = print?.pages || [];
  const title = bilty?.bilty_number || "Bilty";

  return (
    <div className="bilty-print">
      <div className="bilty-print-toolbar no-print">
        <div>
          <strong>Print · {title}</strong>
          <p className="muted">One saved bilty · choose one copy · maximum 1 page</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-ghost" onClick={() => setSettingsOpen(true)}>
            Print settings
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={loadingPreview || !selectedList.length}
            onClick={loadPreview}
          >
            {loadingPreview ? "Loading..." : "Preview"}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={loadingPreview || !selectedList.length}
            onClick={handlePrint}
          >
            Print
          </button>
        </div>
      </div>

      <div className="bilty-copy-picker no-print">
        {copies.map((row) => {
          const limited = String(row.copy_type).toUpperCase() === "DRIVER";
          return (
            <label
              className={`bilty-copy-check${limited ? " limited" : ""}${selected.has(row.copy_type) ? " is-selected" : ""}`}
              key={row.copy_type}
            >
              <input
                type="radio"
                name="bilty-copy"
                checked={selected.has(row.copy_type)}
                onChange={() => toggleCopy(row.copy_type)}
                disabled={loadingSettings}
              />
              <span className="bilty-copy-dot" style={{ background: row.color_hex }} />
              <span>
                {row.label}
                <small>
                  {row.color_name}
                  {limited ? (
                    <em className="bilty-copy-badge">Limited fields</em>
                  ) : null}
                </small>
              </span>
            </label>
          );
        })}
      </div>

      {error ? <Banner>{error}</Banner> : null}

      {pages.length ? (
        <div className="bilty-print-pages">
          <p className="muted no-print">
            {pages.length} page(s) · one selected copy
          </p>
          {pages.map((page, index) => (
            <BiltyPrintPage
              key={`${page.copy_type || "copy"}-${page.page || index}`}
              page={page}
              pageBreakAfter={index < pages.length - 1 && page?.page_break_after}
              companyName={companyName}
              companyLogo={companyLogo}
            />
          ))}
        </div>
      ) : (
        <p className="muted no-print pad">
          Select one copy, then Preview or Print. Same bilty id — no extra records.
        </p>
      )}

      {settingsOpen ? (
        <div className="bilty-copy-settings-panel no-print">
          <div className="panel-section-head">
            <div>
              <h3>Print settings</h3>
              <p className="muted">Add a company logo and set copy colours.</p>
            </div>
            <button type="button" className="btn btn-ghost" onClick={() => setSettingsOpen(false)}>Hide</button>
          </div>
          <section className="bilty-logo-settings">
            <div>
              <strong>Company logo</strong>
              <p className="muted">PNG, JPG or WebP · max 1 MB · saved in this browser for this company</p>
            </div>
            {companyLogo ? (
              <img className="bilty-logo-preview" src={companyLogo} alt={`${companyName || "Company"} logo preview`} />
            ) : (
              <span className="muted">No logo uploaded</span>
            )}
            <label className="btn btn-ghost bilty-logo-upload">
              {companyLogo ? "Replace logo" : "Upload logo"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={uploadCompanyLogo}
              />
            </label>
            {companyLogo ? (
              <button type="button" className="btn btn-ghost" onClick={removeCompanyLogo}>Remove logo</button>
            ) : null}
            {logoError ? <p className="form-error">{logoError}</p> : null}
          </section>
          <CopySettingsForm
            copies={copies}
            onClose={() => setSettingsOpen(false)}
            onSaved={(next) => {
              setCopies(next);
              setSelected((current) => {
                const currentType = [...current][0];
                const copyType = next.some((row) => row.copy_type === currentType)
                  ? currentType
                  : next[0]?.copy_type;
                return new Set(copyType ? [copyType] : []);
              });
              setPrint(null);
              setSettingsOpen(false);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

function BiltyDetail({ row, onClose, onOpen, onPrint, onCancel, busy }) {
  const status = String(row.status || "").toUpperCase();
  const reserved = status === "RESERVED";
  const draft = status === "DRAFT" || status === "CREATED";
  const locked = isBiltyReadonly(status);
  const route = row.pickup_location || row.drop_location
    ? `${row.pickup_location || "?"} → ${row.drop_location || "?"}`
    : "—";

  return (
    <div className="stack">
      <DetailList rows={[
        ["Bilty number", row.bilty_number],
        ["Date", formatDate(row.bilty_date)],
        ["Status", row.status],
        ["Consignor", row.consignor],
        ["Consignee", row.consignee],
        ["Route", route],
        ["Truck no", row.truck_no],
        ["Delivery", row.delivery_type],
        ["Packages", row.packages != null ? `${row.packages}${row.packages_label ? ` ${row.packages_label}` : ""}` : "—"],
        ["Goods", row.goods_description],
        ["E-way bill", row.eway_bill_no],
        ["Payment", row.payment_mode],
        ["GST payer", row.gst_payer],
        ["Total", row.total_amount != null ? money(row.total_amount) : "—"],
        ["Insurance risk", row.insurance_at_risk],
        ["Created", formatDate(row.created_at)],
        ["Updated", formatDate(row.updated_at)],
      ]} />

      <div className="page-actions bilty-detail-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>Close</button>
        {status !== "CANCELLED" ? (
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
        ) : null}
        {locked || draft ? (
          <button type="button" className="btn btn-ghost" onClick={onPrint} disabled={busy}>Print</button>
        ) : null}
        {reserved || draft ? (
          <button type="button" className="btn btn-primary" onClick={onOpen} disabled={busy}>
            {reserved ? "Open" : "Edit details"}
          </button>
        ) : null}
        {locked ? (
          <button type="button" className="btn btn-primary" onClick={onOpen} disabled={busy}>View</button>
        ) : null}
      </div>
    </div>
  );
}

export default function Loads() {
  const [params] = useSearchParams();
  const toast = useToast();
  const [query, setQuery] = useState(params.get("q") || "");
  const [open, setOpen] = useState(false);
  const [reserveOpen, setReserveOpen] = useState(false);
  const [status, setStatus] = useState("");
  const [detail, setDetail] = useState(null);
  const [editRow, setEditRow] = useState(null);
  const [cancelRow, setCancelRow] = useState(null);
  const [printBilty, setPrintBilty] = useState(null);
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);

  const { data, loading, error, reload } = useResource(async () => {
    const bilties = await fetchAll(endpoints.bilties, "bilties");
    return {
      rows: bilties.rows,
      total: bilties.total,
    };
  }, []);

  const filtered = useMemo(
    () => (data?.rows || []).filter((row) => (
      (!status || String(row.status) === status)
      && includesQuery(row, query, [
        "bilty_number",
        "status",
        "consignor",
        "consignee",
        "pickup_location",
        "drop_location",
        "truck_no",
        "goods_description",
      ])
    )),
    [data, query, status]
  );
  const pager = usePaged(filtered);
  const focus = useSearchFocus(params, filtered, pager.setPage);

  useEffect(() => setQuery(params.get("q") || ""), [params]);

  const statusOptions = useMemo(() => {
    const present = statusList(data?.rows);
    return [...STATUSES, ...present.filter((value) => !STATUSES.includes(value))];
  }, [data]);

  const route = (row) => (row.pickup_location || row.drop_location
    ? `${row.pickup_location || "?"} → ${row.drop_location || "?"}`
    : "—");

  const loadBilty = async (row) => {
    const data = await api(endpoints.bilty(row.id));
    return extractBilty(data, row);
  };

  const openDetail = async (row) => {
    setActionError("");
    setBusy(true);
    try {
      setDetail(await loadBilty(row));
    } catch (err) {
      setDetail(row);
      setActionError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const openForm = async (row) => {
    setActionError("");
    setDetail(null);
    setBusy(true);
    try {
      setEditRow(await loadBilty(row));
    } catch (err) {
      setEditRow(row);
      setActionError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const openPrint = (row) => {
    setActionError("");
    setDetail(null);
    setPrintBilty(row);
  };

  const afterSave = (message, bilty, { openPrintAfter = false } = {}) => {
    toast(message);
    reload();
    if (openPrintAfter && bilty?.id) setPrintBilty(extractBilty({ bilty }, bilty));
  };

  useEffect(() => {
    const printId = params.get("print");
    if (!printId || !data?.rows) return;
    const row = data.rows.find((item) => String(item.id) === String(printId));
    if (row) setPrintBilty(row);
  }, [params, data]);

  return (
    <section>
      <PageHeader title="Bilty" subtitle="Reserve numbers → open reserved LR → confirm → print selected copy.">
        <button className="btn btn-ghost" type="button" onClick={() => setOpen(true)}>
          New bilty
        </button>
        <button className="btn btn-primary" type="button" onClick={() => setReserveOpen(true)}>
          Reserve
        </button>
      </PageHeader>
      <Banner>{error || actionError}</Banner>
      <article className="card table-card">
        <div className="card-head">
          <h2>Bilties {data ? <span className="count">{filtered.length}</span> : null}</h2>
          <SearchField value={query} onChange={(value) => { setQuery(value); pager.setPage(1); }} />
        </div>
        <ChipFilter options={statusOptions} value={status} onChange={(value) => { setStatus(value); pager.setPage(1); }} />
        {loading ? <p className="muted pad">Loading bilties...</p> : (
          <DataTable
            rows={pager.rows}
            highlightId={focus}
            empty={query || status ? "No bilties match this search." : "No bilties yet."}
            emptyAction={query || status ? null : { label: "Reserve number", onClick: () => setReserveOpen(true) }}
            columns={[
              { key: "bilty_number", label: "Bilty number", render: (row) => row.bilty_number },
              { key: "route", label: "From → To", render: route },
              { key: "truck", label: "Truck no", render: (row) => row.truck_no || "—" },
              {
                key: "status",
                label: "Status",
                render: (row) => <StatusPill value={row.status} />,
              },
              { key: "created", label: "Created", render: (row) => formatDate(row.created_at) },
              {
                key: "actions",
                label: "",
                render: (row) => {
                  const st = String(row.status || "").toUpperCase();
                  return (
                    <div className="row-actions">
                      {st === "RESERVED" ? (
                        <button type="button" className="btn btn-ghost table-action" onClick={() => openForm(row)}>Open</button>
                      ) : null}
                      {st === "DRAFT" || st === "CREATED" ? (
                        <button type="button" className="btn btn-ghost table-action" onClick={() => openForm(row)}>Edit</button>
                      ) : null}
                      {isBiltyReadonly(st) || st === "DRAFT" || st === "CREATED" ? (
                        <button type="button" className="btn btn-ghost table-action" onClick={() => openPrint(row)}>Print</button>
                      ) : null}
                      <ViewButton onClick={() => openDetail(row)} />
                    </div>
                  );
                },
              },
            ]}
          />
        )}
        <Pager page={pager.page} totalPages={pager.totalPages} rangeLabel={pager.rangeLabel} onPage={pager.setPage} />
      </article>

      {detail ? (
        <Modal title={detail.bilty_number} onClose={() => setDetail(null)} wide>
          <BiltyDetail
            row={detail}
            busy={busy}
            onClose={() => setDetail(null)}
            onOpen={() => openForm(detail)}
            onPrint={() => openPrint(detail)}
            onCancel={() => {
              setCancelRow(detail);
              setDetail(null);
            }}
          />
        </Modal>
      ) : null}

      {printBilty ? (
        <Modal title={`Print · ${printBilty.bilty_number || "Bilty"}`} onClose={() => setPrintBilty(null)} wide>
          <PrintScreen bilty={printBilty} onClose={() => setPrintBilty(null)} />
        </Modal>
      ) : null}

      {reserveOpen ? (
        <Modal title="Reserve bilty numbers" onClose={() => setReserveOpen(false)}>
          <ReserveForm
            onClose={() => setReserveOpen(false)}
            onReserved={(message) => {
              toast(message);
              reload();
            }}
          />
        </Modal>
      ) : null}

      {cancelRow ? (
        <Modal title={`Cancel · ${cancelRow.bilty_number}`} onClose={() => setCancelRow(null)}>
          <CancelBiltyForm
            bilty={cancelRow}
            onClose={() => setCancelRow(null)}
            onCancelled={() => {
              setCancelRow(null);
              toast("Bilty cancelled");
              reload();
            }}
          />
        </Modal>
      ) : null}

      {open ? (
        <Modal title="New Bilty" onClose={() => setOpen(false)} wide>
          <ShipmentForm
            onClose={() => setOpen(false)}
            onCreated={(message, bilty) => {
              setOpen(false);
              afterSave(message || "Bilty created", bilty);
            }}
          />
        </Modal>
      ) : null}

      {editRow ? (
        <Modal
          title={`${isBiltyReadonly(editRow.status) ? "View" : "Open"} · ${editRow.bilty_number}`}
          onClose={() => setEditRow(null)}
          wide
        >
          <ShipmentForm
            biltyId={editRow.id}
            initial={editRow}
            readOnly={isBiltyReadonly(editRow.status)}
            onClose={() => setEditRow(null)}
            onPrint={() => {
              setPrintBilty(editRow);
              setEditRow(null);
            }}
            onCreated={(message, bilty) => {
              setEditRow(null);
              afterSave(message || "Bilty saved", bilty);
            }}
            onConfirm={(bilty) => {
              setEditRow(null);
              afterSave("Bilty confirmed", bilty, { openPrintAfter: true });
            }}
          />
        </Modal>
      ) : null}
    </section>
  );
}
