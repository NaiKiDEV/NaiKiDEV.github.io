import type { DrawPart } from "../kit/types";
import { CHAR, INK, Pen } from "../kit/pen";
import { SEAT, SEATS, type Raw } from "./model";
import { SEED } from "./seed";
import { fmt, type World } from "./world";

interface State {
  readonly end: number;
  readonly from: number;
  readonly at: number;
  readonly flags: readonly { readonly name: string; readonly at: number; readonly moving: boolean }[];
}

const LEFT = 27;
const FLAG = 13;
const TOTAL = SEED.events.length;
const LANE = SEATS.indexOf(SEAT);
const PLACES = SEED.events.flatMap((e, i) => (e.stream === SEAT ? [i + 1] : []));
const INKS: Readonly<Record<Raw["type"], number>> = { SeatHeld: 70, HoldExpired: 70, SeatSold: 160, SeatRefunded: 255 };
const pictures = new Map<string, Promise<string>>();

function shade(cols: number, lines: number): ImageData {
  const image = new ImageData(cols, lines);
  const pixels = image.data;
  const rows = new Map(SEATS.map((seat, i) => [seat, Math.floor((i / SEATS.length) * lines) * cols]));
  for (let i = 0; i < TOTAL; i++) {
    const { stream, raw } = SEED.events[i]!;
    const at = (rows.get(stream)! + Math.floor((i / TOTAL) * cols)) * 4;
    pixels[at] = 236;
    pixels[at + 1] = 232;
    pixels[at + 2] = 223;
    pixels[at + 3] = Math.min(255, pixels[at + 3]! + INKS[raw.type]);
  }
  return image;
}

function render(w: number, h: number): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * 2);
  canvas.height = h * 2;
  canvas.getContext("2d", { willReadFrequently: true })!.putImageData(shade(canvas.width, canvas.height), 0, 0);
  return new Promise((done) => canvas.toBlob((blob) => done(blob ? URL.createObjectURL(blob) : "")));
}

function fill(image: SVGImageElement, w: number, h: number): void {
  const key = `${Math.round(w)}x${h}`;
  if (image.dataset.size === key) return;
  image.dataset.size = key;
  const picture = pictures.get(key) ?? render(w, h);
  pictures.set(key, picture);
  void picture.then((url) => {
    if (image.dataset.size === key) image.setAttribute("href", url);
  });
}

function draw(host: SVGGElement, w: number, h: number, s: State, before: State | undefined): void {
  const pen = Pen.on(host, !before);
  const field = h - FLAG * s.flags.length;
  const span = w - LEFT;
  const x = (position: number): number => LEFT + (Math.min(position, TOTAL) / TOTAL) * span;
  fill(pen.put("all", "image", { x: LEFT, y: 0, width: span, height: field, preserveAspectRatio: "none" }), span, field);
  const y = ((LANE + 0.5) / SEATS.length) * field;
  pen.put("name", "text", { x: 0, y: y + 4 }, SEAT);
  pen.put("lane", "rect", { x: LEFT, y: y - 1.5, width: span, height: 3, style: "fill:var(--bg);opacity:0.75" });
  let rest = "";
  let read = "";
  PLACES.forEach((p, i) => {
    const mark = `M${x(p).toFixed(1)} ${(y - 1.5).toFixed(1)}v3`;
    if (i >= s.from && i < s.at) read += mark;
    else rest += mark;
  });
  pen.put("rest", "path", { d: rest, style: `stroke:${INK.text};stroke-width:0.9;opacity:0.8` });
  pen.put("read", "path", { d: read, style: `stroke:${INK.read};stroke-width:1.1` });
  pen.title("title", LEFT, field + FLAG * s.flags.length - 2, w < 400 ? "All streams" : `All ${SEATS.length} streams by position`);
  s.flags.forEach((flag, i) => {
    const at = x(flag.at);
    const top = field + FLAG * i;
    const label = `${flag.name} at ${fmt(flag.at)}`;
    const left = at - LEFT > label.length * CHAR + 11;
    const key = `flag${i}`;
    if (flag.moving) pen.put(`${key}-swept`, "rect", { x: LEFT, y: 0, width: Math.max(0, at - LEFT), height: field, style: `fill:${INK.event};opacity:0.16` });
    const g = pen.put(key, "g", { transform: `translate(${at} 0)` });
    const inner = Pen.on(g);
    inner.put("line", "path", { d: `M0 ${flag.moving ? 0 : field - 4}V${top + 5}`, style: `stroke:${INK.event};stroke-width:${flag.moving ? 1.6 : 1}` });
    inner.put("foot", "circle", { cx: 0, cy: top + 7, r: 2.6, style: `fill:${flag.at < s.end ? "var(--bg)" : INK.event};stroke:${INK.event}` });
    inner.text("label", left ? -8 : 8, top + 11, label, "event", left);
    inner.finish();
    const old = before?.flags[i];
    if (old && old.at !== flag.at && old.name === flag.name) pen.move(g, [{ transform: `translate(${x(old.at)}px, 0px)` }, { transform: `translate(${at}px, 0px)` }], { duration: 260, easing: "ease-out" });
  });
  pen.finish();
}

export function streams(w: World, field: number): DrawPart {
  const { shown, scan, next } = w;
  const state: State = {
    end: w.log.position,
    from: scan ? 0 : (shown?.from ?? 0),
    at: scan ? scan.at : (shown?.at ?? 0),
    flags: [next ? { name: "new seat map", at: next.at, moving: true } : { name: "seat map", at: w.mapped.at, moving: false }, { name: "refunds", at: w.refunded.at, moving: false }],
  };
  return { kind: "draw", id: "streams", h: field + FLAG * 2, state, draw: (host, width, height, before) => draw(host, width, height, state, before as State | undefined) };
}
