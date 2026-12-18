import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { useT } from "../i18n";
import { isActive, JobCard } from "../panes/JobCard";
import { api } from "./api";
import { useConfirmedCancel, useQueue } from "./Queue";
import { Icon } from "./ui";

/*
 * The running download, following you around the app.
 *
 * Starting a download and then navigating away used to put it out of sight, so
 * pausing it meant finding your way back to the tab it lived on. This is the
 * same card, floating - the way a video keeps playing in a corner when you
 * scroll past it - and it is draggable because wherever it defaults to will be
 * over something someone wants to read.
 *
 * It is the only place the queue lives. It used to be a rail down the right of
 * the Download screen as well, which meant the same job appeared in two
 * different shapes depending on which tab you were on, and adding one shoved
 * the form sideways to make room.
 *
 * It sits bottom left by default because that corner is otherwise dead space -
 * every pane's content hangs from the top - and because arriving there reads as
 * docked rather than as something that slid in over what you were reading. It
 * is still draggable; the position is remembered once it has been moved.
 */
const POSITION_KEY = "kickcut.floating";
const MARGIN = 12;

type Point = { x: number; y: number };

export function FloatingDownload({ enabled = true }: { enabled?: boolean }) {
  const t = useT();
  const { jobs, pause, resume } = useQueue();
  const cancel = useConfirmedCancel();
  const [collapsed, setCollapsed] = useState(false);
  // True while the panel is living in a window of its own. Two copies of the
  // same card, one inside the app and one floating over everything else,
  // would be the confusion this whole feature exists to remove.
  const [detached, setDetached] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const grab = useRef<Point | null>(null);

  const [at, setAt] = useState<Point | null>(() => {
    try {
      const saved = localStorage.getItem(POSITION_KEY);
      return saved ? (JSON.parse(saved) as Point) : null;
    } catch {
      return null;
    }
  });

  // Dragging is tracked on the window: a pointer moving faster than React
  // re-renders would otherwise slip off the panel and strand the drag.
  const onMove = useCallback((e: PointerEvent) => {
    if (!grab.current || !panel.current) return;
    const box = panel.current.getBoundingClientRect();
    const next = {
      x: Math.min(
        Math.max(MARGIN, e.clientX - grab.current.x),
        window.innerWidth - box.width - MARGIN,
      ),
      y: Math.min(
        Math.max(MARGIN, e.clientY - grab.current.y),
        window.innerHeight - box.height - MARGIN,
      ),
    };
    setAt(next);
  }, []);

  useEffect(() => {
    const stop = () => {
      if (!grab.current) return;
      grab.current = null;
      setAt((current) => {
        if (current) localStorage.setItem(POSITION_KEY, JSON.stringify(current));
        return current;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [onMove]);

  useEffect(() => {
    void api.miniOpen().then(setDetached).catch(() => {});
    const stop = listen<boolean>("mini", (e) => setDetached(e.payload));
    return () => {
      void stop.then((off) => off());
    };
  }, []);

  // A window that shrank can leave a saved position off-screen.
  useEffect(() => {
    const clamp = () => {
      const box = panel.current?.getBoundingClientRect();
      if (!box) return;
      setAt((current) =>
        current
          ? {
              x: Math.min(current.x, Math.max(MARGIN, window.innerWidth - box.width - MARGIN)),
              y: Math.min(current.y, Math.max(MARGIN, window.innerHeight - box.height - MARGIN)),
            }
          : current,
      );
    };
    window.addEventListener("resize", clamp);
    return () => window.removeEventListener("resize", clamp);
  }, []);

  // Nothing to follow you around on the screen that already shows the queue in
  // full; there it would be a second copy of the same card.
  const job = jobs.find(isActive);
  if (!job || !enabled || detached) return null;

  return (
    <div
      ref={panel}
      className="fixed z-40 w-[22rem] max-w-[calc(100vw-1.5rem)]"
      style={at ? { left: at.x, top: at.y } : { left: "1rem", bottom: "2.25rem" }}
    >
      <div className="slide-up overflow-hidden rounded-md border border-line bg-surface shadow-lg shadow-black/30">
        <div
          onPointerDown={(e) => {
            const box = panel.current?.getBoundingClientRect();
            if (!box) return;
            grab.current = { x: e.clientX - box.left, y: e.clientY - box.top };
            // Once dragged, the panel is positioned rather than anchored.
            setAt({ x: box.left, y: box.top });
          }}
          className="flex cursor-grab touch-none select-none items-center justify-between gap-2 border-b border-line bg-raised px-3 py-1.5 active:cursor-grabbing"
        >
          <span className="flex items-center gap-2 text-small font-medium text-muted">
            <span className="dot-running size-1.5 rounded-full bg-kick" />
            {t("queue.floating")}
          </span>
          <span className="flex items-center gap-0.5">
            {/*
              Out of the app altogether. The panel can already be dragged
              anywhere inside KickCut, which is no use at all when KickCut is
              the window behind the one you are working in.
            */}
            <button
              type="button"
              onClick={() => {
                // Set here as well as on the event, because this side already
                // knows: it is the one asking. The event is what brings the
                // panel back when the window is closed from over there.
                setDetached(true);
                void api.openMini().catch(() => setDetached(false));
              }}
              title={t("queue.detach")}
              aria-label={t("queue.detach")}
              className="grid size-5 place-items-center rounded text-muted transition-colors hover:bg-surface hover:text-body"
            >
              <Icon name="detach" className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-label={t("queue.floating")}
              className="grid size-5 place-items-center rounded text-muted transition-colors hover:bg-surface hover:text-body"
            >
              <Icon name="chevron" className={"size-3.5 " + (collapsed ? "-rotate-90" : "rotate-90")} />
            </button>
          </span>
        </div>

        {!collapsed ? (
          <div className="p-2">
            <JobCard job={job} onPause={pause} onResume={resume} onCancel={cancel} compact />
          </div>
        ) : null}
      </div>
    </div>
  );
}
