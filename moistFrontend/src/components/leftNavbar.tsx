import { useState, type Dispatch, type SetStateAction } from "react";
import { useNavigate } from "react-router";
import { IoHomeOutline, IoMenu, IoClose } from "react-icons/io5";
import { MdOutlineBugReport, MdOutlineAnalytics } from "react-icons/md";
import { IoIosNotificationsOutline, IoMdHelpCircleOutline } from "react-icons/io";
import { CiSettings } from "react-icons/ci";
import { Shield } from "lucide-react";
import { LogOut, Moon, Sun } from "lucide-react";
import { sileo } from "sileo";
import { useTheme } from "../hooks/useTheme";
import { getInitials } from "../lib/account";
import { useAccount } from "../hooks/accountContext";
import "../styles/leftNav.style.css";

interface LeftNavbarProps {
  activePage: string;
  setActivePage: (page: string) => void;
  mobileOpen: boolean;
  setMobileOpen: Dispatch<SetStateAction<boolean>>;
}

const NAV_ITEMS = [
  { page: "main", label: "Dashboard", icon: IoHomeOutline },
  { page: "device", label: "Devices", icon: MdOutlineBugReport },
  { page: "analytic", label: "Reports", icon: MdOutlineAnalytics },
  { page: "notification", label: "Notifications", icon: IoIosNotificationsOutline },
  { page: "setting", label: "Settings", icon: CiSettings },
  { page: "help", label: "Help & Support", icon: IoMdHelpCircleOutline },
];

export default function LeftNavbar({
  activePage,
  setActivePage,
  mobileOpen,
  setMobileOpen,
}: LeftNavbarProps) {
  const { isDark, toggleTheme } = useTheme();
  const { account, logOut } = useAccount();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);

  const handleNavigation = (page: string) => {
    setActivePage(page);
    setMobileOpen(false);
  };

  const handleLogOut = () => {
    if (loggingOut) return;
    setLoggingOut(true);
    logOut();
    sileo.info({ title: "Signed out", description: "You have been logged out of AgriSense." });
    navigate("/");
  };

  const itemClass = (page: string): string => {
    if (activePage === page) {
      return "w-full flex items-center gap-3 p-3 rounded-xl text-left transition-all bg-emerald-500/30 border border-emerald-400/40 font-semibold text-white min-w-0";
    }
    return "w-full flex items-center gap-3 p-3 rounded-xl text-left transition-all text-slate-300 hover:bg-white/10 min-w-0";
  };

  const isAdmin = String(account?.role || "").toLowerCase() === "admin";
  const renderNavButtons = () => (
    <div className="flex flex-col gap-2">
      {NAV_ITEMS.map(({ page, label, icon: Icon }) => (
        <button
          key={page}
          type="button"
          onClick={() => handleNavigation(page)}
          className={itemClass(page)}
        >
          <Icon className="text-xl shrink-0" />
          <span className="truncate">{label}</span>
        </button>
      ))}
      {isAdmin ? (
        <button type="button" onClick={() => handleNavigation("admin")} className={itemClass("admin")}> 
          <Shield className="h-5 w-5 shrink-0" />
          <span className="truncate">Admin Console</span>
        </button>
      ) : null}
    </div>
  );

  const renderBottomSection = () => (
    <div className="mt-4 border-t pt-4" style={{ borderColor: "var(--nav-border)" }}>
      <button
        type="button"
        onClick={toggleTheme}
        className="mb-2 flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3 text-left text-sm text-slate-200 transition hover:bg-white/10"
        aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      >
        {isDark ? <Sun className="text-lg text-amber-300 shrink-0" /> : <Moon className="text-lg text-emerald-300 shrink-0" />}
        <span>{isDark ? "Light theme" : "Dark theme"}</span>
      </button>

      <button
        type="button"
        onClick={() => handleNavigation("profile")}
        className={itemClass("profile")}
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-emerald-400/40 bg-emerald-500/30 text-sm font-bold">
          {getInitials(account?.fullName || "Admin")}
        </div>
        <div className="min-w-0 text-left text-sm">
          <p className="truncate font-medium">{account?.fullName || "Guest"}</p>
          <p className="truncate text-xs text-emerald-200/70">{account?.role || "User"}</p>
        </div>
      </button>

      <button
        type="button"
        onClick={handleLogOut}
        className="mt-2 flex w-full items-center gap-3 rounded-xl border border-red-400/20 bg-red-500/5 p-3 text-left text-sm text-red-200 transition hover:bg-red-500/15"
      >
        <LogOut className="text-lg shrink-0" />
        <span>Log out</span>
      </button>
    </div>
  );

  return (
    <>
      <div
        className="flex w-full shrink-0 flex-col border-b p-3 text-white md:hidden"
        style={{ background: "var(--nav-bg)", borderColor: "var(--nav-border)" }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <img src="/logo.png" alt="AgriSense logo" className="h-9 w-9 shrink-0 object-contain" />
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-base font-bold tracking-wide text-gray-100">AgriSense</span>
              <span className="truncate text-xs text-emerald-200/80">Smart Agriculture</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-xl p-2.5 text-slate-200 transition hover:bg-white/10"
              aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
            >
              {isDark ? <Sun className="text-lg text-amber-300" /> : <Moon className="text-lg text-emerald-300" />}
            </button>
            <button
              type="button"
              onClick={() => setMobileOpen((open) => !open)}
              className="rounded-xl p-2.5 text-slate-200 transition hover:bg-white/10"
              aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <IoClose className="text-xl" /> : <IoMenu className="text-xl" />}
            </button>
          </div>
        </div>

        {mobileOpen ? (
          <div className="mt-3 border-t pt-3" style={{ borderColor: "var(--nav-border)" }}>
            {renderNavButtons()}
            {renderBottomSection()}
          </div>
        ) : null}
      </div>

      <div
        className="hidden h-full w-64 shrink-0 flex-col overflow-y-auto overflow-x-hidden border-r p-4 text-white transition-colors duration-300 md:flex"
        style={{ background: "var(--nav-bg)", borderColor: "var(--nav-border)" }}
      >
        <div>
          <div className="mb-8 flex items-center gap-3 px-1">
            <img src="/logo.png" alt="AgriSense logo" className="h-10 w-10 shrink-0 object-contain" />
            <div className="flex min-w-0 flex-col">
              <span className="text-lg font-bold tracking-wide text-gray-100">AgriSense</span>
              <span className="text-xs text-emerald-200/80">Smart Agriculture</span>
            </div>
          </div>
          {renderNavButtons()}
        </div>

        {renderBottomSection()}
      </div>
    </>
  );
}
