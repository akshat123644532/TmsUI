import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, deactivateCompany, fetchAll, updateCompany } from "../api";
import { endpoints } from "../api/endpoints";
import { useAuth } from "../auth";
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
  StatusPill,
  ViewButton,
} from "../components/ui";
import { blankIssues, hasIssues, includesQuery, isSuperAdminRole, usePaged, useResource } from "../lib";
import { useToast } from "../toast";

function CompanyForm({ onClose, onCreated }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState({});
  const [form, setForm] = useState({
    name: "",
    admin_name: "",
    admin_mobile: "",
    admin_email: "",
    admin_password: "",
  });

  const set = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setIssues((current) => ({ ...current, [key]: "" }));
  };

  const submit = async (event) => {
    event.preventDefault();
    const nextIssues = blankIssues([
      ["name", form.name, "Enter company name"],
      ["admin_name", form.admin_name, "Enter admin name"],
      ["admin_mobile", form.admin_mobile, "Enter admin mobile"],
      ["admin_email", form.admin_email, "Enter admin email"],
      ["admin_password", form.admin_password, "Enter admin password"],
    ]);
    setIssues(nextIssues);
    if (hasIssues(nextIssues)) return;

    setBusy(true);
    setError("");

    try {
      await api(endpoints.companies, {
        method: "POST",
        body: {
          name: form.name.trim(),
          admin_name: form.admin_name.trim(),
          admin_mobile: form.admin_mobile.trim(),
          admin_email: form.admin_email.trim().toLowerCase(),
          admin_password: form.admin_password,
        },
      });
      onCreated();
    } catch (err) {
      setError(err.message || "Could not create company");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form-grid" noValidate>
      <FormLegend />
      <Field label="Company name" required error={issues.name}>
        <input value={form.name} onChange={set("name")} autoFocus />
      </Field>
      <Field label="Admin name" required error={issues.admin_name}>
        <input value={form.admin_name} onChange={set("admin_name")} />
      </Field>
      <Field label="Admin mobile" required error={issues.admin_mobile}>
        <input value={form.admin_mobile} onChange={set("admin_mobile")} />
      </Field>
      <Field label="Admin email" required error={issues.admin_email}>
        <input type="email" value={form.admin_email} onChange={set("admin_email")} />
      </Field>
      <Field label="Admin password" required error={issues.admin_password} hint="Min 8 characters, letter + number">
        <input type="password" value={form.admin_password} onChange={set("admin_password")} autoComplete="new-password" />
      </Field>
      {error ? <p className="form-error span-2">{error}</p> : null}
      <div className="span-2">
        <FormActions busy={busy} submitLabel="Create company" onCancel={onClose} />
      </div>
    </form>
  );
}

