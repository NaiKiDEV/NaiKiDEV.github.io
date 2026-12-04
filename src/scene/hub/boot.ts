import "@fontsource-variable/ibm-plex-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "../scene.css";
import "../../components/scene/scene-labels.css";
import "./hub.css";
import "./drawer.css";
import type { HubData } from "../../scenes/home/types";
import { canRunScene } from "../quality";
import { createDrawer, readHash, sameDocumentHash, writeHash, type Drawer } from "./drawer";
import { createSlot } from "./ui";

function readData(): HubData | null {
  try {
    return JSON.parse(document.querySelector("#hub-data")?.textContent ?? "") as HubData;
  } catch {
    return null;
  }
}

function fallBack(root: HTMLElement, drawer: Drawer): void {
  root.classList.add("no-gl");
  root.classList.remove("is-live");
  const show = createSlot(root);
  const open = (id: string): boolean => {
    if (!drawer.open(id)) return false;
    writeHash(id);
    return true;
  };
  const close = (): void => {
    if (drawer.close()) writeHash(null);
  };
  for (const link of root.querySelectorAll<HTMLAnchorElement>("[data-rail-dest]")) {
    const id = link.dataset.railDest ?? null;
    link.addEventListener("pointerenter", () => show(id));
    link.addEventListener("focus", () => show(id));
  }
  root.addEventListener("click", (e) => {
    const target = e.target instanceof Element ? e.target : null;
    const link = target?.closest<HTMLAnchorElement>("a[href]") ?? null;
    const id = link ? sameDocumentHash(link) : null;
    if (id && open(id)) e.preventDefault();
    else if (!link && !target?.closest("[data-drawer], button")) close();
  });
  drawer.onClose(() => writeHash(null));
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });
  const fromHash = (): void => {
    const id = readHash();
    if (!id || !open(id)) close();
  };
  window.addEventListener("hashchange", fromHash);
  fromHash();
}

async function boot(): Promise<void> {
  const root = document.querySelector<HTMLElement>("[data-hub]");
  const canvas = document.querySelector<HTMLCanvasElement>("#scene");
  if (!root || !canvas) return;
  const drawer = createDrawer(root);
  const id = readHash();
  if (id) drawer.open(id);
  const data = readData();
  if (!data || !canRunScene()) {
    fallBack(root, drawer);
    return;
  }
  try {
    const [{ buildHomeScene }, { runHub }, { createHubUi }] = await Promise.all([import("../../scenes/home"), import("./runtime"), import("./ui")]);
    const portrait = window.innerWidth < window.innerHeight * 0.9;
    runHub(root, canvas, buildHomeScene(data, portrait), data.destinations, createHubUi(root), drawer);
    root.addEventListener("scene:lost", () => fallBack(root, drawer), { once: true });
  } catch (error: unknown) {
    fallBack(root, drawer);
    console.error("The 3D scene could not start; showing the plain list instead.", error);
  }
}

void boot();
