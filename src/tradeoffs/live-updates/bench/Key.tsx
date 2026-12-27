import type { ReactNode } from "react";

function Item({ width, children, label }: { readonly width: number; readonly children: ReactNode; readonly label: string }) {
  return (
    <li>
      <svg width={width} height="14" aria-hidden="true">
        {children}
      </svg>
      {label}
    </li>
  );
}

export function Key() {
  return (
    <ul className="lu-key">
      <Item width={26} label="a change waiting">
        <path className="lu-key-ink" d="M2 7H26" />
        <circle className="lu-key-fill" cx="2.5" cy="7" r="2" />
      </Item>
      <Item width={7} label="landed">
        <path className="lu-key-ink" d="M3.5 0V9" />
        <path className="lu-key-fill" d="M1.5 10h4v4h-4z" />
      </Item>
      <Item width={26} label="open connection">
        <path className="lu-key-wash" d="M0 1.5h26v11h-26z" />
        <path className="lu-key-rails" d="M0 1.5h26M0 12.5h26" />
      </Item>
      <Item width={26} label="dead, not noticed yet">
        <path className="lu-key-dead" d="M.5 1.5h25v11h-25z" />
      </Item>
      <Item width={8} label="empty answer">
        <circle className="lu-key-hollow" cx="4" cy="7" r="2.4" />
      </Item>
      <Item width={10} label="dropped">
        <path className="lu-key-error" d="M1.5 3.5l7 7m0 -7l-7 7" />
      </Item>
      <Item width={26} label="never arrives">
        <path className="lu-key-error" d="M2 7H26" />
        <circle className="lu-key-error-fill" cx="2.5" cy="7" r="2" />
      </Item>
    </ul>
  );
}
