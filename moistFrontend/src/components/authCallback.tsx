import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Loader2, ShieldAlert } from "lucide-react";
import { useAccount } from "../hooks/accountContext";
import { clearSessionToken, fetchMe, setStoredToken } from "../services/api";

export default function AuthCallback() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { signInWithSession } = useAccount();
  const [error, setError] = useState(() => {
    if (searchParams.get("error")) return "Sign-in was cancelled or failed. Please try again.";
    if (!searchParams.get("session")) return "No sign-in session was returned.";
    return "";
  });

  useEffect(() => {
    let active = true;
    const session = searchParams.get("session");
    if (!session || error) return;

    setStoredToken(session);
    const hydrate = async () => {
      try {
        const user = await fetchMe();
        if (!active) return;
        signInWithSession(user);
        navigate("/dashboard", { replace: true });
      } catch (signInError) {
        if (!active) return;
        clearSessionToken();
        setError(signInError instanceof Error ? signInError.message : "Sign-in failed.");
      }
    };
    void hydrate();

    return () => {
      active = false;
    };
  }, [error, navigate, searchParams, signInWithSession]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--shell-bg)] p-4 text-[var(--text)]">
      <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] p-6 text-center shadow-lg">
        {error ? (
          <>
            <ShieldAlert className="mx-auto mb-3 text-3xl text-[var(--danger)]" />
            <h1 className="text-lg font-bold">Sign-in failed</h1>
            <p className="mt-2 text-sm text-[var(--text-muted)]">{error}</p>
            <button
              type="button"
              onClick={() => navigate("/dashboard", { replace: true })}
              className="mt-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white"
            >
              Try again
            </button>
          </>
        ) : (
          <>
            <Loader2 className="mx-auto mb-3 text-3xl text-emerald-600 animate-spin" />
            <h1 className="text-lg font-bold">Completing sign-in</h1>
            <p className="mt-2 text-sm text-[var(--text-muted)]">Syncing your AgriSense session...</p>
          </>
        )}
      </div>
    </div>
  );
}
