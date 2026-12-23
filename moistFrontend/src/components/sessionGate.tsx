import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router";
import {
  ArrowRight,
  KeyRound,
  Loader2,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  UserPlus,
} from "lucide-react";
import { sileo } from "sileo";
import { useAccount } from "../hooks/accountContext";
import { useTheme } from "../hooks/useTheme";
import {
  readRememberedProfiles,
  removeRememberedProfile,
  type RememberedProfile,
} from "../lib/rememberedProfiles";
import {
  fetchAuthProviders,
  getAuthStartUrl,
  loginPasswordAccount,
  registerPasswordAccount,
  requestEmailSignInCode,
  verifyEmailSignInCode,
  type AuthProviders,
} from "../services/api";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function GitHubIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.71.08-.71 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.05 11.05 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.07.78 2.16 0 1.56-.01 2.82-.01 3.2 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.59a5.63 5.63 0 0 1-2.44 3.7v3.07h3.94c2.31-2.13 3.65-5.26 3.65-9.01Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.94-3.07c-1.09.73-2.48 1.16-3.99 1.16-3.07 0-5.67-2.07-6.6-4.86H1.35v3.16A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.4 14.32A7.2 7.2 0 0 1 5.02 12c0-.8.14-1.58.38-2.32V6.52H1.35A12 12 0 0 0 0 12c0 1.94.46 3.77 1.35 5.48l4.05-3.16Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.35 6.52l4.05 3.16C6.33 6.82 8.93 4.75 12 4.75Z"
      />
    </svg>
  );
}

