import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type RefObject } from "react";
import { useIsRestoring, useQueryClient } from "@tanstack/react-query";
import { emitTrace, useLesson } from "../../../pattern-kit/bus";
import { useReducedMotion } from "../../../figures/kit/tape/useTape";
import { AppProviders } from "../example/app/providers";
import { SunnyPlaces } from "../example/components/SunnyPlaces";
import { clock, demoSnapshot, LATER_MS, reopen, restoreDone, setClient, setOnline, startDemo, subscribeDemo, type RestoreRecord } from "./demo";
import { watchEntries } from "./entry";
import { isPlay, runPlay } from "./play";
import "./server";
import { noteRoot, readScreen, resetScreen, traceCache } from "./tracing";
import "./preview.css";

const PLAY_DELAY_MS = 600;

watchEntries();

function Probe({ restore }: { readonly restore: RestoreRecord | null }) {
  const client = useQueryClient();
  const restoring = useIsRestoring();

  useEffect(() => traceCache(client, restore), [client]);

  useEffect(() => {
    if (restoring) return;
    restoreDone();
    setClient(client);
    return () => setClient(null);
  }, [client, restoring]);

  return null;
}

function useScreenReadout(host: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => readScreen(el));
    });
    observer.observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["data-ready"] });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [host]);
}

function OnlineSwitch({ online }: { readonly online: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={online} className="wb-switch" data-control="online" onClick={() => setOnline(!online)}>
      <span className="wb-switch-track" aria-hidden="true">
        <span className="wb-switch-thumb" />
      </span>
      <span>{online ? "Online" : "Offline"}</span>
    </button>
  );
}

const GHOST_ROWS = 8;

function Ghost({ rows }: { readonly rows: number }) {
  return (
    <div className="sunny is-ghost" aria-hidden="true">
      <div className="homes" />
      <div className="places-head" />
      <ol className="places">
        {Array.from({ length: rows }, (_, i) => (
          <li key={i} className="place" />
        ))}
      </ol>
    </div>
  );
}

export default function Preview() {
  const { step } = useLesson();
  const demo = useSyncExternalStore(subscribeDemo, demoSnapshot);
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [ghostRows, setGhostRows] = useState(GHOST_ROWS);
  useScreenReadout(host);

  useEffect(() => startDemo(), []);

  useEffect(() => {
    const el = root.current;
    const name = step.play;
    if (!el || !name || !isPlay(name)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void runPlay(name, { root: el, reduced, signal: controller.signal });
    }, PLAY_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [step.entry]);

  function open(skew: number, wipe: boolean): void {
    const shown = host.current?.querySelectorAll(".place").length ?? 0;
    if (shown > 0) setGhostRows(shown);
    resetScreen();
    const label = wipe ? "storage cleared, reopened" : skew > 0 ? "reopened 8 h later" : "reopened";
    noteRoot(emitTrace({ layer: "presentation", piece: "app", label, from: null }).id);
    void reopen({ skew, wipe });
  }

  function traceHome(event: MouseEvent<HTMLElement>): void {
    const id = (event.target as Element).closest<HTMLElement>("[data-home]")?.dataset.home;
    if (id) noteRoot(emitTrace({ layer: "presentation", piece: "list", label: `SunnyPlaces: home ${id}`, from: null }).id);
  }

  const busy = !demo.open;

  return (
    <div className="wb" ref={root}>
      <header className="wb-bar">
        <OnlineSwitch online={demo.online} />
        <div className="wb-group" role="group" aria-label="Reload">
          <button type="button" data-control="reload" aria-pressed={busy && demo.opening === 0} onClick={() => open(0, false)}>
            Reload
          </button>
          <button type="button" data-control="later" aria-pressed={busy && demo.opening > 0} onClick={() => open(LATER_MS, false)}>
            +8 h
          </button>
        </div>
        <button type="button" className="wb-clear" data-control="clear" onClick={() => open(0, true)}>
          Clear
        </button>
      </header>
      <div className={busy ? "wb-app is-closed" : "wb-app"} ref={host} onClickCapture={traceHome}>
        {demo.open ? (
          <AppProviders key={demo.mount} now={clock}>
            <Probe restore={demo.restore} />
            <SunnyPlaces />
          </AppProviders>
        ) : (
          <Ghost rows={ghostRows} />
        )}
      </div>
    </div>
  );
}
