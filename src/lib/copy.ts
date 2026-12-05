const SETTLE_MS = 1600;

function copyWithSelection(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  const copied = document.execCommand("copy");
  area.remove();
  return copied;
}

async function writeText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return copyWithSelection(text);
  }
}

export function bindCopy(button: HTMLButtonElement, read: () => string): void {
  const status = button.querySelector(".copy-status");
  let timer = 0;
  button.addEventListener("click", async () => {
    const copied = await writeText(read());
    button.dataset.state = copied ? "copied" : "failed";
    if (status) status.textContent = copied ? "Copied" : "Copy failed";
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      delete button.dataset.state;
      if (status) status.textContent = "";
    }, SETTLE_MS);
  });
}

export function bindCodeBlocks(root: ParentNode = document): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>(".code-block > [data-copy]")) {
    const code = button.parentElement?.querySelector("pre code");
    if (code) bindCopy(button, () => code.textContent ?? "");
  }
}
