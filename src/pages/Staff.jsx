import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, fetchAll, openApiFile, pickList } from "../api";
import { endpoints } from "../api/endpoints";
import {
  Banner,
  DataTable,
  DetailList,
  ExpiresInFields,
  ExpiryBadge,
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
  ViewButton,
} from "../components/ui";
import {
  DEFAULT_EXPIRES_IN_DAYS,
  blankIssues,
  calcExpiryDate,
  formatDate,
  hasIssues,
  includesQuery,
  usePaged,
  useResource,
  useSearchFocus,
} from "../lib";
import { useToast } from "../toast";

const DRIVER_EXTRA_DOC_TYPES = ["AADHAAR", "PAN", "OTHER"];
const HELPER_EXTRA_DOC_TYPES = ["PAN", "LICENSE", "OTHER"];

function emptyExtraDoc(type = "AADHAAR") {
  return {
    document_type: type,
    document_number: "",
    issue_date: "",
    expires_in_days: DEFAULT_EXPIRES_IN_DAYS,
    expiry_date: calcExpiryDate("", DEFAULT_EXPIRES_IN_DAYS),
    file: null,
  };
}

function emptyPrimaryDoc(kind) {
  return emptyExtraDoc(kind === "driver" ? "LICENSE" : "AADHAAR");
}

async function uploadStaffDoc(kind, personId, doc) {
  if (!doc?.document_number?.trim() && !doc?.file) return null;
  if (!doc.document_number?.trim() || !doc.issue_date || !doc.expiry_date || !doc.file) {
    throw new Error(`${doc.document_type || "Document"} needs number, issue/expiry dates, and a file`);
  }
  const fd = new FormData();
  fd.append("document_type", doc.document_type);
  fd.append("document_number", doc.document_number.trim());
  fd.append("issue_date", doc.issue_date);
  fd.append("expiry_date", doc.expiry_date);
  fd.append("file", doc.file);
  fd.append("verification_status", "VERIFIED");
  const path =
    kind === "driver"
      ? endpoints.driverDocument(personId)
      : endpoints.helperDocument(personId);
  return api(path, { method: "POST", formData: fd });
}

function StaffAssignmentHistory({ kind, personId, vehicles = [] }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const vehicleName = useMemo(
    () => new Map(vehicles.map((row) => [String(row.id), row.registration_no])),
    [vehicles]
  );

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    const query =
      kind === "driver"
        ? `driver_id=${personId}`
        : `helper_id=${personId}`;

    api(`${endpoints.vehicleAssignmentHistory}?${query}&limit=100`)
      .then((data) => {
        if (!live) return;
        setRows(pickList(data, "history", "assignments", "vehicleAssignments", "rows"));
      })
      .catch((err) => {
        if (!live) return;
        setError(err.message || "Could not load assignment history");
        setRows([]);
      })
      .finally(() => {
        if (live) setLoading(false);
      });

    return () => {
      live = false;
    };
  }, [kind, personId]);

  return (
    <div className="stack">
      <h3 style={{ margin: "12px 0 0" }}>Historical vehicle assignments</h3>
      <Banner>{error}</Banner>
      {loading ? <p className="muted">Loading history...</p> : (
        <DataTable
          rows={rows}
          empty="No vehicle assignments for this person yet."
          columns={[
            {
              key: "role",
              label: "Role",
              render: (row) => String(row.assignment_role || "—").replaceAll("_", " "),
            },
            {
              key: "vehicle",
              label: "Vehicle",
              render: (row) =>
                vehicleName.get(String(row.vehicle_id)) || row.vehicle_id || "—",
            },
            { key: "start", label: "Start", render: (row) => formatDate(row.start_date) },
            { key: "end", label: "End", render: (row) => formatDate(row.end_date) },
            {
              key: "status",
              label: "Status",
              render: (row) => <StatusPill value={row.is_active} active />,
            },
          ]}
        />
      )}
    </div>
  );
}

