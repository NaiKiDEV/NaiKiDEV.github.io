import "./vertices.css";
import "./wireframe.css";
import { count, el, type InspectorView } from "../../shaders/inspector";
import { examine, type Examined } from "./run";

interface Shown {
  readonly x: Examined;
  readonly width: number;
  readonly height: number;
  readonly count: number;
  readonly instances: number;
  readonly cull: "back" | "front" | "none";
  readonly pick: readonly [number, number] | null;
  readonly screen: Float32Array;
}

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface Frame {
  readonly rect: Rect;
  readonly x0: number;
  readonly y0: number;
  readonly scale: number;
}

export function wireframeView(): InspectorView {
  let shown: Shown | null = null;
  let hinted = false;

  const root = el("div", "vw");
  const box = el("div", "vw-box");
  const canvas = el("canvas", "vw-canvas");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Wireframe of the triangles at the positions the vertex shader returned, and a magnified view around the picked triangle");
  const note = el("p", "vw-note");
  box.append(canvas, note);
  const foot = el("dl", "vx-foot vw-foot");
  const footValue = (label: string): HTMLElement => {
    const wrap = el("div");
    const dd = el("dd");
    wrap.append(el("dt", "", label), dd);
    foot.append(wrap);
    return dd;
  };
  const trianglesOut = footValue("Triangles");
  const pickedOut = footValue("Picked triangle");
  const copiesOut = footValue("Nearest vertex in the buffer");
  root.append(box, foot);

  function colors(): { cw: string; line: string; soft: string } {
    const s = getComputedStyle(root);
    const v = (name: string, fallback: string): string => s.getPropertyValue(name).trim() || fallback;
    return { cw: v("--cw-rgb", "79 208 234"), line: v("--line-strong", "#464c53"), soft: v("--text-soft", "#ece8df") };
  }

  function project(x: Examined, total: number): Float32Array {
    const out = new Float32Array(total * 2).fill(Number.NaN);
    const all = x.all;
    const plan = x.plan;
    if (!all || !plan) return out;
    const d = all.data;
    for (let i = 0; i < total; i++) {
      const b = (i * all.slots + plan.position) * 4;
      const w = d[b + 3]!;
      if (!(w > 0)) continue;
      out[i * 2] = d[b]! / w;
      out[i * 2 + 1] = d[b + 1]! / w;
    }
    return out;
  }

  function scene(g: CanvasRenderingContext2D, f: Frame, dpr: number, c: ReturnType<typeof colors>, zoomed: boolean): void {
    if (!shown) return;
    const { x, screen, width: W, height: H } = shown;
    const n = shown.count;
    const px = (i: number): [number, number] | null => {
      const nx = screen[i * 2]!;
      if (Number.isNaN(nx)) return null;
      const ny = screen[i * 2 + 1]!;
      return [f.rect.x + (((nx + 1) / 2) * W - f.x0) * f.scale, f.rect.y + (((1 - ny) / 2) * H - f.y0) * f.scale];
    };
    const tri = (path: Path2D, at: number): boolean => {
      const a = px(at);
      const b = px(at + 1);
      const e = px(at + 2);
      if (!a || !b || !e) return false;
      path.moveTo(a[0], a[1]);
      path.lineTo(b[0], b[1]);
      path.lineTo(e[0], e[1]);
      path.closePath();
      return true;
    };
    g.save();
    g.beginPath();
    g.rect(f.rect.x, f.rect.y, f.rect.w, f.rect.h);
    g.clip();
    const front = new Path2D();
    const back = new Path2D();
    for (let k = 0; k < shown.instances; k++) {
      for (let t = 0; t + 2 < n; t += 3) {
        const at = k * n + t;
        const a = px(at);
        const b = px(at + 1);
        const e = px(at + 2);
        if (!a || !b || !e) continue;
        const ccw = (b[0] - a[0]) * (e[1] - a[1]) - (e[0] - a[0]) * (b[1] - a[1]) < 0;
        const kept = shown.cull === "none" || (shown.cull === "back" ? ccw : !ccw);
        tri(kept ? front : back, at);
      }
    }
    g.lineWidth = dpr;
    g.strokeStyle = `rgb(${c.cw} / 0.09)`;
    g.stroke(back);
    g.strokeStyle = `rgb(${c.cw} / ${zoomed ? 0.55 : 0.42})`;
    g.stroke(front);
    const hit = x.hit;
    if (hit) {
      const base = hit.instance * n;
      const nearest = nearestCorner();
      const fan = new Path2D();
      for (const v of x.copies[nearest] ?? []) tri(fan, base + Math.floor(v / 3) * 3);
      g.lineWidth = (hinted ? 2.2 : 1.5) * dpr;
      g.strokeStyle = `rgb(${c.cw} / ${hinted ? 1 : 0.85})`;
      g.stroke(fan);
      const picked = new Path2D();
      if (tri(picked, base + hit.triangle * 3)) {
        g.fillStyle = `rgb(${c.cw} / 0.3)`;
        g.fill(picked);
        g.lineWidth = 1.5 * dpr;
        g.strokeStyle = `rgb(${c.cw})`;
        g.stroke(picked);
      }
      x.corners.forEach((p, i) => {
        const q = px(base + p.vertex);
        if (!q) return;
        const r = (i === nearest ? 3.5 : 2.5) * dpr;
        g.fillStyle = i === nearest ? `rgb(${c.cw})` : c.soft;
        g.fillRect(q[0] - r, q[1] - r, r * 2, r * 2);
      });
    }
    if (shown.pick) {
      const cx = f.rect.x + (shown.pick[0] + 0.5 - f.x0) * f.scale;
      const cy = f.rect.y + (shown.pick[1] + 0.5 - f.y0) * f.scale;
      const r = (zoomed ? Math.max(5, f.scale / 2) : 5) * dpr;
      g.lineWidth = dpr;
      g.strokeStyle = c.soft;
      g.strokeRect(cx - r, cy - r, r * 2, r * 2);
    }
    g.restore();
    g.lineWidth = dpr;
    g.strokeStyle = c.line;
    g.strokeRect(f.rect.x + dpr / 2, f.rect.y + dpr / 2, f.rect.w - dpr, f.rect.h - dpr);
  }

  function nearestCorner(): number {
    if (!shown || !shown.pick || !shown.x.hit) return 0;
    const { x, screen, width: W, height: H } = shown;
    const base = x.hit!.instance * shown.count;
    let best = Infinity;
    let nearest = 0;
    x.corners.forEach((p, i) => {
      const nx = screen[(base + p.vertex) * 2]!;
      const ny = screen[(base + p.vertex) * 2 + 1]!;
      if (Number.isNaN(nx)) return;
      const d = (((nx + 1) / 2) * W - shown!.pick![0] - 0.5) ** 2 + (((1 - ny) / 2) * H - shown!.pick![1] - 0.5) ** 2;
      if (d < best) {
        best = d;
        nearest = i;
      }
    });
    return nearest;
  }

  function focusArea(): { cx: number; cy: number; span: number } | null {
    if (!shown) return null;
    const { x, screen, width: W, height: H } = shown;
    const toPx = (i: number): [number, number] | null => {
      const nx = screen[i * 2]!;
      if (Number.isNaN(nx)) return null;
      return [((nx + 1) / 2) * W, ((1 - screen[i * 2 + 1]!) / 2) * H];
    };
    if (x.hit) {
      const base = x.hit.instance * shown.count;
      const pts = x.corners.map((p) => toPx(base + p.vertex)).filter((p): p is [number, number] => p !== null);
      if (pts.length) {
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
        const c = pts[nearestCorner()] ?? pts[0]!;
        return { cx: c[0], cy: c[1], span: Math.min(Math.max(extent * 4, 24), Math.min(W, H)) };
      }
    }
    if (shown.pick) return { cx: shown.pick[0] + 0.5, cy: shown.pick[1] + 0.5, span: 40 };
    return null;
  }

  function draw(): void {
    const rect = box.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(rect.width * dpr));
    const ch = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const g = canvas.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, cw, ch);
    if (!shown) return;
    const c = colors();
    const { width: W, height: H } = shown;
    const gap = 12 * dpr;
    const side = cw > ch * 1.5;
    const fullBox: Rect = side ? { x: 0, y: 0, w: Math.min(cw * 0.5, (ch * W) / H), h: ch } : { x: 0, y: 0, w: cw, h: (ch - gap) / 2 };
    const s = Math.min(fullBox.w / W, fullBox.h / H);
    const full: Frame = { rect: { x: fullBox.x, y: side ? Math.round((ch - H * s) / 2) : fullBox.y, w: W * s, h: H * s }, x0: 0, y0: 0, scale: s };
    const zoomRect: Rect = side
      ? { x: full.rect.w + gap, y: 0, w: cw - full.rect.w - gap, h: ch }
      : { x: 0, y: full.rect.h + gap, w: cw, h: ch - full.rect.h - gap };
    scene(g, full, dpr, c, false);
    const area = focusArea();
    if (!area || zoomRect.w < 20 || zoomRect.h < 20) return;
    const zs = Math.min(zoomRect.w, zoomRect.h) / area.span;
    const zoom: Frame = { rect: zoomRect, x0: area.cx - zoomRect.w / zs / 2, y0: area.cy - zoomRect.h / zs / 2, scale: zs };
    scene(g, zoom, dpr, c, true);
    g.lineWidth = dpr;
    g.strokeStyle = c.soft;
    g.strokeRect(full.rect.x + zoom.x0 * s, full.rect.y + zoom.y0 * s, (zoomRect.w / zs) * s, (zoomRect.h / zs) * s);
  }

  return {
    id: "wireframe",
    label: "Wireframe",
    mount(target) {
      target.append(root);
      new ResizeObserver(() => draw()).observe(box);
    },
    async inspect(probe) {
      const x = await examine(probe, { all: true, detail: false });
      const s = probe.program.scene;
      const n = probe.mesh?.count ?? 0;
      shown = { x, width: probe.width, height: probe.height, count: n, instances: s.instances, cull: s.cull, pick: probe.pick, screen: project(x, n * s.instances) };
      trianglesOut.textContent = count(Math.floor(n / 3) * s.instances);
      const hit = x.hit;
      pickedOut.textContent = hit ? (s.instances > 1 ? `${hit.triangle}, instance ${hit.instance}` : `${hit.triangle}`) : "-";
      const k = nearestCorner();
      const v = x.corners[k]?.vertex;
      const copies = x.copies[k]?.length ?? 0;
      copiesOut.textContent = v === undefined ? "-" : copies > 1 ? `${v}, ${copies} times` : `${v}, once`;
      note.textContent = !x.plan || !x.all ? "This vertex shader can't be run on its own for inspection." : "";
      draw();
    },
    clear() {
      shown = null;
      trianglesOut.textContent = "-";
      pickedOut.textContent = "-";
      copiesOut.textContent = "-";
      note.textContent = "";
      draw();
    },
    focus(ids, on) {
      if (ids.includes("vx:copies")) {
        hinted = on;
        draw();
      }
    },
  };
}
