import { choiceValues, onChoice } from "../kit/client.ts";
import { flash, runAlong, stages, still, tween } from "../kit/motion.ts";
import { applyTokens, changed, cssName, resolve, type Resolved } from "../kit/resolve.ts";
import { BOX_OFFICE } from "../kit/tokens.ts";
import { CSS_ROWS, KIT_VARS, ROWS, componentPaths, decisions, overrides, row, toolName, type Decisions } from "./decisions.ts";
import { PARTS, ROLES, aliasWire, primitiveOf, primitiveY } from "./map.ts";

const fig = document.querySelector<HTMLElement>('[data-specimen="flow"]');

const HOT = "rgb(255 178 62)";

function build(d: Decisions): Resolved {
  return resolve(BOX_OFFICE, { mode: d.mode, overrides: overrides(d) });
}

function paint(swatch: HTMLElement | null, type: string, value: string): void {
  if (!swatch) return;
  if (type === "color") swatch.style.background = value;
  else swatch.style.borderTopLeftRadius = value;
}

function text(el: Element | null | undefined, value: string): void {
  if (el && el.textContent !== value) el.textContent = value;
}

function heat(el: Element, property: "stroke" | "backgroundColor", ms: number): void {
  if (still()) return;
  el.animate([{ [property]: HOT }, { [property]: HOT, offset: 0.45 }, {}], { duration: ms, easing: "ease-out" });
}

function heatTrunk(root: HTMLElement, name: string): void {
  for (const part of root.querySelectorAll(`[data-trunk="${name}"]`)) {
    if (part instanceof HTMLElement) heat(part, "backgroundColor", 700);
    else for (const line of part.querySelectorAll("line, path")) heat(line, "stroke", 700);
  }
}

function connect(root: HTMLElement): void {
  const impl = root.querySelector<HTMLElement>("[data-impl]");
  const screens = root.querySelector<HTMLElement>("[data-screens]");
  const canvas = root.querySelector<HTMLElement>("[data-kit]");
  const drift = root.querySelector<HTMLElement>("[data-drift]");
  const total = Number(drift?.dataset.total ?? 0);
  const first = build(decisions(choiceValues(root)));
  const wires = new Map(ROLES.map((role) => [role.path, { role, y: primitiveY(primitiveOf(first, role.path)), el: root.querySelector<SVGPathElement>(`[data-alias="${role.path}"]`) }]));
  let mapped = first;
  let implemented = first;
  let copied: Resolved | null = null;
  let stop = () => {};
  let halt = () => {};

  const moveAliases = (next: Resolved): string[] => {
    const moves = [...wires.values()]
      .map((wire) => ({ wire, from: wire.y, to: primitiveY(primitiveOf(next, wire.role.path)) }))
      .filter((move) => move.from !== move.to);
    const used = new Set(ROLES.map((role) => primitiveOf(next, role.path)));
    for (const el of root.querySelectorAll<HTMLElement>("[data-prim]")) el.toggleAttribute("data-used", used.has(el.dataset.prim ?? ""));
    for (const role of ROLES) {
      const now = root.querySelector(`[data-role="${role.path}"] [data-now]`);
      const r = row(next, role.uses[0].path);
      const same = now?.querySelector('[data-cell="primitive"]')?.textContent?.trim() === r.primitive;
      text(now?.querySelector('[data-cell="primitive"]'), r.primitive);
      text(now?.querySelector('[data-cell="value"]'), r.value);
      paint(now?.querySelector<HTMLElement>('[data-cell="swatch"]') ?? null, r.type, r.value);
      if (!same) flash(now);
    }
    halt();
    halt = tween(220, (t) => {
      for (const { wire, from, to } of moves) {
        wire.y = from + (to - from) * t;
        wire.el?.setAttribute("d", aliasWire(wire.role, wire.y));
      }
    });
    for (const { wire } of moves) if (wire.el) heat(wire.el, "stroke", 900);
    const moved = changed(mapped, next, ROLES.map((role) => role.path));
    mapped = next;
    return moved;
  };

  const showImplementations = (next: Resolved, d: Decisions) => {
    if (impl) applyTokens(impl, next);
    const lib = new Set(changed(implemented, next, CSS_ROWS));
    for (const path of CSS_ROWS) {
      const line = root.querySelector(`[data-css-row="${path}"]`);
      text(line, `${cssName(path)}: ${next.get(path)?.value};`);
      if (lib.has(path)) flash(line);
    }
    const kit = copied ?? next;
    if (canvas) applyTokens(canvas, kit);
    for (const path of KIT_VARS) {
      const item = root.querySelector(`[data-var="${path}"]`);
      const r = row(kit, path);
      const binding = copied ? r.value : toolName(r.semantic);
      const cell = item?.querySelector('[data-cell="binding"]');
      const same = cell?.textContent?.trim() === binding && (copied || !lib.has(path));
      paint(item?.querySelector<HTMLElement>('[data-cell="swatch"]') ?? null, r.type, r.value);
      text(cell, binding);
      if (!same) flash(item);
    }
    canvas?.toggleAttribute("data-copied", d.kit === "copy");
    for (const line of root.querySelectorAll('[data-trunk="kit"]')) line.toggleAttribute("data-cut", d.kit === "copy");
    if (drift) {
      const differ = copied ? changed(copied, next, componentPaths(next)).filter((path) => copied?.get(path)?.value !== next.get(path)?.value).length : 0;
      text(
        drift,
        differ === 0
          ? "The design kit and the component library use the same values"
          : `${differ} of ${total} component tokens differ between the design kit and the component library`,
      );
      drift.toggleAttribute("data-differ", differ > 0);
    }
    implemented = next;
  };

  const update = () => {
    const d = decisions(choiceValues(root));
    const next = build(d);
    copied = d.kit === "copy" ? (copied ?? next) : null;
    stop();
    const moved = new Set(moveAliases(next));
    const roles = ROLES.filter((role) => moved.has(role.path));
    const uses = roles.flatMap((role) => role.uses.map((use) => use.path));
    const node = (path: string) => root.querySelector(`[data-node="${path}"] .fl-name`);
    const travels = roles.length > 0 || changed(implemented, next, ROWS).length > 0;
    stop = stages(
      travels
        ? [
            { at: 180, run: () => roles.forEach((role) => flash(node(role.path))) },
            { at: 180, run: () => uses.forEach((path) => runAlong(root.querySelector<SVGPathElement>(`[data-run="${path}"]`), 160)) },
            { at: 320, run: () => uses.forEach((path) => flash(node(path))) },
            {
              at: 360,
              run: () => {
                heatTrunk(root, "library");
                if (!copied) heatTrunk(root, "kit");
              },
            },
            { at: 420, run: () => showImplementations(next, d) },
            { at: 560, run: () => heatTrunk(root, "screens") },
            { at: 600, run: () => screens && applyTokens(screens, next) },
          ]
        : [{ at: 0, run: () => showImplementations(next, d) }],
    );
  };

  onChoice(root, update);
  trace(root, () => mapped);
}

