import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { Check, LogOut, Moon, Pencil, ShieldOff, Sun, Trash2, X } from "lucide-react";
import { sileo } from "sileo";
import { getInitials, type Account } from "../../lib/account";
import { useAccount } from "../../hooks/accountContext";
import { useTheme } from "../../hooks/useTheme";
import { logoutAllSessions } from "../../services/api";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ProfilePage() {
  const navigate = useNavigate();
  const { account, updateAccount, logOut, deleteAccount } = useAccount();
  const { theme, isDark, setTheme } = useTheme();
  const [editing, setEditing] = useState<boolean>(false);
  const [form, setForm] = useState<Account>(() => account ?? {
    userId: "",
    fullName: "",
    role: "Administrator",
    email: "",
    phone: "",
    farm: "AgriSense Smart Irrigation",
    location: "",
    joinedAt: new Date().toISOString(),
  });
  const [formError, setFormError] = useState<string>("");
  const [showDelete, setShowDelete] = useState<boolean>(false);
  const [confirmText, setConfirmText] = useState<string>("");

  useEffect(() => {
    if (!showDelete) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowDelete(false);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [showDelete]);

  const field = (name: keyof Account, value: string) =>
    setForm((previous) => ({ ...previous, [name]: value }));

  const handleSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fullName = form.fullName.trim();
    const email = form.email.trim();
    if (!fullName) {
      setFormError("Full name is required.");
      return;
    }
    if (!EMAIL_PATTERN.test(email)) {
      setFormError("Enter a valid email address.");
      return;
    }
    updateAccount({
      fullName,
      email,
      role: form.role.trim() || "User",
      phone: form.phone.trim(),
      farm: form.farm.trim(),
      location: form.location.trim(),
    });
    setFormError("");
    setEditing(false);
    sileo.success({ title: "Profile updated", description: "Your account details have been saved." });
  };

  const handleLogOut = () => {
    logOut();
    sileo.info({ title: "Signed out", description: "You have been logged out of AgriSense." });
    navigate("/");
  };

  const handleLogOutEverywhere = async () => {
    try {
      await logoutAllSessions();
    } catch {
      // still clear local session if the server is unreachable
    }
    logOut();
    sileo.success({
      title: "Signed out everywhere",
      description: "All devices and browser tabs have been signed out.",
    });
    navigate("/");
  };

  const handleDelete = () => {
    if (confirmText.trim().toUpperCase() !== "DELETE") return;
    deleteAccount();
    setShowDelete(false);
    sileo.success({ title: "Account deleted", description: "Your account and local preferences were removed." });
    navigate("/");
  };

  const info: { label: string; value: string }[] = account ? [
    { label: "Full Name", value: account.fullName },
    { label: "Role", value: account.role },
    { label: "Email", value: account.email },
    { label: "Phone", value: account.phone || "--" },
    { label: "Farm / Project", value: account.farm || "--" },
    { label: "Location", value: account.location || "--" },
  ] : [];

  return (
    <div className="w-full min-w-0 text-[var(--text)]">
      <div className="mb-6">
        <h1 className="text-2xl md:text-3xl font-bold">Profile</h1>
        <p className="text-sm text-[var(--text-muted)] mt-1">Manage your account, appearance, and session.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="min-w-0 flex flex-col items-center text-center rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-6">
          <div className="w-20 h-20 rounded-full bg-emerald-500/30 border border-emerald-400/40 flex items-center justify-center text-2xl font-bold mb-3">
            {getInitials(account?.fullName || "U")}
          </div>
          <h2 className="text-lg font-semibold break-words">{account?.fullName || "Guest"}</h2>
          <p className="text-sm text-[var(--text-muted)]">{account?.role || "User"}</p>
          <span className="mt-3 text-xs px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] border border-emerald-400/30">
            {account?.provider ? `Active · ${account.provider}` : "Active"}
          </span>
          {account?.joinedAt ? (
            <p className="text-xs text-[var(--text-soft)] mt-3">
              Joined {new Date(account.joinedAt).toLocaleDateString()}
            </p>
          ) : null}

          <div className="w-full mt-6 pt-5 border-t border-[var(--border)] text-left">
            <p className="text-xs font-semibold text-[var(--text-muted)] mb-2">Appearance</p>
            <div className="flex gap-2 p-1 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)]">
              <button
                type="button"
                onClick={() => setTheme("light")}
                aria-pressed={theme === "light"}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  theme === "light"
                    ? "bg-emerald-700 text-white"
                    : "text-[var(--text-muted)] hover:bg-white/10"
                }`}
              >
                <Sun className="text-sm" /> Light
              </button>
              <button
                type="button"
                onClick={() => setTheme("dark")}
                aria-pressed={isDark}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  isDark
                    ? "bg-emerald-700 text-white"
                    : "text-[var(--text-muted)] hover:bg-white/10"
                }`}
              >
                <Moon className="text-sm" /> Dark
              </button>
            </div>
          </div>
        </div>

        <div className="min-w-0 lg:col-span-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="text-lg font-semibold">Account Details</h2>
            {!editing ? (
              <button
                type="button"
                onClick={() => { setForm(account ?? form); setFormError(""); setEditing(true); }}
                className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-1.5 text-sm font-medium text-[var(--text)] hover:border-emerald-500 transition-colors"
              >
                <Pencil className="text-sm" /> Edit profile
              </button>
            ) : null}
          </div>

          {editing ? (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {([
                  ["fullName", "Full Name", "text"],
                  ["role", "Role", "text"],
                  ["email", "Email", "email"],
                  ["phone", "Phone", "tel"],
                  ["farm", "Farm / Project", "text"],
                  ["location", "Location", "text"],
                ] as const).map(([key, label, type]) => (
                  <label key={key} className="block min-w-0">
                    <span className="block text-xs text-[var(--text-soft)] mb-1">{label}</span>
                    <input
                      type={type}
                      value={form[key]}
                      onChange={(e) => field(key, e.target.value)}
                      className="w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--text)] focus:outline-none focus:border-emerald-500"
                    />
                  </label>
                ))}
              </div>
              {formError ? <p className="text-sm text-[var(--danger)]">{formError}</p> : null}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="submit"
                  className="flex items-center gap-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-sm font-semibold text-white transition-colors"
                >
                  <Check className="text-sm" /> Save changes
                </button>
                <button
                  type="button"
                  onClick={() => { setEditing(false); setFormError(""); if (account) setForm(account); }}
                  className="flex items-center gap-2 rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--text-muted)] hover:bg-[var(--surface-soft)] transition-colors"
                >
                  <X className="text-sm" /> Cancel
                </button>
              </div>
            </form>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {info.map((item: { label: string; value: string }) => (
                <div key={item.label} className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                  <p className="text-xs text-[var(--text-soft)] mb-1">{item.label}</p>
                  <p className="text-sm font-medium break-words">{item.value}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm divide-y divide-[var(--border)]">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">Log out</h2>
            <p className="text-sm text-[var(--text-muted)] mt-1">End your current session on this device.</p>
          </div>
          <button
            type="button"
            onClick={handleLogOut}
            className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-4 py-2 text-sm font-semibold text-[var(--text)] hover:border-emerald-500 transition-colors"
          >
            <LogOut className="text-base" /> Log out
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">Sign out everywhere</h2>
            <p className="text-sm text-[var(--text-muted)] mt-1">
              Revoke all sessions on every device and sync sign-out across all open tabs.
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogOutEverywhere}
            className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-4 py-2 text-sm font-semibold text-[var(--text)] hover:border-emerald-500 transition-colors"
          >
            <ShieldOff className="text-base" /> Sign out everywhere
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[var(--danger)]">Delete account</h2>
            <p className="text-sm text-[var(--text-muted)] mt-1">Permanently remove your profile and saved preferences from this device.</p>
          </div>
          <button
            type="button"
            onClick={() => { setConfirmText(""); setShowDelete(true); }}
            className="flex items-center gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-2 text-sm font-semibold text-[var(--danger)] hover:opacity-90 transition-opacity"
          >
            <Trash2 className="text-base" /> Delete account
          </button>
        </div>
      </div>

      {showDelete ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(4, 18, 10, 0.72)", backdropFilter: "blur(4px)" }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 mb-3">
              <h2 id="delete-account-title" className="text-lg font-bold text-[var(--danger)]">Delete your account?</h2>
              <button
                type="button"
                onClick={() => setShowDelete(false)}
                aria-label="Close dialog"
                className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)]"
              >
                <X className="text-lg" />
              </button>
            </div>
            <p className="text-sm text-[var(--text-muted)]">
              This removes your profile, session, and local preferences on this device. This cannot be undone.
            </p>
            <label className="block mt-5">
              <span className="block text-xs text-[var(--text-soft)] mb-1">Type <strong>DELETE</strong> to confirm</span>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="DELETE"
                autoFocus
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--text)] focus:outline-none focus:border-[var(--danger)]"
              />
            </label>
            <div className="flex flex-wrap justify-end gap-2 mt-6">
              <button
                type="button"
                onClick={() => setShowDelete(false)}
                className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-semibold text-[var(--text-muted)] hover:bg-[var(--surface-soft)] transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={confirmText.trim().toUpperCase() !== "DELETE"}
                className="flex items-center gap-2 rounded-lg bg-[var(--danger)] px-4 py-2 text-sm font-semibold text-white transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Trash2 className="text-sm" /> Delete my account
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
