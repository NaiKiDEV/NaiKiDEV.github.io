import { BufferAttribute, BufferGeometry, Points, ShaderMaterial, Vector3, type Scene } from "three";
import { crispBlending } from "../../scene/materials";
import { PAINT } from "./palette";
import type { Segment, Watcher } from "./sim";
import type { Paint } from "./types";
import type { WireSet } from "./wires";

const MAX_POINTS = 1400;
const MAX_TOKENS = 260;
const SPEED = 5.5;
const MIN_MOVE = 0.35;
const MAX_MOVE = 14;
const MIN_WORK = 0.2;
const MAX_WORK = 2.5;
const FAIL_HOLD = 0.9;
const FADE = 0.3;
const TAIL = 3;
const TAIL_STEP = 0.11;
const BACKLOG = 5;
const SIZE = { body: 0.46, normal: 0.32, small: 0.2, pile: 0.24 };

const vertex = `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  uniform float uScale;
  uniform float uMax;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = min(aSize * uScale / -mv.z, uMax);
    gl_Position = projectionMatrix * mv;
  }
`;

const fragment = `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = dot(p, p);
    if (r > 1.0 || vAlpha <= 0.0) discard;
    float core = 1.0 - smoothstep(0.0, 0.22, r);
    float body = 1.0 - smoothstep(0.35, 1.0, r);
    vec3 col = mix(vColor, vec3(1.0, 0.97, 0.92), core * 0.55);
    gl_FragColor = vec4(col, (body * 0.9 + core * 0.1) * vAlpha);
  }
`;

type Played = (Segment & { closed?: boolean }) | { t: "end"; ok: boolean };

interface Token {
  segments: Played[];
  index: number;
  time: number;
  position: Vector3;
  shown: boolean;
  paint: Paint;
  size: number;
  seed: number;
}

export interface PileDot {
  x: number;
  y: number;
  z: number;
  paint: Paint;
}

export interface TokenLayer {
  watcher: Watcher;
  update(dt: number, moving: boolean, piles: readonly PileDot[]): void;
  setPixelScale(scale: number, dpr: number): void;
  clear(): void;
}

