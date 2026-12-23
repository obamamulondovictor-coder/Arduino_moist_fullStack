import { Routes, Route } from "react-router";
import LandingPage from "./components/landingPage";
import Dashboard from "./components/dashboard";
import SessionGate from "./components/sessionGate";
import AuthCallback from "./components/authCallback";
import { PrivacyPolicy, ServiceLink } from "./components/pages/legal";

function gated(initialPage: string) {
  return (
    <SessionGate>
      <Dashboard key={initialPage} initialPage={initialPage} />
    </SessionGate>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/auth/callback" element={<AuthCallback />} />
      <Route path="/dashboard" element={gated("main")} />
      <Route path="/device" element={gated("device")} />
      <Route path="/analytics" element={gated("analytic")} />
      <Route path="/notification" element={gated("notification")} />
      <Route path="/setting" element={gated("setting")} />
      <Route path="/help" element={gated("help")} />
      <Route path="/profile" element={gated("profile")} />
      <Route path="/dashboard/admin" element={gated("admin")} />
      <Route path="/service-link" element={<ServiceLink />} />
      <Route path="/privacy-policy" element={<PrivacyPolicy />} />
    </Routes>
  );
}
