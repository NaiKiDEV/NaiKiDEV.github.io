import "./instrument.css";
import type { GutterMark, Instrument, InstrumentHost, Token } from "../kit/types";
import { commit, digestOf, emptyCache, exported, imageName, plan, type Cache, type Plan, type Step, type World } from "./model";
import { EDITABLE, FILES, type DockerPreset } from "./project";

const STATE_LABEL: Record<Step["state"], string> = {
  cached: "cached",
  run: "run",
  shared: "shared",
  config: "no layer",
  stage: "stage",
  skip: "not built",
  error: "error",
  blocked: "blocked",
};

const TONE: Partial<Record<Step["state"], GutterMark["tone"]>> = {
  run: "run",
  cached: "hit",
  shared: "hit",
  skip: "dim",
  error: "error",
  blocked: "dim",
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function bytes(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} MB`;
  if (n >= 1_000) return `${Math.round(n / 1_000)} KB`;
  return `${n} B`;
}

function secs(n: number): string {
  if (n <= 0) return "";
  return n < 10 ? `${n.toFixed(1)} s` : `${Math.round(n)} s`;
}

function summary(p: Plan): string {
  if (p.error) return "fails";
  if (p.run === 0) return `everything cached, ${p.cached} steps`;
  const parallel = p.wall + 0.05 < p.work ? `, ${Math.round(p.work)} s of steps` : "";
  return `${p.run} run, ${p.cached} cached, about ${Math.round(p.wall)} s${parallel}`;
}

function paintDockerfile(text: string): Token[][] {
  const out: Token[][] = [];
  let continued = false;
  for (const line of text.split("\n")) {
    const tokens: Token[] = [];
    if (/^\s*#/.test(line)) {
      tokens.push({ text: line, kind: "comment" });
      out.push(tokens);
      continue;
    }
    let rest = line;
    if (!continued) {
      const m = /^(\s*)([A-Za-z]+)/.exec(rest);
      if (m) {
        if (m[1]) tokens.push({ text: m[1] });
        tokens.push({ text: m[2] ?? "", kind: "key" });
        rest = rest.slice(m[0].length);
      }
    }
    const re = /(--[a-zA-Z-]+(?:=\S*)?)|(\$\{[^}]*\}|\$[A-Za-z_][A-Za-z0-9_]*)|("(?:[^"\\]|\\.)*"?)|(\s[Aa][Ss]\s)/g;
    let last = 0;
    for (const m of rest.matchAll(re)) {
      const at = m.index ?? 0;
      if (at > last) tokens.push({ text: rest.slice(last, at) });
      if (m[1]) tokens.push({ text: m[1], kind: "flag" });
      else if (m[2]) tokens.push({ text: m[2], kind: "var" });
      else if (m[3]) tokens.push({ text: m[3], kind: "str" });
      else if (m[4]) {
        tokens.push({ text: m[4].slice(0, 1) });
        tokens.push({ text: m[4].slice(1, -1), kind: "key" });
        tokens.push({ text: m[4].slice(-1) });
      }
      last = at + m[0].length;
    }
    if (last < rest.length) tokens.push({ text: rest.slice(last) });
    continued = /\\\s*$/.test(line);
    out.push(tokens);
  }
  return out;
}

function paintIgnore(text: string): Token[][] {
  return text.split("\n").map((line) => {
    if (line.startsWith("#")) return [{ text: line, kind: "comment" as const }];
    if (line.trimStart().startsWith("!")) {
      const at = line.indexOf("!");
      return [{ text: line.slice(0, at) }, { text: "!", kind: "flag" as const }, { text: line.slice(at + 1) }];
    }
    return [{ text: line }];
  });
}

function createInstrument(): Instrument<DockerPreset> {
  let host: InstrumentHost | null = null;
  let files: Record<string, string> = { Dockerfile: "", ".dockerignore": "" };
  let versions: Record<string, number> = {};
  let registry: Record<string, number> = {};
  let built = { versions: {} as Record<string, number>, registry: {} as Record<string, number> };
  let cache: Cache = emptyCache();
  let target = "";
  let previous = "none, the cache is empty";
  let origin = "this builder";
  let current: Plan | null = null;
  let focusIds: string[] = [];

  const head = el("div", "dk-head");
  const targets = el("div", "dk-targets");
  targets.setAttribute("role", "group");
  targets.setAttribute("aria-label", "Target stage");
  const actions = el("div", "dk-actions");
  const buildBtn = el("button", "tl-btn", "Build");
  buildBtn.type = "button";
  const pruneBtn = el("button", "tl-btn", "Clear cache");
  pruneBtn.type = "button";
  actions.append(buildBtn, pruneBtn);
  head.append(targets, actions);

  const rows = el("div", "dk-rows");
  rows.setAttribute("role", "list");
  rows.setAttribute("aria-label", "Next build");

  const foot = el("dl", "tl-readouts dk-foot");
  const readout = (label: string): HTMLElement => {
    const dt = el("dt", "", label);
    const dd = el("dd");
    foot.append(dt, dd);
    return dd;
  };
  const nextOut = readout("Next build");
  const prevOut = readout("Previous build");
  const cacheOut = readout("Cache");
  const imageOut = readout("Image");

  const filesPanel = el("div", "dk-files");

  const world = (): World => ({ files: FILES, versions, registry, texts: { Dockerfile: files.Dockerfile ?? "", ".dockerignore": files[".dockerignore"] ?? "" } });

  function compute(): Plan {
    return plan(files.Dockerfile ?? "", files[".dockerignore"] ?? "", world(), cache, { target });
  }

  function renderTargets(p: Plan): void {
    const names = p.stages.map((s) => s.name);
    const key = names.join("|") + "#" + p.target;
    if (targets.dataset.key === key) return;
    targets.dataset.key = key;
    targets.replaceChildren(el("span", "dk-label", "Target"));
    p.stages.forEach((s, i) => {
      const b = el("button", "tl-tab", s.name);
      b.type = "button";
      b.setAttribute("aria-pressed", String(i === p.target));
      b.addEventListener("click", () => {
        target = s.name;
        host?.edited();
        render();
      });
      targets.append(b);
    });
  }

  function renderRows(p: Plan): void {
    const multi = p.stages.length > 1 || p.stages.some((s) => !s.name.startsWith("stage "));
    const frag = document.createDocumentFragment();
    for (const s of p.stages) {
      if (multi) {
        const h = el("div", "dk-stage");
        h.dataset.stage = s.name;
        h.dataset.needed = String(s.needed);
        h.append(el("span", "dk-stage-name", s.name), el("span", "dk-stage-note", s.needed ? "" : "not needed for this target"));
        frag.append(h);
      }
      for (const step of p.steps.filter((x) => x.stage === s.index)) {
        const row = el("div", "dk-row");
        row.setAttribute("role", "listitem");
        row.dataset.state = step.state;
        row.dataset.line = String(step.line);
        row.dataset.stage = s.name;
        row.append(el("span", "dk-state", STATE_LABEL[step.state]), el("span", "dk-text", step.text), el("span", "dk-why", step.reason), el("span", "dk-time", secs(step.seconds)));
        row.title = step.reason ? `${step.text}\n${step.reason}` : step.text;
        frag.append(row);
      }
    }
    rows.replaceChildren(frag);
  }

  function renderFiles(p: Plan): void {
    const frag = document.createDocumentFragment();
    const total = FILES.reduce((sum, f) => sum + f.size, 0);
    frag.append(el("p", "dk-sub", `Project directory ${bytes(total)}, build context ${bytes(p.contextBytes)}`));
    for (const f of FILES) {
      const row = el("div", "dk-file");
      row.dataset.path = f.path;
      const ignored = p.ignored.has(f.path);
      row.dataset.ignored = String(ignored);
      const changed = (versions[f.path] ?? 0) !== (built.versions[f.path] ?? 0);
      row.append(el("span", "dk-path", f.path), el("span", "dk-size", bytes(f.size)), el("span", "dk-in", ignored ? "ignored" : "in context"), el("span", "dk-changed", changed ? "changed" : ""));
      if (EDITABLE.has(f.path)) {
        const b = el("button", "tl-btn tl-btn-small", "Change");
        b.type = "button";
        b.setAttribute("aria-label", `Change ${f.path}`);
        b.addEventListener("click", () => {
          versions = { ...versions, [f.path]: (versions[f.path] ?? 0) + 1 };
          host?.edited();
          render();
        });
        row.append(b);
      } else row.append(el("span", "dk-slot"));
      frag.append(row);
    }
    frag.append(el("p", "dk-sub", "Base images in the registry"));
    const refs = [...new Set([...p.bases, ...Object.keys(registry)])];
    const text = files.Dockerfile ?? "";
    for (const ref of refs) {
      const row = el("div", "dk-file dk-base");
      const gen = registry[ref] ?? 0;
      const pinned = new RegExp(`${ref.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(/:latest$/, "(:latest)?")}@sha256:`).test(text);
      const moved = gen !== (built.registry[ref] ?? 0);
      row.append(
        el("span", "dk-path", ref),
        el("span", "dk-size", digestOf(ref, gen).slice(0, 19)),
        el("span", "dk-in", pinned ? "pinned here" : "by tag"),
        el("span", "dk-changed", moved ? "updated" : ""),
      );
      const b = el("button", "tl-btn tl-btn-small", "Update");
      b.type = "button";
      b.setAttribute("aria-label", `Publish a new image under ${ref}`);
      b.addEventListener("click", () => {
        registry = { ...registry, [ref]: gen + 1 };
        host?.edited();
        render();
      });
      row.append(b);
      frag.append(row);
    }
    const scroll = filesPanel.scrollTop;
    filesPanel.replaceChildren(frag);
    filesPanel.scrollTop = scroll;
  }

  function render(): void {
    const p = compute();
    current = p;
    renderTargets(p);
    renderRows(p);
    renderFiles(p);
    nextOut.textContent = summary(p);
    nextOut.title = nextOut.textContent;
    prevOut.textContent = previous;
    prevOut.title = previous;
    cacheOut.textContent = `${origin}, ${cache.entries.size} ${cache.entries.size === 1 ? "entry" : "entries"}`;
    imageOut.textContent = p.error ? `build fails at ${p.error}` : `${p.image}, ${p.layers} ${p.layers === 1 ? "layer" : "layers"} on ${p.base}`;
    imageOut.dataset.error = String(Boolean(p.error));
    applyFocus(true);
    host?.refresh();
  }

  function applyFocus(on: boolean): void {
    if (!current) return;
    const lines: number[] = [];
    for (const row of rows.querySelectorAll<HTMLElement>(".dk-row, .dk-stage")) row.classList.remove("is-focus");
    for (const row of filesPanel.querySelectorAll<HTMLElement>(".dk-file")) row.classList.remove("is-focus");
    rows.classList.toggle("has-focus", on && focusIds.length > 0);
    if (!on || focusIds.length === 0) {
      host?.mark("Dockerfile", []);
      return;
    }
    for (const id of focusIds) {
      const [kind, ...rest] = id.split(":");
      const value = rest.join(":").toLowerCase();
      if (kind === "step") {
        for (const step of current.steps) {
          if (!step.text.toLowerCase().includes(value)) continue;
          for (let l = step.line; l <= step.endLine; l++) lines.push(l);
          rows.querySelector<HTMLElement>(`.dk-row[data-line="${step.line}"]`)?.classList.add("is-focus");
        }
      } else if (kind === "stage") {
        for (const row of rows.querySelectorAll<HTMLElement>(`[data-stage="${CSS.escape(value)}"]`)) row.classList.add("is-focus");
        for (const step of current.steps) {
          const s = current.stages[step.stage];
          if (s?.name === value) for (let l = step.line; l <= step.endLine; l++) lines.push(l);
        }
      } else if (kind === "file") {
        filesPanel.querySelector<HTMLElement>(`.dk-file[data-path="${CSS.escape(value)}"]`)?.classList.add("is-focus");
        for (const step of current.steps) {
          if (step.reason.toLowerCase().includes(value)) rows.querySelector<HTMLElement>(`.dk-row[data-line="${step.line}"]`)?.classList.add("is-focus");
        }
      }
    }
    host?.mark("Dockerfile", lines);
    reveal(rows.querySelector<HTMLElement>(".is-focus"));
  }

  function reveal(row: HTMLElement | null): void {
    if (!row) return;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < rows.scrollTop || bottom > rows.scrollTop + rows.clientHeight) rows.scrollTop = Math.max(0, top - rows.clientHeight / 3);
  }

  buildBtn.addEventListener("click", () => {
    const p = compute();
    host?.edited();
    if (p.error) {
      host?.announce(`Build fails at ${p.error}`);
      render();
      return;
    }
    cache = commit(cache, p);
    previous = summary(p);
    origin = "this builder";
    built = { versions: { ...versions }, registry: { ...registry } };
    host?.announce(`Built, ${summary(p)}`);
    render();
  });

  pruneBtn.addEventListener("click", () => {
    cache = emptyCache();
    origin = "this builder";
    host?.edited();
    host?.announce("Cache cleared");
    render();
  });

  return {
    mount(h) {
      host = h;
      h.output.replaceChildren(head, rows, foot);
      h.panel("context")?.replaceChildren(filesPanel);
    },
    apply(preset) {
      files = { ...preset.files };
      versions = {};
      registry = {};
      cache = emptyCache();
      target = preset.target ?? "";
      origin = "this builder";
      previous = "none, the cache is empty";
      if (preset.before !== null) {
        const df = preset.before?.Dockerfile ?? preset.files.Dockerfile;
        const ig = preset.before?.[".dockerignore"] ?? preset.files[".dockerignore"];
        const w: World = { files: FILES, versions: {}, registry: {}, texts: { Dockerfile: df, ".dockerignore": ig } };
        const p0 = plan(df, ig, w, cache, { target });
        cache = commit(cache, p0);
        previous = summary(p0);
        if (preset.runner) {
          cache = exported(cache, p0, preset.runner);
          origin = `imported on a fresh runner, exported with mode=${preset.runner}`;
        }
      }
      built = { versions: {}, registry: {} };
      for (const path of preset.changed ?? []) versions[path] = 1;
      for (const ref of preset.moved ?? []) registry[imageName(ref)] = 1;
      rows.scrollTop = 0;
      render();
      reveal(rows.querySelector<HTMLElement>('.dk-row[data-state="run"], .dk-row[data-state="error"]'));
    },
    update(next) {
      files = { ...files, ...next };
      render();
    },
    gutter(file) {
      if (file !== "Dockerfile" || !current) return {};
      const out: Record<number, GutterMark> = {};
      for (const step of current.steps) {
        const tone = TONE[step.state];
        if (tone) out[step.line] = { tone };
      }
      return out;
    },
    paint(file, text) {
      return file === "Dockerfile" ? paintDockerfile(text) : paintIgnore(text);
    },
    focus(ids, on) {
      focusIds = on ? [...ids] : [];
      applyFocus(on);
    },
  };
}

export const instrument = createInstrument();
