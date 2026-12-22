import { useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { LogIn, Moon, Sun, UserPlus } from "lucide-react";
import { sileo } from "sileo";
import { useAccount } from "../hooks/accountContext";
import { useTheme } from "../hooks/useTheme";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SessionGate({ children }: { children: ReactNode }) {
  const { account, authenticated, wasDeleted, signIn, createAccount } = useAccount();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [location, setLocation] = useState("");
  const [error, setError] = useState("");

  if (authenticated) return <>{children}</>;

  const needsNewAccount = wasDeleted && !account;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (needsNewAccount) {
      if (!fullName.trim()) {
        setError("Full name is required.");
        return;
      }
      if (!EMAIL_PATTERN.test(email.trim())) {
        setError("Enter a valid email address.");
        return;
      }
      createAccount({
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        location: location.trim(),
      });
      sileo.success({ title: "Account created", description: "Welcome to AgriSense." });
    } else {
      signIn();
      sileo.success({ title: "Signed in", description: "Welcome back to AgriSense." });
    }
    navigate("/dashboard");
  };

  return (
    <div
      className="relative flex min-h-screen w-full items-center justify-center overflow-x-clip bg-cover bg-center p-4"
      style={{ backgroundImage: "url('/greens.png')" }}
    >
      <div className="absolute inset-0" style={{ background: "var(--app-veil)" }} />

      <div
        className="relative z-10 w-full max-w-md rounded-[24px] p-6 sm:p-8 shadow-xl backdrop-blur-[18px] transition-colors duration-300"
        style={{
          background: "var(--shell-bg)",
          border: "1px solid var(--shell-border)",
          boxShadow: "var(--shell-shadow)",
        }}
      >
        <div className="flex items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <img src="/logo.png" alt="AgriSense logo" className="h-10 w-10 object-contain" />
            <div className="flex flex-col">
              <span className="text-lg font-bold tracking-wide text-[var(--text)]">AgriSense</span>
              <span className="text-xs text-[var(--text-muted)]">Smart Agriculture</span>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="rounded-xl p-2.5 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] transition-colors"
            aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
          >
            {isDark ? <Sun className="text-lg text-amber-500" /> : <Moon className="text-lg text-emerald-600" />}
          </button>
        </div>

        <h1 className="text-2xl font-bold text-[var(--text)]">
          {needsNewAccount ? "Create your account" : "Welcome back"}
        </h1>
        <p className="text-sm text-[var(--text-muted)] mt-1 mb-6">
          {needsNewAccount
            ? "Set up your AgriSense profile to continue monitoring your fields."
            : "Sign in to access your dashboard and device controls."}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          {needsNewAccount ? (
            <>
              <label className="block">
                <span className="block text-xs text-[var(--text-soft)] mb-1">Full Name</span>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your name"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-sm text-[var(--text)] focus:outline-none focus:border-emerald-500"
                />
              </label>
              <label className="block">
                <span className="block text-xs text-[var(--text-soft)] mb-1">Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-sm text-[var(--text)] focus:outline-none focus:border-emerald-500"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="block text-xs text-[var(--text-soft)] mb-1">Phone</span>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-sm text-[var(--text)] focus:outline-none focus:border-emerald-500"
                  />
                </label>
                <label className="block">
                  <span className="block text-xs text-[var(--text-soft)] mb-1">Location</span>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-sm text-[var(--text)] focus:outline-none focus:border-emerald-500"
                  />
                </label>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
              <p className="text-sm font-semibold text-[var(--text)]">{account?.fullName || "Administrator"}</p>
              <p className="text-xs text-[var(--text-muted)] mt-1 break-all">{account?.email || "Signed out"}</p>
            </div>
          )}

          {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}

          <button
            type="submit"
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-3 text-sm font-semibold text-white transition-colors"
          >
            {needsNewAccount ? <UserPlus className="text-base" /> : <LogIn className="text-base" />}
            {needsNewAccount ? "Create account" : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}
