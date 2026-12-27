import type { ReactNode, SVGProps } from "react";
import { useFreshAt, type Head } from "./head.ts";

export interface FreshProps extends Omit<SVGProps<SVGGElement>, "children" | "ref"> {
  readonly head: Head;
  readonly at: number;
  readonly children: ReactNode;
}

export function Fresh({ head, at, className = "", children, ...rest }: FreshProps) {
  const fresh = useFreshAt(head, at);
  return (
    <g {...rest} className={`${className}${fresh ? " is-fresh" : ""}`.trim() || undefined}>
      {children}
    </g>
  );
}
