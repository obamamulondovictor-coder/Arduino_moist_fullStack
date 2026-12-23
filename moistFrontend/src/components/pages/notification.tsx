import { useEffect, useState } from "react";
import { Bell, CheckCheck, Droplets, Power, Wrench } from "lucide-react";
import { sileo } from "sileo";
import { useNavigate } from "react-router";
import {
  fetchNotificationPreferences,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  subscribeToNotificationStream,
  updateNotificationPreferences,
  type NotificationItem,
  type NotificationPreferences,
} from "../../services/api";

function iconFor(type: string) {
  if (type === "pump_on") return <Power className="h-4 w-4 text-emerald-600" />;
  if (type === "pump_off") return <Power className="h-4 w-4 text-amber-600" />;
  if (type === "firmware_update") return <Wrench className="h-4 w-4 text-sky-600" />;
  return <Droplets className="h-4 w-4 text-slate-500" />;
}

export default function NotificationPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    try {
      const [list, p] = await Promise.all([fetchNotifications({ limit: 50 }), fetchNotificationPreferences()]);
      setItems(list.items); setUnreadCount(list.unreadCount); setPrefs(p); setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load notifications");
    } finally { setLoading(false); }
  };

  useEffect(() => {
    void load();
    const unsub = subscribeToNotificationStream((evt) => {
      if (evt.type === "notification:new") {
        const n = evt.payload as NotificationItem;
        setItems((prev) => [n, ...prev].slice(0, 100));
        setUnreadCount((c) => c + 1);
        sileo.info({ title: n.title, description: n.message.slice(0, 120) });
      }
    });
    return unsub;
  }, []);

  const onRead = async (n: NotificationItem) => {
    try { if (!n.isRead) { await markNotificationRead(n.id); setItems((prev) => prev.map((x) => x.id === n.id ? { ...x, isRead: true } : x)); setUnreadCount((c) => Math.max(0, c - 1)); } } catch {}
    const url = (n.metadata as any)?.actionUrl;
    if (url === "/dashboard/help" || url === "/help") navigate("/help");
  };

  const onReadAll = async () => {
    await markAllNotificationsRead();
    setItems((prev) => prev.map((x) => ({ ...x, isRead: true })));
    setUnreadCount(0);
  };

  const toggle = async (key: keyof NotificationPreferences) => {
    if (!prefs) return;
    const next = await updateNotificationPreferences({ [key]: !prefs[key] } as any);
    setPrefs(next);
  };

  return (
    <div className="w-full min-w-0 text-[var(--text)] space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold">Notifications</h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">Pump events, firmware updates, and system alerts. {unreadCount > 0 ? `${unreadCount} unread.` : "All caught up."}</p>
        </div>
        <button type="button" onClick={() => void onReadAll()} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:border-emerald-500"><CheckCheck className="h-4 w-4" />Mark all read</button>
      </div>

      {prefs ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm flex flex-wrap gap-3 text-sm">
          <label className="inline-flex items-center gap-2"><input type="checkbox" checked={prefs.notifyPumpEvents} onChange={() => void toggle("notifyPumpEvents")} /> Pump ON/OFF alerts</label>
          <label className="inline-flex items-center gap-2"><input type="checkbox" checked={prefs.notifyFirmwareUpdates} onChange={() => void toggle("notifyFirmwareUpdates")} /> Firmware updates</label>
          <label className="inline-flex items-center gap-2"><input type="checkbox" checked={prefs.emailEnabled} onChange={() => void toggle("emailEnabled")} /> Email notifications</label>
          <label className="inline-flex items-center gap-2"><input type="checkbox" checked={prefs.inAppEnabled} onChange={() => void toggle("inAppEnabled")} /> In-app notifications</label>
        </div>
      ) : null}

      <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-4 md:p-5">
        {error ? <p className="text-sm text-[var(--danger)] mb-3">{error}</p> : null}
        {loading ? <p className="text-sm text-[var(--text-muted)]">Loading notifications...</p> : null}
        {!loading && items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-soft)] p-6 text-center">
            <Bell className="mx-auto h-8 w-8 text-[var(--text-muted)] mb-2" />
            <p className="text-sm font-medium text-[var(--text)]">No notifications yet</p>
            <p className="text-xs text-[var(--text-muted)] mt-1">Pump transitions and firmware releases will appear here.</p>
          </div>
        ) : null}
        {items.length > 0 ? (
          <div className="space-y-3">
            {items.map((n) => (
              <button key={n.id} type="button" onClick={() => void onRead(n)} className={`w-full text-left flex gap-3 p-4 rounded-lg border min-w-0 ${n.isRead ? "border-[var(--border)] bg-[var(--surface-soft)]" : "border-emerald-500/30 bg-emerald-500/5"}`}>
                <div className="mt-0.5 shrink-0">{iconFor(n.type)}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="text-xs px-2 py-0.5 rounded-full border border-[var(--border)] bg-[var(--surface)]">{n.type}</span>
                    <h2 className="font-semibold break-words">{n.title}</h2>
                    {!n.isRead ? <span className="h-2 w-2 rounded-full bg-emerald-500" /> : null}
                  </div>
                  <p className="text-sm text-[var(--text-muted)] break-words">{n.message}</p>
                  <div className="mt-2 flex flex-wrap gap-2 text-xs text-[var(--text-soft)]">
                    {n.metadata && (n.metadata as any).moisturePct != null ? <span className="rounded bg-[var(--surface)] px-2 py-0.5 border border-[var(--border)]">Moisture: {Number((n.metadata as any).moisturePct).toFixed(1)}%</span> : null}
                    {n.metadata && (n.metadata as any).version ? <span className="rounded bg-[var(--surface)] px-2 py-0.5 border border-[var(--border)]">v{String((n.metadata as any).version).replace(/^v/,"")}</span> : null}
                    <span>{new Date(n.createdAt).toLocaleString()}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
