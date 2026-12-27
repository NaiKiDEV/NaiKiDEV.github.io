import { boxIn, drawLeads, textIn, type Box, type Lead } from "../kit/leaders.ts";
import { fan, type Point } from "../kit/wires.ts";
import { TYPE_ROLES, type Spacing } from "./scales.ts";

interface Band {
  readonly id: string;
  readonly rects: readonly Box[];
  readonly line?: string;
  readonly at: Point;
}

const NS = "http://www.w3.org/2000/svg";

const span = (left: number, top: number, right: number, bottom: number): Box => ({
  left,
  top,
  right,
  bottom,
  midX: (left + right) / 2,
  midY: (top + bottom) / 2,
  width: Math.max(0, right - left),
  height: Math.max(0, bottom - top),
});

function read(sheet: HTMLElement, sp: Spacing) {
  const host = sheet.getBoundingClientRect();
  const find = (selector: string) => boxIn(host, sheet.querySelector(selector));
  const card = find("[data-screen]");
  const body = find("[data-stack]");
  const button = find("[data-button]");
  if (!card || !body || !button) return null;
  const now = getComputedStyle(sheet.querySelector("[data-stack]") as Element);
  const pad = parseFloat(now.paddingTop) || sp.inset;
  const blocks = [...(sheet.querySelector("[data-stack]")?.children ?? [])].map((el) => boxIn(host, el)).filter((b) => b !== null);
  const rows = [...sheet.querySelectorAll(".fd-sc-row")].map((el) => ({ box: boxIn(host, el), pad: parseFloat(getComputedStyle(el).paddingTop) })).filter((r) => r.box !== null);
  const inner = getComputedStyle(sheet.querySelector("[data-button]") as Element);
  const [padX, padY] = [parseFloat(inner.paddingLeft) + 1, parseFloat(inner.paddingTop) + 1];
  const [left, right] = [body.left + pad, body.right - pad];
  const bands: Band[] = [
    {
      id: "m-inset",
      rects: [
        span(body.left, body.top, body.right, body.top + pad),
        span(body.left, body.top + pad, left, body.bottom - pad),
        span(right, body.top + pad, body.right, body.bottom - pad),
        span(body.left, body.bottom - pad, body.right, body.bottom),
      ],
      at: { x: body.right - pad / 2, y: body.top + pad / 2 },
    },
    { id: "m-stack", rects: blocks.slice(1).map((b, i) => span(left, blocks[i].bottom, right, b.top)), at: { x: right - 6, y: (blocks[0].bottom + blocks[1].top) / 2 } },
    {
      id: "m-row",
      rects: rows.flatMap(({ box, pad: p }) => (box ? [span(left, box.top, right, box.top + p), span(left, box.bottom - p, right, box.bottom)] : [])),
      at: { x: right - 6, y: (rows[0].box?.top ?? 0) + rows[0].pad / 2 },
    },
    {
      id: "m-controlY",
      rects: [span(button.left, button.top, button.right, button.top + padY), span(button.left, button.bottom - padY, button.right, button.bottom)],
      at: { x: button.right - padX - 4, y: button.top + padY / 2 },
    },
    {
      id: "m-height",
      rects: [],
      line: `M${button.right + 4} ${button.top + 0.5}h7M${button.right + 4} ${button.bottom - 0.5}h7M${button.right + 7.5} ${button.top}V${button.bottom}`,
      at: { x: button.right + 7.5, y: button.midY },
    },
    {
      id: "m-controlX",
      rects: [span(button.left, button.top + padY, button.left + padX, button.bottom - padY), span(button.right - padX, button.top + padY, button.right, button.bottom - padY)],
      at: { x: button.right - padX / 2, y: button.bottom - padY - 3 },
    },
  ];
  const type = TYPE_ROLES.map((role) => {
    const parts = [...sheet.querySelectorAll(`[data-part~="${role.id}"]`)].filter((el) => el.closest("[data-screen]"));
    const at = role.id === "t-small" ? parts[parts.length - 1] : parts[0];
    return { id: role.id, box: textIn(host, at ?? null), row: boxIn(host, sheet.querySelector(`tr[data-term="${role.id}"]`)) };
  });
  const terms = new Map(bands.map((band) => [band.id, boxIn(host, sheet.querySelector(`[data-term="${band.id}"]`))]));
  return { card, bands, type, terms, button, width: host.width };
}

