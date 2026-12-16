import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { mobileExpiringDocuments, pickList } from "../api";
import { useAuth } from "../auth";
import {
  expiryBadgeClass,
  expiryUrgency,
  formatDate,
  formatExpiryLabel,
  roleLabel,
} from "../lib";
import { Icon } from "./Icons";

const TABS = [
  { to: "/mobile/trips", label: "Trips", icon: "pin", end: false },
  { to: "/mobile/vehicle", label: "Vehicle", icon: "truck", end: true },
  { to: "/mobile/profile", label: "Profile", icon: "users", end: true },
];

export default function MobileShell() {
  const { user, logout, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [panel, setPanel] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const [alertNote, setAlertNote] = useState("");
  const [alertsLoading, setAlertsLoading] = useState(false);

  const alertTone = useMemo(() => {
    if (!alerts.length) return "";
    const urgencies = alerts.map((doc) => String(doc.urgency || expiryUrgency(doc) || "").toLowerCase());
    if (urgencies.some((value) => value === "expired" || value === "critical")) return "danger";
    if (urgencies.some((value) => value === "warning" || value === "warn")) return "warn";
    return "";
  }, [alerts]);

  const loadAlerts = async () => {
    setAlertsLoading(true);
    try {
      const data = await mobileExpiringDocuments(30);
      const docs = pickList(data, "documents", "rows");
      setAlerts(docs);
      setAlertNote(docs.length ? "" : "No documents expiring in the next 30 days.");
    } catch (error) {
      setAlerts([]);
      setAlertNote(error.message || "Could not load document alerts");
    } finally {
      setAlertsLoading(false);
    }
  };

  useEffect(() => {
    refreshUser().catch(() => {});
    loadAlerts();
  }, []);

  useEffect(() => {
    if (!panel) return undefined;
    const close = (event) => {
      if (!(event.target instanceof Element) || !event.target.closest(".pop-anchor")) {
        setPanel(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [panel]);

  const openAlerts = async () => {
    const next = !panel;
    setPanel(next);
    if (next) await loadAlerts();
  };

  const signOut = async () => {
    await logout();
    navigate("/field", { replace: true });
  };

  return (
    <div className="mobile-shell">
      <header className="mobile-topbar">
        <div className="mobile-brand">
          <span className="brand-mark">
            <Icon name="truck" size={16} />
          </span>
          <div>
            <strong className="brand-name">
              TMS <span>Field</span>
            </strong>
            <small>{roleLabel(user?.user_type)} · {user?.name || "Crew"}</small>
          </div>
        </div>
        <div className="mobile-top-actions">
          <div className="pop-anchor">
            <button
              type="button"
              className={`icon-btn${alertTone ? ` alert-bell-${alertTone}` : ""}`}
              aria-label="Alerts"
              onClick={openAlerts}
            >
              <Icon name="bell" size={18} />
              {alerts.length ? <span className={`badge${alertTone ? ` ${alertTone}` : ""}`}>{alerts.length}</span> : null}
            </button>
            {panel ? (
              <div className="popover alerts-popover">
                <h4>Expiry alerts</h4>
                {alertsLoading ? <p className="muted">Loading alerts…</p> : null}
                {!alertsLoading && alertNote ? <p className="muted">{alertNote}</p> : null}
                {!alertsLoading
                  ? alerts.map((doc) => {
                      const label = formatExpiryLabel(doc);
                      const source = String(doc.source || "").toLowerCase();
                      const urgency = String(doc.urgency || expiryUrgency(doc) || "").toLowerCase();
                      const toneClass = expiryBadgeClass(doc);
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
                            {label ? (
                              <span className={`pill ${toneClass === "danger" ? "bad" : toneClass === "warn" ? "warn" : "mute"}`}>
                                {label}
                              </span>
                            ) : null}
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
          <button type="button" className="btn btn-ghost" onClick={signOut}>
            Logout
          </button>
        </div>
      </header>

      <main className="mobile-main">
        <Outlet
          context={{
            crew: true,
            expiryAlerts: alerts,
            expiryAlertsLoading: alertsLoading,
            expiryAlertNote: alertNote,
            openExpiryAlerts: openAlerts,
            reloadExpiryAlerts: loadAlerts,
          }}
        />
      </main>

      <nav className="mobile-tabbar" aria-label="Field navigation">
        {TABS.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) => `mobile-tab${isActive ? " active" : ""}`}
          >
            <Icon name={tab.icon} size={18} />
            <span>{tab.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
