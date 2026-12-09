import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, fetchAll } from "../api";
import { endpoints } from "../api/endpoints";
import {
  Banner,
  DataTable,
  DeleteButton,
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
import { blankIssues, hasIssues, includesQuery, usePaged, useResource, useSearchFocus } from "../lib";
import { useToast } from "../toast";

const GST_STATES = [
  ["01", "Jammu and Kashmir"], ["02", "Himachal Pradesh"], ["03", "Punjab"], ["04", "Chandigarh"],
  ["05", "Uttarakhand"], ["06", "Haryana"], ["07", "Delhi"], ["08", "Rajasthan"], ["09", "Uttar Pradesh"],
  ["10", "Bihar"], ["11", "Sikkim"], ["12", "Arunachal Pradesh"], ["13", "Nagaland"], ["14", "Manipur"],
  ["15", "Mizoram"], ["16", "Tripura"], ["17", "Meghalaya"], ["18", "Assam"], ["19", "West Bengal"],
  ["20", "Jharkhand"], ["21", "Odisha"], ["22", "Chhattisgarh"], ["23", "Madhya Pradesh"],
  ["24", "Gujarat"], ["26", "Dadra and Nagar Haveli and Daman and Diu"], ["27", "Maharashtra"],
  ["25", "Daman and Diu"],
  ["29", "Karnataka"], ["30", "Goa"], ["31", "Lakshadweep"], ["32", "Kerala"], ["33", "Tamil Nadu"],
  ["34", "Puducherry"], ["35", "Andaman and Nicobar Islands"], ["36", "Telangana"], ["37", "Andhra Pradesh"],
  ["38", "Ladakh"], ["97", "Other Territory"],
];

const stateName = (code) => GST_STATES.find(([value]) => value === String(code || "").padStart(2, "0"))?.[1] || "";
const clientName = (row) => row.client_name || row.name || "";
const isClientActive = (row) => Number(row.status) === 1 || String(row.status).toUpperCase() === "ACTIVE";

function ClientForm({ client, onClose, onSaved }) {
  const [error, setError] = useState("");
  const [issues, setIssues] = useState({});
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: clientName(client || {}),
    mobile: client?.mobile || "",
    email: client?.email || "",
    address: client?.address || "",
    gst_number: client?.gst_number || "",
    state_code: String(client?.state_code || client?.gst_number?.slice(0, 2) || ""),
    billing_email: client?.billing_email || "",
    payment_terms: client?.payment_terms || "",
    status: String(client ? (isClientActive(client) ? 1 : 0) : 1),
  });
  const set = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setIssues((current) => ({ ...current, [key]: "" }));
  };

  const submit = async (event) => {
    event.preventDefault();
    const nextIssues = blankIssues([
      ["name", form.name, "Enter the client name"],
    ]);
    const mobile = form.mobile.trim();
    if (mobile && !/^\d{10,15}$/.test(mobile)) {
      nextIssues.mobile = "Mobile must be 10–15 digits";
    }
    const email = form.email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      nextIssues.email = "Enter a valid email";
    }
    const billingEmail = form.billing_email.trim();
    if (billingEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(billingEmail)) {
      nextIssues.billing_email = "Enter a valid billing email";
    }
    const gst = form.gst_number.trim();
    const stateCode = form.state_code.trim() || (/^\d{2}/.test(gst) ? gst.slice(0, 2) : "");
    if (gst && gst.length !== 15) {
      nextIssues.gst_number = "GSTIN must be 15 characters when set";
    }
    if (form.state_code.trim() && !/^\d{1,2}$/.test(form.state_code.trim())) {
      nextIssues.state_code = "Enter a 1–2 digit GST state code";
    }
    setIssues(nextIssues);
    if (hasIssues(nextIssues)) return;

    setBusy(true);
    setError("");

    try {
      await api(client ? endpoints.client(client.id) : endpoints.clients, {
        method: client ? "PUT" : "POST",
        body: {
          name: form.name.trim(),
          mobile: mobile || null,
          email: form.email.trim() || null,
          address: form.address.trim() || null,
          gst_number: form.gst_number.trim() || null,
          state_code: stateCode ? stateCode.padStart(2, "0") : null,
          billing_email: form.billing_email.trim() || null,
          payment_terms: form.payment_terms.trim() || null,
          status: Number(form.status),
        },
      });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form-grid" noValidate>
      <FormLegend />
      <Field label="Client name" required error={issues.name}>
        <input value={form.name} onChange={set("name")} placeholder="Acme Logistics" autoFocus />
      </Field>
      <Field label="Mobile" error={issues.mobile} hint="10–15 digits">
        <input type="tel" inputMode="numeric" value={form.mobile} onChange={set("mobile")} placeholder="9876543210" maxLength={15} />
      </Field>
      <Field label="Email" error={issues.email}>
        <input type="email" value={form.email} onChange={set("email")} />
      </Field>
      <Field label="GST number" error={issues.gst_number} hint="15 chars when set">
        <input value={form.gst_number} onChange={set("gst_number")} maxLength={15} />
      </Field>
      <Field label="GST state code" error={issues.state_code} hint={stateName(form.state_code) || "Enter the 2-digit code; GSTIN prefix is used when blank"}>
        <input list="gst-state-codes" inputMode="numeric" value={form.state_code} onChange={set("state_code")} placeholder="27" maxLength={2} />
        <datalist id="gst-state-codes">
          {GST_STATES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </datalist>
      </Field>
      <Field label="Billing email" error={issues.billing_email}>
        <input type="email" value={form.billing_email} onChange={set("billing_email")} placeholder="accounts@client.com" />
      </Field>
      <Field label="Payment terms" hint="e.g. Net 30">
        <input value={form.payment_terms} onChange={set("payment_terms")} placeholder="Net 30" />
      </Field>
      <Field label="Address">
        <input value={form.address} onChange={set("address")} />
      </Field>
      <Field label="Status">
        <Select value={form.status} onChange={set("status")}>
          <option value="1">Active</option>
          <option value="0">Inactive</option>
        </Select>
      </Field>
      {error ? <p className="form-error span-2">{error}</p> : null}
      <FormActions onCancel={onClose} busy={busy} submitLabel={client ? "Save changes" : "Add client"} />
    </form>
  );
}

