import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, fetchAll, openApiFile } from "../api";
import { endpoints } from "../api/endpoints";
import { calculateInvoice } from "../invoiceCalculations";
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
import { blankIssues, formatDate, hasIssues, includesQuery, money, num, today, tripLabel, usePaged, useResource, useSearchFocus } from "../lib";
import { useToast } from "../toast";

const DEFAULT_HSN_SAC = "996791";
const TAX_TYPES = [
  { type: "CGST", key: "cgst_rate" },
  { type: "SGST", key: "sgst_rate" },
  { type: "IGST", key: "igst_rate" },
];

function blankItem(description = "", source = {}) {
  return {
    description: source.description || description,
    hsn_sac: source.hsn_sac || DEFAULT_HSN_SAC,
    trip_id: source.trip_id || "",
    bilty_id: source.bilty_id || "",
    freight: source.freight ?? "",
    detention: source.detention ?? "",
    hamali: source.hamali ?? "",
    other_charges: source.other_charges ?? "",
    quantity: source.quantity ?? "1",
    unit_price: source.unit_price ?? "",
    cgst_rate: source.cgst_rate ?? "",
    sgst_rate: source.sgst_rate ?? "",
    igst_rate: source.igst_rate ?? "",
  };
}

function InvoiceForm({ clients, trips, bilties, invoice, onClose, onSaved }) {
  const [error, setError] = useState("");
  const [issues, setIssues] = useState({});
  const [busy, setBusy] = useState(false);
  const [header, setHeader] = useState({
    client_id: String(invoice?.client_id || ""),
    invoice_number: invoice?.invoice_number || "",
    invoice_date: String(invoice?.invoice_date || today()).slice(0, 10),
    due_date: String(invoice?.due_date || "").slice(0, 10),
    cgst_rate: invoice?.cgst_rate ?? invoice?.taxes?.find((tax) => tax.tax_type === "CGST")?.tax_rate ?? "",
    sgst_rate: invoice?.sgst_rate ?? invoice?.taxes?.find((tax) => tax.tax_type === "SGST")?.tax_rate ?? "",
    igst_rate: invoice?.igst_rate ?? invoice?.taxes?.find((tax) => tax.tax_type === "IGST")?.tax_rate ?? "",
    deduction_amount: invoice?.deduction_amount ?? "",
  });
  const [items, setItems] = useState(
    invoice?.items?.length ? invoice.items.map((item) => blankItem("", item)) : [blankItem("Freight")]
  );

  const calculated = calculateInvoice(items, header, num(invoice?.paid_amount || invoice?.amount_paid));
  const {
    items: itemRows,
    subtotal,
    taxes,
    tax_amount: taxAmount,
    deduction_amount: deductionAmount,
    total_amount: total,
    balance_amount: balance,
    cgst_amount,
    sgst_amount,
    igst_amount,
  } = calculated;
  const lineTaxTotals = { cgst_amount, sgst_amount, igst_amount };

  const submit = async (event) => {
    event.preventDefault();
    const nextIssues = blankIssues([
      ["client_id", header.client_id, "Select a client"],
      ["invoice_number", header.invoice_number, "Enter an invoice number"],
      ["invoice_date", header.invoice_date, "Choose an invoice date"],
      ["due_date", header.due_date, "Choose a due date"],
    ]);
    if (header.due_date && header.invoice_date && header.due_date <= header.invoice_date) {
      nextIssues.due_date = "Due date must be after invoice date";
    }
    const hasLine = itemRows.some((item) => String(item.description || "").trim() && item.taxable_amount > 0);
    if (!hasLine) nextIssues.items = "Add at least one line with a description and positive taxable amount";
    if (deductionAmount < 0 || deductionAmount > subtotal + taxAmount) {
      nextIssues.deduction_amount = "Deduction must be between zero and the invoice total";
    }
    if ([header.cgst_rate, header.sgst_rate, header.igst_rate].some((rate) => num(rate) < 0)
      || items.some((item) => [
        item.freight, item.detention, item.hamali, item.other_charges, item.quantity, item.unit_price,
        item.cgst_rate, item.sgst_rate, item.igst_rate,
      ].some((amount) => amount !== "" && num(amount) < 0))) {
      nextIssues.items = "Amounts and tax rates cannot be negative";
    }
    setIssues(nextIssues);
    if (hasIssues(nextIssues)) return;

    setBusy(true);
    setError("");

    try {
      await api(invoice ? endpoints.invoice(invoice.id) : endpoints.invoices, {
        method: invoice ? "PUT" : "POST",
        body: {
          client_id: header.client_id,
          invoice_number: header.invoice_number.trim(),
          invoice_date: header.invoice_date,
          due_date: header.due_date,
          status: invoice?.status || "DRAFT",
          subtotal,
          taxable_amount: subtotal,
          tax_amount: taxAmount,
          cgst_rate: num(header.cgst_rate),
          cgst_amount: lineTaxTotals.cgst_amount,
          sgst_rate: num(header.sgst_rate),
          sgst_amount: lineTaxTotals.sgst_amount,
          igst_rate: num(header.igst_rate),
          igst_amount: lineTaxTotals.igst_amount,
          total_amount: total,
          paid_amount: num(invoice?.paid_amount || invoice?.amount_paid),
          balance_amount: balance,
          taxes,
          deduction_amount: deductionAmount,
          items: itemRows.filter((item) => String(item.description || "").trim() && item.taxable_amount > 0).map((item) => {
            const freight = num(item.freight);
            const detention = num(item.detention);
            const hamali = num(item.hamali);
            const other_charges = num(item.other_charges);
            return {
              description: item.description || null,
              hsn_sac: item.hsn_sac.trim() || DEFAULT_HSN_SAC,
              trip_id: item.trip_id || null,
              bilty_id: item.bilty_id || null,
              freight,
              detention,
              hamali,
              other_charges,
              quantity: num(item.quantity || 1),
              unit_price: item.unit_price === "" ? null : num(item.unit_price),
              tax_rate: item.cgst_rate !== "" || item.sgst_rate !== "" || item.igst_rate !== ""
                ? num(item.cgst_rate) + num(item.sgst_rate) + num(item.igst_rate)
                : num(header.cgst_rate) + num(header.sgst_rate) + num(header.igst_rate),
              taxable_amount: item.taxable_amount,
              cgst_rate: item.cgst_rate,
              cgst_amount: item.cgst_amount,
              sgst_rate: item.sgst_rate,
              sgst_amount: item.sgst_amount,
              igst_rate: item.igst_rate,
              igst_amount: item.igst_amount,
              line_total: item.line_total,
            };
          }),
        },
      });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const updateItem = (index, key, value) => {
    setItems((current) => current.map((item, itemIndex) => (
      itemIndex === index ? { ...item, [key]: value } : item
    )));
  };

  return (
    <form onSubmit={submit} className="stack" noValidate>
      <FormLegend />
      <div className="form-grid">
        <Field label="Client" required error={issues.client_id}>
          <Select
            value={header.client_id}
            onChange={(event) => {
              setHeader({ ...header, client_id: event.target.value });
              setIssues((current) => ({ ...current, client_id: "" }));
            }}
          >
            <option value="">Select client</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>{client.client_name || client.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Invoice number" required error={issues.invoice_number}>
          <input
            value={header.invoice_number}
            onChange={(event) => {
              setHeader({ ...header, invoice_number: event.target.value });
              setIssues((current) => ({ ...current, invoice_number: "" }));
            }}
            placeholder="INV-1001"
          />
        </Field>
        <Field label="Status">
          <input readOnly value={invoice?.status || "DRAFT"} />
        </Field>
        <Field label="Invoice date" required error={issues.invoice_date}>
          <input
            type="date"
            value={header.invoice_date}
            onChange={(event) => {
              setHeader({ ...header, invoice_date: event.target.value });
              setIssues((current) => ({ ...current, invoice_date: "" }));
            }}
          />
        </Field>
        <Field label="Due date" required error={issues.due_date} hint="Must be after invoice date">
          <input
            type="date"
            value={header.due_date}
            min={header.invoice_date || undefined}
            onChange={(event) => {
              setHeader({ ...header, due_date: event.target.value });
              setIssues((current) => ({ ...current, due_date: "" }));
            }}
          />
        </Field>
        {TAX_TYPES.map(({ type, key }) => (
          <Field key={key} label={`${type} rate (%)`} hint={`${type} amount ${money(lineTaxTotals[key.replace("_rate", "_amount")])}`}>
            <input
              type="number"
              min="0"
              step="0.01"
              value={header[key]}
              onChange={(event) => setHeader({ ...header, [key]: event.target.value })}
              placeholder="0"
            />
          </Field>
        ))}
        {TAX_TYPES.map(({ type, key }) => (
          <Field key={`${key}-amount`} label={`${type} amount`}>
            <input readOnly value={money(lineTaxTotals[key.replace("_rate", "_amount")])} />
          </Field>
        ))}
        <Field label="Tax amount" hint="CGST + SGST + IGST · auto">
          <input readOnly value={money(taxAmount)} />
        </Field>
        <Field label="Deduction amount" error={issues.deduction_amount} hint="Optional invoice deduction">
          <input
            type="number"
            min="0"
            step="0.01"
            value={header.deduction_amount}
            onChange={(event) => setHeader({ ...header, deduction_amount: event.target.value })}
          />
        </Field>
      </div>
      <p className="form-hint">Due date must be after invoice date; new invoices start in DRAFT.</p>
      {issues.items ? <p className="form-error span-2">{issues.items}</p> : null}
      {items.map((item, index) => (
        <div className="line-card" key={index}>
          <div className="form-grid">
            <Field label="Description" required>
              <input value={item.description} onChange={(event) => updateItem(index, "description", event.target.value)} />
            </Field>
            <Field label="HSN / SAC" hint="Default 996791 (goods transport)">
              <input value={item.hsn_sac} onChange={(event) => updateItem(index, "hsn_sac", event.target.value)} />
            </Field>
            <Field label="Freight">
              <input type="number" min="0" step="0.01" value={item.freight} onChange={(event) => updateItem(index, "freight", event.target.value)} />
            </Field>
            <Field label="Quantity">
              <input type="number" min="0" step="0.01" value={item.quantity} onChange={(event) => updateItem(index, "quantity", event.target.value)} />
            </Field>
            <Field label="Unit price">
              <input type="number" min="0" step="0.01" value={item.unit_price} onChange={(event) => updateItem(index, "unit_price", event.target.value)} />
            </Field>
            <Field label="Detention">
              <input type="number" min="0" step="0.01" value={item.detention} onChange={(event) => updateItem(index, "detention", event.target.value)} />
            </Field>
            <Field label="Hamali">
              <input type="number" min="0" step="0.01" value={item.hamali} onChange={(event) => updateItem(index, "hamali", event.target.value)} />
            </Field>
            <Field label="Other charges">
              <input type="number" min="0" step="0.01" value={item.other_charges} onChange={(event) => updateItem(index, "other_charges", event.target.value)} />
            </Field>
            <Field label="Trip">
              <Select value={item.trip_id} onChange={(event) => updateItem(index, "trip_id", event.target.value)}>
                <option value="">None</option>
                {trips.map((trip) => (
                  <option key={trip.id} value={trip.id}>{trip.source} → {trip.destination}</option>
                ))}
              </Select>
            </Field>
            <Field label="Bilty">
              <Select value={item.bilty_id} onChange={(event) => updateItem(index, "bilty_id", event.target.value)}>
                <option value="">None</option>
                {bilties.map((bilty) => (
                  <option key={bilty.id} value={bilty.id}>{bilty.bilty_number}</option>
                ))}
              </Select>
            </Field>
            <Field label="Taxable amount" hint="auto">
              <input readOnly value={money(itemRows[index].taxable_amount)} />
            </Field>
            {TAX_TYPES.map(({ type, key }) => (
              <Field key={key} label={`${type} rate (%)`}>
                <input type="number" min="0" step="0.01" value={item[key]} placeholder={header[key] || "0"} onChange={(event) => updateItem(index, key, event.target.value)} />
              </Field>
            ))}
            <Field label="Tax rate" hint="Auto · CGST + SGST + IGST">
              <input readOnly value={itemRows[index].tax_rate} />
            </Field>
            <Field label="Line total" hint="Taxable + line tax · auto">
              <input readOnly value={money(itemRows[index].line_total)} />
            </Field>
          </div>
          {items.length > 1 ? <button className="btn btn-ghost table-action" type="button" onClick={() => setItems((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Remove line</button> : null}
        </div>
      ))}

      <button
        className="btn btn-ghost"
        type="button"
        onClick={() => setItems((current) => [...current, blankItem()])}
      >
        Add line
      </button>
      <p className="total-line">
        Subtotal {money(subtotal)} · CGST {money(lineTaxTotals.cgst_amount)} · SGST {money(lineTaxTotals.sgst_amount)} · IGST {money(lineTaxTotals.igst_amount)} · tax {money(taxAmount)} · deduction {money(deductionAmount)} · total {money(total)} · balance {money(balance)}
      </p>
      {error ? <p className="form-error">{error}</p> : null}
      <FormActions onCancel={onClose} busy={busy} submitLabel={invoice ? "Save changes" : "Create invoice"} />
    </form>
  );
}

export default function Invoices() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [query, setQuery] = useState(params.get("q") || "");
  const [modal, setModal] = useState("");
  const [status, setStatus] = useState("");
  const [detail, setDetail] = useState(null);
  const [editing, setEditing] = useState(null);
  const [actionError, setActionError] = useState("");
  const { data, loading, error, reload } = useResource(async () => {
    const [invoices, clients, trips, bilties] = await Promise.all([
      fetchAll("/api/invoices", "invoices"),
      fetchAll("/api/clients", "clients"),
      fetchAll("/api/trips", "trips"),
      fetchAll("/api/bilties", "bilties"),
    ]);
    return {
      invoices: invoices.rows,
      clients: clients.rows,
      trips: trips.rows,
      bilties: bilties.rows,
      total: invoices.total,
    };
  }, []);

  const names = useMemo(
    () => new Map((data?.clients || []).map((client) => [String(client.id), client.client_name || client.name])),
    [data]
  );
  const filtered = useMemo(() => {
    const rows = (data?.invoices || []).map((invoice) => ({
      ...invoice,
      status: String(invoice.status || "DRAFT").toUpperCase(),
      client_name: names.get(String(invoice.client_id)) || invoice.client?.name || "—",
    }));
    return rows.filter((row) => (
      (!status || String(row.status) === status)
      && includesQuery(row, query, ["invoice_number", "status", "client_name"])
    ));
  }, [data, names, query, status]);
  const pager = usePaged(filtered);
  const focus = useSearchFocus(params, filtered, pager.setPage);

  useEffect(() => setQuery(params.get("q") || ""), [params]);

  const changeStatus = async (invoice, status) => {
    setActionError("");
    try {
      await api(endpoints.invoiceStatus(invoice.id), { method: "PATCH", body: { status } });
      toast(status === "SENT" ? "Invoice sent" : "Invoice cancelled");
      reload();
    } catch (err) {
      setActionError(err.message);
    }
  };

  const loadInvoice = async (row) => {
    try {
      const response = await api(endpoints.invoice(row.id));
      const result = response.invoice || response.data?.invoice || response.data || response;
      return { ...row, ...result, items: result.items || [] };
    } catch (err) {
      setActionError(err.message || "Could not load invoice details");
      return null;
    }
  };

  const openInvoice = async (row) => {
    setActionError("");
    const invoice = await loadInvoice(row);
    if (invoice) setDetail(invoice);
  };

  const editInvoice = async (row) => {
    setActionError("");
    const invoice = await loadInvoice(row);
    if (invoice) {
      setEditing(invoice);
      setModal("edit");
    }
  };

  const downloadInvoicePdf = async (invoice) => {
    if (invoice.pdf_url || invoice.file_url) {
      try {
        await openApiFile(invoice.pdf_url || invoice.file_url);
      } catch (err) {
        setActionError(err.message || "Could not open invoice PDF");
      }
      return;
    }
    window.print();
  };

  return (
    <section>
      <PageHeader title="Invoices" subtitle="Create, send, and track client invoices">
        <button className="btn btn-primary" type="button" onClick={() => setModal("invoice")}>New Invoice</button>
      </PageHeader>
      <Banner>{error || actionError}</Banner>
      <article className="card table-card">
        <div className="card-head">
          <h2>Invoices {data ? <span className="count">{filtered.length}</span> : null}</h2>
          <SearchField value={query} onChange={(value) => { setQuery(value); pager.setPage(1); }} />
        </div>
        <ChipFilter options={["DRAFT", "SENT", "PARTIAL", "PAID", "OVERDUE", "CANCELLED"]} value={status} onChange={(value) => { setStatus(value); pager.setPage(1); }} />
        {loading ? <p className="loading-indicator" role="status">Loading invoices...</p> : (
          <DataTable
            rows={pager.rows}
            highlightId={focus}
            empty={query || status ? "No invoices match this search." : "No invoices yet."}
            emptyAction={query || status ? null : { label: "New Invoice", onClick: () => setModal("invoice") }}
            columns={[
              { key: "no", label: "Invoice Number", render: (row) => row.invoice_number },
              { key: "client", label: "Client", render: (row) => row.client_name },
              { key: "date", label: "Invoice Date", render: (row) => formatDate(row.invoice_date) },
              { key: "due", label: "Due Date", render: (row) => formatDate(row.due_date) },
              { key: "total", label: "Total", align: "right", render: (row) => money(row.total_amount) },
              { key: "balance", label: "Balance", align: "right", render: (row) => money(row.balance_amount) },
              {
                key: "status",
                label: "Status",
                render: (row) => <StatusPill value={row.status} />,
              },
              {
                key: "actions",
                label: "",
                render: (row) => (
                  <div className="row-actions">
                    <ViewButton onClick={() => openInvoice(row)} />
                    {row.status === "DRAFT" ? <button className="btn btn-ghost table-action" type="button" onClick={() => editInvoice(row)}>Edit</button> : null}
                    {row.status === "DRAFT" ? <button className="btn btn-ghost table-action" type="button" onClick={() => changeStatus(row, "SENT")}>Send</button> : null}
                    {!["CANCELLED", "PAID"].includes(row.status) ? (
                      <button className="btn btn-ghost table-action table-action-danger" type="button" onClick={() => {
                        if (window.confirm(`Cancel invoice ${row.invoice_number}?`)) changeStatus(row, "CANCELLED");
                      }}>Cancel</button>
                    ) : null}
                  </div>
                ),
              },
            ]}
          />
        )}
        <Pager page={pager.page} totalPages={pager.totalPages} rangeLabel={pager.rangeLabel} onPage={pager.setPage} />
      </article>

      {detail ? (
        <Modal title={detail.invoice_number || "Invoice"} onClose={() => setDetail(null)} wide light>
          <div className="invoice-print">
            <h1>{detail.invoice_number || "Invoice"}</h1>
            <p>{names.get(String(detail.client_id)) || detail.client_name || "Client"}</p>
          <DetailList rows={[
            ["Date", formatDate(detail.invoice_date)],
            ["Due date", detail.due_date ? formatDate(detail.due_date) : null],
            ["Status", detail.status],
            ["Subtotal", money(detail.subtotal ?? detail.taxable_amount)],
            ["Tax", money(detail.tax_amount)],
            ...(detail.taxes || []).map((tax) => [`${tax.tax_type} @ ${tax.tax_rate}%`, money(tax.tax_amount)]),
            ["Deduction", money(detail.deduction_amount)],
            ["Total", money(detail.total_amount)],
            ["Balance", money(detail.balance_amount)],
          ]} />
          {(detail.items || []).length ? (
            <div className="invoice-lines-wrap">
              <table className="line-table">
                <thead>
                  <tr>
                    <th>Description</th>
                    <th>HSN / SAC</th>
                    <th>Trip</th>
                    <th>Bilty</th>
                    <th>Quantity</th>
                    <th>Unit price</th>
                    <th>Freight</th>
                    <th>Detention</th>
                    <th>Hamali</th>
                    <th>Other charges</th>
                    <th>Taxable</th>
                    <th>Tax</th>
                    <th>Line total</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((item) => (
                    <tr key={item.id || `${item.trip_id}-${item.description}`}>
                      <td>{item.description || "—"}</td>
                      <td>{item.hsn_sac || "—"}</td>
                      <td>{item.trip_id ? tripLabel((data?.trips || []).find((trip) => String(trip.id) === String(item.trip_id))) : "—"}</td>
                      <td>{(data?.bilties || []).find((bilty) => String(bilty.id) === String(item.bilty_id))?.bilty_number || item.bilty_id || "—"}</td>
                      <td>{item.quantity ?? "—"}</td>
                      <td>{money(item.unit_price)}</td>
                      <td>{money(item.freight)}</td>
                      <td>{money(item.detention)}</td>
                      <td>{money(item.hamali)}</td>
                      <td>{money(item.other_charges)}</td>
                      <td>{money(item.taxable_amount ?? item.item_total)}</td>
                      <td>{money(num(item.cgst_amount) + num(item.sgst_amount) + num(item.igst_amount))}</td>
                      <td>{money(item.line_total ?? num(item.taxable_amount ?? item.item_total) + num(item.cgst_amount) + num(item.sgst_amount) + num(item.igst_amount))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="muted">No line items on this invoice.</p>}
          </div>
          <div className="form-actions no-print">
            {detail.status === "DRAFT" ? <button className="btn btn-ghost" type="button" onClick={() => { setDetail(null); editInvoice(detail); }}>Edit</button> : null}
            {detail.status !== "CANCELLED" ? <button className="btn btn-ghost" type="button" onClick={() => downloadInvoicePdf(detail)}>Print / Save PDF</button> : null}
            {["SENT", "PARTIAL", "OVERDUE"].includes(detail.status) ? <button className="btn btn-primary" type="button" onClick={() => navigate(`/payments?invoice_id=${encodeURIComponent(detail.id)}`)}>Record payment</button> : null}
            <button className="btn btn-ghost" type="button" onClick={() => setDetail(null)}>Close</button>
          </div>
        </Modal>
      ) : null}

      {modal === "invoice" && data ? (
        <Modal title="New Invoice" onClose={() => setModal("")} wide light>
          <InvoiceForm
            clients={data.clients}
            trips={data.trips}
            bilties={data.bilties}
            onClose={() => setModal("")}
            onSaved={() => {
              setModal("");
              toast("Invoice created");
              reload();
            }}
          />
        </Modal>
      ) : null}
      {modal === "edit" && data && editing ? (
        <Modal title={`Edit ${editing.invoice_number}`} onClose={() => { setModal(""); setEditing(null); }} wide light>
          <InvoiceForm
            invoice={editing}
            clients={data.clients}
            trips={data.trips}
            bilties={data.bilties}
            onClose={() => { setModal(""); setEditing(null); }}
            onSaved={() => {
              setModal("");
              setEditing(null);
              toast("Invoice updated");
              reload();
            }}
          />
        </Modal>
      ) : null}
    </section>
  );
}
