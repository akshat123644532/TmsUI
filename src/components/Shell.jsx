import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { api, DEMO_TOKEN, fetchAll, getToken, mobileExpiringDocuments, pingApi, pickList } from "../api";
import { useAuth } from "../auth";
import {
  expiryBadgeClass,
  expiryBadgeInfo,
  expiryUrgency,
  formatDate,
  formatExpiryLabel,
  initials,
  isAdminRole,
  isMobileCrewRole,
  isSuperAdminRole,
  roleLabel,
} from "../lib";
import { useTheme } from "../theme";
import { Icon } from "./Icons";
import { Modal } from "./ui";

const NAV_GROUPS = [
  {
    label: "Overview",
    items: [
      { to: "/", label: "Dashboard", icon: "grid" },
      { to: "/companies", label: "Companies", icon: "crm", superAdmin: true },
      { to: "/users", label: "Users", icon: "gear", admin: true },
      { to: "/access", label: "Module Access", icon: "gear", admin: true },
      { to: "/audit", label: "Audit trails", icon: "file", admin: true },
    ],
  },
  {
    label: "Fleet",
    items: [
      { to: "/fleet", label: "Vehicles", icon: "truck" },
      { to: "/staff", label: "Drivers & Helpers", icon: "users" },
      { to: "/documents", label: "Documents", icon: "file" },
    ],
  },
  {
    label: "Operations",
    items: [
      { to: "/loads", label: "Bilty", icon: "box" },
      { to: "/routes", label: "Trips", icon: "pin" },
      { to: "/expenses", label: "Trip Expenses", icon: "rupee" },
      { to: "/settlements", label: "Trip Settlement", icon: "check" },
      { to: "/reports", label: "Reports", icon: "download" },
    ],
  },
  {
    label: "Billing",
    items: [
      { to: "/clients", label: "Clients", icon: "crm" },
      { to: "/invoices", label: "Invoices", icon: "invoice" },
      { to: "/payments", label: "Payments", icon: "radio" },
    ],
  },
];

/** BRD §17 — Driver/Helper: assigned trips, vehicle, profile only (same Desk chrome). */
const CREW_NAV_GROUPS = [
  {
    label: "Field",
    items: [
      { to: "/routes", label: "My Trips", icon: "pin" },
      { to: "/fleet", label: "My Vehicle", icon: "truck" },
      { to: "/profile", label: "Profile", icon: "users" },
    ],
  },
];

