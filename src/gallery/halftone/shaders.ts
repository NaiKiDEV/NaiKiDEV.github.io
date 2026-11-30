
export const sceneVertex =  `
  varying vec2 vUv;
  varying vec3 vWorld;

  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const printPlaneFragment =  `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform float uDevelop;
  uniform float uAspect;
  uniform float uFade;
  uniform float uInvert;

  varying vec2 vUv;

  void main() {
    vec2 edge = min(vUv, 1.0 - vUv);
    float d = min(edge.x * uAspect, edge.y);

    vec3 col = uHasMap > 0.5 ? texture2D(uMap, vUv).rgb : vec3(0.62);
    col = mix(vec3(0.5, 0.49, 0.45), col, step(0.004, d));
    col = mix(vec3(0.0), col, uFade);

    float alpha = (uInvert > 0.5 ? 0.5 : 0.0) + 0.48 * (1.0 - uDevelop);
    gl_FragColor = vec4(col, alpha);
  }
`;

export const shadowFragment =  `
  uniform float uStrength;
  uniform float uFade;
  void main() {
    gl_FragColor = vec4(vec3(uStrength * uFade), 1.0);
  }
`;

export const fullscreenVertex =  `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const printPassFragment =  `
  precision highp float;

  #define ANG_INK 0.7853982
  #define ANG_ACCENT 1.3089969

  uniform sampler2D uScene;
  uniform vec2 uRes;
  uniform float uDpr;
  uniform float uTime;
  uniform float uCell;
  uniform vec2 uPointer;
  uniform float uEnergy;
  uniform float uLens;
  uniform vec3 uPaper;
  uniform vec3 uInk;
  uniform vec3 uAccent;

  varying vec2 vUv;

  vec2 rot(vec2 v, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(c * v.x - s * v.y, s * v.x + c * v.y);
  }

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float ripple(vec2 p) {
    float d = distance(p, uPointer) / uDpr;
    float wave = sin(d * 0.075 - uTime * 4.2);
    return wave * exp(-d / 170.0) * uEnergy;
  }

  float accentSeparation(vec3 c) {
    float chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    return clamp(chroma * 1.5 - 0.12, 0.0, 1.0);
  }

  float inkSeparation(vec3 c) {
    float lum = dot(c, vec3(0.299, 0.587, 0.114));
    return clamp(lum * 1.08 - accentSeparation(c) * 0.3, 0.0, 1.0);
  }

  vec3 screenInk(vec3 base, vec3 inkColour, float amount) {
    return 1.0 - (1.0 - base) * (1.0 - inkColour * amount);
  }

  float dotMask(float tone, float dist, float cell) {
    if (tone < 0.02) return 0.0;
    tone = clamp(tone, 0.0, 1.0);
    float r = mix(cell * sqrt(tone / 3.14159), cell * 0.7071, smoothstep(0.72, 1.0, tone));
    float aa = 0.9 * uDpr;
    return 1.0 - smoothstep(r - aa, r + aa, dist);
  }

  vec3 cellAt(vec2 frag, float angle, float cell) {
    vec2 q = rot(frag, angle);
    vec2 cq = (floor(q / cell) + 0.5) * cell;
    return vec3(rot(cq, -angle), length(q - cq));
  }

  vec3 decodePrint(float a) {
    if (a > 0.99) return vec3(0.0);
    if (a >= 0.49) return vec3(1.0 - (a - 0.5) / 0.48, 1.0, 1.0);
    return vec3(1.0 - a / 0.48, 0.0, 1.0);
  }

  vec3 forRiso(vec4 s) {
    if (decodePrint(s.a).y < 0.5) return s.rgb;
    float lum = dot(s.rgb, vec3(0.299, 0.587, 0.114));
    return clamp(s.rgb + (1.0 - 2.0 * lum), 0.0, 1.0);
  }

  float lensAt(vec2 p) {
    float d = distance(p, uPointer) / uDpr;
    return uLens * (1.0 - smoothstep(88.0, 98.0, d));
  }

  vec4 sceneAt(vec2 p) {
    return texture2D(uScene, clamp(p / uRes, 0.0, 1.0));
  }

  vec2 rippleShift(vec2 c) {
    vec2 away = normalize(c - uPointer + vec2(0.0001));
    return -away * ripple(c) * 12.0 * uDpr;
  }

  void main() {
    vec2 frag = gl_FragCoord.xy;
    vec4 here = sceneAt(frag);

    vec3 ink = cellAt(frag, ANG_INK, uCell);
    vec4 inkSample = sceneAt(ink.xy + rippleShift(ink.xy));
    float inkTone = inkSeparation(forRiso(inkSample));

    vec3 accent = cellAt(frag + vec2(1.6, -1.1) * uDpr, ANG_ACCENT, uCell);
    vec4 accentSample = sceneAt(accent.xy);
    float accentTone = max(accentSeparation(forRiso(accentSample)), max(ripple(accent.xy), 0.0) * 0.55);

    float grain = (hash(floor(frag / uDpr)) - 0.5) * 0.022;
    vec3 paper = uPaper + grain;
    vec3 riso = paper;
    riso = screenInk(riso, uAccent, dotMask(accentTone, accent.z, uCell));
    riso = screenInk(riso, uInk, dotMask(inkTone, ink.z, uCell));

    vec3 printHere = decodePrint(here.a);
    float lens = lensAt(frag) * printHere.z;
    float developHere = max(printHere.x, lens);
    float develop = max(decodePrint(inkSample.a).x, developHere);
    if (develop <= 0.001) {
      gl_FragColor = vec4(riso, 1.0);
      return;
    }

    float fine = uCell * 0.6;
    vec3 colourCell = cellAt(frag, ANG_INK, fine);
    vec4 colourSample = sceneAt(colourCell.xy);
    float radius = fine * 0.66;
    float colourDot = 1.0 - smoothstep(radius - uDpr, radius + uDpr, colourCell.z);
    vec3 dots = mix(paper, colourSample.rgb, colourDot * decodePrint(colourSample.a).z);

    vec3 col = mix(riso, dots, smoothstep(0.0, 0.5, develop));
    col = mix(col, here.rgb, smoothstep(0.5, 0.95, developHere));
    gl_FragColor = vec4(col, 1.0);
  }
`;
