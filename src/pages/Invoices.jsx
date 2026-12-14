import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, fetchAll, openApiFile, pickList } from "../api";
import { endpoints } from "../api/endpoints";
import {
  Banner,
  DataTable,
  DetailList,
  Field,
  FormActions,
  FormLegend,
  Modal,
  PageHeader,
  Pager,
  RowActions,
  SearchField,
  Select,
  StatusPill,
  ViewButton,
} from "../components/ui";
import { useAuth } from "../auth";
import { calculateInvoice, calculateInvoiceTaxes } from "../invoiceCalculations";
import {
  blankIssues,
  formatDate,
  hasIssues,
  money,
  today,
  useResource,
} from "../lib";
import { useToast } from "../toast";
import { useModulePermissions } from "../useModulePermissions";

const INVOICE_STATUSES = ["DRAFT", "APPROVED", "SENT", "PARTIAL", "PAID", "OVERDUE", "CANCELLED"];
const TAX_PREFERENCES = ["AUTO", "INTRA_STATE", "INTER_STATE", "EXEMPT"];
const DEFAULT_SERVICE_DESCRIPTION = "Transportation of Goods by Road";
const DEFAULT_HSN_SAC = "996791";
const BILLABLE_TRIP_STATUSES = new Set([
  "DELIVERED",
  "FINAL_REPORT_SUBMITTED",
  "VERIFIED",
  "COMPLETED",
  "CLOSED",
]);
const BILLABLE_BILTY_STATUSES = new Set(["CONFIRMED", "USED", "COMPLETED"]);
const PAGE_SIZE = 10;

function normalizeStatus(value) {
  return String(value || "").trim().toUpperCase().replace(/\s+/g, "_");
}

const valueOf = (row, ...keys) => {
  for (const key of keys) {
    if (row?.[key] !== undefined && row?.[key] !== null) return row[key];
  }
  return "";
};

const invoiceTotal = (row) => valueOf(row, "total_amount", "total", "grand_total");
const invoiceBalance = (row) => valueOf(row, "balance_amount", "balance", "outstanding_amount");
const clientLabel = (row) => row?.client_name || row?.client?.client_name || row?.client?.name || "—";
const invoiceClientId = (row) => row?.client_id ?? row?.client?.id ?? "";
const relatedClientId = (row) => row?.client_id ?? row?.client?.id ?? row?.bilty?.client_id ?? "";
const unwrapInvoice = (response) => response?.invoice || response?.data?.invoice || response?.data || response;

function isOverdue(invoice) {
  const status = String(invoice.status || "").toUpperCase();
  const due = String(invoice.due_date || "").slice(0, 10);
  return ["SENT", "PARTIAL"].includes(status) && Boolean(due) && due < today();
}

function visibleStatus(invoice) {
  if (String(invoice.status || "").toUpperCase() === "OVERDUE" || isOverdue(invoice)) return "OVERDUE";
  return String(invoice.status || "DRAFT").toUpperCase();
}

function blankItem(item = {}) {
  return {
    trip_id: item.trip_id ? String(item.trip_id) : "",
    bilty_id: item.bilty_id ? String(item.bilty_id) : "",
    description: item.description || "",
    hsn_sac: item.hsn_sac || DEFAULT_HSN_SAC,
    consignor_invoice_number: item.consignor_invoice_number || "",
    consignor_invoice_date: String(item.consignor_invoice_date || "").slice(0, 10),
    consignor_name: item.consignor_name || "",
    from_location: item.from_location || "",
    destination: item.destination || "",
    vehicle_type: item.vehicle_type || "",
    vehicle_number: item.vehicle_number || "",
    gr_lr_number: item.gr_lr_number || "",
    reporting_date: String(item.reporting_date || "").slice(0, 10),
    delivery_date: String(item.delivery_date || "").slice(0, 10),
    quantity: String(item.quantity ?? 1),
    freight: String(item.freight ?? ""),
    detention: String(item.detention ?? ""),
    hamali: String(item.hamali ?? ""),
    other_charges: String(item.other_charges ?? ""),
    touchpoint_charges: String(item.touchpoint_charges ?? ""),
  };
}

function blankInvoice(invoice, companyName = "") {
  return {
    client_id: String(invoiceClientId(invoice) || ""),
    invoice_number: invoice?.invoice_number || "",
    invoice_date: String(invoice?.invoice_date || today()).slice(0, 10),
    due_date: String(invoice?.due_date || "").slice(0, 10),
    service_description: invoice?.service_description || DEFAULT_SERVICE_DESCRIPTION,
    hsn_sac: invoice?.hsn_sac || DEFAULT_HSN_SAC,
    payment_terms: invoice?.payment_terms || "",
    tax_preference: invoice?.tax_preference || "AUTO",
    tax_rate: String(invoice?.tax_rate ?? "18"),
    deduction_amount: String(invoice?.deduction_amount ?? ""),
    transporter_name: invoice?.transporter_name || companyName || "",
    transporter_gstin: invoice?.transporter_gstin || "",
    transporter_address: invoice?.transporter_address || "",
    items: Array.isArray(invoice?.items) && invoice.items.length
      ? invoice.items.map(blankItem)
      : [blankItem()],
  };
}

