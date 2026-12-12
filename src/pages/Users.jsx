import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, DEMO_TOKEN, fetchAll, getToken } from "../api";
import { useAuth } from "../auth";
import {
  Banner,
  DataTable,
  DeleteButton,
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
} from "../components/ui";
import { ModuleAccessEditor } from "../components/ModuleAccess";
import { endpoints } from "../api/endpoints";
import {
  blankIssues,
  hasIssues,
  includesQuery,
  isAdminRole,
  isSuperAdminRole,
  roleLabel,
  usePaged,
  useResource,
} from "../lib";
import { useToast } from "../toast";

const LOCAL_KEY = "tms_local_users";

function readLocalRows() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]");
  } catch {
    return [];
  }
}

function readLocalUsers(current, companyId) {
  const rows = readLocalRows();
  const overlay = rows.find((row) => row.email === current.email);
  const head = overlay ? { ...current, ...overlay, id: current.id } : current;
  const merged = [head, ...rows.filter((row) => row.email !== current.email && String(row.id) !== String(current.id))];
  if (!companyId) return [];
  return merged.filter((row) => String(row.company_id) === String(companyId));
}

function writeLocalUser(user) {
  const rows = readLocalRows().filter((row) => String(row.id) !== String(user.id) && row.email !== user.email);
  localStorage.setItem(LOCAL_KEY, JSON.stringify([user, ...rows]));
}

function UserForm({ actor, activeCompanyId, activeCompanyName, initial, onClose, onSaved }) {
  const editing = Boolean(initial);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState({});
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: initial?.name || "",
    mobile: initial?.mobile || "",
    email: initial?.email || "",
    password: "",
    status: initial?.status === 0 || initial?.status === "0" ? "0" : "1",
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
      ["email", form.email, "Enter an email"],
    ]);
    if (!editing && !form.password) nextIssues.password = "Enter a password";
    if (!nextIssues.mobile && form.mobile.replace(/\D/g, "").length < 10) {
      nextIssues.mobile = "Enter at least 10 digits";
    }
    if (form.password && (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password))) {
      nextIssues.password = "Use 8+ characters with a letter and a number";
    }
    if (!editing && !activeCompanyId) {
      setError("Select a company first before creating users.");
      return;
    }
    setIssues(nextIssues);
    if (hasIssues(nextIssues)) return;

    setBusy(true);
    setError("");

    // Backend creates COMPANY_USER only, in the active session company.
    const payload = {
      name: form.name.trim(),
      mobile: form.mobile.trim(),
      email: form.email.trim().toLowerCase(),
    };
    if (form.password) payload.password = form.password;

    try {
      if (getToken() === DEMO_TOKEN) {
        const saved = {
          id: initial?.id || Date.now(),
          company_id: initial?.company_id || activeCompanyId || actor?.company_id,
          company_name: initial?.company_name || activeCompanyName || actor?.company_name || "",
          user_type: "COMPANY_USER",
          name: payload.name,
          mobile: payload.mobile,
          email: payload.email,
          status: Number(form.status),
          last_login_at: initial?.last_login_at || null,
          created_at: initial?.created_at || new Date().toISOString(),
        };
        writeLocalUser(saved);
        onSaved(saved, editing);
        return;
      }

      if (editing) {
        const data = await api(endpoints.user(initial.id), { method: "PATCH", body: payload });
        let status = initial.status;
        if (Number(form.status) !== Number(initial.status ?? 1)) {
          await api(`${endpoints.user(initial.id)}/status`, {
            method: "PATCH",
            body: { status: Number(form.status) },
          });
          status = Number(form.status);
        }
        onSaved({ ...initial, ...payload, ...(data.user || {}), status }, true);
        return;
      }

      const data = await api(endpoints.users, {
        method: "POST",
        body: { ...payload, user_type: "COMPANY_USER" },
      });
      onSaved(
        data.user || {
          id: data.id,
          ...payload,
          user_type: "COMPANY_USER",
          company_id: activeCompanyId,
          company_name: activeCompanyName || "",
        },
        false
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form-grid" noValidate>
      <FormLegend />
      <p className="form-hint span-2">
        Creates a Company User in {activeCompanyName ? activeCompanyName : activeCompanyId ? `#${activeCompanyId}` : "the active company"}. Module access is assigned after save.
      </p>
      <Field label="Name" required error={issues.name}>
        <input value={form.name} onChange={set("name")} />
      </Field>
      <Field label="Mobile" required error={issues.mobile}>
        <input value={form.mobile} onChange={set("mobile")} />
      </Field>
      <Field label="Email" required error={issues.email} hint="Needed for desk login">
        <input type="email" value={form.email} onChange={set("email")} autoComplete="off" />
      </Field>
      <Field
        label="Password"
        required={!editing}
        error={issues.password}
        hint={editing ? "Leave blank to keep current" : "Min 8 characters, letter + number"}
      >
        <input type="password" value={form.password} onChange={set("password")} autoComplete="new-password" />
      </Field>
      <Field label="User type" hint="Desk users are always created as Company User">
        <input value="Company User" disabled readOnly />
      </Field>
      {editing ? (
        <Field label="Status">
          <Select value={form.status} onChange={set("status")}>
            <option value="1">Active</option>
            <option value="0">Inactive</option>
          </Select>
        </Field>
      ) : null}
      {error ? <p className="form-error span-2">{error}</p> : null}
      <FormActions onCancel={onClose} busy={busy} submitLabel={editing ? "Save changes" : "Add user"} />
    </form>
  );
}

