import type { Box } from "./ui";

const NARROW_QUERY = "(max-width: 820px)";
const FOCUSABLE = "a[href], button:not([disabled]), [tabindex]:not([tabindex='-1'])";

export interface Drawer {
  open(id: string): boolean;
  close(): string | null;
  current(): string | null;
  has(id: string): boolean;
  inset(): number;
  cover(): Box | null;
  onClose(handler: (id: string) => void): void;
}

const isUsable = (el: HTMLElement | null | undefined): el is HTMLElement => el?.isConnected === true && el.checkVisibility({ checkVisibilityCSS: true });

function bindTagFilter(scope: HTMLElement): void {
  const buttons = Array.from(scope.querySelectorAll<HTMLButtonElement>("button[data-tag]"));
  const entries = Array.from(scope.querySelectorAll<HTMLElement>("[data-tags]"));
  const years = Array.from(scope.querySelectorAll<HTMLElement>("[data-year]"));
  const apply = (tag: string): void => {
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.tag === tag));
    for (const e of entries) e.hidden = tag !== "" && !(e.dataset.tags ?? "").split(" ").includes(tag);
    for (const y of years) y.hidden = y.querySelector("[data-tags]:not([hidden])") === null;
  };
  for (const b of buttons) b.addEventListener("click", () => apply(b.dataset.tag ?? ""));
}

export function createDrawer(root: HTMLElement): Drawer {
  const drawer = root.querySelector<HTMLElement>("[data-drawer]");
  const body = root.querySelector<HTMLElement>("[data-drawer-body]");
  body?.addEventListener("scroll", () => body.classList.toggle("is-scrolled", body.scrollTop > 12), { passive: true });
  const panels = new Map(Array.from(root.querySelectorAll<HTMLElement>("[data-panel]")).map((el) => [el.dataset.panel ?? "", el]));
  const navLinks = Array.from(root.querySelectorAll<HTMLAnchorElement>("[data-site] nav a"));
  const narrow = window.matchMedia(NARROW_QUERY);
  const box: Box = { x: 0, y: 0, w: 0, h: 0 };
  let openId: string | null = null;
  let shownId: string | null = null;
  let returnTo: HTMLElement | null = null;
  let closeHandler: (id: string) => void = () => {};

  if (drawer) bindTagFilter(drawer);

  function syncModal(): void {
    drawer?.setAttribute("aria-modal", String(openId !== null && narrow.matches));
  }
  narrow.addEventListener("change", syncModal);

  function show(id: string): void {
    if (shownId === id) return;
    shownId = id;
    for (const [key, el] of panels) el.classList.toggle("is-shown", key === id);
    drawer?.setAttribute("aria-labelledby", `${id}-title`);
    if (!body) return;
    body.scrollTop = 0;
    body.classList.remove("is-scrolled");
    requestAnimationFrame(() => {
      if (shownId === id && body.scrollTop < 40) body.scrollTop = 0;
    });
  }

  function markNav(id: string | null): void {
    for (const link of navLinks) link.classList.toggle("is-on", id !== null && sameDocumentHash(link) === id);
  }

  function fallbackFor(id: string): HTMLElement | undefined {
    const key = CSS.escape(id);
    return Array.from(root.querySelectorAll<HTMLElement>(`[data-dest="${key}"], [data-rail-dest="${key}"]`)).find(isUsable);
  }

  function open(id: string): boolean {
    const panel = panels.get(id);
    if (!drawer || !panel) return false;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && !drawer.contains(active)) returnTo = active;
    if (openId === id) return true;
    show(id);
    openId = id;
    drawer.classList.add("is-open");
    root.classList.add("has-drawer");
    syncModal();
    markNav(id);
    panel.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    return true;
  }

  function close(): string | null {
    const id = openId;
    if (id === null || !drawer) return null;
    const active = document.activeElement;
    const hadFocus = active === null || active === document.body || drawer.contains(active);
    openId = null;
    drawer.classList.remove("is-open");
    root.classList.remove("has-drawer");
    syncModal();
    markNav(null);
    if (hadFocus) (isUsable(returnTo) ? returnTo : fallbackFor(id))?.focus({ preventScroll: true });
    returnTo = null;
    return id;
  }

  function dismiss(): void {
    const id = close();
    if (id) closeHandler(id);
  }

  for (const el of root.querySelectorAll<HTMLElement>("[data-drawer-close]")) {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      dismiss();
    });
  }

  drawer?.addEventListener("keydown", (e) => {
    if (e.key === " " && e.target instanceof Element && e.target.matches("a[role='button']")) {
      e.preventDefault();
      dismiss();
      return;
    }
    if (e.key !== "Tab" || openId === null || !narrow.matches) return;
    const items = Array.from(drawer.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isUsable);
    const first = items[0];
    const last = items.at(-1);
    if (!first || !last) return;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === drawer)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  });

  return {
    open,
    close,
    current: () => openId,
    has: (id) => panels.has(id),
    inset: () => (openId !== null && drawer && !narrow.matches ? drawer.offsetWidth : 0),
    cover() {
      if (!drawer) return null;
      const r = drawer.getBoundingClientRect();
      box.x = r.left;
      box.y = r.top;
      box.w = r.width;
      box.h = r.height;
      return box;
    },
    onClose(handler) {
      closeHandler = handler;
    },
  };
}

export function readHash(): string | null {
  try {
    return decodeURIComponent(window.location.hash.slice(1)) || null;
  } catch {
    return null;
  }
}

export function writeHash(id: string | null): void {
  const next = id === null ? `${window.location.pathname}${window.location.search}` : `#${encodeURIComponent(id)}`;
  window.history.replaceState(window.history.state, "", next);
}

export function sameDocumentHash(link: HTMLAnchorElement): string | null {
  if (!link.hash || link.origin !== window.location.origin || link.pathname !== window.location.pathname) return null;
  try {
    return decodeURIComponent(link.hash.slice(1));
  } catch {
    return null;
  }
}
