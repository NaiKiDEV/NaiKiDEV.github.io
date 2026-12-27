import { measureInk } from "./halftone.ts";
import type { Mistake } from "./mistakes.ts";
import { fitCanvas } from "./paint.ts";
import { drawPlot, plotLayout, type Point } from "./plot-draw.ts";
import { drawStage, paintInk, stageLayout, type Scene } from "./stage-draw.ts";
import { sweep } from "./sweep.ts";
import { between, frameFor, type Frame, type Settings } from "./tone.ts";
import { easeInOut, play, type Stop } from "./tween.ts";

const MORPH_MS = 520;
const BUILD_MS = 1100;
const SMALL_TONE = 0.05;
const SMALL_ANGLE = (6 * Math.PI) / 180;
const SWEEP_DELAY = 60;

export interface ToneProps {
  readonly settings: Settings;
  readonly mistake: Mistake | null;
  readonly focus: string | null;
}

export interface ToneView {
  update(props: ToneProps): void;
  reveal(): void;
  resize(): void;
  dispose(): void;
}

interface Options {
  readonly stage: HTMLCanvasElement;
  readonly plot: HTMLCanvasElement;
  readonly still: () => boolean;
  readonly onDrawn: (drawn: number) => void;
}

const isSmall = (from: Frame, to: Frame): boolean =>
  from.outline === to.outline &&
  from.ratio === to.ratio &&
  from.turn === to.turn &&
  from.edges === to.edges &&
  Math.abs(from.tone - to.tone) < SMALL_TONE &&
  Math.abs(from.angle - to.angle) < SMALL_ANGLE;

export function createToneView({ stage, plot, still, onDrawn }: Options): ToneView {
  const ink = document.createElement("canvas");
  let props: ToneProps | null = null;
  let shown: Frame | null = null;
  let target: Frame | null = null;
  let curve: readonly Point[] = [];
  let hidden = true;
  let stop: Stop = () => {};
  let stopSweep: Stop = () => {};
  let timer = 0;

  const side = (): number => stage.clientHeight;

  function sceneOf(frame: Frame, settled: boolean): Scene | null {
    return props && { frame, shape: props.settings.shape, mistake: props.mistake, focus: props.focus, settled };
  }

  function drawPlotNow(): void {
    const scene = shown && sceneOf(shown, shown === target);
    if (!scene || plot.clientWidth === 0) return;
    const { clientWidth: width, clientHeight: height } = plot;
    drawPlot(fitCanvas(plot, width, height), plotLayout(width, height), scene, curve);
  }

  function draw(): void {
    const scene = shown && sceneOf(shown, shown === target);
    if (!scene || stage.clientWidth === 0) return;
    const { clientWidth: width, clientHeight: height } = stage;
    paintInk(fitCanvas(ink, side(), side(), true), side(), scene);
    drawStage(fitCanvas(stage, width, height), ink, stageLayout(width, height), scene);
    drawPlotNow();
  }

  function measured(frame: Frame): number {
    const scene = sceneOf(frame, true);
    if (!scene) return 0;
    const ctx = fitCanvas(ink, side(), side(), true);
    paintInk(ctx, side(), scene);
    return measureInk(ctx);
  }

  function aim(): Frame | null {
    if (!props || side() === 0) return null;
    const frame = frameFor(props.settings, props.mistake, 0);
    const drawn = measured(frame);
    onDrawn(drawn);
    return { ...frame, drawn };
  }

  function go(from: Frame, to: Frame, ms: number, linear = false): void {
    stop();
    target = to;
    stop = play(still() ? 0 : ms, (t) => {
      shown = between(from, to, linear ? t : easeInOut(t));
      draw();
    });
  }

  function resweep(delay: number): void {
    window.clearTimeout(timer);
    stopSweep();
    if (!props) return;
    const { settings, mistake } = props;
    timer = window.setTimeout(() => {
      stopSweep = sweep(settings.shape, (settings.degrees * Math.PI) / 180, mistake, curve, (next) => {
        curve = next;
        drawPlotNow();
      });
    }, delay);
  }

  return {
    update(next) {
      const before = props;
      props = next;
      if (hidden) return;
      const { settings, mistake, focus } = next;
      const rule = before?.mistake !== mistake || before.settings.shape !== settings.shape || before.settings.degrees !== settings.degrees;
      if (rule) resweep(SWEEP_DELAY);
      if (before && before.settings === settings && before.mistake === mistake) {
        if (before.focus !== focus) draw();
        return;
      }
      const to = aim();
      if (!to) return;
      const from = shown ?? to;
      if (mistake === "no-moveto" && before?.mistake !== mistake) go({ ...to, built: 0, drawn: from.drawn }, to, BUILD_MS, true);
      else go(from, to, isSmall(from, to) ? 0 : MORPH_MS);
    },
    reveal() {
      if (!hidden) return;
      hidden = false;
      const to = aim();
      if (!to) return;
      go({ ...to, tone: 0, drawn: 0 }, to, MORPH_MS * 1.5);
      resweep(0);
    },
    resize() {
      if (hidden) return;
      const to = aim();
      if (!to) return;
      stop();
      target = to;
      shown = to;
      draw();
    },
    dispose() {
      stop();
      stopSweep();
      window.clearTimeout(timer);
    },
  };
}