function StaffDocumentsPanel({ kind, personId, onChanged }) {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const path =
        kind === "driver"
          ? endpoints.driverDocument(personId)
          : endpoints.helperDocument(personId);
      const data = await api(`${path}?limit=100`);
      setRows(pickList(data, "documents", "rows"));
    } catch (err) {
      setError(err.message || "Could not load documents");
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [kind, personId]);

  const setVerification = async (row, verification_status) => {
    try {
      const path =
        kind === "driver"
          ? endpoints.driverDocumentVerification(row.id)
          : endpoints.helperDocumentVerification(row.id);
      await api(path, {
        method: "PATCH",
        body: { verification_status },
      });
      toast(`Document ${verification_status.toLowerCase()}`);
      await load();
      onChanged?.();
    } catch (err) {
      toast(err.message || "Could not update verification");
    }
  };

  return (
    <div className="stack">
      <h3 style={{ margin: "12px 0 0" }}>Documents</h3>
      <Banner>{error}</Banner>
      {loading ? <p className="muted">Loading documents...</p> : (
        <DataTable
          rows={rows}
          empty="No documents uploaded for this driver yet."
          columns={[
            { key: "type", label: "Type", render: (row) => row.document_type || "—" },
            { key: "number", label: "Number", render: (row) => row.document_number || "—" },
            {
              key: "expiry",
              label: "Expiry",
              render: (row) =>
                row.expiry_date ? <ExpiryBadge expiryDate={row.expiry_date} /> : "—",
            },
            {
              key: "active",
              label: "Active",
              render: (row) => (
                <StatusPill value={Number(row.status) === 1 ? "ACTIVE" : "INACTIVE"} />
              ),
            },
            {
              key: "verification",
              label: "Verification",
              render: (row) => {
                const value = String(row.verification_status || "VERIFIED").toUpperCase();
                return (
                  <StatusNext
                    value={value}
                    next={["PENDING", "VERIFIED", "REJECTED"].filter((s) => s !== value)}
                    onChange={(next) => setVerification(row, next)}
                  />
                );
              },
            },
            {
              key: "file",
              label: "",
              render: (row) =>
                row.document_url ? (
                  <button
                    type="button"
                    className="btn btn-ghost table-action"
                    onClick={() => openApiFile(row.document_url).catch((err) => toast(err.message))}
                  >
                    Open
                  </button>
                ) : (
                  "—"
                ),
            },
          ]}
        />
      )}
    </div>
  );
}

function PasswordResetPanel({ userId, personName }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState({});
  const [form, setForm] = useState({ password: "", confirm: "" });

  if (!userId) {
    return (
      <p className="muted">
        No linked login user — password change is unavailable for this record.
      </p>
    );
  }

  const submit = async (event) => {
    event.preventDefault();
    const nextIssues = blankIssues([
      ["password", form.password, "Enter a new password"],
      ["confirm", form.confirm, "Confirm the new password"],
    ]);
    if (
      !nextIssues.password &&
      (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password))
    ) {
      nextIssues.password = "Use 8+ characters with a letter and a number";
    }
    if (!nextIssues.confirm && form.password !== form.confirm) {
      nextIssues.confirm = "Passwords do not match";
    }
    setIssues(nextIssues);
    if (hasIssues(nextIssues)) return;

    setBusy(true);
    setError("");
    try {
      await api(endpoints.user(userId), {
        method: "PUT",
        body: { password: form.password },
      });
      toast(`Password updated for ${personName || "user"}`);
      setForm({ password: "", confirm: "" });
      setOpen(false);
    } catch (err) {
      setError(err.message || "Could not update password");
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" className="btn btn-ghost" onClick={() => setOpen(true)}>
        Change / reset password
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="form-grid" noValidate>
      <FormLegend />
      <Field label="New password" required error={issues.password} className="span-2" hint="Min 8 characters, letter + number">
        <input
          type="password"
          value={form.password}
          onChange={(e) => {
            setForm((c) => ({ ...c, password: e.target.value }));
            setIssues((c) => ({ ...c, password: "" }));
          }}
          autoComplete="new-password"
        />
      </Field>
      <Field label="Confirm password" required error={issues.confirm} className="span-2">
        <input
          type="password"
          value={form.confirm}
          onChange={(e) => {
            setForm((c) => ({ ...c, confirm: e.target.value }));
            setIssues((c) => ({ ...c, confirm: "" }));
          }}
          autoComplete="new-password"
        />
      </Field>
      {error ? <p className="form-error span-2">{error}</p> : null}
      <FormActions onCancel={() => setOpen(false)} busy={busy} submitLabel="Update password" />
    </form>
  );
}