function trace(root: HTMLElement, tokens: () => Resolved): void {
  const map = root.querySelector<HTMLElement>("[data-map]");
  const areas = root.querySelectorAll("[data-impl], [data-screens]");
  let current: string | null = null;

  const show = (path: string | null) => {
    if (path === current) return;
    current = path;
    const role = path ? ROLES.find((r) => r.path === path || r.uses.some((use) => use.path === path)) : undefined;
    const uses = role ? role.uses.filter((use) => path === role.path || use.path === path).map((use) => use.path) : [];
    const on = new Set<string>(role ? [role.path, primitiveOf(tokens(), role.path), ...uses] : []);
    map?.toggleAttribute("data-tracing", Boolean(role));
    for (const el of root.querySelectorAll<HTMLElement>("[data-node], [data-prim], [data-alias], [data-use], [data-var], [data-css-row]")) {
      const { node, prim, alias, use, var: held, cssRow } = el.dataset;
      el.toggleAttribute("data-on", !el.closest("[data-copied]") && on.has(node ?? prim ?? alias ?? use ?? held ?? cssRow ?? ""));
    }
    for (const el of root.querySelectorAll(".gd-mark")) el.classList.remove("gd-mark");
    for (const area of areas)
      for (const use of uses)
        for (const el of area.querySelectorAll(PARTS[use as keyof typeof PARTS])) if (!el.closest("[data-copied]")) el.classList.add("gd-mark");
  };

  const over = (event: Event) => show((event.target as Element | null)?.closest<HTMLElement>("[data-node]")?.dataset.node ?? null);
  const out = (event: Event) => {
    const to = (event as PointerEvent | FocusEvent).relatedTarget as Element | null;
    if (!to?.closest?.("[data-node]")) show(null);
  };
  map?.addEventListener("pointerover", over);
  map?.addEventListener("focusin", over);
  map?.addEventListener("pointerout", out);
  map?.addEventListener("focusout", out);
}

if (fig) connect(fig);
