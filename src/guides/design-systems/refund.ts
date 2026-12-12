const PRICE_CENTS = 4500;

const ERRORS = {
  seats: "Choose at least one seat to refund.",
  reason: "Choose a reason for the refund.",
} as const;

function money(cents: number): string {
  return (cents / 100).toFixed(2);
}

function joinSeats(seats: readonly string[]): string {
  return seats.length < 2 ? (seats[0] ?? "") : `${seats.slice(0, -1).join(", ")} and ${seats[seats.length - 1]}`;
}

const root = document.querySelector<HTMLElement>('[data-specimen="refund"]');
const form = root?.querySelector<HTMLFormElement>("[data-refund]");

if (root && form) {
  const boxes = [...form.querySelectorAll<HTMLInputElement>('input[name="seat"]')];
  const reason = form.querySelector<HTMLSelectElement>('select[name="reason"]');
  const dialog = form.querySelector<HTMLElement>("[data-dialog]");
  const notice = form.querySelector<HTMLElement>("[data-notice]");
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const scanned = new Set(boxes.filter((b) => b.disabled).map((b) => b.value));

  const picked = () => boxes.filter((b) => b.checked && !b.disabled).map((b) => b.value);

  const setError = (field: keyof typeof ERRORS, on: boolean) => {
    const slot = form.querySelector<HTMLElement>(`[data-error="${field}"]`);
    const wrap = form.querySelector<HTMLElement>(`[data-field="${field}"]`);
    if (slot) slot.textContent = on ? ERRORS[field] : "";
    wrap?.toggleAttribute("data-invalid", on);
    if (field === "reason") reason?.setAttribute("aria-invalid", on ? "true" : "false");
  };

  const sync = () => {
    const seats = picked();
    const amount = money(seats.length * PRICE_CENTS);
    for (const el of form.querySelectorAll("[data-amount], [data-total]")) el.textContent = amount;
    const clause = form.querySelector("[data-picked]");
    if (clause) clause.textContent = seats.length > 1 ? `${joinSeats(seats)} go back on sale` : `${joinSeats(seats)} goes back on sale`;
    if (seats.length) setError("seats", false);
    if (submit) submit.disabled = boxes.every((b) => b.disabled);
  };

  const close = () => {
    if (dialog) dialog.hidden = true;
    submit?.focus();
  };

  form.addEventListener("change", (event) => {
    if (event.target === reason && reason?.value) setError("reason", false);
    if (notice) notice.textContent = "";
    sync();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const noSeats = picked().length === 0;
    const noReason = !reason?.value;
    setError("seats", noSeats);
    setError("reason", noReason);
    if (noSeats) boxes.find((b) => !b.disabled)?.focus();
    else if (noReason) reason?.focus();
    else if (dialog) {
      dialog.hidden = false;
      form.querySelector<HTMLButtonElement>("[data-cancel]")?.focus();
    }
  });

  form.querySelector("[data-cancel]")?.addEventListener("click", close);

  form.querySelector("[data-confirm]")?.addEventListener("click", () => {
    const seats = picked();
    const amount = money(seats.length * PRICE_CENTS);
    for (const b of boxes) {
      if (!seats.includes(b.value)) continue;
      b.checked = false;
      b.disabled = true;
      const note = form.querySelector(`[data-note="${b.value}"]`);
      if (note) note.textContent = "Refunded";
    }
    if (reason) reason.value = "";
    if (notice) notice.textContent = `Refunded ${amount}. ${joinSeats(seats)} ${seats.length > 1 ? "are" : "is"} on sale again.`;
    sync();
    close();
  });

  dialog?.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });

  root.querySelector("[data-reset]")?.addEventListener("click", () => {
    for (const b of boxes) {
      b.checked = false;
      b.disabled = scanned.has(b.value);
      const note = form.querySelector(`[data-note="${b.value}"]`);
      if (note && !scanned.has(b.value)) note.textContent = "";
    }
    if (reason) reason.value = "";
    if (notice) notice.textContent = "";
    setError("seats", false);
    setError("reason", false);
    if (dialog) dialog.hidden = true;
    sync();
  });

  sync();
}