function leads(found: NonNullable<ReturnType<typeof read>>): Lead[] {
  const { card, bands, type, terms, button } = found;
  const names = type.flatMap(({ id, box, row }) => (box && row && row.right < card.left ? [{ id, box, row }] : []));
  const left = fan(names.map((n) => ({ from: n.box.midY, to: n.row.midY })));
  const sides = bands.map((band) => ({ band, row: terms.get(band.id) ?? null }));
  const beside = sides.flatMap(({ band, row }) => (row && row.left > card.right ? [{ band, row }] : []));
  const exit = (band: Band) => (band.id === "m-controlX" ? button.bottom + 7 : band.at.y);
  const right = fan(beside.map(({ band, row }) => ({ from: exit(band), to: row.midY })));
  return [
    ...type.map(({ id }) => {
      const i = names.findIndex((n) => n.id === id);
      if (i < 0) return { id, points: null };
      const { box, row } = names[i];
      const lane = card.left - (card.left - row.right) * left[i];
      return { id, points: [{ x: box.left - 5, y: box.midY }, { x: lane, y: box.midY }, { x: lane, y: row.midY }, { x: row.right + 1, y: row.midY }] };
    }),
    ...bands.map((band) => {
      const i = beside.findIndex((b) => b.band === band);
      if (i < 0) return { id: band.id, points: null };
      const { row } = beside[i];
      const y = exit(band);
      const lane = card.right + (row.left - card.right) * right[i];
      return { id: band.id, points: [band.at, { x: band.at.x, y }, { x: lane, y }, { x: lane, y: row.midY }, { x: row.left - 1, y: row.midY }] };
    }),
  ];
}

function group(svg: SVGSVGElement, id: string): SVGGElement {
  const found = svg.querySelector<SVGGElement>(`[data-part="${id}"]`);
  if (found) return found;
  const g = document.createElementNS(NS, "g");
  g.setAttribute("class", "fd-band");
  g.dataset.part = id;
  g.append(document.createElementNS(NS, "path"));
  svg.append(g);
  return g;
}

function tags(svg: SVGSVGElement, found: NonNullable<ReturnType<typeof read>>, values: Readonly<Record<string, string>>): void {
  let floor = -Infinity;
  for (const band of found.bands) {
    let text = svg.querySelector<SVGTextElement>(`[data-tag="${band.id}"]`);
    if (!text) {
      text = document.createElementNS(NS, "text");
      text.setAttribute("class", "fd-tags");
      text.dataset.tag = band.id;
      svg.append(text);
    }
    const y = Math.max(floor + 15, band.id === "m-controlX" ? found.button.bottom + 6 : band.at.y);
    floor = y;
    text.setAttribute("x", String(found.card.right + 8));
    text.setAttribute("y", String(y));
    text.textContent = values[band.id] ?? "";
  }
}

export function drawSheet(sheet: HTMLElement, sp: Spacing): void {
  const found = read(sheet, sp);
  const lines = sheet.querySelector<SVGSVGElement>("[data-leaders]");
  const marks = sheet.querySelector<SVGSVGElement>("[data-bands]");
  if (!found || !lines || !marks) return;
  drawLeads(lines, leads(found), found.card);
  for (const band of found.bands) {
    const g = group(marks, band.id);
    g.querySelector("path")?.setAttribute("d", band.line ?? "");
    const rects = [...g.querySelectorAll("rect")];
    band.rects.forEach((box, i) => {
      const rect = rects[i] ?? g.appendChild(document.createElementNS(NS, "rect"));
      rect.setAttribute("x", box.left.toFixed(1));
      rect.setAttribute("y", box.top.toFixed(1));
      rect.setAttribute("width", box.width.toFixed(1));
      rect.setAttribute("height", box.height.toFixed(1));
    });
  }
  const { card } = found;
  const round = getComputedStyle(sheet.querySelector("[data-screen]") as Element).borderRadius;
  marks.style.clipPath = `inset(${card.top}px calc(100% - ${card.right}px) calc(100% - ${card.bottom}px) ${card.left}px round ${round})`;
  tags(lines, found, {
    "m-inset": String(sp.inset),
    "m-stack": String(sp.stack),
    "m-row": String(sp.row),
    "m-controlY": String(sp.controlY),
    "m-height": String(Math.round(found.button.height)),
    "m-controlX": String(sp.controlX),
  });
}
