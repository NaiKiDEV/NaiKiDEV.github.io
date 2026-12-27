import { onChoice } from "../kit/client.ts";
import { onBoxChange } from "../kit/leaders.ts";
import { tween } from "../kit/motion.ts";
import { drawAnatomy } from "./anatomy.ts";
import { STEPPER, money, sizeStyle, type SizeId, type UseId } from "./spec.ts";

const root = document.querySelector<HTMLElement>('[data-specimen="stepper"]');
const stepper = root?.querySelector<HTMLElement>("[data-stepper]");
const field = stepper?.querySelector<HTMLInputElement>(".cp-value");

if (root && stepper && field) {
  const steps = [...stepper.querySelectorAll<HTMLButtonElement>("[data-step]")];
  const message = stepper.querySelector<HTMLElement>("[data-message]");
  const total = root.querySelector<HTMLElement>("[data-total]");
  const layout = root.querySelector<HTMLElement>("[data-mirror]");
  let value: number = STEPPER.value;
  let use: UseId = "default";
  let stop = () => {};

  const clamp = (n: number) => Math.min(STEPPER.max, Math.max(STEPPER.min, n));

  const setError = (on: boolean) => {
    stepper.toggleAttribute("data-invalid", on);
    field.setAttribute("aria-invalid", on ? "true" : "false");
    if (message) message.textContent = on ? STEPPER.error : STEPPER.hint;
    measure();
  };

  const syncButtons = () => {
    const locked = use !== "default";
    const [fewer, more] = steps;
    fewer.disabled = locked || value <= STEPPER.min;
    more.disabled = locked || value >= STEPPER.max;
  };

  const commit = (next: number) => {
    value = clamp(next);
    field.value = String(value);
    field.setAttribute("aria-valuenow", String(value));
    if (total) total.textContent = money(value * STEPPER.priceCents);
    setError(false);
    syncButtons();
  };

  const measure = () => {
    if (layout) drawAnatomy(layout);
  };

  const typed = () => {
    const raw = field.value.trim();
    return /^\d+$/.test(raw) ? Number(raw) : null;
  };

  field.addEventListener("keydown", (event) => {
    if (use !== "default") return;
    const current = typed() ?? value;
    const next =
      event.key === "ArrowUp" ? current + 1 : event.key === "ArrowDown" ? current - 1 : event.key === "Home" ? STEPPER.min : event.key === "End" ? STEPPER.max : null;
    if (next === null) return;
    event.preventDefault();
    commit(next);
  });

  field.addEventListener("input", () => {
    const digits = field.value.replace(/\D/g, "");
    if (digits !== field.value) field.value = digits;
    const n = typed();
    if (n !== null && n >= STEPPER.min && n <= STEPPER.max) commit(n);
  });

  field.addEventListener("change", () => {
    const n = typed();
    if (n !== null && n >= STEPPER.min && n <= STEPPER.max) {
      commit(n);
      return;
    }
    if (n !== null) field.setAttribute("aria-valuenow", String(n));
    setError(true);
  });

  for (const button of steps) {
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => commit((typed() ?? value) + Number(button.dataset.step)));
  }

  onChoice(root, (detail) => {
    if (detail.name === "size") {
      stepper.dataset.size = detail.value;
      stepper.setAttribute("style", sizeStyle(detail.value as SizeId));
      stop();
      stop = tween(280, measure, measure);
      return;
    }
    if (detail.name === "use") {
      use = detail.value as UseId;
      stepper.dataset.use = use;
      if (use !== "default") commit(typed() ?? value);
      field.readOnly = use === "readonly";
      field.disabled = use === "disabled";
      syncButtons();
    }
    measure();
  });

  syncButtons();
  if (layout) onBoxChange(layout, measure);
}