function DocBlock({ title, required, doc, issues, onChange, onFile }) {
  const set = (key) => (event) => onChange(key, event.target.value);
  return (
    <div className="staff-doc-block stack">
      <strong>{title}{required ? " *" : ""}</strong>
      <div className="form-grid">
        <Field label="Document number" required={required} error={issues?.document_number}>
          <input
            value={doc.document_number}
            onChange={set("document_number")}
            placeholder={
              doc.document_type === "LICENSE"
                ? "DL-..."
                : doc.document_type === "AADHAAR"
                  ? "Aadhaar number"
                  : "ID number"
            }
          />
        </Field>
        <Field label="Issue date" required={required} error={issues?.issue_date}>
          <input type="date" value={doc.issue_date} onChange={set("issue_date")} />
        </Field>
        <ExpiresInFields
          issueDate={doc.issue_date}
          expiresInDays={doc.expires_in_days}
          expiryDate={doc.expiry_date}
          onExpiresInChange={(days) => onChange("expires_in_days", days)}
          error={issues?.expiry_date}
        />
        <Field label="Document file" required={required} error={issues?.file} className="span-2">
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*"
            onChange={(event) => onFile(event.target.files?.[0] || null)}
          />
          {doc.file ? (
            <small className="muted">{doc.file.name}</small>
          ) : (
            <small className="muted">PDF / JPG / PNG</small>
          )}
        </Field>
      </div>
    </div>
  );
}

