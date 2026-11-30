
const MAX_SEGMENTS = 64;

const VERTEX = `
  attribute vec2 aPos;
  void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAGMENT = `
  precision highp float;
  #define MAX_SEGMENTS ${MAX_SEGMENTS}

  uniform vec2 uRes;
  uniform vec2 uUnits;
  uniform float uTime;
  uniform int uCount;
  uniform vec4 uSeg[MAX_SEGMENTS];
  uniform vec4 uMeta[MAX_SEGMENTS];
  uniform float uEvent[MAX_SEGMENTS];

  const vec3 AMBER = vec3(1.0, 0.68, 0.24);
  const float SPEED = 110.0;

  void main() {
    vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uRes * uUnits;
    float light = 0.0;

    for (int i = 0; i < MAX_SEGMENTS; i++) {
      if (i >= uCount) break;
      vec4 s = uSeg[i];
      vec4 m = uMeta[i];
      if (m.w <= 0.001) continue;

      vec2 a = s.xy;
      vec2 ab = s.zw - a;
      float len = max(length(ab), 0.0001);
      float h = clamp(dot(p - a, ab) / (len * len), 0.0, 1.0);
      float d = length(p - a - ab * h);
      if (d > 14.0) continue;

      float along = m.x + h * len;
      float travel = m.y + 160.0;
      float head = mod(uTime * SPEED + m.z * travel, travel) - 40.0;
      float behind = head - along;
      float trail = behind < 0.0 ? smoothstep(-5.0, 0.0, behind) : exp(-behind / 55.0);

      if (uEvent[i] > 0.5) trail *= step(0.5, fract(behind / 18.0));

      float core = exp(-d * d / 1.2);
      float halo = exp(-d * d / 26.0);
      light += (core * 0.9 + halo * 0.35) * trail * m.w;
    }

    light = min(light, 1.4);
    gl_FragColor = vec4(AMBER * light, light);
  }
`;

interface FlowData {
  w: number;
  h: number;
  edges: { points: [number, number][]; event: boolean }[];
}

interface Segment {
  edge: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  offset: number;
  length: number;
  event: boolean;
}

function segmentsOf(data: FlowData): Segment[] {
  return data.edges.flatMap((edge, index) => {
    const lengths = edge.points.slice(1).map((pt, i) => Math.hypot(pt[0] - edge.points[i][0], pt[1] - edge.points[i][1]));
    const total = lengths.reduce((a, b) => a + b, 0);
    let offset = 0;
    return edge.points.slice(1).flatMap((pt, i) => {
      const prev = edge.points[i];
      const seg = { edge: index, x1: prev[0], y1: prev[1], x2: pt[0], y2: pt[1], offset, length: total, event: edge.event };
      offset += lengths[i];
      return lengths[i] > 0.5 ? [seg] : [];
    });
  });
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Could not create shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? "Compile failed");
  return shader;
}

export function startFlow(canvas: HTMLCanvasElement): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || canvas.dataset.started) return;
  canvas.dataset.started = "true";
  const svg = canvas.parentElement?.querySelector<SVGSVGElement>("svg[data-diagram]");
  const raw = canvas.dataset.flow;
  if (!svg || !raw) return;

  const data = JSON.parse(raw) as FlowData;
  const segments = segmentsOf(data).slice(0, MAX_SEGMENTS);
  if (segments.length === 0) return;
  const edgeEls = Array.from(svg.querySelectorAll<SVGGElement>(".edge"));

  const gl = canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false });
  if (!gl) return;

  let program: WebGLProgram;
  try {
    program = gl.createProgram()!;
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "Link failed");
  } catch (error: unknown) {
    console.warn("Drawing signals unavailable.", error);
    return;
  }
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, "aPos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const u = (name: string) => gl.getUniformLocation(program, name);
  gl.uniform2f(u("uUnits"), data.w, data.h);
  gl.uniform1i(u("uCount"), segments.length);
  gl.uniform4fv(u("uSeg"), new Float32Array(segments.flatMap((s) => [s.x1, s.y1, s.x2, s.y2])));
  gl.uniform1fv(u("uEvent"), new Float32Array(segments.map((s) => (s.event ? 1 : 0))));
  const uMeta = u("uMeta");
  const uRes = u("uRes");
  const uTime = u("uTime");
  const meta = new Float32Array(MAX_SEGMENTS * 4);
  const phase = (edge: number) => (edge * 0.618) % 1;

  const resize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uRes, canvas.width, canvas.height);
  };

  let visible = false;
  let frame = 0;
  const t0 = performance.now();

  const draw = (): void => {
    const focused = svg.classList.contains("is-focused");
    segments.forEach((s, i) => {
      const on = edgeEls[s.edge]?.classList.contains("on") ?? false;
      meta[i * 4] = s.offset;
      meta[i * 4 + 1] = s.length;
      meta[i * 4 + 2] = phase(s.edge);
      meta[i * 4 + 3] = focused ? (on ? 1 : 0) : 0.3;
    });
    gl.uniform4fv(uMeta, meta);
    gl.uniform1f(uTime, (performance.now() - t0) / 1000);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const loop = (): void => {
    draw();
    frame = visible && !document.hidden ? requestAnimationFrame(loop) : 0;
  };

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && frame === 0) loop();
  }).observe(canvas);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && visible && frame === 0) loop();
  });
  new ResizeObserver(resize).observe(canvas);
  resize();
}
