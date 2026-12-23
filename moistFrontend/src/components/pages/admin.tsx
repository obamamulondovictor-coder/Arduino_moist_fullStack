import { useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, Database, RefreshCw, Server, Shield, Users } from "lucide-react";
import AdminFirmwarePanel from "../AdminFirmwarePanel";
import { useAccount } from "../../hooks/accountContext";
import {
  fetchAdminAuditLogs,
  fetchAdminFailures,
  fetchAdminNotificationStats,
  fetchAdminOverview,
  fetchAdminUsers,
  sendAdminTestNotification,
  type AdminOverview,
} from "../../services/api";

function fmtDate(v: any) { if (!v) return "-"; try { return new Date(v).toLocaleString(); } catch { return String(v); } }

function pill(kind: "good" | "warn" | "bad", label: string) {
  const cls = kind === "good" ? "bg-emerald-500/15 text-emerald-700 border-emerald-500/30" : kind === "warn" ? "bg-amber-500/15 text-amber-700 border-amber-500/30" : "bg-red-500/15 text-red-700 border-red-500/30";
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${cls}`}>{label}</span>;
}

function StatCard({ title, value, sub, icon }: { title: string; value: string | number; sub?: string; icon: any }) {
  const Icon = icon;
  return (
    <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-[var(--text-muted)]">{title}</p>
          <p className="mt-1 text-2xl font-bold break-words">{value}</p>
          {sub ? <p className="mt-1 text-xs text-[var(--text-soft)] break-words">{sub}</p> : null}
        </div>
        <div className="rounded-lg bg-[var(--surface-soft)] p-2 text-[var(--accent)]"><Icon className="h-5 w-5" /></div>
      </div>
    </div>
  );
}

export default function AdminPage() {
  const { account } = useAccount();
  const isAdmin = String(account?.role || "").toLowerCase() === "admin";
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [failures, setFailures] = useState<{ apiErrors: any[]; auditFailures: any[] }>({ apiErrors: [], auditFailures: [] });
  const [audit, setAudit] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [notifStats, setNotifStats] = useState<{ delivered24h: number; emailDeliveryFailures24h: number }>({ delivered24h: 0, emailDeliveryFailures24h: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [testMsg, setTestMsg] = useState("Test notification from admin console");
  const [busyTest, setBusyTest] = useState(false);

  const load = async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const [o, f, a, u, n] = await Promise.all([
        fetchAdminOverview(),
        fetchAdminFailures({ limit: 30 }),
        fetchAdminAuditLogs({ limit: 30 }),
        fetchAdminUsers({ limit: 20 }),
        fetchAdminNotificationStats(),
      ]);
      setOverview(o); setFailures(f); setAudit(a); setUsers(u.items || []); setNotifStats(n);
      setError(""); setLastUpdated(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load admin data");
    } finally { setLoading(false); }
  };

  useEffect(() => { void load(); const t = window.setInterval(() => { void load(); }, 30000); return () => window.clearInterval(t); }, [isAdmin]);

  const health = useMemo(() => {
    if (!overview) return [] as { kind: "good" | "warn" | "bad"; label: string }[];
    const out: { kind: "good" | "warn" | "bad"; label: string }[] = [];
    out.push(overview.database.connected ? { kind: "good", label: "DB connected" } : { kind: "bad", label: "DB unreachable" });
    if ((overview.database.latencyMs ?? 0) > 300) out.push({ kind: "warn", label: `DB latency ${overview.database.latencyMs}ms` });
    if (overview.health.errorRate24h < 1) out.push({ kind: "good", label: `Error rate ${overview.health.errorRate24h}%` });
    else out.push({ kind: overview.health.errorRate24h > 5 ? "bad" : "warn", label: `Error rate ${overview.health.errorRate24h}%` });
    if (overview.health.memory.heapUsedMb / Math.max(overview.health.memory.heapTotalMb, 1) > 0.75) out.push({ kind: "warn", label: "Memory > 75%" });
    if (overview.usage.activeFirmware) out.push({ kind: "good", label: `Firmware ${overview.usage.activeFirmware.version}` });
    else out.push({ kind: "bad", label: "No active firmware" });
    if (!overview.usage.backupFirmware) out.push({ kind: "warn", label: "No backup firmware" });
    return out;
  }, [overview]);

  if (!isAdmin) {
    return (
      <div className="w-full min-w-0 rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-[var(--text)]">
        <h1 className="text-xl font-bold">Admin access required</h1>
        <p className="mt-2 text-sm text-[var(--text-muted)]">Your account is not an admin. This page is restricted.</p>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 text-[var(--text)] space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold">Admin Console</h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">System health, users, diagnostics, and firmware operations.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-[var(--text-muted)]">Last updated: {lastUpdated ? lastUpdated.toLocaleTimeString() : "-"}</span>
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:border-emerald-500 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Refresh</button>
        </div>
      </div>

      {error ? <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700">{error}</div> : null}

      <div className="flex flex-wrap gap-2">
        {health.map((h, i) => <span key={i}>{pill(h.kind, h.label)}</span>)}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-3">
        <StatCard title="Live Active Sessions" value={overview?.users.activeSessions ?? "-"} sub="Non-revoked, unexpired" icon={Activity} />
        <StatCard title="Total Users" value={overview?.users.total ?? "-"} sub={`+${overview?.users.signups24h ?? 0} 24h / +${overview?.users.signups7d ?? 0} 7d`} icon={Users} />
        <StatCard title="Active ESP32 Devices" value={overview?.usage.activeDevices24h ?? "-"} sub={`${overview?.usage.totalDevices ?? 0} total registered`} icon={Server} />
        <StatCard title="DB Size" value={overview ? `${overview.database.sizeMb} MB` : "-"} sub={`${overview?.database.tables?.length ?? 0} tables`} icon={Database} />
        <StatCard title="Error Rate (24h)" value={overview ? `${overview.health.errorRate24h}%` : "-"} sub={`${overview?.health.status4xx24h ?? 0} 4xx / ${overview?.health.status5xx24h ?? 0} 5xx`} icon={AlertTriangle} />
        <StatCard title="Active Firmware" value={overview?.usage.activeFirmware?.version ?? "none"} sub={overview?.usage.activeFirmware?.sha256 ? `SHA ${String(overview.usage.activeFirmware.sha256).slice(0, 10)}...` : "No release"} icon={Shield} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
          <h2 className="text-base font-semibold mb-3">API Health (24h)</h2>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg bg-[var(--surface-soft)] p-3"><p className="text-[var(--text-muted)] text-xs">Avg response</p><p className="font-semibold">{overview?.health.avgResponseMs ?? "-"} ms</p></div>
            <div className="rounded-lg bg-[var(--surface-soft)] p-3"><p className="text-[var(--text-muted)] text-xs">Req/min (5m)</p><p className="font-semibold">{overview?.health.requestRatePerMin ?? "-"}</p></div>
            <div className="rounded-lg bg-[var(--surface-soft)] p-3"><p className="text-[var(--text-muted)] text-xs">Requests (24h)</p><p className="font-semibold">{overview?.health.requests24h ?? "-"}</p></div>
            <div className="rounded-lg bg-[var(--surface-soft)] p-3"><p className="text-[var(--text-muted)] text-xs">Uptime</p><p className="font-semibold">{overview ? `${Math.floor(overview.health.uptimeSeconds / 3600)}h ${Math.floor((overview.health.uptimeSeconds % 3600) / 60)}m` : "-"}</p></div>
            <div className="rounded-lg bg-[var(--surface-soft)] p-3"><p className="text-[var(--text-muted)] text-xs">Memory RSS / Heap</p><p className="font-semibold">{overview ? `${overview.health.memory.rssMb} / ${overview.health.memory.heapUsedMb} MB` : "-"}</p></div>
            <div className="rounded-lg bg-[var(--surface-soft)] p-3"><p className="text-[var(--text-muted)] text-xs">CPU load (1/5/15)</p><p className="font-semibold">{overview?.health.cpuLoad?.join(" / ") ?? "-"}</p></div>
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
          <h2 className="text-base font-semibold mb-3">Auth Provider Breakdown</h2>
          <div className="space-y-2">
            {Object.entries(overview?.users.providerBreakdown || {}).map(([k, v]) => (
              <div key={k} className="flex items-center gap-3 text-sm">
                <span className="w-24 capitalize text-[var(--text-muted)]">{k}</span>
                <div className="flex-1 h-2 rounded-full bg-[var(--surface-soft)] overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${Math.min(100, (Number(v) / Math.max(1, overview?.users.total || 1)) * 100)}%` }} /></div>
                <span className="w-10 text-right font-medium">{v as number}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm overflow-auto">
          <h2 className="text-base font-semibold mb-3">Database Tables</h2>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[var(--text-muted)] border-b border-[var(--border)]"><th className="py-2 pr-3">Table</th><th className="py-2 pr-3">Rows (est.)</th><th className="py-2">Size (MB)</th></tr></thead>
            <tbody>
              {(overview?.database.tables || []).map((t) => (
                <tr key={t.name} className="border-b border-[var(--border)] last:border-0"><td className="py-2 pr-3 font-medium">{t.name}</td><td className="py-2 pr-3">{t.rows}</td><td className="py-2">{t.sizeMb}</td></tr>
              ))}
              {!overview?.database.tables?.length ? <tr><td colSpan={3} className="py-3 text-[var(--text-muted)]">No table stats.</td></tr> : null}
            </tbody>
          </table>
        </div>

        <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm overflow-auto">
          <h2 className="text-base font-semibold mb-3">Recent Failures / Diagnostics</h2>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[var(--text-muted)] border-b border-[var(--border)]"><th className="py-2 pr-3">When</th><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Route/Action</th><th className="py-2">Status</th></tr></thead>
            <tbody>
              {failures.apiErrors.slice(0, 12).map((e) => (
                <tr key={`api-${e.id}`} className="border-b border-[var(--border)] last:border-0"><td className="py-2 pr-3 whitespace-nowrap">{fmtDate(e.createdAt)}</td><td className="py-2 pr-3">API</td><td className="py-2 pr-3 break-all">{e.method} {e.route}</td><td className="py-2 text-red-700">{e.statusCode}</td></tr>
              ))}
              {failures.auditFailures.slice(0, 8).map((e) => (
                <tr key={`audit-${e.id}`} className="border-b border-[var(--border)] last:border-0"><td className="py-2 pr-3 whitespace-nowrap">{fmtDate(e.createdAt)}</td><td className="py-2 pr-3">Audit</td><td className="py-2 pr-3 break-all">{e.action}</td><td className="py-2 text-amber-700">{e.status}</td></tr>
              ))}
              {!failures.apiErrors.length && !failures.auditFailures.length ? <tr><td colSpan={4} className="py-3 text-[var(--text-muted)]">No recent failures.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm overflow-auto">
          <h2 className="text-base font-semibold mb-3">Recent Audit Logs</h2>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[var(--text-muted)] border-b border-[var(--border)]"><th className="py-2 pr-3">When</th><th className="py-2 pr-3">Actor</th><th className="py-2 pr-3">Action</th><th className="py-2">Status</th></tr></thead>
            <tbody>
              {audit.map((a) => (
                <tr key={a.id} className="border-b border-[var(--border)] last:border-0"><td className="py-2 pr-3 whitespace-nowrap">{fmtDate(a.createdAt)}</td><td className="py-2 pr-3 break-all">{a.actorEmail || a.userId || "-"}</td><td className="py-2 pr-3 break-all">{a.action}</td><td className="py-2">{a.status}</td></tr>
              ))}
              {!audit.length ? <tr><td colSpan={4} className="py-3 text-[var(--text-muted)]">No audit logs yet.</td></tr> : null}
            </tbody>
          </table>
        </div>

        <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm overflow-auto">
          <h2 className="text-base font-semibold mb-3">Users</h2>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[var(--text-muted)] border-b border-[var(--border)]"><th className="py-2 pr-3">Email</th><th className="py-2 pr-3">Role</th><th className="py-2 pr-3">Provider</th><th className="py-2">Devices</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-[var(--border)] last:border-0"><td className="py-2 pr-3 break-all">{u.email}</td><td className="py-2 pr-3">{u.role}</td><td className="py-2 pr-3">{u.lastLoginProvider || "-"}</td><td className="py-2">{u.deviceCount}</td></tr>
              ))}
              {!users.length ? <tr><td colSpan={4} className="py-3 text-[var(--text-muted)]">No users.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>

      <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="text-base font-semibold">Notifications (24h)</h2>
            <p className="text-sm text-[var(--text-muted)]">Delivered: {notifStats.delivered24h} · Email failures: {notifStats.emailDeliveryFailures24h}</p>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <input value={testMsg} onChange={(e) => setTestMsg(e.target.value)} className="w-72 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-sm" />
            <button type="button" disabled={busyTest} onClick={async () => { setBusyTest(true); try { await sendAdminTestNotification(undefined, testMsg); } finally { setBusyTest(false); } }} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{busyTest ? "Sending..." : "Send Test Alert"}</button>
          </div>
        </div>
      </div>

      <AdminFirmwarePanel />
    </div>
  );
}