export default function Clients() {
  const [params] = useSearchParams();
  const toast = useToast();
  const [query, setQuery] = useState(params.get("q") || "");
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [editing, setEditing] = useState(null);
  const { data, loading, error, reload } = useResource(async () => {
    const response = await fetchAll("/api/clients", "clients");
    return {
      rows: response.rows,
      total: response.total,
    };
  }, []);
  const filtered = useMemo(
    () => (data?.rows || []).filter((row) => includesQuery(row, query,     ["name", "client_name", "mobile", "email", "gst_number", "address", "state_code", "state", "billing_email", "payment_terms"])),
    [data, query]
  );
  const pager = usePaged(filtered);
  const focus = useSearchFocus(params, filtered, pager.setPage);

  useEffect(() => setQuery(params.get("q") || ""), [params]);

  const removeClient = async (row) => {
    try {
      await api(endpoints.client(row.id), { method: "DELETE" });
      toast("Client deactivated");
      reload();
    } catch (err) {
      toast(err.message || "Could not delete client");
    }
  };

  return (
    <section>
      <PageHeader title="Clients" subtitle="Manage billing contacts, GST details, and payment terms">
        <button className="btn btn-primary" type="button" onClick={() => setOpen(true)}>
          New Client
        </button>
      </PageHeader>
      <Banner>{error}</Banner>
      <article className="card table-card">
        <div className="card-head">
          <h2>Clients {data ? <span className="count">{data.total}</span> : null}</h2>
          <SearchField value={query} onChange={(value) => { setQuery(value); pager.setPage(1); }} />
        </div>
        {loading ? <p className="loading-indicator" role="status">Loading clients...</p> : (
          <DataTable
            rows={pager.rows}
            highlightId={focus}
            empty={query ? "No clients match this search." : "No clients yet."}
            emptyAction={query ? null : { label: "New Client", onClick: () => setOpen(true) }}
            columns={[
              { key: "name", label: "Client Name", render: (row) => clientName(row) || "—" },
              { key: "mobile", label: "Mobile", render: (row) => row.mobile || "—" },
              { key: "email", label: "Email", render: (row) => row.email || "—" },
              { key: "gst", label: "GST", render: (row) => row.gst_number || "—" },
              { key: "status", label: "Status", render: (row) => <StatusPill value={isClientActive(row) ? 1 : 0} active /> },
              {
                key: "actions",
                label: "",
                render: (row) => (
                  <RowActions>
                    <ViewButton onClick={() => setDetail(row)} />
                    <button className="btn btn-ghost table-action" type="button" onClick={() => setEditing(row)}>Edit</button>
                    <DeleteButton
                      disabled={!isClientActive(row)}
                      confirmMessage={`Deactivate ${clientName(row) || "this client"}?`}
                      onClick={() => removeClient(row)}
                    />
                  </RowActions>
                ),
              },
            ]}
          />
        )}
        <Pager page={pager.page} totalPages={pager.totalPages} rangeLabel={pager.rangeLabel} onPage={pager.setPage} />
      </article>
      {detail ? (
        <Modal title={clientName(detail) || "Client"} onClose={() => setDetail(null)} light>
          <DetailList rows={[
            ["Mobile", detail.mobile],
            ["Email", detail.email],
            ["GST", detail.gst_number],
            ["State", [detail.state_code || detail.state || detail.gst_number?.slice(0, 2), stateName(detail.state_code || detail.state || detail.gst_number?.slice(0, 2))].filter(Boolean).join(" · ")],
            ["Billing email", detail.billing_email],
            ["Payment terms", detail.payment_terms],
            ["Address", detail.address],
            ["Status", isClientActive(detail) ? "Active" : "Inactive"],
          ]} />
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setDetail(null)}>Close</button>
            <button type="button" className="btn btn-primary" onClick={() => { setEditing(detail); setDetail(null); }}>Edit client</button>
          </div>
        </Modal>
      ) : null}
      {editing ? (
        <Modal title={`Edit ${clientName(editing) || "Client"}`} onClose={() => setEditing(null)} light>
          <ClientForm
            client={editing}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              toast("Client updated");
              reload();
            }}
          />
        </Modal>
      ) : null}
      {open ? (
        <Modal title="New Client" onClose={() => setOpen(false)} light>
          <ClientForm
            onClose={() => setOpen(false)}
            onSaved={() => {
              setOpen(false);
              toast("Client added");
              reload();
            }}
          />
        </Modal>
      ) : null}
    </section>
  );
}
