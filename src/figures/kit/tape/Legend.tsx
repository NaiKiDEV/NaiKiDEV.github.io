import type { ReactNode } from "react";

export interface LegendItem {
  readonly label: string;
  readonly mark: ReactNode;
}

export function Legend({ items }: { items: readonly LegendItem[] }) {
  return (
    <ul className="tape-legend">
      {items.map((item) => (
        <li key={item.label}>
          <svg width="18" height="12" aria-hidden="true">
            {item.mark}
          </svg>
          {item.label}
        </li>
      ))}
    </ul>
  );
}