function PersonForm({ kind, onClose, onCreated }) {
  const [error, setError] = useState("");
  const [issues, setIssues] = useState({});
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: "",
    mobile: "",
    email: "",
    password: "",
    address: "",
    status: "1",
  });
  const [primaryDoc, setPrimaryDoc] = useState(() => emptyPrimaryDoc(kind));
  const [extraDocs, setExtraDocs] = useState([]);
  const extraTypes = kind === "driver" ? DRIVER_EXTRA_DOC_TYPES : HELPER_EXTRA_DOC_TYPES;
  const primaryLabel = kind === "driver" ? "Driving licence" : "Aadhaar / ID proof";
  const primaryHint =
    kind === "driver"
      ? "DL number, issue/expiry date and document file. Saved as verified."
      : "Aadhaar number, issue/expiry date and document file. Saved as verified.";

  const set = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setIssues((current) => ({ ...current, [key]: "" }));
  };

  const patchPrimary = (key, value) => {
    setPrimaryDoc((current) => {
      const next = { ...current, [key]: value };
      if (key === "issue_date") {
        next.expiry_date = calcExpiryDate(value, current.expires_in_days);
      }
      if (key === "expires_in_days") {
        next.expires_in_days = value;
        next.expiry_date = calcExpiryDate(current.issue_date, value);
      }
      return next;
    });
    setIssues((current) => ({
      ...current,
      [`primary_${key}`]: "",
      primary_expiry_date: key === "issue_date" || key === "expires_in_days" ? "" : current.primary_expiry_date,
    }));
  };

  const patchExtra = (index, key, value) => {
    setExtraDocs((rows) =>
      rows.map((row, i) => {
        if (i !== index) return row;
        const next = { ...row, [key]: value };
        if (key === "issue_date") {
          next.expiry_date = calcExpiryDate(value, row.expires_in_days);
        }
        if (key === "expires_in_days") {
          next.expires_in_days = value;
          next.expiry_date = calcExpiryDate(row.issue_date, value);
        }
        return next;
      })
    );
  };

  const submit = async (event) => {
    event.preventDefault();
    const nextIssues = blankIssues([
      ["name", form.name, "Enter a name"],
      ["mobile", form.mobile, "Enter a registered mobile number"],
      ["password", form.password, "Enter an initial password for mobile login"],
    ]);
    if (!nextIssues.password && (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password))) {
      nextIssues.password = "Use 8+ characters with a letter and a number";
    }
    const digits = form.mobile.replace(/\D/g, "");
    if (!nextIssues.mobile && digits.length < 10) nextIssues.mobile = "Enter at least 10 digits";

    if (!primaryDoc.document_number.trim()) {
      nextIssues.primary_document_number =
        kind === "driver" ? "Enter DL number" : "Enter Aadhaar / ID number";
    }
    if (!primaryDoc.issue_date) nextIssues.primary_issue_date = "Choose issue date";
    if (!primaryDoc.expiry_date) nextIssues.primary_expiry_date = "Choose expiry date";
    if (!primaryDoc.file) {
      nextIssues.primary_file =
        kind === "driver" ? "Upload DL document file" : "Upload Aadhaar / ID document file";
    }

    setIssues(nextIssues);
    if (hasIssues(nextIssues)) return;

    setBusy(true);
    setError("");

    const body = {
      name: form.name.trim(),
      mobile: form.mobile.trim(),
      password: form.password,
      email: form.email.trim() || null,
      address: form.address.trim() || null,
      status: Number(form.status),
    };

    try {
      const created = await api(kind === "driver" ? "/api/drivers" : "/api/helpers", {
        method: "POST",
        body,
      });

      const personId = created.id;
      await uploadStaffDoc(kind, personId, primaryDoc);
      for (const doc of extraDocs) {
        const touched = doc.document_number.trim() || doc.issue_date || doc.file;
        if (!touched) continue;
        await uploadStaffDoc(kind, personId, doc);
      }

      onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form-grid staff-create-form" noValidate>
      <FormLegend />

      <div className="staff-form-section span-2">
        <h3>Personal details</h3>
        <p className="muted">Name and registered mobile number for Field login.</p>
      </div>
      <Field label="Name" required error={issues.name}>
        <input value={form.name} onChange={set("name")} />
      </Field>
      <Field label="Registered mobile" required error={issues.mobile}>
        <input value={form.mobile} onChange={set("mobile")} placeholder="9876543210" />
      </Field>
      <Field label="Email">
        <input type="email" value={form.email} onChange={set("email")} />
      </Field>
      <Field label="Address">
        <input value={form.address} onChange={set("address")} />
      </Field>

      <div className="staff-form-section span-2">
        <h3>Initial password</h3>
        <p className="muted">
          Created here; {kind === "driver" ? "driver" : "helper"} can also change password from Field profile.
        </p>
      </div>
      <Field label="Initial password" required error={issues.password} className="span-2" hint="Min 8 characters, letter + number">
        <input type="password" value={form.password} onChange={set("password")} autoComplete="new-password" />
      </Field>

      <div className="staff-form-section span-2">
        <h3>Status</h3>
      </div>
      <Field label="Active / inactive">
        <Select value={form.status} onChange={set("status")}>
          <option value="1">Active</option>
          <option value="0">Inactive</option>
        </Select>
      </Field>

      <div className="staff-form-section span-2">
        <h3>{primaryLabel}</h3>
        <p className="muted">{primaryHint}</p>
      </div>
      <div className="span-2">
        <DocBlock
          title={primaryDoc.document_type}
          required
          doc={primaryDoc}
          issues={{
            document_number: issues.primary_document_number,
            issue_date: issues.primary_issue_date,
            expiry_date: issues.primary_expiry_date,
            file: issues.primary_file,
          }}
          onChange={patchPrimary}
          onFile={(file) => patchPrimary("file", file)}
        />
      </div>

      <div className="staff-form-section span-2">
        <h3>Other documents</h3>
        <p className="muted">
          {kind === "driver"
            ? "Aadhaar, PAN and other configurable documents (optional)."
            : "PAN, licence and other configurable documents (optional)."}
        </p>
        <div className="actions" style={{ marginTop: 8 }}>
          {extraTypes.map((type) => (
            <button
              key={type}
              type="button"
              className="btn btn-ghost"
              onClick={() => setExtraDocs((rows) => [...rows, emptyExtraDoc(type)])}
            >
              + {type}
            </button>
          ))}
        </div>
      </div>
      {extraDocs.map((doc, index) => (
        <div key={`${doc.document_type}-${index}`} className="span-2">
          <div className="staff-doc-toolbar">
            <Select
              value={doc.document_type}
              onChange={(event) => patchExtra(index, "document_type", event.target.value)}
            >
              {extraTypes.map((type) => (
                <option key={type} value={type}>{type}</option>
              ))}
            </Select>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setExtraDocs((rows) => rows.filter((_, i) => i !== index))}
            >
              Remove
            </button>
          </div>
          <DocBlock
            title={doc.document_type}
            doc={doc}
            onChange={(key, value) => patchExtra(index, key, value)}
            onFile={(file) => patchExtra(index, "file", file)}
          />
        </div>
      ))}

      {error ? <p className="form-error span-2">{error}</p> : null}
      <FormActions onCancel={onClose} busy={busy} submitLabel={kind === "driver" ? "Add driver" : "Add helper"} />
    </form>
  );
}