function numberOrNull(value) {
  if (value === "" || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function InvoiceForm({
  invoice,
  clients,
  trips,
  bilties,
  billedTripIds = new Set(),
  billedBiltyIds = new Set(),
  companyName = "",
  onClose,
  onSaved,
}) {
  const toast = useToast();
  const [form, setForm] = useState(() => blankInvoice(invoice, companyName));
  const [issues, setIssues] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const selectedClient = clients.find((client) => String(client.id) === String(form.client_id));
  const calculations = calculateInvoice(form.items);
  const taxBreakdown = calculateInvoiceTaxes(calculations.subtotal, form.tax_preference, form.tax_rate);
  const existingTripIds = new Set((invoice?.items || []).map((item) => String(item.trip_id || "")).filter(Boolean));
  const existingBiltyIds = new Set((invoice?.items || []).map((item) => String(item.bilty_id || "")).filter(Boolean));

  const availableTrips = useMemo(() => trips.filter((trip) => {
    const clientId = relatedClientId(trip);
    const tripId = String(trip.id);
    const existingInvoiceLink = String(form.client_id) === String(invoiceClientId(invoice))
      && existingTripIds.has(tripId);
    if (existingInvoiceLink) return true;
    if (!(form.client_id && clientId && String(clientId) === String(form.client_id))) return false;
    if (billedTripIds.has(tripId) && !existingTripIds.has(tripId)) return false;
    const status = normalizeStatus(trip.status);
    return !status || BILLABLE_TRIP_STATUSES.has(status);
  }), [trips, form.client_id, invoice, existingTripIds, billedTripIds]);

  const availableBilties = useMemo(() => bilties.filter((bilty) => {
    const clientId = relatedClientId(bilty);
    const biltyId = String(bilty.id);
    const existingInvoiceLink = String(form.client_id) === String(invoiceClientId(invoice))
      && existingBiltyIds.has(biltyId);
    if (existingInvoiceLink) return true;
    if (!(form.client_id && clientId && String(clientId) === String(form.client_id))) return false;
    if (billedBiltyIds.has(biltyId) && !existingBiltyIds.has(biltyId)) return false;
    const status = normalizeStatus(bilty.status);
    return !status || BILLABLE_BILTY_STATUSES.has(status);
  }), [bilties, form.client_id, invoice, existingBiltyIds, billedBiltyIds]);

  const setField = (key) => (event) => {
    const value = event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
    setIssues((current) => ({ ...current, [key]: "" }));
  };

  const setItemField = (index, key, value) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) => itemIndex === index
        ? { ...item, [key]: value }
        : item),
    }));
    setIssues((current) => ({ ...current, [`item_${index}`]: "" }));
  };

  const selectTrip = (index, tripId) => {
    const trip = availableTrips.find((row) => String(row.id) === String(tripId));
    setForm((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) => itemIndex === index
        ? {
          ...item,
          trip_id: tripId,
          bilty_id: "",
          from_location: trip?.source || item.from_location,
          destination: trip?.destination || item.destination,
          vehicle_number: trip?.vehicle_number || trip?.vehicle?.registration_no || item.vehicle_number,
          vehicle_type: trip?.vehicle_type || trip?.vehicle?.vehicle_type || item.vehicle_type,
          gr_lr_number: trip?.gr_lr_number || trip?.bilty_number || item.gr_lr_number,
        }
        : item),
    }));
    setIssues((current) => ({ ...current, [`item_${index}`]: "" }));
  };

  const setClient = (event) => {
    const clientId = event.target.value;
    const client = clients.find((row) => String(row.id) === String(clientId));
    setForm((current) => ({
      ...current,
      client_id: clientId,
      payment_terms: client?.payment_terms || current.payment_terms || "",
      tax_preference: client?.tax_preference || "AUTO",
      tax_rate: client?.tax_rate == null || client?.tax_rate === ""
        ? (current.tax_rate || "18")
        : String(client.tax_rate),
      hsn_sac: client?.hsn_sac || current.hsn_sac || DEFAULT_HSN_SAC,
      items: current.items.map((item) => ({
        ...item,
        trip_id: "",
        bilty_id: "",
        hsn_sac: item.hsn_sac || client?.hsn_sac || DEFAULT_HSN_SAC,
      })),
    }));
    setIssues((current) => ({ ...current, client_id: "", items: "" }));
  };

  const submit = async (event) => {
    event.preventDefault();
    const nextIssues = blankIssues([
      ["client_id", form.client_id, "Select a client"],
      ["invoice_number", form.invoice_number, "Enter the invoice number"],
      ["invoice_date", form.invoice_date, "Choose the invoice date"],
      ["due_date", form.due_date, "Choose the due date"],
    ]);
    if (form.invoice_date && form.due_date && form.due_date < form.invoice_date) {
      nextIssues.due_date = "Due date must be on or after the invoice date";
    }
    if (form.tax_rate !== "" && (!Number.isFinite(Number(form.tax_rate)) || Number(form.tax_rate) < 0 || Number(form.tax_rate) > 100)) {
      nextIssues.tax_rate = "Tax rate must be between 0 and 100";
    }
    if (form.deduction_amount !== "" && (!Number.isFinite(Number(form.deduction_amount)) || Number(form.deduction_amount) < 0)) {
      nextIssues.deduction_amount = "Enter a non-negative deduction amount";
    }

    const enteredItems = form.items.filter((item) => (
      item.trip_id || item.bilty_id || item.description.trim()
      || ["freight", "detention", "hamali", "other_charges", "touchpoint_charges"]
        .some((key) => item[key] !== "")
    ));
    if (!enteredItems.length) {
      nextIssues.items = "Add at least one linked trip or bilty line item";
    }
    const linkedTransport = new Set();
    form.items.forEach((item, index) => {
      const hasAnyValue = item.trip_id || item.bilty_id || item.description.trim()
        || ["freight", "detention", "hamali", "other_charges", "touchpoint_charges"]
          .some((key) => item[key] !== "");
      if (hasAnyValue && !item.trip_id && !item.bilty_id) {
        nextIssues[`item_${index}`] = "Select a trip or bilty for this item";
      } else if (hasAnyValue && !item.description.trim()) {
        nextIssues[`item_${index}`] = "Enter an item description";
      }
      const transportKey = item.trip_id ? `trip:${item.trip_id}` : item.bilty_id ? `bilty:${item.bilty_id}` : "";
      if (transportKey && linkedTransport.has(transportKey)) {
        nextIssues[`item_${index}`] = "This trip or bilty is already listed on the invoice";
      } else if (transportKey) {
        linkedTransport.add(transportKey);
      }
      for (const key of ["freight", "detention", "hamali", "other_charges", "touchpoint_charges", "quantity"]) {
        if (item[key] !== "" && (!Number.isFinite(Number(item[key])) || Number(item[key]) < 0)) {
          nextIssues[`item_${index}_${key}`] = "Enter a valid non-negative amount";
        }
      }
    });

    setIssues(nextIssues);
    if (hasIssues(nextIssues)) return;

    const linkedItems = form.items.filter((item) => item.trip_id || item.bilty_id);
    const calculated = calculateInvoice(linkedItems);
    const taxes = calculateInvoiceTaxes(calculated.subtotal, form.tax_preference, form.tax_rate);
    const body = {
      client_id: numberOrNull(form.client_id) ?? form.client_id,
      invoice_number: form.invoice_number.trim(),
      invoice_date: form.invoice_date,
      due_date: form.due_date,
      status: "DRAFT",
      service_description: form.service_description.trim() || DEFAULT_SERVICE_DESCRIPTION,
      hsn_sac: form.hsn_sac.trim() || DEFAULT_HSN_SAC,
      payment_terms: form.payment_terms.trim() || null,
      tax_preference: form.tax_preference,
      tax_rate: numberOrNull(form.tax_rate),
      tax_amount: taxes.tax_amount,
      taxes: taxes.taxes,
      deduction_amount: numberOrNull(form.deduction_amount) ?? 0,
      transporter_name: form.transporter_name.trim() || null,
      transporter_gstin: form.transporter_gstin.trim() || null,
      transporter_address: form.transporter_address.trim() || null,
      items: calculated.items.map((item) => ({
        trip_id: item.trip_id ? numberOrNull(item.trip_id) ?? item.trip_id : null,
        bilty_id: item.bilty_id ? numberOrNull(item.bilty_id) ?? item.bilty_id : null,
        description: item.description.trim(),
        hsn_sac: item.hsn_sac.trim() || DEFAULT_HSN_SAC,
        consignor_invoice_number: item.consignor_invoice_number.trim() || null,
        consignor_invoice_date: item.consignor_invoice_date || null,
        consignor_name: item.consignor_name.trim() || null,
        from_location: item.from_location.trim() || null,
        destination: item.destination.trim() || null,
        vehicle_type: item.vehicle_type.trim() || null,
        vehicle_number: item.vehicle_number.trim() || null,
        gr_lr_number: item.gr_lr_number.trim() || null,
        reporting_date: item.reporting_date || null,
        delivery_date: item.delivery_date || null,
        quantity: numberOrNull(item.quantity) ?? 1,
        freight: numberOrNull(item.freight) ?? 0,
        detention: numberOrNull(item.detention) ?? 0,
        hamali: numberOrNull(item.hamali) ?? 0,
        other_charges: numberOrNull(item.other_charges) ?? 0,
        touchpoint_charges: numberOrNull(item.touchpoint_charges) ?? 0,
        item_total: item.item_total,
      })),
    };

    setBusy(true);
    setError("");
    try {
      await api(invoice ? endpoints.invoice(invoice.id) : endpoints.invoices, {
        method: invoice ? "PUT" : "POST",
        body,
      });
      toast(invoice ? "Invoice updated as draft" : "Invoice created as draft");
      onSaved();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form-grid invoice-form" noValidate>
      <FormLegend />
      <Field label="Client" required error={issues.client_id}>
        <Select value={form.client_id} onChange={setClient} autoFocus>
          <option value="">Select a client</option>
          {clients.map((client) => (
            <option key={client.id} value={client.id}>{client.client_name || client.name}</option>
          ))}
        </Select>
      </Field>
      <Field label="Invoice number" required error={issues.invoice_number}>
        <input value={form.invoice_number} onChange={setField("invoice_number")} />
      </Field>
      <Field label="Invoice date" required error={issues.invoice_date}>
        <input type="date" value={form.invoice_date} onChange={setField("invoice_date")} />
      </Field>
      <Field label="Due date" required error={issues.due_date}>
        <input type="date" min={form.invoice_date || undefined} value={form.due_date} onChange={setField("due_date")} />
      </Field>
      <Field label="Tax preference">
        <Select value={form.tax_preference} onChange={setField("tax_preference")}>
          {TAX_PREFERENCES.map((preference) => (
            <option key={preference} value={preference}>{preference.replaceAll("_", " ")}</option>
          ))}
        </Select>
      </Field>
      <Field label="Tax rate (%)" error={issues.tax_rate} hint="Final tax is calculated by the backend">
        <input type="number" min="0" max="100" step="0.01" value={form.tax_rate} onChange={setField("tax_rate")} />
      </Field>
      <Field label="Deduction amount" error={issues.deduction_amount}>
        <input type="number" min="0" step="0.01" value={form.deduction_amount} onChange={setField("deduction_amount")} />
      </Field>
      <Field label="Payment terms">
        <input value={form.payment_terms} onChange={setField("payment_terms")} placeholder={selectedClient?.payment_terms || "e.g. Net 30"} />
      </Field>
      <Field label="HSN / SAC" hint="Default 996791">
        <input value={form.hsn_sac} onChange={setField("hsn_sac")} placeholder={DEFAULT_HSN_SAC} />
      </Field>
      <Field label="Service description" hint="BRD default: Transportation of Goods by Road">
        <input value={form.service_description} onChange={setField("service_description")} />
      </Field>

      <section className="invoice-party-card span-2" aria-label="Transporter and client">
        <div className="invoice-party-grid">
          <div>
            <h4>Transporter / supplier</h4>
            <div className="form-grid">
              <Field label="Legal name">
                <input value={form.transporter_name} onChange={setField("transporter_name")} placeholder={companyName || "Company legal name"} />
              </Field>
              <Field label="GSTIN">
                <input value={form.transporter_gstin} onChange={setField("transporter_gstin")} maxLength={15} placeholder="15-char GSTIN" />
              </Field>
              <Field label="Address" className="span-2">
                <input value={form.transporter_address} onChange={setField("transporter_address")} />
              </Field>
            </div>
          </div>
          <div>
            <h4>Service receiver (client)</h4>
            {selectedClient ? (
              <DetailList rows={[
                ["Name", selectedClient.client_name || selectedClient.name],
                ["GSTIN", selectedClient.gst_number || "—"],
                ["State", selectedClient.state_code || selectedClient.state || "—"],
                ["Billing address", selectedClient.billing_address || selectedClient.address || "—"],
                ["Billing email", selectedClient.billing_email || selectedClient.email || "—"],
              ]} />
            ) : (
              <p className="muted">Select a client to show GSTIN, state and billing address.</p>
            )}
          </div>
        </div>
      </section>

      <section className="invoice-lines span-2" aria-label="Invoice line items">
        <div className="invoice-lines-head">
          <div>
            <h4>Line items</h4>
            <p className="muted">Eligible delivered trips / confirmed bilties only. Already billed transport is hidden to prevent duplicate billing.</p>
          </div>
          <button className="btn btn-ghost" type="button" onClick={() => setForm((current) => ({ ...current, items: [...current.items, blankItem()] }))}>
            Add line item
          </button>
        </div>
        {issues.items ? <p className="form-error">{issues.items}</p> : null}
        {form.items.map((item, index) => {
          const itemTotal = calculations.items[index]?.item_total || 0;
          return (
            <fieldset className="invoice-line-card" key={`invoice-line-${index}`}>
              <legend>Item {index + 1}</legend>
              <div className="form-grid">
                <Field label="Trip">
                  <Select
                    value={item.trip_id}
                    onChange={(event) => selectTrip(index, event.target.value)}
                    disabled={!form.client_id}
                  >
                    <option value="">Select trip (optional if bilty selected)</option>
                    {availableTrips.map((trip) => (
                      <option key={trip.id} value={trip.id}>
                        {trip.trip_number || trip.trip_no || `Trip #${trip.id}`} · {trip.source || "?"} → {trip.destination || "?"}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Bilty">
                  <Select
                    value={item.bilty_id}
                    onChange={(event) => setItemField(index, "bilty_id", event.target.value)}
                    disabled={!form.client_id || Boolean(item.trip_id)}
                  >
                    <option value="">Select bilty (optional if trip selected)</option>
                    {availableBilties.map((bilty) => (
                      <option key={bilty.id} value={bilty.id}>
                        {bilty.bilty_number || bilty.gr_lr_number || `Bilty #${bilty.id}`}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Description" required error={issues[`item_${index}`]}>
                  <input value={item.description} onChange={(event) => setItemField(index, "description", event.target.value)} />
                </Field>
                <Field label="HSN / SAC">
                  <input value={item.hsn_sac} onChange={(event) => setItemField(index, "hsn_sac", event.target.value)} />
                </Field>
                <Field label="Freight" error={issues[`item_${index}_freight`]}>
                  <input type="number" min="0" step="0.01" value={item.freight} onChange={(event) => setItemField(index, "freight", event.target.value)} />
                </Field>
                <Field label="Detention" error={issues[`item_${index}_detention`]}>
                  <input type="number" min="0" step="0.01" value={item.detention} onChange={(event) => setItemField(index, "detention", event.target.value)} />
                </Field>
                <Field label="Hamali" error={issues[`item_${index}_hamali`]}>
                  <input type="number" min="0" step="0.01" value={item.hamali} onChange={(event) => setItemField(index, "hamali", event.target.value)} />
                </Field>
                <Field label="Other charges" error={issues[`item_${index}_other_charges`]}>
                  <input type="number" min="0" step="0.01" value={item.other_charges} onChange={(event) => setItemField(index, "other_charges", event.target.value)} />
                </Field>
                <Field label="Touchpoint charges" error={issues[`item_${index}_touchpoint_charges`]}>
                  <input type="number" min="0" step="0.01" value={item.touchpoint_charges} onChange={(event) => setItemField(index, "touchpoint_charges", event.target.value)} />
                </Field>
                <Field label="Quantity" error={issues[`item_${index}_quantity`]}>
                  <input type="number" min="0" step="0.01" value={item.quantity} onChange={(event) => setItemField(index, "quantity", event.target.value)} />
                </Field>
                <Field label="Item total" hint="Freight + detention + hamali + other + touchpoint">
                  <input readOnly value={money(itemTotal)} className="readonly-input" />
                </Field>
                <Field label="Consignor name">
                  <input value={item.consignor_name} onChange={(event) => setItemField(index, "consignor_name", event.target.value)} />
                </Field>
                <Field label="Consignor invoice number">
                  <input value={item.consignor_invoice_number} onChange={(event) => setItemField(index, "consignor_invoice_number", event.target.value)} />
                </Field>
                <Field label="Consignor invoice date">
                  <input type="date" value={item.consignor_invoice_date} onChange={(event) => setItemField(index, "consignor_invoice_date", event.target.value)} />
                </Field>
                <Field label="From location">
                  <input value={item.from_location} onChange={(event) => setItemField(index, "from_location", event.target.value)} />
                </Field>
                <Field label="Destination">
                  <input value={item.destination} onChange={(event) => setItemField(index, "destination", event.target.value)} />
                </Field>
                <Field label="Vehicle type">
                  <input value={item.vehicle_type} onChange={(event) => setItemField(index, "vehicle_type", event.target.value)} />
                </Field>
                <Field label="Vehicle number">
                  <input value={item.vehicle_number} onChange={(event) => setItemField(index, "vehicle_number", event.target.value)} />
                </Field>
                <Field label="GR / LR number">
                  <input value={item.gr_lr_number} onChange={(event) => setItemField(index, "gr_lr_number", event.target.value)} />
                </Field>
                <Field label="Reporting date">
                  <input type="date" value={item.reporting_date} onChange={(event) => setItemField(index, "reporting_date", event.target.value)} />
                </Field>
                <Field label="Delivery date">
                  <input type="date" value={item.delivery_date} onChange={(event) => setItemField(index, "delivery_date", event.target.value)} />
                </Field>
              </div>
              {form.items.length > 1 ? (
                <button
                  type="button"
                  className="btn btn-ghost table-action-danger"
                  onClick={() => setForm((current) => ({ ...current, items: current.items.filter((_, itemIndex) => itemIndex !== index) }))}
                >
                  Remove item
                </button>
              ) : null}
            </fieldset>
          );
        })}
        <div className="invoice-totals">
          <div className="invoice-subtotal">
            <span>Line subtotal</span>
            <strong>{money(calculations.subtotal)}</strong>
          </div>
          {taxBreakdown.taxes.map((tax) => (
            <div className="invoice-subtotal" key={tax.tax_type}>
              <span>{tax.tax_type} ({tax.tax_rate}%)</span>
              <strong>{money(tax.tax_amount)}</strong>
            </div>
          ))}
          <div className="invoice-subtotal">
            <span>Tax total</span>
            <strong>{money(taxBreakdown.tax_amount)}</strong>
          </div>
          <div className="invoice-subtotal invoice-grand">
            <span>Estimated total</span>
            <strong>{money(calculations.subtotal + taxBreakdown.tax_amount)}</strong>
          </div>
        </div>
      </section>
      {error ? <p className="form-error span-2">{error}</p> : null}
      <FormActions onCancel={onClose} busy={busy} submitLabel={invoice ? "Save draft" : "Create draft"} />
    </form>
  );
}

function getPagination(response, page, count) {
  const pagination = response?.pagination || response?.meta || {};
  const total = Number(pagination.total ?? pagination.total_records ?? response?.total ?? count);
  const totalPages = Number(pagination.total_pages ?? pagination.totalPages ?? pagination.pages ?? response?.total_pages
    ?? Math.ceil(total / PAGE_SIZE));
  return {
    total,
    totalPages: Math.max(1, Number.isFinite(totalPages) ? totalPages : 1),
    page: Number(pagination.page ?? page) || page,
  };
}

export default function Invoices() {
  const navigate = useNavigate();
  const toast = useToast();
  const { company, user } = useAuth();
  const permissions = useModulePermissions("Invoices");
  const companyName = company?.name || user?.company_name || "";
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [modalInvoice, setModalInvoice] = useState(null);
  const [editorLoading, setEditorLoading] = useState(false);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionError, setActionError] = useState("");
  const [confirmAction, setConfirmAction] = useState(null);
  const invoiceRequestId = useRef(0);

  const { data: references, loading: referencesLoading, error: referencesError } = useResource(async () => {
    const [clients, trips, bilties, invoices] = await Promise.all([
      fetchAll(endpoints.clients, "clients"),
      fetchAll(endpoints.trips, "trips"),
      fetchAll(endpoints.bilties, "bilties"),
      fetchAll(endpoints.invoices, "invoices"),
    ]);
    const billedTripIds = new Set();
    const billedBiltyIds = new Set();
    const openStatuses = new Set(["CANCELLED"]);
    const toExpand = [];
    for (const invoice of invoices.rows || []) {
      if (openStatuses.has(normalizeStatus(invoice.status))) continue;
      const items = Array.isArray(invoice.items) ? invoice.items : [];
      if (items.length) {
        items.forEach((item) => {
          if (item.trip_id) billedTripIds.add(String(item.trip_id));
          if (item.bilty_id) billedBiltyIds.add(String(item.bilty_id));
        });
      } else if (invoice.id && toExpand.length < 40) {
        toExpand.push(invoice.id);
      }
    }
    await Promise.all(toExpand.map(async (id) => {
      try {
        const full = unwrapInvoice(await api(endpoints.invoice(id)));
        (full?.items || []).forEach((item) => {
          if (item.trip_id) billedTripIds.add(String(item.trip_id));
          if (item.bilty_id) billedBiltyIds.add(String(item.bilty_id));
        });
      } catch {
        // Skip invoices we cannot expand; list still usable.
      }
    }));
    return {
      clients: clients.rows,
      trips: trips.rows,
      bilties: bilties.rows,
      billedTripIds,
      billedBiltyIds,
    };
  }, []);

  const { data, loading, error, reload } = useResource(async () => {
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (query.trim()) params.set("search", query.trim());
    if (statusFilter) params.set("status", statusFilter);
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    if (overdueOnly) params.set("overdue", "true");
    const response = await api(`${endpoints.invoices}?${params.toString()}`);
    const rows = pickList(response, "invoices");
    return { rows, ...getPagination(response, page, rows.length) };
  }, [page, query, statusFilter, fromDate, toDate, overdueOnly]);

  const clients = references?.clients || [];
  const trips = references?.trips || [];
  const bilties = references?.bilties || [];
  const billedTripIds = references?.billedTripIds || new Set();
  const billedBiltyIds = references?.billedBiltyIds || new Set();
  const rows = useMemo(() => (data?.rows || []).map((invoice) => ({
    ...invoice,
    display_status: visibleStatus(invoice),
    display_client: clientLabel(invoice) !== "—"
      ? clientLabel(invoice)
      : clients.find((client) => String(client.id) === String(invoiceClientId(invoice)))?.name || "—",
  })), [data, clients]);

  const fetchInvoice = async (id) => unwrapInvoice(await api(endpoints.invoice(id)));
  const openInvoice = async (row, openEditor = false) => {
    const requestId = invoiceRequestId.current + 1;
    invoiceRequestId.current = requestId;
    setActionError("");
    setDetail(null);
    setDetailLoading(!openEditor);
    setEditorLoading(openEditor);
    if (!openEditor) setDetail({ ...row, _loading: true });
    try {
      const invoice = await fetchInvoice(row.id);
      if (requestId !== invoiceRequestId.current) return;
      if (openEditor) setModalInvoice(invoice);
      else setDetail(invoice);
    } catch (requestError) {
      if (requestId !== invoiceRequestId.current) return;
      setDetail(null);
      setActionError(requestError.message);
      toast(requestError.message);
    } finally {
      if (requestId === invoiceRequestId.current) {
        setDetailLoading(false);
        setEditorLoading(false);
      }
    }
  };

  const refreshInvoice = async (id) => {
    const invoice = await fetchInvoice(id);
    setDetail((current) => current && String(current.id) === String(id) ? invoice : current);
    reload();
    return invoice;
  };

  const runStatusAction = async (invoice, status) => {
    setActionError("");
    try {
      await api(endpoints.invoiceStatus(invoice.id), {
        method: "PATCH",
        body: { status },
      });
      toast(status === "CANCELLED" ? "Invoice cancelled" : `Invoice ${String(status).toLowerCase()}`);
      setConfirmAction(null);
      await refreshInvoice(invoice.id);
    } catch (requestError) {
      setActionError(requestError.message);
      toast(requestError.message);
    }
  };

  const approveInvoice = async (invoice) => {
    if (!permissions.canApprove || String(invoice.status).toUpperCase() !== "DRAFT") return;
    setActionError("");
    try {
      await api(endpoints.invoiceStatus(invoice.id), { method: "PATCH", body: { status: "APPROVED" } });
      toast("Invoice approved");
      setConfirmAction(null);
      await refreshInvoice(invoice.id);
    } catch (firstError) {
      try {
        await api(endpoints.invoiceStatus(invoice.id), { method: "PATCH", body: { status: "SENT" } });
        toast("Invoice approved (sent)");
        setConfirmAction(null);
        await refreshInvoice(invoice.id);
      } catch {
        setActionError(firstError.message);
        toast(firstError.message);
      }
    }
  };

  const cancelInvoice = (invoice) => {
    const status = visibleStatus(invoice);
    if (!permissions.canDelete || ["PAID", "CANCELLED"].includes(status)) return;
    setConfirmAction({ type: "cancel", invoice });
  };

  const sendEmail = async (invoice) => {
    const status = String(invoice.status || "").toUpperCase();
    if (!["APPROVED", "SENT"].includes(status)) return;
    setActionError("");
    try {
      await api(endpoints.invoiceEmail(invoice.id), { method: "POST", body: {} });
      toast("Invoice email sent · delivery logged");
      await refreshInvoice(invoice.id);
    } catch (requestError) {
      setActionError(requestError.message);
      toast(requestError.message);
    }
  };

  const openDocument = async (invoice, kind) => {
    setActionError("");
    try {
      await openApiFile(kind === "pdf" ? endpoints.invoicePdf(invoice.id) : endpoints.invoicePrint(invoice.id));
      if (kind === "pdf") toast("Invoice PDF opened · generation logged when supported by API");
    } catch (requestError) {
      setActionError(requestError.message);
      toast(requestError.message);
    }
  };

  const recordPayment = (invoice) => {
    navigate(`/payments?invoice_id=${encodeURIComponent(invoice.id)}`);
  };

  const renderActions = (invoice) => {
    const status = visibleStatus(invoice);
    const actions = [<ViewButton key="view" onClick={() => openInvoice(invoice)} />];
    if (status === "DRAFT" && permissions.canUpdate) {
      actions.push(<button key="edit" className="btn btn-ghost table-action" type="button" onClick={() => openInvoice(invoice, true)}>Edit</button>);
    }
    if (status === "DRAFT" && permissions.canApprove) {
      actions.push(
        <button
          key="approve"
          className="btn btn-primary table-action"
          type="button"
          onClick={() => setConfirmAction({ type: "approve", invoice })}
        >
          Approve
        </button>
      );
    }
    if (["APPROVED", "SENT"].includes(String(invoice.status).toUpperCase())) {
      actions.push(<button key="email" className="btn btn-ghost table-action" type="button" onClick={() => sendEmail(invoice)}>Send Email</button>);
    }
    if (["SENT", "PARTIAL"].includes(String(invoice.status).toUpperCase()) && Number(invoiceBalance(invoice)) > 0) {
      actions.push(<button key="payment" className="btn btn-ghost table-action" type="button" onClick={() => recordPayment(invoice)}>Record Payment</button>);
    }
    if (status !== "CANCELLED") {
      actions.push(<button key="print" className="btn btn-ghost table-action" type="button" onClick={() => openDocument(invoice, "print")}>Print</button>);
      actions.push(<button key="pdf" className="btn btn-ghost table-action" type="button" onClick={() => openDocument(invoice, "pdf")}>View PDF</button>);
    }
    if (!["PAID", "CANCELLED"].includes(status) && permissions.canDelete) {
      actions.push(<button key="cancel" className="btn btn-ghost table-action table-action-danger" type="button" onClick={() => cancelInvoice(invoice)}>Cancel Invoice</button>);
    }
    return <RowActions>{actions}</RowActions>;
  };

  const rangeLabel = data?.total
    ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, data.total)} of ${data.total}`
    : "0 records";

  return (
    <section>
      <PageHeader title="Invoices" subtitle="Eligible Trip/Bilty → draft lines → tax → approve → PDF/email → payment/TDS → outstanding/PAID">
        {permissions.canCreate ? (
          <button className="btn btn-primary" type="button" onClick={() => setModalInvoice({ mode: "new" })}>
            New Invoice
          </button>
        ) : null}
      </PageHeader>
      <Banner>{error || actionError || permissions.error || referencesError}</Banner>
      <article className="card table-card">
        <div className="card-head">
          <h2>Invoices</h2>
          <SearchField value={query} onChange={(value) => { setPage(1); setQuery(value); }} placeholder="Search invoice or client..." />
        </div>
        <div className="invoice-filters">
          <Field label="Status">
            <Select value={statusFilter} onChange={(event) => { setPage(1); setStatusFilter(event.target.value); }}>
              <option value="">All statuses</option>
              {INVOICE_STATUSES.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}
            </Select>
          </Field>
          <Field label="From date">
            <input type="date" value={fromDate} onChange={(event) => { setPage(1); setFromDate(event.target.value); }} />
          </Field>
          <Field label="To date">
            <input type="date" min={fromDate || undefined} value={toDate} onChange={(event) => { setPage(1); setToDate(event.target.value); }} />
          </Field>
          <label className="invoice-overdue-filter">
            <input type="checkbox" checked={overdueOnly} onChange={(event) => { setPage(1); setOverdueOnly(event.target.checked); }} />
            <span>Overdue only</span>
          </label>
        </div>
        {loading || referencesLoading ? <p className="loading-indicator" role="status">Loading invoices...</p> : error ? (
          <p className="form-error pad">Unable to load invoices. Check the API error above and retry.</p>
        ) : (
          <DataTable
            rows={rows}
            empty={query || statusFilter || fromDate || toDate || overdueOnly ? "No invoices match these filters." : "No invoices have been created."}
            emptyAction={!query && !statusFilter && !fromDate && !toDate && !overdueOnly && permissions.canCreate
              ? { label: "New Invoice", onClick: () => setModalInvoice({ mode: "new" }) }
              : null}
            columns={[
              { key: "invoice_number", label: "Invoice Number", render: (row) => row.invoice_number || `#${row.id}` },
              { key: "client", label: "Client", render: (row) => row.display_client },
              { key: "invoice_date", label: "Invoice Date", render: (row) => formatDate(row.invoice_date) },
              { key: "due_date", label: "Due Date", render: (row) => formatDate(row.due_date) },
              { key: "total", label: "Total", align: "right", render: (row) => money(invoiceTotal(row)) },
              { key: "balance", label: "Balance", align: "right", render: (row) => money(invoiceBalance(row)) },
              { key: "status", label: "Status", render: (row) => <StatusPill value={row.display_status} /> },
              { key: "actions", label: "Actions", render: renderActions },
            ]}
          />
        )}
        {!loading && data ? (
          <Pager page={Math.min(page, data.totalPages)} totalPages={data.totalPages} rangeLabel={rangeLabel} onPage={setPage} />
        ) : null}
      </article>

      {modalInvoice || editorLoading ? (
        <Modal
          title={editorLoading ? "Loading draft invoice..." : modalInvoice.mode === "new" ? "New Invoice" : `Edit Draft · ${modalInvoice.invoice_number || ""}`}
          onClose={() => {
            invoiceRequestId.current += 1;
            setModalInvoice(null);
            setEditorLoading(false);
          }}
          wide
          light
        >
          {editorLoading ? <p className="loading-indicator" role="status">Loading invoice details...</p> : referencesLoading ? <p className="loading-indicator" role="status">Loading clients and transport records...</p> : referencesError ? (
            <p className="form-error pad">{referencesError}</p>
          ) : !clients.length ? (
            <p className="muted pad">Add a client before creating an invoice.</p>
          ) : (
            <InvoiceForm
              key={modalInvoice.id || "new-invoice"}
              invoice={modalInvoice.mode === "new" ? null : modalInvoice}
              clients={clients}
              trips={trips}
              bilties={bilties}
              billedTripIds={billedTripIds}
              billedBiltyIds={billedBiltyIds}
              companyName={companyName}
              onClose={() => setModalInvoice(null)}
              onSaved={() => { setModalInvoice(null); setPage(1); reload(); }}
            />
          )}
        </Modal>
      ) : null}

      {detail || detailLoading ? (
        <Modal
          title={`Invoice · ${detail?.invoice_number || ""}`}
          onClose={() => {
            invoiceRequestId.current += 1;
            setDetail(null);
            setDetailLoading(false);
          }}
          wide
          light
        >
          {detailLoading || detail?._loading ? <p className="loading-indicator" role="status">Loading invoice details...</p> : detail ? (
            <div className="invoice-detail-content">
              {actionError ? <p className="form-error pad">{actionError}</p> : null}
              {(() => {
                const client = clients.find((row) => String(row.id) === String(invoiceClientId(detail)));
                const taxes = Array.isArray(detail.taxes) ? detail.taxes : [];
                return (
                  <>
                    <DetailList rows={[
                      ["Client", clientLabel(detail) !== "—" ? clientLabel(detail) : client?.name],
                      ["Client GSTIN", client?.gst_number || detail.client_gstin || "—"],
                      ["Client state", client?.state_code || client?.state || "—"],
                      ["Client billing address", client?.billing_address || client?.address || "—"],
                      ["Transporter", detail.transporter_name || companyName || "—"],
                      ["Transporter GSTIN", detail.transporter_gstin || "—"],
                      ["Invoice number", detail.invoice_number],
                      ["Invoice date", formatDate(detail.invoice_date)],
                      ["Due date", formatDate(detail.due_date)],
                      ["Status", <StatusPill value={visibleStatus(detail)} />],
                      ["HSN / SAC", detail.hsn_sac || DEFAULT_HSN_SAC],
                      ["Service description", detail.service_description || DEFAULT_SERVICE_DESCRIPTION],
                      ["Payment terms", detail.payment_terms],
                      ["Tax preference", detail.tax_preference],
                      ["Subtotal", money(valueOf(detail, "subtotal", "subtotal_amount"))],
                      ...taxes.map((tax) => [`${tax.tax_type} (${tax.tax_rate}%)`, money(tax.tax_amount)]),
                      ["Tax amount", money(valueOf(detail, "tax_amount", "total_tax"))],
                      ["Invoice deduction", money(detail.deduction_amount)],
                      ["Total (gross)", money(invoiceTotal(detail))],
                      ["Paid amount", money(valueOf(detail, "paid_amount", "amount_paid"))],
                      ["Outstanding balance", money(invoiceBalance(detail))],
                    ]} />
                    {Array.isArray(detail.items) && detail.items.length ? (
                      <div className="table-wrap invoice-detail-items">
                        <table>
                          <thead>
                            <tr>
                              <th>Description</th>
                              <th>Trip / Bilty</th>
                              <th>Route / Vehicle</th>
                              <th>Charges</th>
                              <th className="align-right">Item total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detail.items.map((item, index) => (
                              <tr key={item.id || `${item.trip_id || item.bilty_id}-${index}`}>
                                <td>
                                  <strong>{item.description || "—"}</strong>
                                  <div className="muted">{item.consignor_name || item.consignor_invoice_number || ""}</div>
                                </td>
                                <td>{item.trip_id ? `Trip #${item.trip_id}` : `Bilty #${item.bilty_id}`}</td>
                                <td>
                                  {[item.from_location, item.destination].filter(Boolean).join(" → ") || "—"}
                                  <div className="muted">{[item.vehicle_number, item.gr_lr_number].filter(Boolean).join(" · ")}</div>
                                </td>
                                <td>{[item.freight, item.detention, item.hamali, item.other_charges, item.touchpoint_charges].filter((value) => Number(value) > 0).map((value) => money(value)).join(" · ") || "—"}</td>
                                <td className="align-right">{money(item.item_total)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                    <p className="muted">Gross invoice value is unchanged by TDS — record deductions on Payments. PDF/email actions are audit-logged by the API when available.</p>
                    <div className="invoice-detail-actions">{renderActions(detail)}</div>
                  </>
                );
              })()}
            </div>
          ) : null}
        </Modal>
      ) : null}

      {confirmAction ? (
        <Modal
          title={confirmAction.type === "approve" ? "Approve invoice" : "Cancel invoice"}
          onClose={() => setConfirmAction(null)}
          light
        >
          <div className="stack">
            <p>
              {confirmAction.type === "approve"
                ? `Approve ${confirmAction.invoice.invoice_number || "this invoice"}? It cannot be edited after approval.`
                : `Cancel ${confirmAction.invoice.invoice_number || "this invoice"}? This cannot be undone.`}
            </p>
            <div className="form-actions">
              <button className="btn btn-ghost" type="button" onClick={() => setConfirmAction(null)}>Back</button>
              {confirmAction.type === "approve" ? (
                <button className="btn btn-primary" type="button" onClick={() => approveInvoice(confirmAction.invoice)}>Approve</button>
              ) : (
                <button className="btn btn-ghost table-action-danger" type="button" onClick={() => runStatusAction(confirmAction.invoice, "CANCELLED")}>Cancel invoice</button>
              )}
            </div>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
