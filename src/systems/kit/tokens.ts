import { AddEquation, BufferAttribute, BufferGeometry, CustomBlending, OneFactor, OneMinusSrcAlphaFactor, Points, ShaderMaterial, Vector3, ZeroFactor, type Scene } from "three";
import { PAINT } from "./palette";
import type { Segment, Watcher } from "./sim";
import type { Paint } from "./types";
import { BROKEN_AT, type WireSet } from "./wires";

const MAX_POINTS = 1400;
const MAX_TOKENS = 260;
const SPEED = 7;
const MIN_MOVE = 0.3;
const MAX_MOVE = 14;
const MIN_WORK = 0.12;
const MAX_WORK = 2.5;
const FAIL_HOLD = 1.1;
const FADE = 0.12;
const LANE = 0.09;
const SCATTER = 0.62;
const TAIL = 3;
const TAIL_STEP = 0.11;
const BACKLOG = 5;
const SIZE = { body: 0.5, normal: 0.36, small: 0.24, fail: 0.66 };

const vertex = `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  uniform float uScale;
  uniform float uMin;
  uniform float uMax;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uScale / -mv.z, uMin, uMax);
    gl_Position = projectionMatrix * mv;
  }
`;

const fragment = `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = dot(p, p);
    if (r > 1.0 || vAlpha == 0.0) discard;
    if (vAlpha < 0.0) {
      float bar = min(abs(p.x - p.y), abs(p.x + p.y));
      float ink = 1.0 - smoothstep(0.16, 0.34, bar);
      if (ink <= 0.01) discard;
      gl_FragColor = vec4(vColor * ink * -vAlpha, ink * -vAlpha);
      return;
    }
    float core = 1.0 - smoothstep(0.0, 0.22, r);
    float body = 1.0 - smoothstep(0.35, 1.0, r);
    vec3 col = mix(vColor, vec3(1.0, 0.97, 0.92), core * 0.55);
    gl_FragColor = vec4(col * (body * 0.9 + core * 0.1) * vAlpha, 0.0);
  }
`;

type Played = (Segment & { closed?: boolean }) | { t: "end"; ok: boolean };

interface Token {
  segments: Played[];
  index: number;
  time: number;
  position: Vector3;
  resting: boolean;
  dropped: boolean;
  paint: Paint;
  size: number;
  seed: number;
}

export interface TokenLayer {
  watcher: Watcher;
  update(dt: number): boolean;
  setPixelScale(scale: number, dpr: number): void;
  release(): void;
  clear(): void;
}

export type Arrival = (from: string, to: string, seed: number, paint: Paint) => void;