export default function Companies() {
  const { user, selectCompany, company } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState(false);
  const [detail, setDetail] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState("");
  const { data, loading, error, reload } = useResource(async () => {
    const listed = await fetchAll(endpoints.companies, "companies");
    return listed.rows || [];
  }, [user?.id]);

  const filtered = useMemo(
    () => (data || []).filter((row) => includesQuery(row, query, ["name", "id"])),
    [data, query]
  );
  const pager = usePaged(filtered);
  const selectedId = company?.id != null ? String(company.id) : null;

  if (!isSuperAdminRole(user?.user_type)) {
    return (
      <>
        <PageHeader title="Companies" subtitle="Only a system administrator can manage companies." />
        <Banner>Company admins work inside their own company desk.</Banner>
      </>
    );
  }

  const runActivate = async (row) => {
    if (busyId) return;
    setBusyId(row.id);
    setActionError("");
    try {
      await updateCompany(row.id, { name: row.name, status: 1 });
      toast(`Company #${row.id} activated`);
      if (detail?.id === row.id) setDetail({ ...row, status: 1 });
      setConfirm(null);
      reload();
    } catch (err) {
      setActionError(err.message || "Could not activate company");
      toast(err.message || "Could not activate company");
    } finally {
      setBusyId(null);
    }
  };

  const runDeactivate = async (row) => {
    if (busyId) return;
    setBusyId(row.id);
    setActionError("");
    try {
      await deactivateCompany(row.id);
      const wasSelected = String(company?.id) === String(row.id);
      if (wasSelected) {
        await selectCompany(null);
        toast("Active company was deactivated — select another");
        navigate("/select-company", { replace: true });
      } else {
        toast(`Company #${row.id} deactivated`);
      }
      if (detail?.id === row.id) setDetail({ ...row, status: 0 });
      setConfirm(null);
      reload();
    } catch (err) {
      setActionError(err.message || "Could not deactivate company");
      toast(err.message || "Could not deactivate company");
    } finally {
      setBusyId(null);
    }
  };

  const askActivate = (row) => setConfirm({ kind: "activate", row });
  const askDeactivate = (row) => setConfirm({ kind: "deactivate", row });

  const openDesk = async (row) => {
    if (busyId) return;
    if (Number(row.status) !== 1) {
      toast("Activate the company before opening its desk");
      return;
    }
    setBusyId(row.id);
    setActionError("");
    try {
      await selectCompany({ id: row.id, name: row.name });
      toast(`Opened ${row.name}`);
      navigate("/", { replace: true });
    } catch (err) {
      setActionError(err.message || "Could not open company desk");
      toast(err.message || "Could not open company desk");
    } finally {
      setBusyId(null);
    }
  };

  const renderActions = (row) => {
    const active = Number(row.status) === 1;
    const selected = selectedId === String(row.id);
    const rowBusy = busyId != null && String(busyId) === String(row.id);
    const otherBusy = busyId != null && !rowBusy;

    if (!active) {
      return (
        <RowActions>
          <ViewButton onClick={() => setDetail(row)} />
          <button
            className="btn btn-primary table-action"
            type="button"
            disabled={otherBusy || rowBusy}
            onClick={() => askActivate(row)}
          >
            {rowBusy ? "Activating…" : "Activate"}
          </button>
        </RowActions>
      );
    }

    return (
      <RowActions>
        <ViewButton onClick={() => setDetail(row)} />
        {selected ? (
          <button className="btn btn-ghost table-action" type="button" disabled>
            Selected
          </button>
        ) : (
          <button
            className="btn btn-primary table-action"
            type="button"
            disabled={otherBusy || rowBusy}
            onClick={() => openDesk(row)}
          >
            {rowBusy ? "Opening…" : "Use company"}
          </button>
        )}
        <button
          className="btn btn-ghost table-action table-action-danger"
          type="button"
          disabled={otherBusy || rowBusy}
          onClick={() => askDeactivate(row)}
        >
          {rowBusy ? "Deactivating…" : "Deactivate"}
        </button>
      </RowActions>
    );
  };

  return (
    <>
      <PageHeader
        title="Companies"
        subtitle="Super Admin creates company + Company Admin. Activate/deactivate tenants here. Only active companies can be used as session context."
      >
        <button className="btn btn-primary" type="button" onClick={() => setModal(true)}>
          New company
        </button>
      </PageHeader>

      {error || actionError ? <Banner>{error || actionError}</Banner> : null}

      <section className="panel">
        <div className="panel-head">
          <h2>All companies</h2>
          <SearchField value={query} onChange={setQuery} placeholder="Search companies" />
        </div>

        {loading ? (
          <p className="muted pad">Loading companies...</p>
        ) : (
          <DataTable
            rows={pager.rows}
            empty={query ? "No companies match this search." : "No companies yet."}
            emptyAction={query ? null : { label: "New company", onClick: () => setModal(true) }}
            columns={[
              { key: "id", label: "ID", render: (row) => row.id },
              { key: "name", label: "Name", render: (row) => <strong>{row.name}</strong> },
              {
                key: "status",
                label: "Status",
                render: (row) => <StatusPill value={row.status} active />,
              },
              {
                key: "actions",
                label: "Actions",
                render: (row) => renderActions(row),
              },
            ]}
          />
        )}
        <Pager {...pager} />
      </section>

      {modal ? (
        <Modal title="New company" onClose={() => setModal(false)}>
          <CompanyForm
            onClose={() => setModal(false)}
            onCreated={() => {
              setModal(false);
              toast("Company created");
              reload();
            }}
          />
        </Modal>
      ) : null}

      {detail ? (
        <Modal title={detail.name} onClose={() => setDetail(null)}>
          <DetailList
            rows={[
              ["ID", detail.id],
              ["Status", Number(detail.status) === 1 ? "Active" : "Inactive"],
              ["Created", detail.created_at || "—"],
            ]}
          />
          <div className="form-actions">
            {Number(detail.status) === 1 ? (
              <>
                {selectedId === String(detail.id) ? (
                  <button className="btn btn-ghost" type="button" disabled>Selected</button>
                ) : (
                  <button
                    className="btn btn-primary"
                    type="button"
                    disabled={busyId != null}
                    onClick={() => openDesk(detail)}
                  >
                    Use company
                  </button>
                )}
                <button
                  className="btn btn-ghost table-action-danger"
                  type="button"
                  disabled={busyId != null}
                  onClick={() => askDeactivate(detail)}
                >
                  Deactivate
                </button>
              </>
            ) : (
              <button
                className="btn btn-primary"
                type="button"
                disabled={busyId != null}
                onClick={() => askActivate(detail)}
              >
                {String(busyId) === String(detail.id) ? "Activating…" : "Activate"}
              </button>
            )}
          </div>
        </Modal>
      ) : null}

      {confirm ? (
        <Modal
          title={confirm.kind === "activate" ? "Activate company" : "Deactivate company"}
          onClose={() => (busyId ? null : setConfirm(null))}
        >
          <div className="stack">
            {confirm.kind === "activate" ? (
              <p>
                Reactivate <strong>{confirm.row.name || `Company #${confirm.row.id}`}</strong>?
                It will be available for Use company again.
              </p>
            ) : (
              <p>
                Deactivate company <strong>#{confirm.row.id}</strong>
                {confirm.row.name ? ` (${confirm.row.name})` : ""}?
                Users cannot select it until reactivated.
              </p>
            )}
            <div className="form-actions">
              <button
                className="btn btn-ghost"
                type="button"
                disabled={busyId != null}
                onClick={() => setConfirm(null)}
              >
                Cancel
              </button>
              {confirm.kind === "activate" ? (
                <button
                  className="btn btn-primary"
                  type="button"
                  disabled={busyId != null}
                  onClick={() => runActivate(confirm.row)}
                >
                  {busyId != null ? "Activating…" : "Activate"}
                </button>
              ) : (
                <button
                  className="btn btn-ghost table-action-danger"
                  type="button"
                  disabled={busyId != null}
                  onClick={() => runDeactivate(confirm.row)}
                >
                  {busyId != null ? "Deactivating…" : "Deactivate"}
                </button>
              )}
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
