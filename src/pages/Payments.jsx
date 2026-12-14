import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, fetchAll } from "../api";
import { endpoints } from "../api/endpoints";
import { calculatePaymentAmounts } from "../paymentCalculations";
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
  SearchField,
  Select,
  StatusPill,
  Tabs,
} from "../components/ui";
import {
  blankIssues,
  DEDUCTION_TYPES,
  formatDate,
  hasIssues,
  includesQuery,
  money,
  num,
  PAYMENT_METHODS,
  today,
  usePaged,
  useResource,
} from "../lib";
import { useToast } from "../toast";
import { useModulePermissions } from "../useModulePermissions";

function displayedInvoiceStatus(invoice) {
  const status = String(invoice?.status || "").toUpperCase();
  const dueDate = String(invoice?.due_date || "").slice(0, 10);
  if (["SENT", "PARTIAL"].includes(status) && dueDate && dueDate < today()) return "OVERDUE";
  return status || "—";
}

function payableBalance(invoice) {
  return num(invoice?.balance_amount ?? invoice?.balance ?? invoice?.outstanding_amount);
}

function paymentInvoiceTotal(invoice) {
  return invoice?.total_amount ?? invoice?.total ?? invoice?.grand_total;
}

function PaymentForm({ invoices, clients, selectedInvoiceId, onClose, onCreated }) {
  const payable = invoices.filter((invoice) => ["SENT", "PARTIAL"].includes(String(invoice.status).toUpperCase())
    && payableBalance(invoice) > 0);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState({});
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    invoice_id: String(selectedInvoiceId || payable[0]?.id || ""),
    payment_date: today(),
    gross_amount: "",
    deductions: [{ deduction_type: "TDS", amount: "", remarks: "" }],
    payment_method: "UPI",
    reference_no: "",
    bank_details: "",
    transaction_id: "",
    notes: "",
  });
  const set = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setIssues((current) => ({ ...current, [key]: "" }));
  };
  const selected = payable.find((invoice) => String(invoice.id) === String(form.invoice_id));
  const balance = payableBalance(selected);
  const deductionAmount = form.deductions.reduce((sum, row) => sum + num(row.amount), 0);
  const paymentAmounts = calculatePaymentAmounts(form.gross_amount, deductionAmount, balance);
  const { gross_amount: gross, deduction_amount: deduction, net_received_amount: net } = paymentAmounts;
  const client = clients.find((row) => String(row.id) === String(selected?.client_id));
  const setDeduction = (index, key, value) => {
    setForm((current) => ({
      ...current,
      deductions: current.deductions.map((row, rowIndex) => rowIndex === index
        ? { ...row, [key]: value }
        : row),
    }));
    setIssues((current) => ({
      ...current,
      deduction_amount: "",
      [`deduction_${index}_amount`]: "",
      [`deduction_${index}_type`]: "",
    }));
  };

  const submit = async (event) => {
    event.preventDefault();
    const nextIssues = blankIssues([
      ["invoice_id", form.invoice_id, "Select an invoice"],
      ["payment_date", form.payment_date, "Choose a payment date"],
      ["gross_amount", form.gross_amount, "Enter the gross amount"],
    ]);
    if (!nextIssues.gross_amount) nextIssues.gross_amount = paymentAmounts.issues.gross_amount || "";
    nextIssues.deduction_amount = paymentAmounts.issues.deduction_amount || "";
    form.deductions.forEach((row, index) => {
      if (row.amount && (!Number.isFinite(Number(row.amount)) || Number(row.amount) < 0)) {
        nextIssues[`deduction_${index}_amount`] = "Enter a non-negative deduction";
      }
      if (num(row.amount) > 0 && !row.deduction_type) {
        nextIssues[`deduction_${index}_type`] = "Choose a deduction type";
      }
    });
    setIssues(nextIssues);
    if (hasIssues(nextIssues)) return;

    setBusy(true);
    setError("");
    try {
      await api(endpoints.invoicePayments, {
        method: "POST",
        body: {
          invoice_id: Number(form.invoice_id),
          payment_date: form.payment_date,
          gross_amount: gross,
          deduction_amount: deduction,
          net_received_amount: net,
          payment_method: form.payment_method,
          reference_no: form.reference_no.trim() || null,
          deductions: form.deductions
            .filter((row) => num(row.amount) > 0)
            .map((row) => ({
              deduction_type: row.deduction_type,
              amount: num(row.amount),
              remarks: row.remarks.trim() || null,
            })),
          bank_details: form.bank_details.trim() || null,
          transaction_id: form.transaction_id.trim() || null,
          notes: form.notes.trim() || null,
        },
      });
      onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form-grid" noValidate>
      <FormLegend />
      <Field label="Invoice" required error={issues.invoice_id} hint={selected ? `Balance ${money(balance)}` : undefined}>
        <Select value={form.invoice_id} onChange={set("invoice_id")}>
          <option value="">Select an eligible invoice</option>
          {payable.map((invoice) => (
            <option key={invoice.id} value={invoice.id}>
              {invoice.invoice_number} · {invoice.client_name || invoice.client?.name || ""} · balance {money(payableBalance(invoice))}
            </option>
          ))}
        </Select>
      </Field>
      {selected ? (
        <div className="span-2">
          <DetailList rows={[
            ["Client", client?.client_name || client?.name || selected.client_name || selected.client?.name],
            ["Invoice total", money(paymentInvoiceTotal(selected))],
            ["Invoice balance", money(balance)],
            ["Due date", formatDate(selected.due_date)],
            ["Status", <StatusPill value={displayedInvoiceStatus(selected)} />],
          ]} />
        </div>
      ) : null}
      <Field label="Payment date" required error={issues.payment_date}>
        <input type="date" value={form.payment_date} onChange={set("payment_date")} required />
      </Field>
      <Field label="Gross amount" required error={issues.gross_amount} hint={selected ? `Max ${money(balance)}` : "invoice_payments.gross_amount"}>
        <input
          type="number"
          min="0.01"
          max={selected ? balance : undefined}
          step="0.01"
          value={form.gross_amount}
          onChange={set("gross_amount")}
        />
      </Field>
      <div className="span-2 payment-deductions">
        <div className="invoice-lines-head">
          <div>
            <h4>Deductions</h4>
            <p className="muted">Total deductions cannot exceed the gross payment or invoice balance.</p>
          </div>
          <button
            className="btn btn-ghost"
            type="button"
            onClick={() => setForm((current) => ({
              ...current,
              deductions: [...current.deductions, { deduction_type: "OTHER", amount: "", remarks: "" }],
            }))}
          >
            Add deduction
          </button>
        </div>
        {form.deductions.map((row, index) => (
          <div className="form-grid payment-deduction-row" key={`deduction-${index}`}>
            <Field label="Deduction type" error={issues[`deduction_${index}_type`]}>
              <Select value={row.deduction_type} onChange={(event) => setDeduction(index, "deduction_type", event.target.value)}>
                {DEDUCTION_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
              </Select>
            </Field>
            <Field label="Amount" error={issues[`deduction_${index}_amount`]}>
              <input
                type="number"
                min="0"
                max={selected ? Math.min(balance, gross) : undefined}
                step="0.01"
                value={row.amount}
                onChange={(event) => setDeduction(index, "amount", event.target.value)}
              />
            </Field>
            <Field label="Remarks">
              <input value={row.remarks} onChange={(event) => setDeduction(index, "remarks", event.target.value)} />
            </Field>
            {form.deductions.length > 1 ? (
              <button
                className="btn btn-ghost table-action-danger"
                type="button"
                onClick={() => setForm((current) => ({
                  ...current,
                  deductions: current.deductions.filter((_, rowIndex) => rowIndex !== index),
                }))}
              >
                Remove
              </button>
            ) : null}
          </div>
        ))}
        {issues.deduction_amount ? <p className="form-error">{issues.deduction_amount}</p> : null}
      </div>
      <Field label="Net received" hint="Gross amount − deduction · read-only">
        <input value={money(Math.max(0, net))} readOnly />
      </Field>
      <Field label="Payment method" required>
        <Select
          value={form.payment_method}
          onChange={(event) => {
            const payment_method = event.target.value;
            setForm((current) => ({
              ...current,
              payment_method,
              reference_no: payment_method === "CASH" ? "" : current.reference_no,
              bank_details: ["BANK_TRANSFER", "NEFT", "RTGS", "IMPS"].includes(payment_method) ? current.bank_details : "",
              transaction_id: ["BANK_TRANSFER", "NEFT", "RTGS", "IMPS"].includes(payment_method) ? current.transaction_id : "",
            }));
          }}
        >
          {PAYMENT_METHODS.map((method) => (
            <option key={method} value={method}>{method.replaceAll("_", " ")}</option>
          ))}
        </Select>
      </Field>
      {form.payment_method !== "CASH" ? (
        <Field label={form.payment_method === "CHEQUE" ? "Cheque number" : "Reference number"} hint="Cheque no. / UTR / transaction reference">
          <input value={form.reference_no} onChange={set("reference_no")} />
        </Field>
      ) : null}
      {["BANK_TRANSFER", "NEFT", "RTGS", "IMPS"].includes(form.payment_method) ? (
        <>
          <Field label="Bank details">
            <input value={form.bank_details} onChange={set("bank_details")} placeholder="Bank name / account details" />
          </Field>
          <Field label="Transaction ID">
            <input value={form.transaction_id} onChange={set("transaction_id")} />
          </Field>
        </>
      ) : null}
      <Field label="Notes" className="span-2">
        <textarea rows="2" value={form.notes} onChange={set("notes")} />
      </Field>
      {payable.length === 0 ? <p className="form-error span-2">Only SENT or PARTIAL invoices with a balance can receive payments.</p> : null}
      {error ? <p className="form-error span-2">{error}</p> : null}
      <FormActions
        onCancel={onClose}
        busy={busy}
        submitDisabled={payable.length === 0}
        submitLabel="Record payment"
      />
    </form>
  );
}

function DeductionForm({ payments, onClose, onCreated }) {
  const [error, setError] = useState("");
  const [issues, setIssues] = useState({});
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    invoice_payment_id: payments[0] ? String(payments[0].id) : "",
    deduction_type: "TDS",
    amount: "",
    remarks: "",
  });
  const set = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setIssues((current) => ({ ...current, [key]: "" }));
  };

  const submit = async (event) => {
    event.preventDefault();
    const nextIssues = blankIssues([
      ["invoice_payment_id", form.invoice_payment_id, "Select a payment"],
      ["deduction_type", form.deduction_type, "Select a type"],
      ["amount", form.amount, "Enter the amount"],
    ]);
    if (!nextIssues.amount && num(form.amount) <= 0) nextIssues.amount = "Enter an amount greater than 0";
    setIssues(nextIssues);
    if (hasIssues(nextIssues)) return;

    setBusy(true);
    setError("");
    try {
      await api("/api/invoice-payment-deductions", {
        method: "POST",
        body: {
          invoice_payment_id: form.invoice_payment_id,
          deduction_type: form.deduction_type,
          amount: num(form.amount),
          remarks: form.remarks.trim() || null,
        },
      });
      onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form-grid" noValidate>
      <FormLegend />
      <Field label="Payment" required error={issues.invoice_payment_id}>
        <Select value={form.invoice_payment_id} onChange={set("invoice_payment_id")}>
          <option value="">Select payment</option>
          {payments.map((payment) => (
            <option key={payment.id} value={payment.id}>
              #{payment.id} · {money(payment.gross_amount || payment.net_received_amount)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Deduction type" required error={issues.deduction_type}>
        <Select value={form.deduction_type} onChange={set("deduction_type")}>
          {DEDUCTION_TYPES.map((type) => (
            <option key={type} value={type}>{type}</option>
          ))}
        </Select>
      </Field>
      <Field label="Amount" required error={issues.amount}>
        <input type="number" min="0.01" step="0.01" value={form.amount} onChange={set("amount")} />
      </Field>
      <Field label="Remarks">
        <input value={form.remarks} onChange={set("remarks")} />
      </Field>
      {payments.length === 0 ? <p className="form-error span-2">Record a payment before adding a deduction.</p> : null}
      {error ? <p className="form-error span-2">{error}</p> : null}
      <FormActions onCancel={onClose} busy={busy || payments.length === 0} submitLabel="Add deduction" />
    </form>
  );
}

export default function Payments() {
  const [params, setParams] = useSearchParams();
  const permissions = useModulePermissions("Payments");
  const selectedInvoiceId = params.get("invoice_id");
  const closePaymentForm = () => {
    setModal("");
    if (selectedInvoiceId) {
      setParams((current) => {
        const next = new URLSearchParams(current);
        next.delete("invoice_id");
        return next;
      }, { replace: true });
    }
  };
  const toast = useToast();
  const [tab, setTab] = useState("payments");
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState("");
  const [actionError, setActionError] = useState("");
  const [invoiceFilter, setInvoiceFilter] = useState("");
  const [methodFilter, setMethodFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [detail, setDetail] = useState(null);
  const paymentRequestId = useRef(0);
  const { data, loading, error, reload } = useResource(async () => {
    const [payments, deductions, invoices, clients] = await Promise.all([
      fetchAll("/api/invoice-payments", "payments"),
      fetchAll("/api/invoice-payment-deductions", "deductions"),
      fetchAll("/api/invoices", "invoices"),
      fetchAll("/api/clients", "clients"),
    ]);
    return {
      payments: payments.rows,
      deductions: deductions.rows,
      invoices: invoices.rows,
      clients: clients.rows,
    };
  }, []);

  useEffect(() => {
    if (selectedInvoiceId) {
      setModal("payments");
    }
  }, [selectedInvoiceId]);

  const invoiceNames = useMemo(
    () => new Map((data?.invoices || []).map((invoice) => [String(invoice.id), invoice.invoice_number])),
    [data]
  );
  const invoiceById = useMemo(
    () => new Map((data?.invoices || []).map((invoice) => [String(invoice.id), invoice])),
    [data]
  );

  const rows = useMemo(() => {
    if (tab === "deductions") {
      return (data?.deductions || [])
        .map((row) => ({ ...row, payment_label: `#${row.invoice_payment_id}` }))
        .filter((row) => includesQuery(row, query, ["deduction_type", "remarks", "payment_label"]));
    }
    return (data?.payments || [])
      .map((row) => ({ ...row, invoice_number: invoiceNames.get(String(row.invoice_id)) || `#${row.invoice_id}` }))
      .filter((row) => includesQuery(row, query, ["invoice_number", "status", "payment_method", "reference_no"]));
  }, [data, tab, query, invoiceNames]);
  const filteredRows = useMemo(() => rows.filter((row) => {
    if (tab === "deductions") return true;
    const date = String(row.payment_date || "").slice(0, 10);
    return (!invoiceFilter || String(row.invoice_id) === invoiceFilter)
      && (!methodFilter || row.payment_method === methodFilter)
      && (!fromDate || date >= fromDate)
      && (!toDate || date <= toDate);
  }), [rows, tab, invoiceFilter, methodFilter, fromDate, toDate]);
  const pager = usePaged(filteredRows);

  const [detailLoading, setDetailLoading] = useState(false);

  const openPayment = async (row) => {
    const requestId = paymentRequestId.current + 1;
    paymentRequestId.current = requestId;
    setDetail({ ...row, _loading: true, invoice: invoiceById.get(String(row.invoice_id)) });
    setDetailLoading(true);
    setActionError("");
    try {
      const response = await api(endpoints.invoicePayment(row.id));
      const payment = response.payment || response.data?.payment || response.data || response;
      if (requestId !== paymentRequestId.current) return;
      setDetail({
        ...payment,
        invoice: payment.invoice || invoiceById.get(String(payment.invoice_id)),
      });
    } catch (err) {
      if (requestId !== paymentRequestId.current) return;
      setDetail(null);
      setActionError(err.message);
      toast(err.message);
    } finally {
      if (requestId === paymentRequestId.current) setDetailLoading(false);
    }
  };

  const patch = async (row, status) => {
    const requestId = paymentRequestId.current;
    if (!permissions.canApprove || String(row.status).toUpperCase() !== "PENDING") return;
    const confirmation = status === "CONFIRMED"
      ? "Confirm this payment? The invoice balance and status will be updated."
      : "Cancel this pending payment?";
    if (!window.confirm(confirmation)) return;
    setActionError("");
    try {
      await api(endpoints.invoicePaymentStatus(row.id), { method: "PATCH", body: { status } });
      toast(status === "CONFIRMED" ? "Payment confirmed; invoice status refreshed" : "Payment cancelled");
      reload();
      const [response, invoiceResponse] = await Promise.all([
        api(endpoints.invoicePayment(row.id)),
        status === "CONFIRMED" ? api(endpoints.invoice(row.invoice_id)) : Promise.resolve(null),
      ]);
      const payment = response.payment || response.data?.payment || response.data || response;
      const invoice = invoiceResponse
        ? invoiceResponse.invoice || invoiceResponse.data?.invoice || invoiceResponse.data || invoiceResponse
        : null;
      setDetail((current) => requestId === paymentRequestId.current
        && current && String(current.id) === String(row.id)
        ? {
          ...payment,
          invoice: invoice || payment.invoice || invoiceById.get(String(payment.invoice_id)),
        }
        : current);
    } catch (err) {
      setActionError(err.message);
      toast(err.message);
    }
  };

  return (
    <section>
      <PageHeader title="Payments" subtitle="Partial payments, TDS/deductions separate from invoice gross. Confirm updates outstanding; changes are audit-logged.">
        {permissions.canCreate ? (
          <button className="btn btn-primary" type="button" onClick={() => setModal(tab)}>
            {tab === "deductions" ? "New Deduction" : "New Payment"}
          </button>
        ) : null}
      </PageHeader>
      <Banner>{error || actionError || permissions.error}</Banner>
      <Tabs
        value={tab}
        onChange={(next) => { setTab(next); pager.setPage(1); }}
        tabs={[
          { id: "payments", label: `Payments (${data?.payments.length || 0})` },
          { id: "deductions", label: `Deductions (${data?.deductions.length || 0})` },
        ]}
      />
      <article className="card table-card">
        <div className="card-head">
          <h2>{tab === "deductions" ? "Deductions" : "Payments"}</h2>
          <SearchField value={query} onChange={(value) => { setQuery(value); pager.setPage(1); }} />
        </div>
        {tab === "payments" ? (
          <div className="payment-filters">
            <Select aria-label="Filter by invoice" value={invoiceFilter} onChange={(event) => { setInvoiceFilter(event.target.value); pager.setPage(1); }}>
              <option value="">All invoices</option>
              {(data?.invoices || []).map((invoice) => <option key={invoice.id} value={invoice.id}>{invoice.invoice_number}</option>)}
            </Select>
            <Select aria-label="Filter by payment method" value={methodFilter} onChange={(event) => { setMethodFilter(event.target.value); pager.setPage(1); }}>
              <option value="">All methods</option>
              {PAYMENT_METHODS.map((method) => <option key={method} value={method}>{method.replaceAll("_", " ")}</option>)}
            </Select>
            <Field label="From date"><input type="date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); pager.setPage(1); }} /></Field>
            <Field label="To date"><input type="date" min={fromDate || undefined} value={toDate} onChange={(event) => { setToDate(event.target.value); pager.setPage(1); }} /></Field>
          </div>
        ) : null}
        {loading ? <p className="loading-indicator" role="status">Loading payments...</p> : error ? (
          <p className="form-error pad">Unable to load payment records. Check the API error above and retry.</p>
        ) : tab === "deductions" ? (
          <DataTable
            rows={pager.rows}
            empty={query ? "No deductions match this search." : "No payment deductions yet."}
            emptyAction={query || !permissions.canCreate ? null : { label: "New Deduction", onClick: () => setModal("deductions") }}
            columns={[
              { key: "payment", label: "Payment", render: (row) => row.payment_label },
              { key: "type", label: "Type", render: (row) => row.deduction_type },
              { key: "amount", label: "Amount", align: "right", render: (row) => money(row.amount) },
              { key: "remarks", label: "Remarks", render: (row) => row.remarks || "—" },
              { key: "created", label: "Created", render: (row) => formatDate(row.created_at) },
            ]}
          />
        ) : (
          <DataTable
            rows={pager.rows}
            empty={query || invoiceFilter || methodFilter || fromDate || toDate ? "No payments match these filters." : "No payments recorded."}
            emptyAction={query || invoiceFilter || methodFilter || fromDate || toDate || !permissions.canCreate ? null : { label: "New Payment", onClick: () => setModal("payments") }}
            columns={[
              { key: "invoice", label: "Invoice", render: (row) => row.invoice_number },
              { key: "date", label: "Payment Date", render: (row) => formatDate(row.payment_date) },
              { key: "gross", label: "Gross Amount", align: "right", render: (row) => money(row.gross_amount) },
              { key: "deduction", label: "Deduction", align: "right", render: (row) => money(row.deduction_amount) },
              { key: "net", label: "Net received", align: "right", render: (row) => money(row.net_received_amount) },
              { key: "method", label: "Method", render: (row) => String(row.payment_method || "—").replaceAll("_", " ") },
              { key: "ref", label: "Reference No", render: (row) => row.reference_no || "—" },
              { key: "status", label: "Status", render: (row) => <StatusPill value={row.status} /> },
              { key: "actions", label: "Actions", render: (row) => <button className="btn btn-ghost table-action" type="button" onClick={() => openPayment(row)}>View</button> },
            ]}
          />
        )}
        <Pager page={pager.page} totalPages={pager.totalPages} rangeLabel={pager.rangeLabel} onPage={pager.setPage} />
      </article>

      {modal === "payments" && data && permissions.canCreate ? (
        <Modal title="New Payment" onClose={closePaymentForm} wide light>
          <PaymentForm
            invoices={data.invoices}
            clients={data.clients}
            selectedInvoiceId={selectedInvoiceId}
            onClose={closePaymentForm}
            onCreated={() => { closePaymentForm(); toast("Payment recorded as pending confirmation"); reload(); }}
          />
        </Modal>
      ) : null}
      {modal === "deductions" && data && permissions.canCreate ? (
        <Modal title="New Deduction" onClose={() => setModal("")} light>
          <DeductionForm payments={data.payments} onClose={() => setModal("")} onCreated={() => { setModal(""); toast("Deduction added"); reload(); }} />
        </Modal>
      ) : null}
      {detail || detailLoading ? (
        <Modal title={`Payment · ${detail?.invoice_number || detail?.invoice?.invoice_number || ""}`} onClose={() => {
          paymentRequestId.current += 1;
          setDetail(null);
          setDetailLoading(false);
        }} light>
          {detailLoading || detail?._loading ? <p className="loading-indicator" role="status">Loading payment details...</p> : detail ? (
            <div className="payment-detail-content">
              <DetailList rows={[
                ["Invoice", detail.invoice_number || detail.invoice?.invoice_number],
                ["Invoice status", displayedInvoiceStatus(detail.invoice)],
                ["Payment status", <StatusPill value={detail.status} />],
                ["Payment date", formatDate(detail.payment_date)],
                ["Gross amount", money(detail.gross_amount)],
                ["Deduction", money(detail.deduction_amount)],
                ["Net received", money(detail.net_received_amount)],
                ["Method", String(detail.payment_method || "—").replaceAll("_", " ")],
                ["Reference", detail.reference_no],
                ["Transaction ID", detail.transaction_id],
                ["Bank details", detail.bank_details],
                ["Notes", detail.notes],
              ]} />
              {Array.isArray(detail.deductions) && detail.deductions.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Deduction</th><th>Remarks</th><th className="align-right">Amount</th></tr></thead>
                    <tbody>{detail.deductions.map((row, index) => (
                      <tr key={row.id || index}>
                        <td>{row.deduction_type}</td>
                        <td>{row.remarks || "—"}</td>
                        <td className="align-right">{money(row.amount)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ) : null}
              {String(detail.status).toUpperCase() === "PENDING" && permissions.canApprove ? (
                <div className="form-actions">
                  <button className="btn btn-ghost table-action-danger" type="button" onClick={() => patch(detail, "CANCELLED")}>Cancel payment</button>
                  <button className="btn btn-primary" type="button" onClick={() => patch(detail, "CONFIRMED")}>Confirm payment</button>
                </div>
              ) : null}
            </div>
          ) : null}
        </Modal>
      ) : null}
    </section>
  );
}
