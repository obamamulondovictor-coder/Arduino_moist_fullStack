import { useEffect } from "react";
import { sileo, Toaster } from "sileo";
import { useTheme } from "../hooks/useTheme";

export default function ThemeMode() {
  const { isDark, toggleTheme } = useTheme();

  useEffect(() => {
    sileo.action({
      title: "Theme Preferences",
      description: "Switch between light and dark mode.",
      fill: isDark ? "#0f172a" : "#ffffff",
      styles: {
        title: isDark ? "text-white!" : "text-gray-900!",
        description: isDark ? "text-white/75!" : "text-gray-600!",
      },
      button: {
        title: isDark ? " Switch to Light" : " Switch to Dark",
        onClick: toggleTheme,
      },
    });
  }, [isDark, toggleTheme]);

  return <Toaster position="bottom-right" />;
}
