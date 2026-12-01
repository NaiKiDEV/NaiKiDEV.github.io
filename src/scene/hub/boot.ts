import "@fontsource-variable/ibm-plex-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "../scene.css";
import "../../components/scene/scene-labels.css";
import "./hub.css";
import type { HubData } from "../../scenes/home/types";
import { canRunScene } from "../quality";
import { createNotes, readHash, sameDocumentHash, writeHash, type Notes } from "./notes";
import { createSlot } from "./ui";

function readData(): HubData | null {
  try {
    return JSON.parse(document.querySelector("#hub-data")?.textContent ?? "") as HubData;
  } catch {
    return null;
  }
}

function fallBack(root: HTMLElement, notes: Notes): void {
  root.classList.add("no-gl");
  root.classList.remove("is-live");
  const show = createSlot(root);
  const open = (id: string): boolean => {
    if (!notes.open(id)) return false;
    writeHash(id);
    return true;
  };
  for (const link of root.querySelectorAll<HTMLAnchorElement>("[data-rail-dest]")) {
    const id = link.dataset.railDest ?? null;
    link.addEventListener("pointerenter", () => show(id));
    link.addEventListener("focus", () => show(id));
  }
  root.addEventListener("click", (e) => {
    const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
    const id = link ? sameDocumentHash(link) : null;
    if (id && open(id)) e.preventDefault();
  });
  notes.detach();
  const closed = (id: string, hadFocus: boolean): void => {
    writeHash(null);
    if (hadFocus) root.querySelector<HTMLElement>(`[data-rail-dest="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  };
  notes.onClose((id) => closed(id, true));
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const hadFocus = notes.contains(document.activeElement);
    const id = notes.close();
    if (id) closed(id, hadFocus);
  });
  const fromHash = (): void => {
    const id = readHash();
    if (id && open(id)) return;
    const hadFocus = notes.contains(document.activeElement);
    const closedId = notes.close();
    if (closedId) closed(closedId, hadFocus);
  };
  window.addEventListener("hashchange", fromHash);
  fromHash();
}

async function boot(): Promise<void> {
  const root = document.querySelector<HTMLElement>("[data-hub]");
  const canvas = document.querySelector<HTMLCanvasElement>("#scene");
  if (!root || !canvas) return;
  const notes = createNotes(root);
  const data = readData();
  if (!data || !canRunScene()) {
    fallBack(root, notes);
    return;
  }
  try {
    const [{ buildHomeScene }, { runHub }, { createHubUi }] = await Promise.all([import("../../scenes/home"), import("./runtime"), import("./ui")]);
    const portrait = window.innerWidth < window.innerHeight * 0.9;
    runHub(root, canvas, buildHomeScene(data, portrait), data.destinations, createHubUi(root), notes);
    root.addEventListener("scene:lost", () => fallBack(root, notes), { once: true });
  } catch (error: unknown) {
    fallBack(root, notes);
    console.error("The 3D scene could not start; showing the plain list instead.", error);
  }
}

void boot();