export default function Shell() {
  const { user, logout, refreshUser, company, selectCompany, loadCompanies } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [online, setOnline] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState([]);
  const [searching, setSearching] = useState(false);
  const [panel, setPanel] = useState("");
  const [alerts, setAlerts] = useState([]);
  const [alertNote, setAlertNote] = useState("");
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [help, setHelp] = useState("");
  const [companyName, setCompanyName] = useState(() => company?.name || user?.company_name || "Your company");
  const demo = getToken() === DEMO_TOKEN;
  const superAdmin = isSuperAdminRole(user?.user_type);
  const crew = isMobileCrewRole(user?.user_type);
  const navGroups = crew ? CREW_NAV_GROUPS : NAV_GROUPS;
  const alertTone = useMemo(() => {
    if (!alerts.length) return "";
    const urgencies = alerts.map((doc) => String(doc.urgency || expiryUrgency(doc) || "").toLowerCase());
    if (urgencies.some((value) => value === "expired" || value === "critical")) return "danger";
    if (urgencies.some((value) => value === "warning" || value === "warn")) return "warn";
    return "";
  }, [alerts]);

  useEffect(() => {
    refreshUser().catch(() => {});
  }, []);

  useEffect(() => {
    setCompanyName(company?.name || user?.company_name || "Your company");
    let live = true;
    const activeId = company?.id || user?.company_id;
    // Driver/Helper must not hit desk company/list APIs.
    if (!activeId || demo || crew) return undefined;

    loadCompanies()
      .then((rows) => {
        const match = rows.find((row) => String(row.id) === String(activeId));
        if (!live || !match?.name) return;
        setCompanyName(match.name);
        if (String(company?.id) === String(match.id) && company?.name !== match.name) {
          selectCompany({ id: match.id, name: match.name }, { syncSession: false });
        } else if (!company?.name && match.name) {
          selectCompany({ id: match.id, name: match.name }, { syncSession: false });
        }
      })
      .catch(() => {});

    return () => {
      live = false;
    };
  }, [user?.company_id, user?.company_name, company?.id, company?.name, demo, crew, loadCompanies, selectCompany]);

  useEffect(() => {
    let live = true;

    const check = () => {
      pingApi()
        .then(() => live && setOnline(true))
        .catch(() => live && setOnline(false));
    };

    check();
    const timer = setInterval(check, 20000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const needle = query.trim();

    if (crew || needle.length < 2) {
      setHits([]);
      return undefined;
    }

    const timer = setTimeout(async () => {
      setSearching(true);

      try {
        const [bilties, trips, clients, vehicles, drivers] = await Promise.all([
          fetchAll("/api/bilties", "bilties"),
          fetchAll("/api/trips", "trips"),
          fetchAll("/api/clients", "clients"),
          fetchAll("/api/vehicles", "vehicles"),
          fetchAll("/api/drivers", "drivers"),
        ]);
        const q = needle.toLowerCase();
        const next = [];

        for (const row of bilties.rows || []) {
          if (String(row.bilty_number || "").toLowerCase().includes(q)) {
            next.push({
              id: `b-${row.id}`,
              recordId: row.id,
              type: "Bilty",
              label: row.bilty_number,
              query: row.bilty_number,
              to: "/loads",
            });
          }
        }

        for (const row of trips.rows || []) {
          const queryText = `${row.source || ""} ${row.destination || ""}`.trim();
          const label = `${row.source || ""} → ${row.destination || ""}`;
          if (label.toLowerCase().includes(q) || queryText.toLowerCase().includes(q) || String(row.status || "").toLowerCase().includes(q)) {
            next.push({
              id: `t-${row.id}`,
              recordId: row.id,
              type: "Trip",
              label,
              query: queryText,
              to: "/routes",
            });
          }
        }

        for (const row of clients.rows || []) {
          if (String(row.name || "").toLowerCase().includes(q)) {
            next.push({
              id: `c-${row.id}`,
              recordId: row.id,
              type: "Client",
              label: row.name,
              query: row.name,
              to: "/clients",
            });
          }
        }

        for (const row of vehicles.rows || []) {
          if (String(row.registration_no || "").toLowerCase().includes(q)) {
            next.push({
              id: `v-${row.id}`,
              recordId: row.id,
              type: "Vehicle",
              label: row.registration_no,
              query: row.registration_no,
              to: "/fleet",
            });
          }
        }

        for (const row of drivers.rows || []) {
          if (String(row.name || "").toLowerCase().includes(q)) {
            next.push({
              id: `d-${row.id}`,
              recordId: row.id,
              type: "Driver",
              label: row.name,
              query: row.name,
              to: "/staff",
            });
          }
        }

        setHits(next.slice(0, 8));
      } catch {
        setHits([]);
      } finally {
        setSearching(false);
      }
    }, 280);

    return () => clearTimeout(timer);
  }, [query, crew]);

  const loadAlerts = async () => {
    setAlertsLoading(true);
    try {
      if (crew) {
        const data = await mobileExpiringDocuments(30);
        const docs = pickList(data, "documents", "rows");
        setAlerts(docs);
        setAlertNote(docs.length ? "" : "No documents expiring in the next 30 days.");
        return;
      }
      const packs = await Promise.all([
        api("/api/vehicle-documents?limit=100").catch(() => ({ documents: [] })),
        api("/api/driver-documents?limit=100").catch(() => ({ documents: [] })),
        api("/api/helper-documents?limit=100").catch(() => ({ documents: [] })),
      ]);
      const soon = packs.flatMap((pack) => pack.documents || []).filter((doc) => {
        if (!doc.expiry_date) return false;
        const badge = expiryBadgeInfo(doc.expiry_date);
        return Boolean(badge.label) && (badge.tone === "bad" || badge.tone === "warn");
      });
      setAlerts(soon);
      setAlertNote(soon.length ? "" : "No documents expire in the next 30 days.");
    } catch (error) {
      setAlerts([]);
      setAlertNote(error.message || "Could not load document alerts");
    } finally {
      setAlertsLoading(false);
    }
  };

  useEffect(() => {
    loadAlerts();
  }, [crew]);

  const openAlerts = async () => {
    const next = panel === "alerts" ? "" : "alerts";
    setPanel(next);
    if (next !== "alerts") return;
    await loadAlerts();
  };

  const outletContext = {
    crew,
    expiryAlerts: alerts,
    expiryAlertsLoading: alertsLoading,
    expiryAlertNote: alertNote,
    openExpiryAlerts: openAlerts,
    reloadExpiryAlerts: loadAlerts,
  };

  useEffect(() => {
    if (!panel) return undefined;

    const close = (event) => {
      if (!(event.target instanceof Element) || !event.target.closest(".pop-anchor")) {
        setPanel("");
      }
    };

    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [panel]);

  const signOut = async () => {
    await logout();
    navigate(crew ? "/field" : "/login");
  };

  return (
    <div className={`app-shell${collapsed ? " collapsed" : ""}${mobileOpen ? " nav-open" : ""}`}>
      {mobileOpen ? <button className="scrim" aria-label="Close menu" onClick={() => setMobileOpen(false)} /> : null}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-lockup">
            <span className="brand-mark">
              <Icon name="truck" size={18} />
            </span>
            <strong className="brand-name">
              TMS <span>{crew ? "Field" : "Desk"}</span>
            </strong>
          </div>
          <button
            className="icon-btn brand-close"
            type="button"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => {
              setCollapsed((value) => !value);
              setMobileOpen(false);
            }}
          >
            <Icon name={collapsed ? "menu" : "close"} size={16} />
          </button>
        </div>

        <nav className="nav">
          {navGroups.map((group) => {
            const items = group.items.filter((item) => {
              if (item.superAdmin) return isSuperAdminRole(user?.user_type);
              if (item.admin) return isAdminRole(user?.user_type);
              return true;
            });
            if (!items.length) return null;
            return (
              <div className="nav-group" key={group.label}>
                <p className="nav-group-label">{group.label}</p>
                {items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === "/" || item.to === "/routes"}
                    title={item.label}
                    className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}
                    onClick={() => setMobileOpen(false)}
                  >
                    <Icon name={item.icon} />
                    <span className="nav-label">{item.label}</span>
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-foot">
          <button className="nav-link" type="button" onClick={signOut}>
            <Icon name="logout" />
            <span className="nav-label">Logout</span>
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" type="button" aria-label="Open menu" onClick={() => setMobileOpen(true)}>
            <Icon name="menu" />
          </button>
          {crew ? (
            <div className="crew-top-note">
              <strong>Assigned work only</strong>
              <span className="muted">Admin modules are hidden for Driver / Helper</span>
            </div>
          ) : (
            <label className="search-wrap">
              <span className="search-icon">
                <Icon name="search" size={16} />
              </span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Global search..."
                aria-label="Global search"
              />
              {query.trim().length >= 2 ? (
                <div className="search-results">
                  {searching ? <p className="muted pad">Searching...</p> : null}
                  {!searching && hits.length === 0 ? <p className="muted pad">No matches</p> : null}
                  {hits.map((hit) => (
                    <button
                      key={hit.id}
                      type="button"
                      className="search-hit"
                      onClick={() => {
                        setQuery("");
                        setHits([]);
                        navigate(`${hit.to}?q=${encodeURIComponent(hit.query || hit.label)}&focus=${hit.recordId}`);
                      }}
                    >
                      <strong>{hit.label}</strong>
                      <span>{hit.type}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </label>
          )}

          <div className="top-spacer" />

          <div className="company-chip">
            <small>Company</small>
            <strong>{companyName}</strong>
            {superAdmin ? (
              <button
                className="company-switch"
                type="button"
                onClick={() => {
                  selectCompany(null);
                  navigate("/select-company");
                }}
              >
                Switch
              </button>
            ) : null}
          </div>

          <div className={`online-pill${online ? "" : " off"}`}>
            <i className="dot" />
            {online ? "SYSTEM ONLINE" : "API OFFLINE"}
          </div>

          <div className="pop-anchor">
            <button
              className={`icon-btn${alertTone ? ` alert-bell-${alertTone}` : ""}`}
              type="button"
              aria-label="Alerts"
              onClick={openAlerts}
            >
              <Icon name="bell" />
              {alerts.length ? <span className={`badge${alertTone ? ` ${alertTone}` : ""}`}>{alerts.length}</span> : null}
            </button>
            {panel === "alerts" ? (
              <div className="popover alerts-popover">
                <h4>{crew ? "Expiry alerts" : "Documents"}</h4>
                {alertsLoading ? <p className="muted">Loading alerts…</p> : null}
                {!alertsLoading && alertNote ? <p className="muted">{alertNote}</p> : null}
                {!alertsLoading
                  ? alerts.map((doc) => {
                      const daysLeft = typeof doc.days_left === "number" ? doc.days_left : null;
                      const label = formatExpiryLabel(doc) || expiryBadgeInfo(doc.expiry_date).label;
                      const source = String(doc.source || doc.ownerKind || "").toLowerCase();
                      const urgency = String(doc.urgency || expiryUrgency(doc) || "").toLowerCase();
                      const toneClass = expiryBadgeClass(daysLeft ?? doc);
                      return (
                        <div
                          key={`${source || "doc"}-${doc.id || doc.document_number || doc.expiry_date}`}
                          className="alert-doc-row"
                        >
                          <div className="alert-doc-main">
                            <strong>{doc.document_type || "Document"}</strong>
                            <small>
                              {doc.document_number ? `${doc.document_number} · ` : ""}
                              {formatDate(doc.expiry_date)}
                            </small>
                            {label ? <span className={`pill ${toneClass === "danger" ? "bad" : toneClass === "warn" ? "warn" : "mute"}`}>{label}</span> : null}
                          </div>
                          <div className="alert-doc-meta">
                            {source ? <span className="source-badge">{source}</span> : null}
                            {urgency ? <span className={`urgency-badge ${urgency}`}>{urgency}</span> : null}
                          </div>
                        </div>
                      );
                    })
                  : null}
              </div>
            ) : null}
          </div>

          <button
            className="icon-btn"
            type="button"
            aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}
          >
            <Icon name={theme === "light" ? "moon" : "sun"} />
          </button>

          <div className="pop-anchor">
            <button
              className="user-chip user-chip-btn"
              type="button"
              aria-label="Open profile"
              onClick={() => setPanel(panel === "account" ? "" : "account")}
            >
              <div>
                <strong>{user?.name || "User"}</strong>
                <small>{roleLabel(user?.user_type)}</small>
              </div>
              <span className="avatar">{initials(user?.name)}</span>
            </button>
            {panel === "account" ? (
              <div className="popover profile-menu">
                <h4>Profile</h4>
                <p>{user?.name || "Signed in"}</p>
                <p className="muted">{user?.email}</p>
                <p className="muted">{user?.mobile || "No mobile"}</p>
                <p className="muted">{companyName}</p>
                <div className="theme-row">
                  <span>Theme</span>
                  <div className="theme-toggle">
                    <button
                      type="button"
                      className={theme === "dark" ? "active" : ""}
                      onClick={() => setTheme("dark")}
                    >
                      Dark
                    </button>
                    <button
                      type="button"
                      className={theme === "light" ? "active" : ""}
                      onClick={() => setTheme("light")}
                    >
                      Light
                    </button>
                  </div>
                </div>
                <button className="menu-action" type="button" onClick={signOut}>
                  <Icon name="logout" size={16} />
                  Logout
                </button>
              </div>
            ) : null}
          </div>
        </header>

        <main className="content">
          <Outlet context={outletContext} />
        </main>

        <footer className="footer">
          <div className="server-line">
            <i className={`dot${demo ? " demo" : online ? "" : " off"}`} />
            <span>{demo ? "Demo mode" : online ? "API online" : "API offline"}</span>
            <span className="muted">API v1.0.0</span>
          </div>
          <div className="footer-links">
            <button type="button" onClick={() => setHelp("support")}>
              Support
            </button>
            <button type="button" onClick={() => setHelp("docs")}>
              Documentation
            </button>
            <span>© 2026 TMS</span>
          </div>
        </footer>
      </div>

      {help ? (
        <Modal title={help === "docs" ? "Documentation" : "Support"} onClose={() => setHelp("")}>
          {help === "docs" ? (
            <div className="help-copy">
              <p>This desk follows the TMS tables: vehicles, drivers, helpers, bilties, trips, expenses, settlements, clients, invoices, and payments.</p>
              <p>Trip expenses and advances sit on a trip. Settlements compare approved advances against expenses.</p>
              <p>Invoices start as drafts. Send one, record a payment, then confirm it so the balance updates.</p>
            </div>
          ) : (
            <div className="help-copy">
              <p>If the header says API offline, start the backend with <code>node server.js</code> inside the TMS backend folder.</p>
              <p>Sign in with a company user. Records are scoped to that company.</p>
            </div>
          )}
        </Modal>
      ) : null}
    </div>
  );
}
