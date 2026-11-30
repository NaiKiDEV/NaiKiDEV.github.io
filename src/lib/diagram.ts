
export type NodeShape = "box" | "core" | "store" | "external";
export type EdgeKind = "call" | "event";

export interface DiagramNode {
  id: string;
  label: string;
  sub?: string;
  col: number;
  row: number;
  shape: NodeShape;
  href?: string;
}

export interface DiagramEdge {
  from: string;
  to: string;
  label?: string;
  kind: EdgeKind;
}

export interface PlacedNode extends DiagramNode {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  d: string;
  points: [number, number][];
  label?: string;
  labelX: number;
  labelY: number;
  labelAnchor: "start" | "middle" | "end";
}

export interface Layout {
  width: number;
  height: number;
  unit: number;
  nodes: PlacedNode[];
  edges: PlacedEdge[];
}

export interface LayoutOptions {
  minBoxWidth?: number;
  gapX?: number;
  gapY?: number;
}

type Side = "left" | "right" | "top" | "bottom";
type Point = { x: number; y: number };

const UNIT = 16;
const BOX_H = 4 * UNIT;
const PAD = 2 * UNIT;
const LABEL_CHAR = 8.2; 
const SUB_CHAR = 6.9; 
const PORT_SPACING = UNIT;
const LANE_SPACING = UNIT * 0.75;

const snap = (v: number): number => Math.round(v / (UNIT / 2)) * (UNIT / 2);

function boxWidth(node: DiagramNode, min: number): number {
  const text = Math.max(node.label.length * LABEL_CHAR, (node.sub?.length ?? 0) * SUB_CHAR);
  return Math.max(min, Math.ceil((text + 2 * UNIT) / UNIT) * UNIT);
}

interface Route {
  edge: DiagramEdge;
  index: number;
  a: PlacedNode;
  b: PlacedNode;
  horizontal: boolean;
  sideA: Side;
  sideB: Side;
  gapKey: string;
}

function planRoute(edge: DiagramEdge, index: number, a: PlacedNode, b: PlacedNode): Route {
  const dc = b.col - a.col;
  const dr = b.row - a.row;
  const horizontal = dr === 0 || Math.abs(dc) === 1;
  if (horizontal) {
    const right = dc > 0;
    return {
      edge,
      index,
      a,
      b,
      horizontal,
      sideA: right ? "right" : "left",
      sideB: right ? "left" : "right",
      gapKey: `c${Math.min(a.col, a.col + Math.sign(dc))}`,
    };
  }
  const down = dr > 0;
  return {
    edge,
    index,
    a,
    b,
    horizontal,
    sideA: down ? "bottom" : "top",
    sideB: down ? "top" : "bottom",
    gapKey: `r${Math.min(a.row, a.row + Math.sign(dr))}`,
  };
}

const center = (n: PlacedNode): Point => ({ x: n.x + n.w / 2, y: n.y + n.h / 2 });

function assignPorts(routes: readonly Route[]): Map<string, Point> {
  const groups = new Map<string, { route: Route; end: "a" | "b" }[]>();
  for (const route of routes) {
    for (const end of ["a", "b"] as const) {
      const key = `${route[end].id}:${end === "a" ? route.sideA : route.sideB}`;
      groups.set(key, [...(groups.get(key) ?? []), { route, end }]);
    }
  }

  const ports = new Map<string, Point>();
  for (const [key, members] of groups) {
    const side = key.split(":")[1] as Side;
    const alongX = side === "top" || side === "bottom";
    const other = (m: (typeof members)[number]) => center(m.end === "a" ? m.route.b : m.route.a);
    const sorted = members.toSorted((m, n) => {
      const d = alongX ? other(m).x - other(n).x : other(m).y - other(n).y;
      return d !== 0 ? d : m.route.index - n.route.index;
    });
    sorted.forEach(({ route, end }, i) => {
      const node = route[end];
      const c = center(node);
      const offset = (i - (sorted.length - 1) / 2) * PORT_SPACING;
      const point =
        side === "left"
          ? { x: node.x, y: c.y + offset }
          : side === "right"
            ? { x: node.x + node.w, y: c.y + offset }
            : side === "top"
              ? { x: c.x + offset, y: node.y }
              : { x: c.x + offset, y: node.y + node.h };
      ports.set(`${route.index}:${end}`, point);
    });
  }
  return ports;
}

