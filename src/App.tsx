import { useEffect, useState } from "react";
import { LOCALES, LOCALE_NAMES, useLocale, useT } from "./i18n";
import type { Locale } from "./i18n";
import { ErrorBoundary } from "./lib/ErrorBoundary";
import { FloatingDownload } from "./lib/FloatingDownload";
import { useSelection } from "./lib/Selection";
import { useTheme } from "./lib/Theme";
import { UpdateNotice } from "./lib/Updater";
import { Dropdown, Icon, Note } from "./lib/ui";
import { Library } from "./panes/Library";
import { Download } from "./panes/Download";
import { Downloads } from "./panes/Downloads";
import { Settings } from "./panes/Settings";
import type { MessageKey } from "./i18n/en";
import mark from "./assets/mark.png";

/*
 * Four screens, one useState. There is no router because there are no URLs
 * worth addressing in a desktop tool, and no state library because the only
 * things shared across panes are the selected broadcast and the job queue,
 * which have a small context each.
 */
type TabId = "library" | "download" | "downloads" | "settings";

/*
 * Navigation is a row, not a column.
 *
 * A sidebar spent thirteen rem of every screen on four words, and the panes
 * paid for it by growing downwards - a narrow column of content with wide empty
 * margins either side and a scrollbar doing work the width should have done.
 * In the header the tabs cost nothing horizontally and no extra height either,
 * because the logo and the two controls were already on that row.
 */
const TABS: { id: TabId; label: MessageKey; title: MessageKey; width: string }[] = [
  // The wide panes are capped only so text never runs edge to edge on a very
  // wide monitor; below that they use whatever the window gives them.
  { id: "library", label: "nav.library", title: "pane.library.title", width: "112rem" },
  { id: "download", label: "nav.download", title: "pane.setup.title", width: "112rem" },
  { id: "downloads", label: "nav.downloads", title: "pane.downloads.title", width: "84rem" },
  { id: "settings", label: "nav.settings", title: "pane.settings.title", width: "84rem" },
];

export function App() {
  const t = useT();
  const [tab, setTab] = useState<TabId>("library");
  const { vods } = useSelection();

  // Committing to a broadcast is the start of setting up a download, so it
  // moves there rather than leaving the user to notice a tab has become
  // useful. Keyed on the uuids rather than the array, which is a fresh object
  // on every render and would fire this on each one.
  const picked = vods.map((v) => v.uuid).join();
  useEffect(() => {
    if (picked) setTab("download");
  }, [picked]);

  return (
    <div className="flex h-full flex-col bg-ink">
      {/*
        One strip: the wordmark, the tabs, and the two preferences that belong
        to the whole window. The tabs carry words only - four short nouns do not
        need an icon each - and the active one is marked by a 2px accent rule
        that sits on the strip's own bottom hairline.

        Language lives here rather than in Settings. It is the one preference
        someone may need on any screen - most often because the screen they are
        looking at is in the wrong language.
      */}
      <header className="flex h-12 shrink-0 items-stretch gap-8 border-b border-line bg-ink px-6">
        <div className="flex items-center">
          <Wordmark />
        </div>
        <nav className="flex min-w-0 flex-1 items-stretch gap-1">
          {TABS.map((x) => {
            const on = x.id === tab;
            return (
              <button
                key={x.id}
                type="button"
                onClick={() => setTab(x.id)}
                aria-current={on ? "page" : undefined}
                className={
                  "relative flex shrink-0 items-center px-3 text-body transition-colors duration-90 " +
                  (on ? "font-medium text-body" : "text-muted hover:text-body")
                }
              >
                <span>{t(x.label)}</span>
                <span
                  className={
                    "absolute inset-x-3 -bottom-px h-0.5 bg-kick transition-opacity duration-150 " +
                    (on ? "opacity-100" : "opacity-0")
                  }
                />
              </button>
            );
          })}
        </nav>
        <div className="flex items-center gap-1">
          {/* In the header, not pinned over the window: a fixed corner mark sat on top of the timeline and the settings rows. */}
          <span className="mr-3 font-mono text-mini text-faint select-none">{t("app.madeBy")}</span>
          <LanguagePicker />
          <ThemeSwitch />
        </div>
      </header>

      <main className="min-w-0 flex-1 overflow-y-auto">
        {/*
          Every pane stays mounted and the inactive ones are hidden. Unmounting
          threw away their state, so switching tabs mid-setup wiped the quality,
          the range and the folder you had just chosen - and a channel you had
          searched for. Hiding costs one hidden subtree and keeps all of it.
        */}
        {TABS.map((pane) => (
          <div
            key={pane.id}
            className={
              "mx-auto flex flex-col gap-8 px-8 pt-8 pb-12" +
              (pane.id === tab ? " pane-in" : "")
            }
            style={pane.id === tab ? { maxWidth: pane.width } : { display: "none" }}
          >
            <h1 className="page-title">{t(pane.title)}</h1>
            <ErrorBoundary
              fallback={(message) => (
                <Note kind="error">
                  <p className="font-medium">{t("error.boundary")}</p>
                  <p className="mt-1 font-mono text-small opacity-80">{message}</p>
                </Note>
              )}
            >
              {pane.id === "library" ? <Library /> : null}
              {pane.id === "download" ? <Download /> : null}
              {pane.id === "downloads" ? <Downloads /> : null}
              {pane.id === "settings" ? <Settings /> : null}
            </ErrorBoundary>
          </div>
        ))}
      </main>

      {/* The queue follows you everywhere except the screen that already has it. */}
      <FloatingDownload enabled={tab !== "download"} />
      <UpdateNotice />
    </div>
  );
}

/* The app icon sits on its own green tile, so one file serves both themes; the name is live text. */
function Wordmark() {
  const t = useT();
  return (
    <span className="flex shrink-0 select-none items-center gap-2">
      <img src={mark} alt="" className="size-6" draggable={false} />
      <span className="text-body font-semibold tracking-tight">{t("app.name")}</span>
    </span>
  );
}

/* One 32px icon that shows the theme currently on; a click switches to the other. */
function ThemeSwitch() {
  const t = useT();
  const { theme, setTheme } = useTheme();
  const dark = theme === "dark";
  const next = dark ? "light" : "dark";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      onClick={() => setTheme(next)}
      title={t(`theme.${next}`)}
      aria-label={t(`theme.${next}`)}
      className="grid size-8 shrink-0 place-items-center rounded-md text-muted transition-[color,background-color,transform] duration-90 hover:bg-raised hover:text-body active:scale-[0.97]"
    >
      <Icon name={dark ? "moon" : "sun"} className="size-4" />
    </button>
  );
}

function LanguagePicker() {
  const t = useT();
  const { locale, setLocale } = useLocale();
  return (
    <Dropdown
      value={locale}
      options={LOCALES.map((l) => ({ value: l, label: LOCALE_NAMES[l] }))}
      onChange={(next) => setLocale(next as Locale)}
      ariaLabel={t("settings.language")}
      className="h-8 w-[6.5rem] border-transparent bg-transparent text-small hover:border-line"
    />
  );
}
