import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { fetchAll } from "../api";
import { endpoints } from "../api/endpoints";
import { useAuth } from "../auth";
import { Banner, DataTable, PageHeader, Pager, SearchField } from "../components/ui";
import { formatDate, includesQuery, isAdminRole, isSuperAdminRole, usePaged, useResource } from "../lib";

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return `${formatDate(value)} ${date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`;
}

function userLabel(row) {
  if (row.user_name) return row.user_name;
  if (row.user_email) return row.user_email;
  if (row.user_id) return `#${row.user_id}`;
  return "—";
}

export default function Audit() {
  const { user, company } = useAuth();
  const [query, setQuery] = useState("");
  const isAdmin = isAdminRole(user?.user_type);
  const superAdmin = isSuperAdminRole(user?.user_type);
  const activeCompanyId = company?.id || (!superAdmin ? user?.company_id : null) || null;
  const activeCompanyName = company?.name || user?.company_name || "";
  const needsCompany = superAdmin && !activeCompanyId;

  const { data, loading, error } = useResource(async () => {
    if (!isAdmin || needsCompany || !activeCompanyId) return { rows: [], total: 0 };
    const logs = await fetchAll(endpoints.auditLogs, "logs");
    const rows = (logs.rows || []).filter(
      (row) => String(row.company_id) === String(activeCompanyId)
    );
    return { rows, total: rows.length };
  }, [isAdmin, needsCompany, activeCompanyId]);

  const filtered = useMemo(
    () => (data?.rows || []).filter((row) => includesQuery(row, query, [
      "action",
      "entity_type",
      "entity_id",
      "description",
      "user_id",
      "user_name",
      "user_email",
    ])),
    [data, query]
  );
  const pager = usePaged(filtered, 15);

  if (!isAdmin) {
    return (
      <section>
        <PageHeader title="Audit trails" subtitle="History for the active company only." />
        <Banner>Admin access is required.</Banner>
      </section>
    );
  }

  return (
    <section>
      <PageHeader
        title="Audit trails"
        subtitle="History for the active company only."
      />

      {activeCompanyId ? (
        <div className="tenant-banner">
          <span className="pill mute">{activeCompanyName || `Company #${activeCompanyId}`}</span>
          {superAdmin ? (
            <p className="muted">
              Switch company from <Link to="/companies">Companies</Link> if you need another tenant.
            </p>
          ) : null}
        </div>
      ) : null}

      {needsCompany ? (
        <Banner>
          Select a company first (Companies → Use company).
        </Banner>
      ) : (
        <Banner>{error}</Banner>
      )}

      <article className="card table-card">
        <div className="card-head">
          <h2>
            Audit trails
            {activeCompanyId ? (
              <span className="count">{activeCompanyName || `#${activeCompanyId}`}</span>
            ) : null}
            {!needsCompany && data ? <span className="count">{filtered.length}</span> : null}
          </h2>
          {needsCompany ? null : (
            <SearchField value={query} onChange={(value) => { setQuery(value); pager.setPage(1); }} />
          )}
        </div>
        {needsCompany ? (
          <p className="muted pad">Select a company to view its audit history.</p>
        ) : loading ? (
          <p className="muted pad">Loading audit logs...</p>
        ) : (
          <DataTable
            rows={pager.rows}
            empty={query ? "No audit entries match this search." : "No audit entries for this company yet."}
            columns={[
              { key: "time", label: "Time", render: (row) => formatDateTime(row.created_at) },
              { key: "user", label: "User", render: (row) => userLabel(row) },
              { key: "action", label: "Action", render: (row) => String(row.action || "—").replaceAll("_", " ") },
              {
                key: "entity",
                label: "Entity",
                render: (row) => (row.entity_type ? `${row.entity_type}${row.entity_id ? ` #${row.entity_id}` : ""}` : "—"),
              },
              { key: "description", label: "Description", render: (row) => row.description || "—" },
            ]}
          />
        )}
        {needsCompany ? null : (
          <Pager page={pager.page} totalPages={pager.totalPages} rangeLabel={pager.rangeLabel} onPage={pager.setPage} />
        )}
      </article>
    </section>
  );
}