function placeLabel(
  start: Point,
  end: Point,
  lane: number,
  horizontal: boolean,
): Pick<PlacedEdge, "labelX" | "labelY" | "labelAnchor"> {
  if (horizontal) {
    if (start.y === end.y) return { labelX: (start.x + end.x) / 2, labelY: start.y - 9, labelAnchor: "middle" };
    return { labelX: lane + 7, labelY: (start.y + end.y) / 2, labelAnchor: "start" };
  }
  if (start.x === end.x) return { labelX: start.x + 7, labelY: (start.y + end.y) / 2, labelAnchor: "start" };
  return { labelX: (start.x + end.x) / 2, labelY: lane - 9, labelAnchor: "middle" };
}

export function layoutDiagram(
  nodes: readonly DiagramNode[],
  edges: readonly DiagramEdge[],
  options: LayoutOptions = {},
): Layout {
  const minBox = options.minBoxWidth ?? 10 * UNIT;
  const gapX = options.gapX ?? 6 * UNIT;
  const gapY = options.gapY ?? 5 * UNIT;
  const widest = Math.max(...nodes.map((n) => boxWidth(n, minBox)));
  const colW = widest + gapX;
  const rowH = BOX_H + gapY;
  const cols = Math.max(...nodes.map((n) => n.col)) + 1;
  const rows = Math.max(...nodes.map((n) => n.row)) + 1;

  const placed: PlacedNode[] = nodes.map((node) => {
    const w = boxWidth(node, minBox);
    return { ...node, w, h: BOX_H, x: snap(PAD + node.col * colW + (widest - w) / 2), y: PAD + node.row * rowH };
  });
  const byId = new Map(placed.map((n) => [n.id, n]));

  const routes = edges.flatMap((edge, index) => {
    const a = byId.get(edge.from);
    const b = byId.get(edge.to);
    return a && b ? [planRoute(edge, index, a, b)] : [];
  });
  const ports = assignPorts(routes);

  const byGap = new Map<string, Route[]>();
  for (const route of routes) byGap.set(route.gapKey, [...(byGap.get(route.gapKey) ?? []), route]);
  const lanes = new Map<number, number>();
  for (const [key, group] of byGap) {
    const gapIndex = Number(key.slice(1));
    const mid = key.startsWith("c")
      ? PAD + gapIndex * colW + widest + gapX / 2
      : PAD + gapIndex * rowH + BOX_H + gapY / 2;
    group.forEach((route, i) => lanes.set(route.index, snap(mid + (i - (group.length - 1) / 2) * LANE_SPACING)));
  }

  const placedEdges: PlacedEdge[] = routes.map((route) => {
    const start = ports.get(`${route.index}:a`)!;
    const end = ports.get(`${route.index}:b`)!;
    const lane = lanes.get(route.index)!;
    const points: Point[] = route.horizontal
      ? [start, { x: lane, y: start.y }, { x: lane, y: end.y }, end]
      : [start, { x: start.x, y: lane }, { x: end.x, y: lane }, end];
    return {
      from: route.edge.from,
      to: route.edge.to,
      kind: route.edge.kind,
      d: points.map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x} ${pt.y}`).join(" "),
      points: points.map((pt): [number, number] => [pt.x, pt.y]),
      label: route.edge.label,
      ...placeLabel(start, end, lane, route.horizontal),
    };
  });

  for (const edge of placedEdges) {
    const back = placedEdges.find((o) => o.from === edge.to && o.to === edge.from);
    if (!back || !edge.label || !back.label) continue;
    if (edge.labelAnchor === "middle" && back.labelAnchor === "middle" && edge.labelY > back.labelY) {
      edge.labelY += 20;
    }
    if (edge.labelAnchor === "start" && back.labelAnchor === "start" && edge.labelX < back.labelX) {
      edge.labelX -= 14;
      edge.labelAnchor = "end";
    }
  }

  return {
    width: PAD * 2 + cols * colW - gapX,
    height: PAD * 2 + rows * rowH - gapY,
    unit: UNIT,
    nodes: placed,
    edges: placedEdges,
  };
}