export function createTokens(scene: Scene, wires: WireSet, rest: (pieceId: string) => Vector3 | null, arrive: Arrival): TokenLayer {
  const positions = new Float32Array(MAX_POINTS * 3);
  const colors = new Float32Array(MAX_POINTS * 3);
  const sizes = new Float32Array(MAX_POINTS);
  const alphas = new Float32Array(MAX_POINTS);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aColor", new BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
  geometry.setAttribute("aAlpha", new BufferAttribute(alphas, 1));
  const material = new ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms: { uScale: { value: 300 }, uMin: { value: 3 }, uMax: { value: 24 } } });
  material.transparent = true;
  material.depthWrite = false;
  material.blending = CustomBlending;
  material.blendEquation = AddEquation;
  material.blendSrc = OneFactor;
  material.blendDst = OneMinusSrcAlphaFactor;
  material.blendSrcAlpha = ZeroFactor;
  material.blendDstAlpha = OneFactor;
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 20;
  scene.add(points);

  const tokens = new Map<number, Token>();
  let leaving: Token[] = [];
  let count = 0;
  const at = new Vector3();
  const ahead = new Vector3();

  function push(p: Vector3, paint: Paint, size: number, alpha: number): void {
    if (count >= MAX_POINTS || Math.abs(alpha) <= 0.001) return;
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

  function closeWait(token: Token | undefined): void {
    for (let i = (token?.segments.length ?? 0) - 1; i >= 0; i--) {
      const s = token?.segments[i];
      if (s?.t !== "wait") continue;
      s.closed = true;
      return;
    }
  }

  const watcher: Watcher = {
    segment(id, segment) {
      let token = tokens.get(id);
      if (!token) {
        if (tokens.size >= MAX_TOKENS) return;
        token = { segments: [], index: 0, time: 0, position: new Vector3(), resting: true, dropped: false, paint: segment.paint, size: SIZE.normal, seed: (id * 0.618034) % 1 };
        tokens.set(id, token);
      }
      token.segments.push(segment.t === "wait" ? { ...segment, closed: false } : segment);
    },
    resume(id) {
      closeWait(tokens.get(id));
    },
    end(id, ok) {
      const token = tokens.get(id);
      closeWait(token);
      token?.segments.push({ t: "end", ok });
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

  type Found = NonNullable<ReturnType<WireSet["find"]>>;

  function onWire({ wire, reverse }: Found, t: number, out: Vector3): void {
    const share = Math.min(Math.max(t, 0), 1) * (wire.broken ? BROKEN_AT : 1);
    const u = reverse ? 1 - share : share;
    wire.at(u, out);
    wire.at(Math.min(u + 0.03, 1), ahead);
    if (u > 0.97) {
      wire.at(u - 0.03, ahead);
      ahead.subVectors(out, ahead);
    } else ahead.sub(out);
    const length = Math.hypot(ahead.x, ahead.z) || 1;
    const side = reverse ? -LANE : LANE;
    out.x -= (ahead.z / length) * side;
    out.z += (ahead.x / length) * side;
  }

  function place(token: Token, s: Played, t: number): number {
    if (s.t === "move") {
      const found = wires.find(s.from, s.to);
      token.paint = s.paint;
      token.size = s.small && s.paint !== "fail" ? SIZE.small : s.paint === "upload" && s.dur > 1 ? SIZE.body : SIZE.normal;
      if (!found) {
        const a = rest(s.from);
        const b = rest(s.to);
        if (a && b) token.position.copy(a).lerp(b, t);
        return 1;
      }
      onWire(found, t, token.position);
      return 1;
    }
    if (s.t === "work") {
      token.paint = s.paint;
      return 0;
    }
    if (s.t === "end") {
      if (s.ok) return token.resting ? 0 : 1 - t;
      if (token.position.lengthSq() === 0) return 0;
      token.paint = "fail";
      token.size = SIZE.fail;
      if (!token.dropped) {
        token.dropped = true;
        const angle = token.seed * Math.PI * 14;
        const reach = SCATTER * Math.sqrt((token.seed * 7) % 1);
        token.position.x += Math.cos(angle) * reach;
        token.position.z += Math.sin(angle) * reach;
        token.position.y = 0.08;
      }
      return -(t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4);
    }
    return 0;
  }

  function drawTail(token: Token, s: Played, t: number, alpha: number): void {
    if (s.t !== "move") return;
    const found = wires.find(s.from, s.to);
    if (!found) return;
    const span = TAIL_STEP / Math.max(found.wire.length * (found.wire.broken ? BROKEN_AT : 1), 0.1);
    for (let i = 1; i <= TAIL; i++) {
      const back = t - i * span;
      if (back < 0) break;
      onWire(found, back, at);
      push(at, token.paint, token.size * (1 - i / (TAIL + 1)), alpha * (1 - i / (TAIL + 1)) * 0.8);
    }
  }

  function step(token: Token, dt: number): boolean {
    let budget = token.segments.length - token.index > BACKLOG ? dt * 2.5 : dt;
    for (;;) {
      const s = token.segments[token.index];
      if (!s) {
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
        if (s.t === "move") arrive(s.from, s.to, token.seed, s.paint);
        budget = token.time - length;
        token.time = 0;
        token.index++;
        continue;
      }
      const t = Math.min(token.time / length, 1);
      const alpha = place(token, s, t);
      if (s.t !== "end") token.resting = s.t === "work";
      if (s.t === "end" && token.time >= length) return false;
      push(token.position, token.paint, token.size, alpha);
      drawTail(token, s, t, alpha);
      return true;
    }
  }

  return {
    watcher,
    update(dt) {
      const before = count;
      count = 0;
      leaving = leaving.filter((token) => step(token, dt));
      for (const [id, token] of tokens) if (!step(token, dt)) tokens.delete(id);
      geometry.setDrawRange(0, count);
      for (const name of ["position", "aColor", "aSize", "aAlpha"]) geometry.getAttribute(name).needsUpdate = true;
      return before > 0 || count > 0;
    },
    setPixelScale(scale, dpr) {
      material.uniforms.uScale.value = scale;
      material.uniforms.uMin.value = 3.2 * dpr;
      material.uniforms.uMax.value = 26 * dpr;
    },
    release() {
      for (const token of tokens.values()) {
        const now = token.segments[token.index];
        if (!now || now.t === "wait" || now.t === "work") continue;
        token.segments = now.t === "end" ? [now] : [now, { t: "end", ok: true }];
        token.index = 0;
        leaving.push(token);
      }
      tokens.clear();
    },
    clear() {
      tokens.clear();
      leaving = [];
    },
  };
}
