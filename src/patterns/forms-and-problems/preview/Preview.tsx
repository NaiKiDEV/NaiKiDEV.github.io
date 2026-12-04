import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { useLesson } from "../../../pattern-kit/bus";
import { useReducedMotion } from "../../../figures/kit/tape/useTape";
import { DeliveryForm } from "../example/presentation/DeliveryForm";
import { watchEntries } from "./entry";
import { isPlay, runPlay } from "./play";
import { demoSnapshot, resetForm, setAreaUp, subscribeDemo } from "./server";
import { noteSubmit, readScreen, resetTracing } from "./tracing";
import "./preview.css";

const PLAY_DELAY_MS = 600;

watchEntries();

function useScreenReadout(host: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const observer = new MutationObserver(() => readScreen(el));
    observer.observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["disabled"] });
    return () => observer.disconnect();
  }, [host]);
}

function AreaSwitch({ up }: { readonly up: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={up} className="fp-switch" onClick={() => setAreaUp(!up)}>
      <span className="fp-switch-label">Postcode service</span>
      <span className="fp-switch-track" aria-hidden="true">
        <span className="fp-switch-thumb" />
      </span>
    </button>
  );
}

export default function Preview() {
  const { step } = useLesson();
  const demo = useSyncExternalStore(subscribeDemo, demoSnapshot);
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  useScreenReadout(host);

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

  function reset(): void {
    resetTracing();
    resetForm();
  }

  return (
    <div className="fp" ref={root}>
      <header className="fp-head">
        <span className="fp-brand">Delivery</span>
        <AreaSwitch up={demo.areaUp} />
        <button type="button" className="fp-reset" onClick={reset}>
          Reset
        </button>
      </header>
      <div className="fp-main">
        <div
          className="fp-form"
          ref={host}
          onSubmitCapture={() => {
            if (host.current) noteSubmit(host.current);
          }}
        >
          <DeliveryForm key={demo.formVersion} />
        </div>
      </div>
    </div>
  );
}