export function createTokens(scene: Scene, wires: WireSet, rest: (pieceId: string) => Vector3 | null): TokenLayer {
  const positions = new Float32Array(MAX_POINTS * 3);
  const colors = new Float32Array(MAX_POINTS * 3);
  const sizes = new Float32Array(MAX_POINTS);
  const alphas = new Float32Array(MAX_POINTS);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aColor", new BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
  geometry.setAttribute("aAlpha", new BufferAttribute(alphas, 1));
  const material = new ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms: { uScale: { value: 300 }, uMax: { value: 24 } } });
  crispBlending(material, true);
  material.depthTest = false;
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 20;
  scene.add(points);

  const tokens = new Map<number, Token>();
  let count = 0;
  const at = new Vector3();

  function push(p: Vector3, paint: Paint, size: number, alpha: number): void {
    if (count >= MAX_POINTS || alpha <= 0.001) return;
    positions[count * 3] = p.x;
    positions[count * 3 + 1] = p.y;
    positions[count * 3 + 2] = p.z;
    const c = PAINT[paint];
    colors[count * 3] = c.x;
    colors[count * 3 + 1] = c.y;
    colors[count * 3 + 2] = c.z;
    sizes[count] = size;
    alphas[count] = alpha;
    count++;
  }

  const watcher: Watcher = {
    segment(id, segment) {
      let token = tokens.get(id);
      if (!token) {
        if (tokens.size >= MAX_TOKENS) return;
        token = { segments: [], index: 0, time: 0, position: new Vector3(), shown: false, paint: segment.paint, size: SIZE.normal, seed: (id * 0.618034) % 1 };
        tokens.set(id, token);
      }
      token.segments.push(segment.t === "wait" ? { ...segment, closed: false } : segment);
    },
    resume(id) {
      const token = tokens.get(id);
      if (!token) return;
      for (let i = token.segments.length - 1; i >= 0; i--) {
        const s = token.segments[i];
        if (s.t === "wait") {
          s.closed = true;
          return;
        }
      }
    },
    end(id, ok) {
      tokens.get(id)?.segments.push({ t: "end", ok });
    },
  };

  function visualLength(s: Played): number {
    if (s.t === "move") {
      const found = wires.find(s.from, s.to);
      const length = found ? found.wire.length : 3;
      return Math.min(Math.max(s.dur, length / SPEED, MIN_MOVE), MAX_MOVE);
    }
    if (s.t === "work") return Math.min(Math.max(s.dur, MIN_WORK), MAX_WORK);
    if (s.t === "end") return s.ok ? FADE : FAIL_HOLD;
    return 0;
  }

  function place(token: Token, s: Played, t: number): number {
    if (s.t === "move") {
      const found = wires.find(s.from, s.to);
      token.paint = s.paint;
      token.size = s.paint === "fail" ? SIZE.body : s.small ? SIZE.small : s.paint === "upload" && s.dur > 1 ? SIZE.body : SIZE.normal;
      if (!found) {
        const a = rest(s.from);
        const b = rest(s.to);
        if (a && b) token.position.copy(a).lerp(b, t);
        return 1;
      }
      const u = found.reverse ? 1 - t : t;
      found.wire.curve.getPointAt(Math.min(Math.max(u, 0), 1), token.position);
      return 1;
    }
    if (s.t === "work") {
      token.paint = s.paint;
      const top = rest(s.at);
      if (top) {
        const angle = token.seed * Math.PI * 2 + t * 1.5;
        token.position.set(top.x + Math.cos(angle) * 0.22, top.y, top.z + Math.sin(angle) * 0.22);
      }
      return 1;
    }
    if (s.t === "end") {
      if (!s.ok) token.paint = "fail";
      return s.ok ? 1 - t : t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
    }
    return 0;
  }

  function drawTail(token: Token, s: Played, t: number, alpha: number): void {
    if (s.t !== "move") return;
    const found = wires.find(s.from, s.to);
    if (!found) return;
    const span = TAIL_STEP / Math.max(found.wire.length, 0.1);
    for (let i = 1; i <= TAIL; i++) {
      const back = t - i * span;
      if (back < 0) break;
      found.wire.curve.getPointAt(found.reverse ? 1 - back : back, at);
      push(at, token.paint, token.size * (1 - i / (TAIL + 1)), alpha * (1 - i / (TAIL + 1)) * 0.8);
    }
  }

  function step(token: Token, dt: number, moving: boolean): boolean {
    let budget = token.segments.length - token.index > BACKLOG ? dt * 2.5 : dt;
    for (;;) {
      const s = token.segments[token.index];
      if (!s) {
        if (token.shown) push(token.position, token.paint, token.size, 1);
        return true;
      }
      if (s.t === "wait") {
        if (!s.closed) return true;
        token.index++;
        token.time = 0;
        continue;
      }
      const length = visualLength(s);
      token.time += budget;
      budget = 0;
      if (token.time >= length && s.t !== "end") {
        budget = token.time - length;
        token.time = 0;
        token.index++;
        continue;
      }
      const t = Math.min(token.time / length, 1);
      const alpha = place(token, s, t);
      token.shown = true;
      if (s.t === "end" && token.time >= length) return false;
      if (!moving && s.t !== "end") return true;
      push(token.position, token.paint, token.size, alpha);
      if (moving) drawTail(token, s, t, alpha);
      return true;
    }
  }

  return {
    watcher,
    update(dt, moving, piles) {
      count = 0;
      for (const dot of piles) {
        at.set(dot.x, dot.y, dot.z);
        push(at, dot.paint, SIZE.pile, 0.9);
      }
      for (const [id, token] of tokens) if (!step(token, dt, moving)) tokens.delete(id);
      geometry.setDrawRange(0, count);
      for (const name of ["position", "aColor", "aSize", "aAlpha"]) geometry.getAttribute(name).needsUpdate = true;
    },
    setPixelScale(scale, dpr) {
      material.uniforms.uScale.value = scale;
      material.uniforms.uMax.value = 26 * dpr;
    },
    clear() {
      tokens.clear();
    },
  };
}
