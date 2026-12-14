import { useEffect, useMemo, useRef, useState } from "react";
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
import { useModulePermissions } from "../useModulePermissions";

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
const TAX_PREFERENCES = ["AUTO", "INTRA_STATE", "INTER_STATE", "EXEMPT"];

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
    billing_address: client?.billing_address || "",
    contact_person: client?.contact_person || "",
    gst_number: client?.gst_number || "",
    state_code: String(client?.state_code || client?.gst_number?.slice(0, 2) || ""),
    billing_email: client?.billing_email || "",
    payment_terms: client?.payment_terms || "",
    payment_terms_days: String(client?.payment_terms_days ?? ""),
    tax_preference: client?.tax_preference || "AUTO",
    tax_rate: String(client?.tax_rate ?? ""),
    hsn_sac: client?.hsn_sac || "",
    email_recipients: Array.isArray(client?.email_recipients)
      ? client.email_recipients.join(", ")
      : client?.email_recipients || "",
    status: String(client ? (isClientActive(client) ? 1 : 0) : 1),
  });
  const set = (key) => (event) => {
    const value = event.target.value;
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (key === "gst_number") {
        const previousPrefix = String(current.gst_number || "").slice(0, 2);
        if (!current.state_code || current.state_code === previousPrefix) {
          next.state_code = /^\d{2}/.test(value) ? value.slice(0, 2) : "";
        }
      }
      return next;
    });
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
    if (form.state_code.trim() && !/^\d{2}$/.test(form.state_code.trim())) {
      nextIssues.state_code = "Enter the 2-digit GST state code";
    }
    if (form.payment_terms_days !== ""
      && (!/^\d+$/.test(form.payment_terms_days) || Number(form.payment_terms_days) < 0 || Number(form.payment_terms_days) > 3650)) {
      nextIssues.payment_terms_days = "Enter a whole number from 0 to 3650";
    }
    if (!TAX_PREFERENCES.includes(form.tax_preference)) {
      nextIssues.tax_preference = "Choose a valid tax preference";
    }
    if (form.tax_rate !== "" && (!Number.isFinite(Number(form.tax_rate)) || Number(form.tax_rate) < 0 || Number(form.tax_rate) > 100)) {
      nextIssues.tax_rate = "Tax rate must be between 0 and 100";
    }
    const recipients = form.email_recipients.split(",").map((value) => value.trim()).filter(Boolean);
    if (recipients.some((value) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))) {
      nextIssues.email_recipients = "Enter valid email addresses separated by commas";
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
          address: form.billing_address.trim() || form.address.trim() || null,
          billing_address: form.billing_address.trim() || form.address.trim() || null,
          contact_person: form.contact_person.trim() || null,
          gst_number: form.gst_number.trim() || null,
          state_code: stateCode ? stateCode.padStart(2, "0") : null,
          billing_email: form.billing_email.trim() || null,
          payment_terms: form.payment_terms.trim() || null,
          payment_terms_days: form.payment_terms_days === "" ? null : Number(form.payment_terms_days),
          tax_preference: form.tax_preference,
          tax_rate: form.tax_rate === "" ? null : Number(form.tax_rate),
          hsn_sac: form.hsn_sac.trim() || null,
          email_recipients: recipients,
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
      <Field label="GST state code" error={issues.state_code} hint={stateName(form.state_code) || (form.state_code ? "Unknown state code" : "Auto-detected from GSTIN when blank")}>
        <Select value={form.state_code} onChange={set("state_code")}>
          <option value="">Auto from GSTIN</option>
          {form.state_code && !GST_STATES.some(([code]) => code === form.state_code)
            ? <option value={form.state_code}>State code {form.state_code}</option>
            : null}
          {GST_STATES.map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}
        </Select>
      </Field>
      <Field label="Billing email" error={issues.billing_email}>
        <input type="email" value={form.billing_email} onChange={set("billing_email")} placeholder="accounts@client.com" />
      </Field>
      <Field label="Payment terms" hint="e.g. Net 30">
        <input value={form.payment_terms} onChange={set("payment_terms")} placeholder="Net 30" />
      </Field>
      <Field label="Payment terms (days)" error={issues.payment_terms_days}>
        <input type="number" min="0" max="3650" step="1" value={form.payment_terms_days} onChange={set("payment_terms_days")} />
      </Field>
      <Field label="Contact person">
        <input value={form.contact_person} onChange={set("contact_person")} />
      </Field>
      <Field label="Address">
        <input value={form.address} onChange={set("address")} />
      </Field>
      <Field label="Billing address">
        <input value={form.billing_address} onChange={set("billing_address")} />
      </Field>
      <Field label="Tax preference" error={issues.tax_preference}>
        <Select value={form.tax_preference} onChange={set("tax_preference")}>
          {TAX_PREFERENCES.map((preference) => <option key={preference} value={preference}>{preference.replaceAll("_", " ")}</option>)}
        </Select>
      </Field>
      <Field label="Tax rate (%)" error={issues.tax_rate}>
        <input type="number" min="0" max="100" step="0.01" value={form.tax_rate} onChange={set("tax_rate")} />
      </Field>
      <Field label="Default HSN / SAC">
        <input value={form.hsn_sac} onChange={set("hsn_sac")} />
      </Field>
      <Field label="Email recipients" error={issues.email_recipients} hint="Separate multiple email addresses with commas">
        <input value={form.email_recipients} onChange={set("email_recipients")} />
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
  const [detailLoading, setDetailLoading] = useState(false);
  const [editing, setEditing] = useState(null);
  const clientRequestId = useRef(0);
  const permissions = useModulePermissions("Clients");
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

  const openClient = async (row, edit = false) => {
    const requestId = clientRequestId.current + 1;
    clientRequestId.current = requestId;
    setDetailLoading(true);
    try {
      const response = await api(endpoints.client(row.id));
      const client = response.client || response.data?.client || response.data || response;
      if (requestId !== clientRequestId.current) return;
      if (edit) setEditing(client);
      else setDetail(client);
    } catch (err) {
      if (requestId !== clientRequestId.current) return;
      toast(err.message || "Could not load client");
    } finally {
      if (requestId === clientRequestId.current) setDetailLoading(false);
    }
  };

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
        {permissions.canCreate ? (
          <button className="btn btn-primary" type="button" onClick={() => setOpen(true)}>
            New Client
          </button>
        ) : null}
      </PageHeader>
      <Banner>{error || permissions.error}</Banner>
      <article className="card table-card">
        <div className="card-head">
          <h2>Clients {data ? <span className="count">{data.total}</span> : null}</h2>
          <SearchField value={query} onChange={(value) => { setQuery(value); pager.setPage(1); }} />
        </div>
        {loading ? <p className="loading-indicator" role="status">Loading clients...</p> : error ? (
          <p className="form-error pad">Unable to load clients. Check the API error above and retry.</p>
        ) : (
          <DataTable
            rows={pager.rows}
            highlightId={focus}
            empty={query ? "No clients match this search." : "No clients yet."}
            emptyAction={query || !permissions.canCreate ? null : { label: "New Client", onClick: () => setOpen(true) }}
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
                    <ViewButton onClick={() => openClient(row)} />
                    {permissions.canUpdate ? <button className="btn btn-ghost table-action" type="button" onClick={() => openClient(row, true)}>Edit</button> : null}
                    {permissions.canDelete ? (
                      <DeleteButton
                        disabled={!isClientActive(row)}
                        confirmMessage={`Deactivate ${clientName(row) || "this client"}?`}
                        onClick={() => removeClient(row)}
                      />
                    ) : null}
                  </RowActions>
                ),
              },
            ]}
          />
        )}
        <Pager page={pager.page} totalPages={pager.totalPages} rangeLabel={pager.rangeLabel} onPage={pager.setPage} />
      </article>
      {detail || detailLoading ? (
        detailLoading && !detail ? (
          <Modal title="Client details" onClose={() => {
            clientRequestId.current += 1;
            setDetail(null);
            setDetailLoading(false);
          }} light>
            <p className="loading-indicator" role="status">Loading client details...</p>
          </Modal>
        ) : detail ? (
        <Modal title={clientName(detail) || "Client"} onClose={() => setDetail(null)} light>
          <DetailList rows={[
            ["Mobile", detail.mobile],
            ["Email", detail.email],
            ["GST", detail.gst_number],
            ["State", [detail.state_code || detail.state || detail.gst_number?.slice(0, 2), stateName(detail.state_code || detail.state || detail.gst_number?.slice(0, 2))].filter(Boolean).join(" · ")],
            ["Billing email", detail.billing_email],
            ["Payment terms", detail.payment_terms],
            ["Payment terms (days)", detail.payment_terms_days],
            ["Contact person", detail.contact_person],
            ["Billing address", detail.billing_address],
            ["Tax preference", detail.tax_preference],
            ["Tax rate", detail.tax_rate == null ? null : `${detail.tax_rate}%`],
            ["Default HSN / SAC", detail.hsn_sac],
            ["Email recipients", Array.isArray(detail.email_recipients) ? detail.email_recipients.join(", ") : detail.email_recipients],
            ["Address", detail.address],
            ["Status", isClientActive(detail) ? "Active" : "Inactive"],
          ]} />
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setDetail(null)}>Close</button>
            {permissions.canUpdate ? <button type="button" className="btn btn-primary" onClick={() => { setDetail(null); openClient(detail, true); }}>Edit client</button> : null}
          </div>
        </Modal>
        ) : null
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
