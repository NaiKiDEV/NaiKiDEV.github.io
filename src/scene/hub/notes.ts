import { Vector3, type Camera } from "three";

const NARROW_QUERY = "(max-width: 820px)";
const GAP = 56;
const SHOULDER = 16;
const LEADER_GAP = 8;
const FOLLOW_RATE = 10;
const MARGIN = 16;

export interface NoteBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Notes {
  open(id: string): boolean;
  close(): string | null;
  current(): string | null;
  has(id: string): boolean;
  contains(node: Node | null): boolean;
  onClose(handler: (id: string) => void): void;
  place(camera: Camera, width: number, height: number, anchor: Vector3 | null, dt: number): NoteBox | null;
  detach(): void;
}

export function createNotes(root: HTMLElement): Notes {
  const notes = new Map(Array.from(root.querySelectorAll<HTMLElement>("[data-note]")).map((el) => [el.dataset.note ?? "", el]));
  const site = root.querySelector<HTMLElement>("[data-site]");
  const lede = root.querySelector<HTMLElement>("[data-lede]");
  const leader = root.querySelector<SVGGElement>('[data-leader="note"]');
  const leaderPath = leader?.querySelector("path") ?? null;
  const leaderDot = leader?.querySelector("circle") ?? null;
  const narrow = window.matchMedia(NARROW_QUERY);
  const scratch = new Vector3();
  const box: NoteBox = { x: 0, y: 0, w: 0, h: 0 };
  const follow = { x: 0, y: 0, ready: false };
  const frame = { left: 0, top: 0, stale: true };
  const markStale = (): void => {
    frame.stale = true;
  };
  window.addEventListener("resize", markStale);
  void document.fonts?.ready.then(markStale);
  let openId: string | null = null;
  let closeHandler: (id: string) => void = () => {};

  function showLeader(on: boolean): void {
    leader?.classList.toggle("is-shown", on);
  }

  function close(): string | null {
    const id = openId;
    if (id === null) return null;
    const el = notes.get(id);
    el?.classList.remove("is-open");
    if (el) el.style.transform = "";
    openId = null;
    follow.ready = false;
    showLeader(false);
    root.classList.remove("has-note");
    return id;
  }

  for (const [id, el] of notes) {
    el.querySelector("[data-note-close]")?.addEventListener("click", (e) => {
      e.preventDefault();
      if (openId !== id) return;
      close();
      closeHandler(id);
    });
  }

  function open(id: string): boolean {
    const el = notes.get(id);
    if (!el) return false;
    if (openId !== id) close();
    openId = id;
    el.classList.add("is-open");
    root.classList.add("has-note");
    el.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    return true;
  }

  function place(camera: Camera, width: number, height: number, anchor: Vector3 | null, dt: number): NoteBox | null {
    const el = openId ? notes.get(openId) : undefined;
    if (!el) return null;
    if (narrow.matches || !anchor || root.classList.contains("no-gl")) {
      if (el.style.transform) el.style.transform = "";
      showLeader(false);
      const rect = el.getBoundingClientRect();
      return { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
    }
    if (frame.stale) {
      frame.left = (lede?.getBoundingClientRect().right ?? 0) + MARGIN;
      frame.top = (site?.getBoundingClientRect().bottom ?? 0) + MARGIN;
      frame.stale = false;
    }
    scratch.copy(anchor).project(camera);
    const ax = (scratch.x * 0.5 + 0.5) * width;
    const ay = (-scratch.y * 0.5 + 0.5) * height;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const { left, top } = frame;
    const onRight = ax + GAP + w <= width - MARGIN || ax - GAP - w < left;
    const tx = Math.min(Math.max(onRight ? ax + GAP : ax - GAP - w, left), width - w - MARGIN);
    const ty = Math.min(Math.max(ay - 28, top), height - h - MARGIN);
    const k = follow.ready ? 1 - Math.exp(-dt * FOLLOW_RATE) : 1;
    follow.x += (tx - follow.x) * k;
    follow.y += (ty - follow.y) * k;
    follow.ready = true;
    el.style.transform = `translate3d(${Math.round(follow.x)}px, ${Math.round(follow.y)}px, 0)`;

    const title = el.querySelector<HTMLElement>("h2");
    const sy = Math.round(follow.y + (title ? title.offsetTop + title.offsetHeight / 2 : 12)) + 0.5;
    const right = ax >= follow.x + w / 2;
    const sx = Math.round(right ? follow.x + w + LEADER_GAP : follow.x - LEADER_GAP) + 0.5;
    const bend = right ? sx + SHOULDER : sx - SHOULDER;
    const reaches = right ? ax > bend : ax < bend;
    if (reaches) {
      leaderPath?.setAttribute("d", `M${sx} ${sy}H${bend}L${ax.toFixed(1)} ${ay.toFixed(1)}`);
      leaderDot?.setAttribute("cx", ax.toFixed(1));
      leaderDot?.setAttribute("cy", ay.toFixed(1));
    }
    showLeader(reaches);
    box.x = follow.x;
    box.y = follow.y;
    box.w = w;
    box.h = h;
    return box;
  }

  return {
    open,
    close,
    current: () => openId,
    has: (id) => notes.has(id),
    contains: (node) => (openId !== null && node !== null && notes.get(openId)?.contains(node)) === true,
    onClose(handler) {
      closeHandler = handler;
    },
    place,
    detach() {
      const el = openId ? notes.get(openId) : undefined;
      if (el) el.style.transform = "";
      follow.ready = false;
      showLeader(false);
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
