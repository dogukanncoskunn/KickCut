import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

/*
 * The accent colour. Kick green is the default and the brand; the others are
 * alternatives for people who want the app to feel different. The values live
 * in styles.css as :root[data-accent=...] token overrides, so no component
 * knows which accent is running - this only records the choice and puts it on
 * <html>, the same way Theme.tsx does.
 */
export const ACCENTS = ["kick", "purple", "blue", "orange", "teal", "pink"] as const;
export type Accent = (typeof ACCENTS)[number];

/* The fill each swatch shows. Mirrors the dark-theme fills in styles.css. */
export const ACCENT_SWATCH: Record<Accent, string> = {
  kick: "#53fc18",
  purple: "#a78bfa",
  blue: "#60a5fa",
  orange: "#fb923c",
  teal: "#2dd4bf",
  pink: "#f472b6",
};

const STORAGE_KEY = "kickcut.accent";

const Ctx = createContext<{ accent: Accent; setAccent: (a: Accent) => void } | null>(null);

export function AccentProvider({ children }: { children: ReactNode }) {
  const [accent, setAccentState] = useState<Accent>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return (ACCENTS as readonly string[]).includes(saved ?? "") ? (saved as Accent) : "kick";
  });

  useEffect(() => {
    document.documentElement.dataset.accent = accent;
  }, [accent]);

  const value = useMemo(
    () => ({
      accent,
      setAccent: (next: Accent) => {
        localStorage.setItem(STORAGE_KEY, next);
        setAccentState(next);
      },
    }),
    [accent],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAccent() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAccent must be used inside <AccentProvider>");
  return ctx;
}
