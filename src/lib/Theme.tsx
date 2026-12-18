import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

/*
 * Dark or light, as an explicit choice - or "system", which follows the OS.
 *
 * Dark is the default because that is what the app was drawn against and what
 * sits next to a stream. The light theme exists because not every desk is a
 * dark room, and it is a real theme rather than an inversion: the tokens in
 * styles.css move, and no component knows which one is running.
 *
 * `theme` is always the resolved one (what is on screen); `preference` is what
 * was chosen, so "system" can be shown as selected while `theme` is concrete.
 *
 * The attribute goes on <html>, so the very first paint is already correct and
 * there is no flash of the wrong theme on startup.
 */
export type Theme = "dark" | "light";
export type ThemePreference = Theme | "system";

const STORAGE_KEY = "kickcut.theme";
const QUERY = "(prefers-color-scheme: light)";

const Ctx = createContext<{
  theme: Theme;
  preference: ThemePreference;
  setTheme: (t: ThemePreference) => void;
} | null>(null);

function stored(): ThemePreference {
  const saved = localStorage.getItem(STORAGE_KEY);
  return saved === "light" || saved === "system" ? saved : "dark";
}

function systemTheme(): Theme {
  return window.matchMedia?.(QUERY).matches ? "light" : "dark";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<ThemePreference>(stored);
  const [system, setSystem] = useState<Theme>(systemTheme);
  const theme = preference === "system" ? system : preference;

  useEffect(() => {
    const query = window.matchMedia?.(QUERY);
    if (!query) return;
    const onChange = () => setSystem(query.matches ? "light" : "dark");
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const value = useMemo(
    () => ({
      theme,
      preference,
      setTheme: (next: ThemePreference) => {
        localStorage.setItem(STORAGE_KEY, next);
        setPreference(next);
      },
    }),
    [theme, preference],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useTheme must be used inside <ThemeProvider>");
  return ctx;
}
