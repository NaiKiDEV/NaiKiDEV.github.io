import { createRoot } from "react-dom/client";
import { SunnyPlaces } from "../components/SunnyPlaces";
import { AppProviders } from "./providers";

export function start(element: HTMLElement): void {
  createRoot(element).render(
    <AppProviders>
      <SunnyPlaces />
    </AppProviders>,
  );
}
