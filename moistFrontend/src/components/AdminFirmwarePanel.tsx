import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, Trash2, UploadCloud } from "lucide-react";
import { sileo } from "sileo";
import {
  confirmFirmwareRelease,
  deleteFirmwareBackup,
  fetchFirmwareReleasesAdmin,
  rollbackFirmwareRelease,
  uploadFirmwareRelease,
  type FirmwareReleaseAdmin,
} from "../services/api";

function statusBadge(status?: string, isActive?: boolean) {
  const s = status || (isActive ? "active" : "backup");
  const cls = s === "active"
    ? "bg-emerald-500/15 text-emerald-700 border-emerald-500/30"
    : s === "backup"
      ? "bg-amber-500/15 text-amber-700 border-amber-500/30"
      : "bg-sky-500/15 text-sky-700 border-sky-500/30";
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase ${cls}`}>{s}</span>;
}

export default function AdminFirmwarePanel() {
  const [releases, setReleases] = useState<FirmwareReleaseAdmin[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [version, setVersion] = useState("v1.0.0");
  const [patchNotes, setPatchNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      setReleases(await fetchFirmwareReleasesAdmin());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load releases");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const onUpload = async () => {
    if (!file) { setError("Select a compiled .bin file."); return; }
    if (!/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version.trim())) {
      setError("Version must be semver (e.g. v1.2.0)."); return;
    }
    setBusy("upload"); setError("");
    try {
      const result = await uploadFirmwareRelease(file, version.trim(), patchNotes.trim());
      sileo.success({ title: result.skipped ? "Already up to date" : "Firmware uploaded", description: result.skipped ? "Same version + SHA-256 already exists." : `Stored as ${result.release?.status || "staging"}.` });
      setFile(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally { setBusy(null); }
  };

  const run = async (label: string, fn: () => Promise<any>) => {
    setBusy(label); setError("");
    try { await fn(); sileo.success({ title: "Done", description: label }); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Action failed"); }
    finally { setBusy(null); }
  };

  const active = releases.find((r) => r.isActive || r.status === "active");
  const backup = releases.find((r) => r.status === "backup");
  const staging = releases.find((r) => r.status === "staging");

  return (
    <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Admin Firmware Releases</h2>
          <p className="text-sm text-[var(--text-muted)] mt-1">Upload to private Vercel Blob, confirm working, rollback, or delete backup. Non-admins are blocked by API (403).</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:border-emerald-500 disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto] items-end">
        <label className="block">
          <span className="block text-xs text-[var(--text-muted)] mb-1">Version (semver)</span>
          <input value={version} onChange={(e) => setVersion(e.target.value)} placeholder="v1.0.1" className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-sm" />
        </label>
        <label className="block">
          <span className="block text-xs text-[var(--text-muted)] mb-1">Compiled firmware (.bin)</span>
          <input type="file" accept=".bin,application/octet-stream" onChange={(e) => setFile(e.target.files?.[0] || null)} className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-sm" />
        </label>
        <button type="button" onClick={() => void onUpload()} disabled={busy !== null} className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          <UploadCloud className="h-4 w-4" /> {busy === "upload" ? "Uploading..." : "Upload"}
        </button>
      </div>
      <label className="block">
        <span className="block text-xs text-[var(--text-muted)] mb-1">Patch notes (sent to device owners on confirm)</span>
        <textarea value={patchNotes} onChange={(e) => setPatchNotes(e.target.value)} rows={2} placeholder="Fixes Wi-Fi reconnect drop and updates pump safety timeout." className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-sm" />
      </label>
      <p className="text-xs text-[var(--text-muted)]">Naming: <code>agrisense-esp32wroom-&lt;version&gt;-prod.bin</code> · path: <code>firmware/esp32wroom/&lt;version&gt;/...</code> · same version+SHA is skipped.</p>

      {error ? <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 flex gap-2"><AlertTriangle className="h-4 w-4 mt-0.5" />{error}</div> : null}

      <div className="flex flex-wrap gap-2">
        {staging ? <button type="button" disabled={busy !== null} onClick={() => void run("Confirm working", () => confirmFirmwareRelease(staging.id))} className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-800 disabled:opacity-50">Confirm working (v{staging.version.replace(/^v/,"")})</button> : null}
        {backup ? <button type="button" disabled={busy !== null} onClick={() => void run("Rollback", () => rollbackFirmwareRelease())} className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-medium text-amber-800 disabled:opacity-50">Rollback to backup</button> : null}
        {backup ? <button type="button" disabled={busy !== null} onClick={() => { if (confirm(`Delete backup ${backup.version}? This removes the .bin from private Blob.`)) void run("Delete backup", () => deleteFirmwareBackup(backup.id)); }} className="inline-flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm font-medium text-red-700 disabled:opacity-50"><Trash2 className="h-4 w-4" />Delete backup</button> : null}
      </div>

      <div className="overflow-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-[var(--text-muted)] border-b border-[var(--border)]"><th className="py-2 pr-3">Version</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">SHA-256</th><th className="py-2 pr-3">Size</th><th className="py-2">Created</th></tr></thead>
          <tbody>
            {releases.length === 0 ? <tr><td colSpan={5} className="py-4 text-[var(--text-muted)]">{loading ? "Loading..." : "No firmware releases yet."}</td></tr> : releases.map((r) => (
              <tr key={r.id} className="border-b border-[var(--border)] last:border-0">
                <td className="py-2 pr-3 font-medium">{r.version} <span className="text-[var(--text-muted)] font-normal">({r.channel || "prod"})</span></td>
                <td className="py-2 pr-3">{statusBadge(r.status, r.isActive)}</td>
                <td className="py-2 pr-3 font-mono text-xs">{String(r.sha256 || "").slice(0, 12)}...</td>
                <td className="py-2 pr-3">{r.sizeBytes ? `${(r.sizeBytes/1024).toFixed(1)} KB` : "-"}</td>
                <td className="py-2 text-[var(--text-muted)]">{r.createdAt ? new Date(r.createdAt).toLocaleString() : "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="text-xs text-[var(--text-muted)] flex gap-3 flex-wrap">
        <span className="inline-flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />Active: {active?.version || "none"}</span>
        <span>Backup: {backup?.version || "none"}</span>
        <span>Staging: {staging?.version || "none"}</span>
      </div>
    </div>
  );
}