export default function Users() {
  const { user, applyUser, company } = useAuth();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(undefined);
  const [accessUser, setAccessUser] = useState(null);
  const isAdmin = isAdminRole(user?.user_type);
  const superAdmin = isSuperAdminRole(user?.user_type);
  const demo = getToken() === DEMO_TOKEN;
  const activeCompanyId = company?.id || (!superAdmin ? user?.company_id : null) || null;
  const activeCompanyName = company?.name || user?.company_name || "";
  const needsCompany = superAdmin && !activeCompanyId;

  const { data, loading, error, reload } = useResource(async () => {
    if (needsCompany) {
      return { rows: [], total: 0 };
    }

    if (demo) {
      const rows = readLocalUsers(user, activeCompanyId);
      return { rows, total: rows.length };
    }

    let users = { rows: [], total: 0 };
    let loadError = "";

    try {
      users = await fetchAll(endpoints.users, "users");
    } catch (err) {
      loadError = err.message || "Could not load users";
    }

    // Tenant scope only — never mix other companies on this screen.
    let rows = (users.rows || []).filter((row) => {
      if (!activeCompanyId) return false;
      return String(row.company_id) === String(activeCompanyId);
    });

    // Include signed-in company admin in their own tenant list when missing from API page.
    if (
      activeCompanyId &&
      user?.id != null &&
      String(user.company_id) === String(activeCompanyId) &&
      !rows.some((row) => String(row.id) === String(user.id) || row.email === user.email)
    ) {
      rows = [
        {
          id: user.id,
          company_id: user.company_id,
          user_type: user.user_type || "COMPANY_ADMIN",
          name: user.name,
          mobile: user.mobile,
          email: user.email,
          status: user.status ?? 1,
          last_login_at: user.last_login_at || null,
        },
        ...rows,
      ];
    }

    if (!rows.length && loadError) {
      throw new Error(loadError);
    }

    return {
      rows,
      total: rows.length,
      warning: loadError,
    };
  }, [
    demo,
    needsCompany,
    activeCompanyId,
    user?.id,
    user?.email,
    user?.name,
    user?.mobile,
    user?.user_type,
    user?.company_id,
  ]);

  const filtered = useMemo(
    () => (data?.rows || []).filter((row) => includesQuery(row, query, ["name", "email", "mobile", "user_type"])),
    [data, query]
  );
  const pager = usePaged(filtered);

  const closeForm = () => setEditing(undefined);

  const saved = (row, wasEdit) => {
    if (row && (String(row.id) === String(user?.id) || row.email === user?.email)) {
      applyUser({
        ...user,
        name: row.name,
        mobile: row.mobile,
        email: row.email,
        user_type: row.user_type || user.user_type,
        company_id: row.company_id ?? user.company_id,
        status: row.status ?? user.status,
      });
    }
    setEditing(undefined);
    toast(wasEdit ? "User updated" : "User added");
    reload();

    if (!demo && row?.id && String(row.user_type || "COMPANY_USER") === "COMPANY_USER") {
      setAccessUser(row);
    }
  };

  const removeUser = async (row) => {
    if (String(row.id) === String(user?.id) || row.email === user?.email) {
      toast("You cannot delete your own account");
      return;
    }

    try {
      if (demo) {
        const rows = readLocalRows().filter((item) => String(item.id) !== String(row.id) && item.email !== row.email);
        localStorage.setItem(LOCAL_KEY, JSON.stringify(rows));
      } else {
        await api(endpoints.user(row.id), { method: "DELETE" });
      }
      toast("User deactivated");
      reload();
    } catch (err) {
      toast(err.message || "Could not delete user");
    }
  };

  if (!isAdmin) {
    return (
      <section>
        <PageHeader title="Users" subtitle="Only a company admin can add users." />
        <Banner>Admin access is required.</Banner>
      </section>
    );
  }

  return (
    <section>
      <PageHeader
        title="Users"
        subtitle="Only users of the active company. Create a Company User and assign module access here (no Roles UI)."
      >
        {needsCompany ? null : (
          <button className="btn btn-primary" type="button" onClick={() => setEditing(null)}>
            Add User
          </button>
        )}
      </PageHeader>

      {superAdmin && activeCompanyId ? (
        <div className="tenant-banner">
          <span className="pill mute">{activeCompanyName || `Company #${activeCompanyId}`}</span>
          <p className="muted">
            Switch company from <Link to="/companies">Companies</Link> if you need another tenant.
          </p>
        </div>
      ) : null}

      {needsCompany ? (
        <Banner>
          Select a company first (Companies → Use company). Users / tenant screens pe jaane se pehle Companies se Use company.
        </Banner>
      ) : (
        <Banner>{error || data?.warning}</Banner>
      )}

      <article className="card table-card">
        <div className="card-head">
          <h2>
            Company users
            {activeCompanyId ? (
              <span className="count">{activeCompanyName || `#${activeCompanyId}`}</span>
            ) : null}
            {!needsCompany && data ? <span className="count">{data.total}</span> : null}
          </h2>
          {needsCompany ? null : (
            <SearchField value={query} onChange={(value) => { setQuery(value); pager.setPage(1); }} />
          )}
        </div>

        {needsCompany ? (
          <p className="muted pad">No users in this company yet.</p>
        ) : loading ? (
          <p className="muted pad">Loading users...</p>
        ) : (
          <DataTable
            rows={pager.rows}
            empty={query ? "No users match this search." : "No users in this company yet."}
            emptyAction={query || needsCompany ? null : { label: "Add User", onClick: () => setEditing(null) }}
            columns={[
              { key: "name", label: "Name", render: (row) => row.name },
              { key: "mobile", label: "Mobile", render: (row) => row.mobile || "—" },
              { key: "email", label: "Email", render: (row) => row.email || "—" },
              { key: "type", label: "Type", render: (row) => roleLabel(row.user_type) },
              {
                key: "access",
                label: "Assign access",
                render: (row) => {
                  const self = String(row.id) === String(user?.id) || row.email === user?.email;
                  if (demo || self || String(row.user_type) !== "COMPANY_USER") {
                    return <span className="muted">—</span>;
                  }
                  return (
                    <button className="btn btn-ghost table-action" type="button" onClick={() => setAccessUser(row)}>
                      Assign access
                    </button>
                  );
                },
              },
              { key: "status", label: "Status", render: (row) => <StatusPill value={row.status} active /> },
              {
                key: "actions",
                label: "Actions",
                render: (row) => {
                  const self = String(row.id) === String(user?.id) || row.email === user?.email;
                  return (
                    <RowActions>
                      <button className="btn btn-ghost table-action" type="button" onClick={() => setEditing(row)}>
                        Edit
                      </button>
                      <DeleteButton
                        disabled={self || Number(row.status) === 0}
                        confirmMessage={`Deactivate ${row.name || "this user"}? They will no longer be able to sign in.`}
                        onClick={() => removeUser(row)}
                      />
                    </RowActions>
                  );
                },
              },
            ]}
          />
        )}
        {needsCompany ? null : (
          <Pager page={pager.page} totalPages={pager.totalPages} rangeLabel={pager.rangeLabel} onPage={pager.setPage} />
        )}
      </article>

      {editing !== undefined && !needsCompany ? (
        <Modal title={editing ? "Edit user" : "Add User"} onClose={closeForm}>
          <UserForm
            actor={user}
            activeCompanyId={activeCompanyId}
            activeCompanyName={activeCompanyName}
            initial={editing}
            onClose={closeForm}
            onSaved={saved}
          />
        </Modal>
      ) : null}

      {accessUser ? (
        <Modal title={`Module access — ${accessUser.name || "User"}`} onClose={() => setAccessUser(null)} wide>
          <ModuleAccessEditor
            userId={accessUser.id}
            toast={toast}
            submitLabel="Save access"
            onCancel={() => setAccessUser(null)}
            onSaved={() => setAccessUser(null)}
          />
        </Modal>
      ) : null}
    </section>
  );
}