export default function Staff() {
  const [params] = useSearchParams();
  const toast = useToast();
  const [tab, setTab] = useState("drivers");
  const [query, setQuery] = useState(params.get("q") || "");
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const { data, loading, error, reload } = useResource(async () => {
    const [drivers, helpers, vehicles] = await Promise.all([
      fetchAll("/api/drivers", "drivers"),
      fetchAll("/api/helpers", "helpers"),
      fetchAll("/api/vehicles", "vehicles").catch(() => ({ rows: [], total: 0 })),
    ]);
    return {
      drivers: drivers.rows,
      helpers: helpers.rows,
      vehicles: vehicles.rows,
      driverTotal: drivers.total,
      helperTotal: helpers.total,
    };
  }, []);

  const rows = tab === "drivers" ? data?.drivers || [] : data?.helpers || [];
  const filtered = useMemo(
    () => rows.filter((row) => includesQuery(row, query, ["name", "mobile", "email", "address"])),
    [rows, query]
  );
  const pager = usePaged(filtered);
  const focus = useSearchFocus(params, filtered, pager.setPage);

  useEffect(() => setQuery(params.get("q") || ""), [params]);

  const setPersonStatus = async (row, status) => {
    const nextStatus = Number(status);
    if (Number(row.status) === nextStatus) return;
    if (!row.mobile) {
      toast("Mobile is required to update status");
      return;
    }
    const path = tab === "drivers" ? endpoints.driver(row.id) : endpoints.helper(row.id);
    const label = tab === "drivers" ? "Driver" : "Helper";
    try {
      await api(path, {
        method: "PUT",
        body: {
          name: row.name,
          mobile: row.mobile,
          email: row.email || null,
          address: row.address || null,
          status: nextStatus,
        },
      });
      toast(`${label} ${nextStatus === 1 ? "activated" : "deactivated"}`);
      if (detail?.id === row.id) setDetail({ ...row, status: nextStatus });
      reload();
    } catch (err) {
      toast(err.message || "Could not update status");
    }
  };

  return (
    <section>
      <PageHeader
        title="Drivers & Helpers"
        subtitle="Personal details, documents, login password, status and vehicle assignment history."
      >
        <button className="btn btn-primary" type="button" onClick={() => setOpen(true)}>
          {tab === "drivers" ? "New Driver" : "New Helper"}
        </button>
      </PageHeader>
      <Banner>{error}</Banner>
      <Tabs
        value={tab}
        onChange={(next) => {
          setTab(next);
          pager.setPage(1);
        }}
        tabs={[
          { id: "drivers", label: `Drivers (${data?.driverTotal || 0})` },
          { id: "helpers", label: `Helpers (${data?.helperTotal || 0})` },
        ]}
      />
      <article className="card table-card">
        <div className="card-head">
          <h2>{tab === "drivers" ? "Drivers" : "Helpers"}</h2>
          <SearchField value={query} onChange={(value) => { setQuery(value); pager.setPage(1); }} />
        </div>
        {loading ? <p className="muted pad">Loading staff...</p> : (
          <DataTable
            rows={pager.rows}
            highlightId={focus}
            empty={query ? `No ${tab} match this search.` : `No ${tab} yet.`}
            emptyAction={query ? null : { label: tab === "drivers" ? "New Driver" : "New Helper", onClick: () => setOpen(true) }}
            columns={[
              { key: "name", label: "Name", render: (row) => <strong>{row.name}</strong> },
              { key: "mobile", label: "Mobile", render: (row) => row.mobile || "—" },
              { key: "email", label: "Email", render: (row) => row.email || "—" },
              { key: "address", label: "Address", render: (row) => row.address || "—" },
              {
                key: "status",
                label: "Status",
                render: (row) => {
                  const active = Number(row.status) === 1;
                  const value = active ? "ACTIVE" : "INACTIVE";
                  return (
                    <StatusNext
                      value={value}
                      next={active ? ["INACTIVE"] : ["ACTIVE"]}
                      onChange={(next) => setPersonStatus(row, next === "ACTIVE" ? 1 : 0)}
                    />
                  );
                },
              },
              {
                key: "actions",
                label: "",
                render: (row) => <ViewButton onClick={() => setDetail(row)} />,
              },
            ]}
          />
        )}
        <Pager page={pager.page} totalPages={pager.totalPages} rangeLabel={pager.rangeLabel} onPage={pager.setPage} />
      </article>
      {detail ? (
        <Modal title={detail.name} onClose={() => setDetail(null)} wide>
          <div className="stack">
            <div className="staff-detail-head">
              <DetailList rows={[
                ["Mobile", detail.mobile],
                ["Email", detail.email || "—"],
                ["Address", detail.address || "—"],
                ["Login user", detail.user_id || "—"],
              ]} />
              <div className="staff-detail-status">
                <span className="muted">Active / inactive</span>
                <StatusNext
                  value={Number(detail.status) === 1 ? "ACTIVE" : "INACTIVE"}
                  next={Number(detail.status) === 1 ? ["INACTIVE"] : ["ACTIVE"]}
                  onChange={(next) => setPersonStatus(detail, next === "ACTIVE" ? 1 : 0)}
                />
              </div>
            </div>

            <div className="stack">
              <h3 style={{ margin: "12px 0 0" }}>Password</h3>
              <p className="muted">Admin can reset the initial mobile login password here.</p>
              <PasswordResetPanel userId={detail.user_id} personName={detail.name} />
            </div>

            <StaffDocumentsPanel
              kind={tab === "drivers" ? "driver" : "helper"}
              personId={detail.id}
            />

            <StaffAssignmentHistory
              kind={tab === "drivers" ? "driver" : "helper"}
              personId={detail.id}
              vehicles={data?.vehicles || []}
            />
          </div>
        </Modal>
      ) : null}
      {open ? (
        <Modal title={tab === "drivers" ? "New Driver" : "New Helper"} onClose={() => setOpen(false)} wide>
          <PersonForm
            kind={tab === "drivers" ? "driver" : "helper"}
            onClose={() => setOpen(false)}
            onCreated={() => {
              setOpen(false);
              toast(tab === "drivers" ? "Driver added" : "Helper added");
              reload();
            }}
          />
        </Modal>
      ) : null}
    </section>
  );
}
