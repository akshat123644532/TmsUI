import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, fetchAll } from "../api";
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
  StatusNext,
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
  NEXT_STATUS,
  num,
  PAYMENT_METHODS,
  today,
  usePaged,
  useResource,
} from "../lib";
import { useToast } from "../toast";

function PaymentForm({ invoices, clients, selectedInvoiceId, onClose, onCreated }) {
  const payable = invoices.filter((invoice) => ["SENT", "PARTIAL", "OVERDUE"].includes(String(invoice.status).toUpperCase())
    && num(invoice.balance_amount) > 0);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState({});
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    invoice_id: String(selectedInvoiceId || payable[0]?.id || ""),
    payment_date: today(),
    gross_amount: "",
    deduction_amount: "",
    payment_method: "UPI",
    reference_no: "",
  });
  const set = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setIssues((current) => ({ ...current, [key]: "" }));
  };
  const selected = payable.find((invoice) => String(invoice.id) === String(form.invoice_id));
  const balance = num(selected?.balance_amount);
  const paymentAmounts = calculatePaymentAmounts(form.gross_amount, form.deduction_amount, balance);
  const { gross_amount: gross, deduction_amount: deduction, net_received_amount: net } = paymentAmounts;
  const client = clients.find((row) => String(row.id) === String(selected?.client_id));

  const submit = async (event) => {
    event.preventDefault();
    const nextIssues = blankIssues([
      ["invoice_id", form.invoice_id, "Select an invoice"],
      ["payment_date", form.payment_date, "Choose a payment date"],
      ["gross_amount", form.gross_amount, "Enter the gross amount"],
    ]);
    if (!nextIssues.gross_amount) nextIssues.gross_amount = paymentAmounts.issues.gross_amount || "";
    nextIssues.deduction_amount = paymentAmounts.issues.deduction_amount || "";
    setIssues(nextIssues);
    if (hasIssues(nextIssues)) return;

    setBusy(true);
    setError("");
    try {
      await api("/api/invoice-payments", {
        method: "POST",
        body: {
          invoice_id: form.invoice_id,
          payment_date: form.payment_date,
          gross_amount: gross,
          deduction_amount: deduction,
          net_received_amount: net,
          payment_method: form.payment_method,
          reference_no: form.reference_no.trim() || null,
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
              {invoice.invoice_number} · {invoice.client_name || invoice.client?.name || ""} · balance {money(invoice.balance_amount)}
            </option>
          ))}
        </Select>
      </Field>
      {selected ? (
        <div className="span-2">
          <DetailList rows={[
            ["Client", client?.client_name || client?.name || selected.client_name || selected.client?.name],
            ["Invoice total", money(selected.total_amount)],
            ["Invoice balance", money(selected.balance_amount)],
            ["Due date", formatDate(selected.due_date)],
            ["Status", <StatusPill value={selected.status} />],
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
      <Field label="Deduction amount" error={issues.deduction_amount} hint={selected ? `Max ${money(balance)} and gross amount` : undefined}>
        <input type="number" min="0" max={selected ? Math.min(balance, gross) : undefined} step="0.01" value={form.deduction_amount} onChange={set("deduction_amount")} />
      </Field>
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
      {payable.length === 0 ? <p className="form-error span-2">Only SENT, PARTIAL, or OVERDUE invoices with a balance can receive payments.</p> : null}
      {error ? <p className="form-error span-2">{error}</p> : null}
      <FormActions onCancel={onClose} busy={busy || payable.length === 0} submitLabel="Record payment" />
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

  const patch = async (row, status) => {
    setActionError("");
    try {
      await api(`/api/invoice-payments/${row.id}/status`, { method: "PATCH", body: { status } });
      toast("Payment updated");
      setDetail((current) => current ? { ...current, status } : current);
      reload();
    } catch (err) {
      setActionError(err.message);
    }
  };

  return (
    <section>
      <PageHeader title="Payments" subtitle="Record and track incoming invoice payments">
        <button className="btn btn-primary" type="button" onClick={() => setModal(tab)}>
          {tab === "deductions" ? "New Deduction" : "New Payment"}
        </button>
      </PageHeader>
      <Banner>{error || actionError}</Banner>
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
        {loading ? <p className="loading-indicator" role="status">Loading payments...</p> : tab === "deductions" ? (
          <DataTable
            rows={pager.rows}
            empty={query ? "No deductions match this search." : "No payment deductions yet."}
            emptyAction={query ? null : { label: "New Deduction", onClick: () => setModal("deductions") }}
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
            emptyAction={query || invoiceFilter || methodFilter || fromDate || toDate ? null : { label: "New Payment", onClick: () => setModal("payments") }}
            columns={[
              { key: "invoice", label: "Invoice", render: (row) => row.invoice_number },
              { key: "date", label: "Payment Date", render: (row) => formatDate(row.payment_date) },
              { key: "gross", label: "Gross Amount", align: "right", render: (row) => money(row.gross_amount) },
              { key: "deduction", label: "Deduction", align: "right", render: (row) => money(row.deduction_amount) },
              { key: "net", label: "Net received", align: "right", render: (row) => money(row.net_received_amount) },
              { key: "method", label: "Method", render: (row) => String(row.payment_method || "—").replaceAll("_", " ") },
              { key: "ref", label: "Reference No", render: (row) => row.reference_no || "—" },
              { key: "actions", label: "", render: (row) => <button className="btn btn-ghost table-action" type="button" onClick={() => setDetail({ ...row, invoice: invoiceById.get(String(row.invoice_id)) })}>View</button> },
            ]}
          />
        )}
        <Pager page={pager.page} totalPages={pager.totalPages} rangeLabel={pager.rangeLabel} onPage={pager.setPage} />
      </article>

      {modal === "payments" && data ? (
        <Modal title="New Payment" onClose={closePaymentForm} wide light>
          <PaymentForm
            invoices={data.invoices}
            clients={data.clients}
            selectedInvoiceId={selectedInvoiceId}
            onClose={closePaymentForm}
            onCreated={() => { closePaymentForm(); toast("Payment recorded; invoice balance refreshed"); reload(); }}
          />
        </Modal>
      ) : null}
      {modal === "deductions" && data ? (
        <Modal title="New Deduction" onClose={() => setModal("")} light>
          <DeductionForm payments={data.payments} onClose={() => setModal("")} onCreated={() => { setModal(""); toast("Deduction added"); reload(); }} />
        </Modal>
      ) : null}
      {detail ? (
        <Modal title={`Payment · ${detail.invoice_number}`} onClose={() => setDetail(null)} light>
          <DetailList rows={[
            ["Invoice", detail.invoice_number],
            ["Invoice status", detail.invoice?.status],
            ["Payment status", <StatusNext value={detail.status} next={NEXT_STATUS.payment[detail.status] || []} onChange={(status) => patch(detail, status)} />],
            ["Payment date", formatDate(detail.payment_date)],
            ["Gross amount", money(detail.gross_amount)],
            ["Deduction", money(detail.deduction_amount)],
            ["Net received", money(detail.net_received_amount)],
            ["Method", String(detail.payment_method || "—").replaceAll("_", " ")],
            ["Reference", detail.reference_no],
          ]} />
        </Modal>
      ) : null}
    </section>
  );
}
