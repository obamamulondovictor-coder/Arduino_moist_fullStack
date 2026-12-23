import { useEffect, useRef, useState } from "react";
import { Toaster } from "sileo";
import LeftNavbar from "./leftNavbar";
import HelpPage from "./pages/helpSupport";
import SettingPage from "./pages/setting";
import NotificationPage from "./pages/notification";
import Analytics from "./pages/analytics";
import Device from "./pages/device";
import Main from "./pages/mainDash";
import ProfilePage from "./pages/profile";
import AdminPage from "./pages/admin";
import { useAccount } from "../hooks/accountContext";

export default function Dashboard({ initialPage }: { initialPage: string }) {
  const { account } = useAccount();
  const [activePage, setActivePage] = useState<string>(initialPage || "main");
  const [mobileOpen, setMobileOpen] = useState<boolean>(false);
  const mainRef = useRef<HTMLElement>(null);
  const isAdmin = String(account?.role || "").toLowerCase() === "admin";

  useEffect(() => {
    if (initialPage === "admin" && !isAdmin) {
      setActivePage("main");
    }
  }, [initialPage, isAdmin]);

  const navigate = (page: string) => {
    setActivePage(page);
    setMobileOpen(false);
    mainRef.current?.scrollTo({ top: 0 });
  };

  const renderPage = () => {
    if (activePage === "main") {
      return <Main />;
    } else if (activePage === "analytic") {
      return <Analytics />;
    } else if (activePage === "device") {
      return <Device />;
    } else if (activePage === "notification") {
      return <NotificationPage />;
    } else if (activePage === "setting") {
      return <SettingPage />;
    } else if (activePage === "help") {
      return <HelpPage />;
    } else if (activePage === "profile") {
      return <ProfilePage />;
    } else if (activePage === "admin") {
      return isAdmin ? <AdminPage /> : <Main />;
    } else {
      return <Main />;
    }
  };

  return (
    <div
      className="relative flex min-h-screen w-full items-start justify-center overflow-x-clip bg-cover bg-center p-0 md:items-center md:p-3 lg:p-4"
      style={{ backgroundImage: "url('/greens.png')" }}
    >
      <div
        className="absolute inset-0 transition-colors duration-300"
        style={{ background: "var(--app-veil)" }}
      />

      <Toaster position="bottom-right" />

      <div
        className="relative z-10 flex min-h-screen w-full max-w-7xl flex-col overflow-hidden md:h-[92vh] md:min-h-0 md:flex-row md:rounded-[24px] backdrop-blur-[18px] transition-colors duration-300"
        style={{
          background: "var(--shell-bg)",
          border: "1px solid var(--shell-border)",
          boxShadow: "var(--shell-shadow)",
        }}
      >
        <LeftNavbar
          activePage={activePage}
          setActivePage={navigate}
          mobileOpen={mobileOpen}
          setMobileOpen={setMobileOpen}
        />

        <main
          ref={mainRef}
          className="relative min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 md:p-6 text-[var(--text)] transition-colors duration-300"
        >
          {renderPage()}
        </main>
      </div>
    </div>
  );
}
