import { svg } from "../kit/sheets";

const LARGEST = 20;
const AISLE = 0.7;

interface SeatsSize {
  readonly pitch: number;
  readonly w: number;
  readonly h: number;
}

function columns(row: string): number {
  return [...row].reduce((sum, c) => sum + (c === " " ? AISLE : 1), 0);
}

export function seatsSize(rows: readonly string[], w: number, h: number): SeatsSize {
  const across = Math.max(1, ...rows.map(columns));
  const pitch = Math.max(4, Math.min(LARGEST, w / across, h / Math.max(1, rows.length)));
  return { pitch, w: pitch * across, h: pitch * rows.length };
}

export function drawSeats(host: SVGGElement, rows: readonly string[], left: number, top: number, pitch: number, before?: readonly string[]): void {
  const side = Math.round(pitch - 3.5);
  const paths = { free: "", sold: "", held: "" };
  const rings: SVGRectElement[] = [];
  rows.forEach((row, r) => {
    let x = left;
    for (const [i, c] of [...row].entries()) {
      if (before && c === "h" && before[r]?.[i] !== "h") rings.push(svg("rect", { x: Math.round(x) - 4, y: Math.round(top + r * pitch) - 4, width: side + 9, height: side + 9, rx: 2 }));
      if (c === " ") {
        x += pitch * AISLE;
        continue;
      }
      const at = `M${Math.round(x) + 0.5} ${Math.round(top + r * pitch) + 0.5}h${side}v${side}h${-side}Z`;
      if (c === "h") paths.held += at;
      else if (c === "s") paths.sold += at;
      else paths.free += at;
      x += pitch;
    }
  });
  const free = svg("path", { d: paths.free });
  free.style.fill = "none";
  free.style.stroke = "rgb(236 232 223 / 0.5)";
  const sold = svg("path", { d: paths.sold, fill: "url(#bp-dots-muted)" });
  sold.style.stroke = "rgb(236 232 223 / 0.16)";
  const held = svg("path", { d: paths.held });
  held.dataset.tone = "write";
  held.style.fill = "var(--tone)";
  held.style.stroke = "var(--tone)";
  host.append(free, sold, held, ...rings);
  for (const ring of rings) {
    ring.dataset.tone = "write";
    ring.style.fill = "none";
    ring.style.stroke = "var(--tone)";
    ring.animate([{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }], { duration: 1200, easing: "ease-out" }).onfinish = () => ring.remove();
  }
}
