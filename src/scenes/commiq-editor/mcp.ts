
import { LatheGeometry, Quaternion, Vector2, Vector3, type BufferGeometry } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, hline, merge } from "./draw";
import { AT } from "./layout";
import { RACK, slotX } from "./main";

interface Server {
  name: string;
  port: number;
  tools: number;
  slot: string;
  flow: string;
  at: Vec3;
}

const SERVERS: readonly Server[] = [
  { name: "commiq-boards", port: 3300, tools: 38, slot: "boards", flow: "mcp-boards", at: [-3.05, -0.4, -0.3] },
  { name: "commiq-mock-server", port: 3200, tools: 20, slot: "mock-server", flow: "mcp-in", at: [0, 0, 0] },
  { name: "commiq-whiteboard", port: 3100, tools: 20, slot: "whiteboard", flow: "mcp-whiteboard", at: [2.55, 0.4, 0.3] },
];
const FIN = { pitch: 0.12, t: 0.04, h: 0.3, d: 0.36, banks: [-0.21, 0.21] };
const BODY = { h: 0.5, d: 1.0, pad: 0.16, deck: 0.78 };
const MAST = { r: 0.04, h: 0.42 };
const DISH = { r: 0.44, depth: 0.14, shell: 0.025 };

const finsPerBank = (s: Server): number => Math.ceil(s.tools / FIN.banks.length);
const lengthOf = (s: Server): number => BODY.pad + finsPerBank(s) * FIN.pitch + BODY.deck;

export function mcpLanding(slot: string): [number, number, number] {
  return [AT.main[0] + slotX(slot), AT.main[1] + RACK.h + 0.03, AT.main[2] - 0.4];
}

interface Dish {
  vertex: Vector3;
  aim: Vector3;
  focus: Vector3;
}

function dishOf(s: Server): Dish {
  const [cx, cy, cz] = s.at;
  const vertex = new Vector3(cx + lengthOf(s) / 2 - BODY.deck / 2, cy + BODY.h + MAST.h, cz);
  const [lx, ly, lz] = mcpLanding(s.slot);
  const aim = new Vector3(lx - AT.mcp[0], ly - AT.mcp[1], lz - AT.mcp[2]).sub(vertex).normalize();
  const focal = (DISH.r * DISH.r) / (4 * DISH.depth);
  return { vertex, aim, focus: vertex.clone().addScaledVector(aim, focal) };
}

function dishGeometry(): BufferGeometry {
  const pts: Vector2[] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const r = (DISH.r * i) / steps;
    pts.push(new Vector2(Math.max(r, 0.001), (DISH.depth * r * r) / (DISH.r * DISH.r)));
  }
  for (let i = steps; i >= 0; i--) {
    const r = (DISH.r * i) / steps;
    pts.push(new Vector2(Math.max(r, 0.001), (DISH.depth * r * r) / (DISH.r * DISH.r) + DISH.shell));
  }
  return new LatheGeometry(pts, 32);
}

function build(kit: Kit): CustomBuild {
  const bodies: BufferGeometry[] = [];
  const fins: BufferGeometry[] = [];
  const dishes: BufferGeometry[] = [];
  const finLines: number[] = [];
  const dishLines: number[] = [];
  const lamps = new Map<string, { pulse(strength?: number): void }>();
  let top = 0;

  for (const s of SERVERS) {
    const [cx, cy, cz] = s.at;
    const length = lengthOf(s);
    const x0 = cx - length / 2;
    const deckTop = cy + BODY.h;
    bodies.push(boxAt(length, BODY.h, BODY.d, cx, cy, cz));
    finLines.push(...hline(x0 + 0.08, x0 + length - 0.08, cy + BODY.h * 0.35, cz + BODY.d / 2 + 0.002));
    for (let k = 0; k < s.tools; k++) {
      const bank = FIN.banks[k % FIN.banks.length] + cz;
      const x = x0 + BODY.pad + FIN.pitch * (Math.floor(k / FIN.banks.length) + 0.5);
      fins.push(boxAt(FIN.t, FIN.h, FIN.d, x, deckTop, bank));
      const [zb, zf] = [bank - FIN.d / 2, bank + FIN.d / 2];
      finLines.push(x, deckTop + FIN.h, zb, x, deckTop + FIN.h, zf, x, deckTop + FIN.h, zf, x, deckTop, zf);
    }
    const dish = dishOf(s);
    const { vertex, aim, focus } = dish;
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), aim);
    dishes.push(cylinderAt(MAST.r, MAST.h, vertex.x, deckTop, vertex.z, 12));
    dishes.push(cylinderAt(0.12, 0.05, vertex.x, deckTop, vertex.z, 20));
    dishes.push(dishGeometry().applyQuaternion(q).translate(vertex.x, vertex.y, vertex.z));
    const rim = (a: number): Vector3 => new Vector3(Math.cos(a) * DISH.r, DISH.depth + DISH.shell, Math.sin(a) * DISH.r).applyQuaternion(q).add(vertex);
    const segments = 32;
    for (let i = 0; i < segments; i++) {
      const a = rim((i / segments) * Math.PI * 2);
      const b = rim(((i + 1) / segments) * Math.PI * 2);
      dishLines.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
    for (let i = 0; i < 3; i++) {
      const a = rim((i / 3) * Math.PI * 2 + 0.5);
      dishLines.push(a.x, a.y, a.z, focus.x, focus.y, focus.z);
    }
    lamps.set(s.flow, kit.indicator([focus.x, focus.y, focus.z], { size: 0.075 }));
    kit.inside(`${s.name} :${s.port}`, [x0 + 0.3, deckTop + FIN.h + 0.3, cz]);
    top = Math.max(top, deckTop + MAST.h + DISH.r);
  }

  kit.solid(merge(bodies), { tone: 0.46 });
  kit.solid(merge(fins), { tone: 0.7, noEdges: true });
  kit.lines(finLines, { opacity: 0.75, dash: 0 });
  kit.solid(merge(dishes), { tone: 0.74, noEdges: true });
  kit.lines(dishLines, { opacity: 0.85, dash: 0 });

  kit.onDepart((flowId) => lamps.get(flowId)?.pulse());
  return { top };
}

export const mcpShape: PieceShape = { kind: "custom", build };

export const MCP_UPLINKS: Readonly<Record<string, Vec3>> = Object.fromEntries(
  SERVERS.map((s) => {
    const f = dishOf(s).focus;
    return [s.flow, [f.x, f.y, f.z] as Vec3];
  }),
);

export const MCP_SLOTS: Readonly<Record<string, string>> = Object.fromEntries(SERVERS.map((s) => [s.flow, s.slot]));
