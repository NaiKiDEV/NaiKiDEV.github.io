import { Box3, Vector3 } from "three";
import { exhibits, OPENING_PART } from "../../scenes/home/exhibits";
import { OPENINGS } from "../../scenes/home/openings";
import { SCENES } from "../../scenes";
import { announceArrival, storedArrival, type Arrival } from "../arrival";
import { createDeparture } from "../departure";
import type { Director } from "../director";
import type { PieceHandle } from "../pieces";
import type { SceneSpec } from "../types";

const LOAD_PATIENCE = 500;

export interface Entry {
  warm(id: string, href: string): void;
  open(id: string, href: string): void;
  land(arrival: Arrival): boolean;
  comeBack(): void;
  cancel(): void;
  update(): void;
  active(): string | null;
  returning(): boolean;
}

interface EntryOptions {
  director: Director;
  pieces: ReadonlyMap<string, PieceHandle>;
  reducedMotion: boolean;
  signal: AbortSignal;
  onLeave(): void;
  onReturn(): void;
  onSettled(): void;
}

export function createEntry({ director, pieces, reducedMotion, signal, onLeave, onReturn, onSettled }: EntryOptions): Entry {
  const warmed = new Map<string, Promise<SceneSpec | null>>();
  const box = new Box3();
  let subject: string | null = null;
  const departure = createDeparture({
    director,
    signal,
    onRestore() {
      const arrival = storedArrival();
      if (arrival) land(arrival);
    },
    onReturn() {
      subject = null;
      onReturn();
    },
    onSettled,
  });

  function warm(id: string, href: string): Promise<SceneSpec | null> {
    const known = warmed.get(id);
    if (known) return known;
    const loading = Promise.all([SCENES[id]?.() ?? null, import("../runtime")]).then(
      ([spec]) => spec,
      () => null,
    );
    warmed.set(id, loading);
    const link = document.createElement("link");
    link.rel = "prefetch";
    link.href = href;
    document.head.append(link);
    return loading;
  }

  function partBox(id: string): Box3 | null {
    const piece = pieces.get(id);
    if (!piece || !exhibits[id]) return null;
    piece.bounds(box, piece.group.getObjectByName(OPENING_PART));
    return box.isEmpty() ? null : box;
  }

  async function open(id: string, href: string): Promise<void> {
    const navigate = (): void => window.location.assign(href);
    const piece = OPENINGS[id];
    if (reducedMotion || !SCENES[id] || !piece) {
      navigate();
      return;
    }
    if (!departure.begin(navigate)) return;
    subject = id;
    const patience = new Promise<null>((resolve) => setTimeout(resolve, LOAD_PATIENCE, null));
    const spec = await Promise.race([warm(id, href), patience]);
    if (signal.aborted || subject !== id) return;
    const part = partBox(id);
    if (!spec || !part) {
      departure.leave();
      return;
    }
    const direction = new Vector3(...spec.overview.target).sub(new Vector3(...spec.overview.position)).normalize();
    departure.push(part, direction, () => {
      const now = partBox(id);
      if (now) announceArrival({ slug: id, piece, spot: director.measure(now) });
    });
    onLeave();
  }

  function land({ slug, spot, direction }: Arrival): boolean {
    const part = partBox(slug);
    if (!part || !direction) return false;
    departure.hold();
    subject = slug;
    director.match(part, new Vector3(...direction), spot);
    return true;
  }

  return {
    warm: (id, href) => void warm(id, href),
    open: (id, href) => void open(id, href),
    land,
    comeBack: departure.comeBack,
    cancel: departure.cancel,
    update: departure.update,
    active: () => subject,
    returning: departure.returning,
  };
}
