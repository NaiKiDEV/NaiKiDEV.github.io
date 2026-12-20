interface Item {
  el: HTMLElement;
  word: HTMLAnchorElement;
  term: string;
  cat: string;
  letter: string;
  names: string[];
  text: string;
  order: number;
}

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9+/]+/g, " ").trim();
const flat = (s: string): string => s.toLowerCase().replace(/[^a-z0-9+/]/g, " ");

function score(item: Item, q: string): number | null {
  if (item.names.some((n) => n === q)) return 0;
  if (item.names.some((n) => n.startsWith(q))) return 1;
  if (item.names.some((n) => ` ${n}`.includes(` ${q}`))) return 2;
  if (item.names.some((n) => n.includes(q))) return 3;
  if (` ${item.text}`.includes(` ${q}`)) return 4;
  const all = `${item.names.join(" ")} ${item.text}`;
  if (q.split(" ").every((w) => ` ${all}`.includes(` ${w}`))) return 5;
  return null;
}

function mark(item: Item, q: string): void {
  const at = q ? flat(item.term).indexOf(q) : -1;
  if (at < 0) {
    if (item.word.childElementCount > 0) item.word.textContent = item.term;
    return;
  }
  const hit = document.createElement("mark");
  hit.textContent = item.term.slice(at, at + q.length);
  item.word.replaceChildren(item.term.slice(0, at), hit, item.term.slice(at + q.length));
}

export function initGlossary(): void {
  const root = document.querySelector<HTMLElement>("[data-glossary]");
  const list = root?.querySelector<HTMLElement>("[data-gl-list]");
  const input = root?.querySelector<HTMLInputElement>("[data-gl-q]");
  const count = root?.querySelector<HTMLElement>("[data-gl-count]");
  const empty = root?.querySelector<HTMLElement>("[data-gl-empty]");
  const select = root?.querySelector<HTMLSelectElement>("[data-gl-select]");
  if (!root || !list || !input || !count || !empty || !select) return;

  const nodes = [...list.children];
  const headings = [...list.querySelectorAll<HTMLElement>(".gl-letter")];
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("[data-gl-cats] [data-cat]")];
  const letters = [...root.querySelectorAll<HTMLAnchorElement>("[data-gl-letter]")];
  const items: Item[] = [...list.querySelectorAll<HTMLElement>(".gl-term")].map((el, order) => {
    const word = el.querySelector<HTMLAnchorElement>("[data-gl-word]")!;
    return {
      el,
      word,
      term: word.textContent?.trim() ?? "",
      cat: el.dataset.cat ?? "",
      letter: el.dataset.letter ?? "",
      names: (el.dataset.names ?? "").split("\n").map(norm),
      text: norm(el.querySelector("[data-gl-def]")?.textContent ?? ""),
      order,
    };
  });

  const params = new URLSearchParams(location.search);
  let query = params.get("q") ?? "";
  let cat = items.some((i) => i.cat === params.get("c")) ? (params.get("c") ?? "") : "";
  let sorted = false;

  const sync = (): void => {
    const next = new URLSearchParams();
    if (query.trim()) next.set("q", query.trim());
    if (cat) next.set("c", cat);
    const search = next.toString();
    history.replaceState(history.state, "", `${location.pathname}${search ? `?${search}` : ""}${location.hash}`);
  };

  const render = (): void => {
    const q = norm(query);
    const fits = (i: Item): boolean => !cat || i.cat === cat;
    let shown = 0;
    if (!q) {
      if (sorted) list.append(...nodes);
      sorted = false;
      for (const i of items) {
        i.el.hidden = !fits(i);
        mark(i, "");
      }
      shown = items.filter(fits).length;
      for (const h of headings) h.hidden = !items.some((i) => i.letter === h.dataset.letter && fits(i));
    } else {
      const ranked = items
        .map((i) => ({ i, s: fits(i) ? score(i, q) : null }))
        .filter((r): r is { i: Item; s: number } => r.s !== null)
        .sort((a, b) => a.s - b.s || a.i.order - b.i.order);
      const hits = new Set(ranked.map((r) => r.i));
      for (const h of headings) h.hidden = true;
      for (const i of items) {
        i.el.hidden = !hits.has(i);
        mark(i, hits.has(i) ? q : "");
      }
      list.append(...ranked.map((r) => r.i.el), empty);
      sorted = true;
      shown = ranked.length;
    }
    for (const a of letters) a.classList.toggle("is-off", !items.some((i) => i.letter === a.dataset.glLetter && fits(i)));
    for (const b of buttons) b.setAttribute("aria-pressed", String((b.dataset.cat ?? "") === cat));
    select.value = cat;
    count.textContent = q || cat ? `${shown} of ${items.length}` : `${items.length} terms`;
    empty.hidden = shown > 0;
  };

  const toTop = (): void => {
    const top = list.getBoundingClientRect().top;
    if (top < 0) window.scrollBy(0, top - 24);
  };

  const keep = (el: Element, change: () => void): void => {
    const before = el.getBoundingClientRect().top;
    change();
    window.scrollBy(0, el.getBoundingClientRect().top - before);
  };

  const reveal = (id: string): void => {
    const target = items.find((i) => i.el.id === id);
    if (!target || !target.el.hidden) return;
    query = "";
    input.value = "";
    cat = "";
    render();
    sync();
  };

  const setCat = (next: string): void => {
    cat = next;
    render();
    sync();
  };

  input.value = query;
  render();
  if (location.hash) {
    const id = decodeURIComponent(location.hash.slice(1));
    const target = document.getElementById(id);
    if (target?.hidden) {
      reveal(id);
      target.scrollIntoView();
    }
  }

  input.addEventListener("input", () => {
    query = input.value;
    render();
    sync();
    toTop();
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (input.value) {
        input.value = "";
        query = "";
        render();
        sync();
      } else input.blur();
    } else if (event.key === "Enter") {
      event.preventDefault();
      const first = list.querySelector<HTMLElement>(".gl-term:not([hidden])");
      if (!first) return;
      first.scrollIntoView({ block: "start" });
      first.querySelector<HTMLAnchorElement>("[data-gl-word]")?.focus({ preventScroll: true });
    }
  });

  for (const b of buttons) {
    b.addEventListener("click", () => {
      setCat(b.dataset.cat ?? "");
      toTop();
    });
  }

  select.addEventListener("change", () => {
    setCat(select.value);
    toTop();
  });

  for (const a of letters) {
    a.addEventListener("click", () => {
      if (!query && (!cat || !a.classList.contains("is-off"))) return;
      query = "";
      input.value = "";
      if (a.classList.contains("is-off")) cat = "";
      render();
      sync();
    });
  }

  root.addEventListener("click", (event) => {
    const target = event.target as Element | null;
    const chip = target?.closest<HTMLElement>("[data-cat-link]");
    if (chip) {
      const article = chip.closest(".gl-term");
      if (article) keep(article, () => {
        query = "";
        input.value = "";
        setCat(chip.dataset.catLink ?? "");
      });
      return;
    }
    const link = target?.closest<HTMLAnchorElement>('.gl-list a[href^="#"]');
    if (link) reveal(decodeURIComponent(link.hash.slice(1)));
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement || (active as HTMLElement | null)?.isContentEditable) return;
    event.preventDefault();
    input.focus();
    input.select();
  });
}