export default function SessionGate({ children }: { children: ReactNode }) {
  const { authenticated, wasDeleted, signInWithSession } = useAccount();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const [providers, setProviders] = useState<AuthProviders>({
    github: false,
    google: false,
    emailCode: false,
  });
  const [mode, setMode] = useState<"choose" | "email" | "password">("choose");
  const [profiles, setProfiles] = useState<RememberedProfile[]>(() => readRememberedProfiles());
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isRegistering, setIsRegistering] = useState(false);
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  useEffect(() => {
    let active = true;
    fetchAuthProviders()
      .then((result) => {
        if (active) setProviders(result);
      })
      .catch(() => {
        if (active) setError("Unable to reach the authentication service.");
      });
    return () => {
      active = false;
    };
  }, []);

  if (authenticated) return <>{children}</>;

  const handleOAuth = (provider: "github" | "google", loginHint?: string) => {
    window.location.assign(getAuthStartUrl(provider, loginHint));
  };

  const handleChooseProfile = (profile: RememberedProfile) => {
    setError("");
    setInfo("");
    if (profile.lastProvider === "github" || profile.lastProvider === "google") {
      handleOAuth(profile.lastProvider, profile.email);
      return;
    }
    setEmail(profile.email);
    setMode("password");
    setIsRegistering(false);
    setInfo(`Sign in with your password for ${profile.email}.`);
  };

  const handleForgetProfile = (profileEmail: string) => {
    removeRememberedProfile(profileEmail);
    setProfiles(readRememberedProfiles());
  };

  const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (!EMAIL_PATTERN.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setBusy(true);
    try {
      const result = isRegistering
        ? await registerPasswordAccount(email.trim(), password, wasDeleted ? fullName.trim() : "")
        : await loginPasswordAccount(email.trim(), password);
      signInWithSession(result.user);
      setProfiles(readRememberedProfiles());
      sileo.success({ title: isRegistering ? "Account created" : "Signed in", description: "Welcome to AgriSense." });
      navigate("/dashboard");
    } catch (passwordError) {
      setError(passwordError instanceof Error ? passwordError.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleSendCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setInfo("");
    if (!EMAIL_PATTERN.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    try {
      const result = await requestEmailSignInCode(email.trim());
      setCodeSent(true);
      setDevCode(result.devCode);
      setInfo(`Sign-in code sent to ${email.trim()}. It expires in ${result.expiresInMinutes} minutes.`);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Unable to send sign-in code.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (!/^\d{6}$/.test(code.trim())) {
      setError("Enter the 6-digit code from your email.");
      return;
    }
    setBusy(true);
    try {
      const result = await verifyEmailSignInCode(
        email.trim(),
        code.trim(),
        wasDeleted ? fullName.trim() : "",
      );
      signInWithSession(result.user);
      sileo.success({ title: "Signed in", description: "Welcome to AgriSense." });
      navigate("/dashboard");
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : "Code verification failed.");
    } finally {
      setBusy(false);
    }
  };

  const resetEmailFlow = () => {
    setMode("choose");
    setCodeSent(false);
    setCode("");
    setDevCode(null);
    setPassword("");
    setIsRegistering(false);
    setError("");
    setInfo("");
    setProfiles(readRememberedProfiles());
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
          {wasDeleted ? "Create your account" : "Welcome back"}
        </h1>
        <p className="text-sm text-[var(--text-muted)] mt-1 mb-6">
          {wasDeleted
            ? "Your previous account was removed. Sign in to create a fresh AgriSense profile."
            : "Sign in with GitHub, Google, or a one-time email code to access your dashboard."}
        </p>

        {mode === "choose" ? (
          <div className="space-y-3">
            {profiles.length > 0 ? (
              <div className="space-y-2 pb-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Remembered profiles
                </p>
                {profiles.map((profile) => (
                  <div
                    key={profile.email}
                    className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2"
                  >
                    {profile.avatarUrl ? (
                      <img
                        src={profile.avatarUrl}
                        alt=""
                        className="h-8 w-8 rounded-full object-cover"
                      />
                    ) : (
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-700 text-xs font-bold text-white">
                        {profile.displayName.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleChooseProfile(profile)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="block truncate text-sm font-semibold text-[var(--text)]">
                        {profile.displayName}
                      </span>
                      <span className="block truncate text-xs text-[var(--text-muted)]">
                        {profile.email} · {profile.lastProvider}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleForgetProfile(profile.email)}
                      className="rounded-lg px-2 py-1 text-xs text-[var(--text-muted)] hover:text-[var(--danger)]"
                      aria-label={`Forget ${profile.email}`}
                    >
                      Forget
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
            <button
              type="button"
              onClick={() => handleOAuth("github")}
              disabled={!providers.github}
              className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3 text-sm font-semibold text-[var(--text)] transition-colors hover:border-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <GitHubIcon />
              Continue with GitHub
            </button>
            <button
              type="button"
              onClick={() => handleOAuth("google")}
              disabled={!providers.google}
              className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3 text-sm font-semibold text-[var(--text)] transition-colors hover:border-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <GoogleIcon />
              Continue with Google
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("email");
                setError("");
                setInfo("");
              }}
              disabled={!providers.emailCode}
              className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3 text-sm font-semibold text-[var(--text)] transition-colors hover:border-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Mail className="text-base" />
              Email me a sign-in code
            </button>
            {providers.password !== false ? (
              <button
                type="button"
                onClick={() => {
                  setMode("password");
                  setIsRegistering(false);
                  setError("");
                  setInfo("");
                }}
                className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3 text-sm font-semibold text-[var(--text)] transition-colors hover:border-emerald-500"
              >
                <KeyRound className="text-base" />
                Email &amp; password
              </button>
            ) : null}

            {!providers.github || !providers.google || !providers.emailCode ? (
              <p className="text-xs text-[var(--text-muted)] leading-relaxed pt-1">
                Disabled sign-in methods need credentials in the backend <code>.env</code>{" "}
                (GITHUB_CLIENT_ID/SECRET, GOOGLE_CLIENT_ID/SECRET, RESEND_API_KEY or
                EMAIL_WEBHOOK_URL).
              </p>
            ) : null}

            <div className="flex items-center gap-2 pt-2 text-xs text-[var(--text-muted)]">
              <ShieldCheck className="text-sm text-emerald-600" />
              Sign-outs sync instantly across all open tabs.
            </div>
          </div>
        ) : mode === "password" ? (
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            {isRegistering || wasDeleted ? (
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
            ) : null}
            <label className="block">
              <span className="block text-xs text-[var(--text-soft)] mb-1">Email address</span>
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-sm text-[var(--text)] focus:outline-none focus:border-emerald-500"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-[var(--text-soft)] mb-1">Password</span>
              <input
                type="password"
                autoComplete={isRegistering ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-sm text-[var(--text)] focus:outline-none focus:border-emerald-500"
              />
            </label>
            {info ? <p className="text-xs text-[var(--text-muted)]">{info}</p> : null}
            {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-3 text-sm font-semibold text-white transition-colors disabled:opacity-50"
            >
              {busy ? <Loader2 className="text-base animate-spin" /> : <KeyRound className="text-base" />}
              {isRegistering ? "Create account" : "Sign in"}
            </button>
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => {
                  setIsRegistering((previous) => !previous);
                  setError("");
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                {isRegistering ? "Already have an account? Sign in" : "Need an account? Register"}
              </button>
              <button
                type="button"
                onClick={resetEmailFlow}
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                All sign-in options
              </button>
            </div>
          </form>
        ) : codeSent ? (
          <form onSubmit={handleVerifyCode} className="space-y-4">
            {wasDeleted ? (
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
            ) : null}
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3 text-xs text-[var(--text-muted)] break-all">
              {info}
              {devCode ? (
                <p className="mt-1 font-semibold text-[var(--text)]">Dev code: {devCode}</p>
              ) : null}
            </div>
            <label className="block">
              <span className="block text-xs text-[var(--text-soft)] mb-1">6-digit code</span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="123456"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-lg tracking-[0.35em] text-center text-[var(--text)] focus:outline-none focus:border-emerald-500"
              />
            </label>
            {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-3 text-sm font-semibold text-white transition-colors disabled:opacity-50"
            >
              {busy ? <Loader2 className="text-base animate-spin" /> : <KeyRound className="text-base" />}
              Verify &amp; sign in
            </button>
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => {
                  setCodeSent(false);
                  setCode("");
                  setError("");
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                Use a different email
              </button>
              <button
                type="button"
                onClick={resetEmailFlow}
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                All sign-in options
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleSendCode} className="space-y-4">
            {wasDeleted ? (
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
            ) : null}
            <label className="block">
              <span className="block text-xs text-[var(--text-soft)] mb-1">Email address</span>
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-sm text-[var(--text)] focus:outline-none focus:border-emerald-500"
              />
            </label>
            {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-3 text-sm font-semibold text-white transition-colors disabled:opacity-50"
            >
              {busy ? <Loader2 className="text-base animate-spin" /> : <UserPlus className="text-base" />}
              Send sign-in code
            </button>
            <button
              type="button"
              onClick={resetEmailFlow}
              className="flex w-full items-center justify-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              Back to sign-in options
              <ArrowRight className="text-xs rotate-180" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
