
export interface Rail {
  update(stop: number, settled: number): void;
}

export function scrollForStop(k: number, segments: number): number {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  return segments > 0 ? (k / segments) * max : 0;
}

export function createRail(root: HTMLElement, names: readonly string[]): Rail {
  const list = root.querySelector<HTMLOListElement>("[data-rail-stops]");
  const segments = names.length - 1;

  const buttons = names.map((name, k) => {
    const item = document.createElement("li");
    item.style.setProperty("--at", String(segments > 0 ? k / segments : 0));
    const button = document.createElement("button");
    button.type = "button";
    button.className = "rail-stop";
    button.innerHTML = `<span class="rail-name"></span>`;
    button.querySelector(".rail-name")!.textContent = name;
    button.setAttribute("aria-label", k === 0 ? "Back to the top" : `Go to ${name}`);
    button.addEventListener("click", () => {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: scrollForStop(k, segments), behavior: reduce ? "auto" : "smooth" });
    });
    item.append(button);
    list?.append(item);
    return button;
  });

  root.hidden = false;
  let lastSettled = -2;

  return {
    update(stop, settled) {
      root.style.setProperty("--progress", String(segments > 0 ? stop / segments : 0));
      if (settled === lastSettled) return;
      lastSettled = settled;
      buttons.forEach((button, k) => {
        if (k === settled) button.setAttribute("aria-current", "step");
        else button.removeAttribute("aria-current");
        button.classList.toggle("is-passed", settled >= 0 && k < settled);
      });
    },
  };
}

export interface PrintPicker {
  setFocused(print: number): void;
}

export function createPrintPicker(
  label: HTMLElement,
  images: readonly HTMLImageElement[],
  onPick: (print: number) => void,
): PrintPicker | null {
  if (images.length < 2) return null;

  const group = document.createElement("div");
  group.className = "prints";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Screenshots");

  const buttons = images.map((image, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "print-thumb";
    button.setAttribute("aria-label", `Screenshot ${i + 1} of ${images.length}: ${image.alt}`);
    button.setAttribute("aria-pressed", String(i === 0));
    const thumb = document.createElement("img");
    thumb.src = image.currentSrc || image.src;
    thumb.alt = "";
    thumb.decoding = "async";
    button.append(thumb);
    button.addEventListener("click", () => onPick(i));
    group.append(button);
    return button;
  });

  label.append(group);

  return {
    setFocused(print) {
      buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(i === print)));
    },
  };
}
