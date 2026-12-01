import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, fetchAll, pickList } from "../api";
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
  Tabs,
  ViewButton,
} from "../components/ui";
import { blankIssues, formatDate, hasIssues, includesQuery, usePaged, useResource, useSearchFocus } from "../lib";
import { useToast } from "../toast";

function StaffAssignmentHistory({ kind, personId }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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
      <h3 style={{ margin: "12px 0 0" }}>Assignment history</h3>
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
            { key: "vehicle", label: "Vehicle", render: (row) => row.vehicle_id || "—" },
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
    license_number: "",
    status: "1",
  });
  const set = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setIssues((current) => ({ ...current, [key]: "" }));
  };

  const submit = async (event) => {
    event.preventDefault();
    const nextIssues = blankIssues([
      ["name", form.name, "Enter a name"],
      ["mobile", form.mobile, "Enter a mobile number"],
      ["password", form.password, "Enter a password for mobile login"],
    ]);
    if (!nextIssues.password && (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password))) {
      nextIssues.password = "Use 8+ characters with a letter and a number";
    }
    const digits = form.mobile.replace(/\D/g, "");
    if (!nextIssues.mobile && digits.length < 10) nextIssues.mobile = "Enter at least 10 digits";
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
    if (kind === "driver" && form.license_number.trim()) {
      body.license_number = form.license_number.trim();
    }

    try {
      await api(kind === "driver" ? "/api/drivers" : "/api/helpers", { method: "POST", body });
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
      <Field label="Name" required error={issues.name}>
        <input value={form.name} onChange={set("name")} />
      </Field>
      <Field label="Mobile" required error={issues.mobile}>
        <input value={form.mobile} onChange={set("mobile")} placeholder="9876543210" />
      </Field>
      <Field label="Password" required error={issues.password} hint="Used for mobile login. Min 8 characters, letter + number">
        <input type="password" value={form.password} onChange={set("password")} autoComplete="new-password" />
      </Field>
      <Field label="Email">
        <input type="email" value={form.email} onChange={set("email")} />
      </Field>
      <Field label="Address">
        <input value={form.address} onChange={set("address")} />
      </Field>
      {kind === "driver" ? (
        <Field label="License number" hint="Saved as driver_documents LICENSE">
          <input value={form.license_number} onChange={set("license_number")} placeholder="DL-..." />
        </Field>
      ) : null}
      <Field label="Status">
        <Select value={form.status} onChange={set("status")}>
          <option value="1">Active</option>
          <option value="0">Inactive</option>
        </Select>
      </Field>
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
    const [drivers, helpers] = await Promise.all([
      fetchAll("/api/drivers", "drivers"),
      fetchAll("/api/helpers", "helpers"),
    ]);
    return {
      drivers: drivers.rows,
      helpers: helpers.rows,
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

  const removePerson = async (row) => {
    const path = tab === "drivers" ? endpoints.driver(row.id) : endpoints.helper(row.id);
    try {
      await api(path, { method: "DELETE" });
      toast(tab === "drivers" ? "Driver deactivated" : "Helper deactivated");
      if (detail?.id === row.id) setDetail({ ...row, status: 0 });
      reload();
    } catch (err) {
      toast(err.message || "Could not delete");
    }
  };

  return (
    <section>
      <PageHeader title="Drivers & Helpers" subtitle="People assigned to vehicles and trips. Change Active / Inactive from the status column.">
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
              { key: "name", label: "Name", render: (row) => row.name },
              { key: "mobile", label: "Mobile", render: (row) => row.mobile || "—" },
              { key: "email", label: "Email", render: (row) => row.email || "—" },
              { key: "address", label: "Address", render: (row) => row.address || "—" },
              {
                key: "status",
                label: "Status",
                render: (row) => (
                  <Select
                    value={String(Number(row.status) === 1 ? 1 : 0)}
                    aria-label={`Status for ${row.name || "person"}`}
                    onChange={(event) => setPersonStatus(row, event.target.value)}
                  >
                    <option value="1">Active</option>
                    <option value="0">Inactive</option>
                  </Select>
                ),
              },
              {
                key: "actions",
                label: "",
                render: (row) => (
                  <RowActions>
                    <ViewButton onClick={() => setDetail(row)} />
                    {Number(row.status) === 0 ? (
                      <button
                        type="button"
                        className="btn btn-ghost table-action"
                        onClick={() => setPersonStatus(row, 1)}
                      >
                        Activate
                      </button>
                    ) : (
                      <DeleteButton
                        confirmMessage={`Deactivate ${row.name || (tab === "drivers" ? "this driver" : "this helper")}?`}
                        onClick={() => removePerson(row)}
                      />
                    )}
                  </RowActions>
                ),
              },
            ]}
          />
        )}
        <Pager page={pager.page} totalPages={pager.totalPages} rangeLabel={pager.rangeLabel} onPage={pager.setPage} />
      </article>
      {detail ? (
        <Modal title={detail.name} onClose={() => setDetail(null)} wide>
          <DetailList rows={[
            ["Mobile", detail.mobile],
            ["Email", detail.email],
            ["Address", detail.address],
            ["Status", Number(detail.status) === 1 ? "Active" : "Inactive"],
          ]} />
          <div className="form-grid" style={{ marginTop: 12 }}>
            <Field label="Change status">
              <Select
                value={String(Number(detail.status) === 1 ? 1 : 0)}
                onChange={(event) => setPersonStatus(detail, event.target.value)}
              >
                <option value="1">Active</option>
                <option value="0">Inactive</option>
              </Select>
            </Field>
          </div>
          <StaffAssignmentHistory
            kind={tab === "drivers" ? "driver" : "helper"}
            personId={detail.id}
          />
        </Modal>
      ) : null}
      {open ? (
        <Modal title={tab === "drivers" ? "New Driver" : "New Helper"} onClose={() => setOpen(false)}>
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
