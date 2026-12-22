
export const lineVertex =  `
  attribute float lineDistance;
  varying float vDist;
  void main() {
    vDist = lineDistance;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const lineFragment =  `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uDash;
  varying float vDist;
  void main() {
    if (uDash > 0.0 && fract(vDist / uDash) > 0.55) discard;
    gl_FragColor = vec4(uColor, uOpacity);
  }
`;

export const packetVertex =  `
  attribute float aSize;
  attribute float aGlow;
  uniform float uScale;
  uniform float uMaxSize;
  varying float vGlow;
  void main() {
    vGlow = aGlow;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = min(aSize * uScale / -mv.z, uMaxSize);
    gl_Position = projectionMatrix * mv;
  }
`;

export const packetFragment =  `
  uniform vec3 uColor;
  uniform vec3 uHot;
  varying float vGlow;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = dot(p, p);
    if (r > 1.0 || vGlow <= 0.0) discard;
    float core = 1.0 - smoothstep(0.0, 0.25, r);
    float body = 1.0 - smoothstep(0.2, 1.0, r);
    vec3 col = mix(uColor, uHot, core);
    gl_FragColor = vec4(col, (body * 0.85 + core * 0.15) * vGlow);
  }
`;

export const fullscreenVertex =  `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const glowExtractFragment =  `
  uniform sampler2D uScene;
  uniform vec3 uAccent;
  varying vec2 vUv;
  void main() {
    vec4 s = texture2D(uScene, vUv);
    s.rgb = min(s.rgb, 1.0);
    float crisp = clamp(1.0 - s.a, 0.0, 1.0);
    float chroma = max(s.r, max(s.g, s.b)) - min(s.r, min(s.g, s.b));
    vec3 tint = s.rgb - (s.r + s.g + s.b) / 3.0;
    vec3 accentTint = normalize(uAccent - (uAccent.r + uAccent.g + uAccent.b) / 3.0);
    float hue = dot(tint, accentTint) / max(length(tint), 1e-4);
    float amber = smoothstep(0.84, 0.95, hue) * smoothstep(0.15, 0.5, chroma);
    gl_FragColor = vec4(s.rgb * crisp * amber, 1.0);
  }
`;

export const blurFragment =  `
  uniform sampler2D uSource;
  uniform vec2 uStep;
  varying vec2 vUv;
  void main() {
    vec3 sum = texture2D(uSource, vUv).rgb * 0.227;
    sum += texture2D(uSource, vUv + uStep * 1.385).rgb * 0.316;
    sum += texture2D(uSource, vUv - uStep * 1.385).rgb * 0.316;
    sum += texture2D(uSource, vUv + uStep * 3.231).rgb * 0.07;
    sum += texture2D(uSource, vUv - uStep * 3.231).rgb * 0.07;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

export const distanceFragment =  `
  precision highp float;

  uniform highp sampler2D uDepth;
  uniform vec2 uLens;
  varying vec2 vUv;

  void main() {
    float depth = texture2D(uDepth, vUv).r * 2.0 - 1.0;
    gl_FragColor = vec4(1.0 / (uLens.x * depth + uLens.y), 0.0, 0.0, 1.0);
  }
`;

export const occlusionFragment =  `
  precision highp float;

  #define SAMPLES 16
  #define TURNS 7.0

  uniform highp sampler2D uDistance;
  uniform vec4 uView;
  uniform vec2 uRes;
  uniform float uReach;
  uniform float uPixels;
  uniform float uStrength;
  varying vec2 vUv;

  vec3 viewAt(vec2 uv) {
    float z = texture2D(uDistance, uv).r;
    return vec3(((uv * 2.0 - 1.0) * uView.xy + uView.zw) * z, -z);
  }

  vec3 nearer(vec3 a, vec3 b) {
    return abs(a.z) < abs(b.z) ? a : b;
  }

  void main() {
    vec3 p = viewAt(vUv);
    vec2 px = 1.0 / uRes;
    vec3 dx = nearer(viewAt(vUv + vec2(px.x, 0.0)) - p, p - viewAt(vUv - vec2(px.x, 0.0)));
    vec3 dy = nearer(viewAt(vUv + vec2(0.0, px.y)) - p, p - viewAt(vUv - vec2(0.0, px.y)));
    vec3 n = normalize(cross(dx, dy));

    float spin = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
    float reach = uReach * uPixels / max(-p.z, 0.1);
    float reach2 = uReach * uReach;
    float sum = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
      float t = (float(i) + 0.5) / float(SAMPLES);
      float a = t * TURNS * 6.2831853 + spin;
      vec3 v = viewAt(vUv + vec2(cos(a), sin(a)) * t * reach / uRes) - p;
      float d2 = dot(v, v);
      float f = max(reach2 - d2, 0.0) / reach2;
      sum += f * f * max(dot(v, n) - 0.012, 0.0) / (sqrt(d2) + 0.02);
    }
    gl_FragColor = vec4(vec3(pow(clamp(1.0 - sum * uStrength / float(SAMPLES), 0.0, 1.0), 1.4)), 1.0);
  }
`;

export const occlusionBlurFragment =  `
  precision highp float;

  uniform sampler2D uSource;
  uniform highp sampler2D uDistance;
  uniform vec2 uStep;
  varying vec2 vUv;

  void main() {
    float here = texture2D(uDistance, vUv).r;
    float sum = 0.0;
    float weight = 0.0;
    for (int i = -3; i <= 3; i++) {
      vec2 uv = vUv + uStep * float(i);
      float w = exp(-float(i * i) * 0.16) * max(1.0 - abs(texture2D(uDistance, uv).r - here) * 2.5, 0.001);
      sum += texture2D(uSource, uv).r * w;
      weight += w;
    }
    gl_FragColor = vec4(vec3(sum / weight), 1.0);
  }
`;

export const veilVertex =  `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vView = -mv.xyz;
    vNormal = normalMatrix * normal;
    gl_Position = projectionMatrix * mv;
  }
`;

export const veilFragment =  `
  uniform highp sampler2D uDepth;
  uniform vec2 uRes;
  uniform float uClarity;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    if (gl_FragCoord.z > texture2D(uDepth, gl_FragCoord.xy / uRes).r) discard;
    float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 3.0);
    gl_FragColor = vec4(1.0, uClarity, rim, 1.0);
  }
`;

export const printFragment =  `
  precision highp float;

  #define ANG_INK 0.7853982
  #define ANG_ACCENT 1.3089969
  #define KNEE 0.5
  #define SHOULDER 0.32

  uniform sampler2D uScene;
  uniform sampler2D uGlow;
  uniform sampler2D uOcclusion;
  uniform sampler2D uVeil;
  uniform sampler2D uFrost;
  uniform float uVeiled;
  uniform vec2 uRes;
  uniform float uDpr;
  uniform float uTime;
  uniform float uCell;
  uniform vec3 uPaper;
  uniform vec3 uInk;
  uniform vec3 uAccent;
  uniform float uGlowStrength;
  uniform float uScreen;

  varying vec2 vUv;

  vec2 rot(vec2 v, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(c * v.x - s * v.y, s * v.x + c * v.y);
  }

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float accentSeparation(vec3 c) {
    float chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    return clamp(chroma * 2.2 - 0.06, 0.0, 1.0);
  }

  float shoulder(float t) {
    return t < KNEE ? t : KNEE + SHOULDER * (1.0 - exp((KNEE - t) / SHOULDER));
  }

  float inkSeparation(vec3 c) {
    float lum = dot(c, vec3(0.299, 0.587, 0.114));
    return clamp(shoulder(lum * 1.15) - accentSeparation(c) * 0.45, 0.0, 1.0);
  }

  vec3 screenInk(vec3 base, vec3 inkColour, float amount) {
    return 1.0 - (1.0 - base) * (1.0 - inkColour * amount);
  }

  float dotMask(float tone, float dist, float cell) {
    tone = clamp(tone, 0.0, 1.0);
    float r = mix(cell * sqrt(tone / 3.14159), cell * 0.7071, smoothstep(0.75, 1.0, tone));
    float aa = 0.8 * uDpr;
    return (1.0 - smoothstep(r - aa, r + aa, dist)) * smoothstep(0.0, 1.0, r / aa);
  }

  vec3 cellAt(vec2 frag, float angle, float cell) {
    vec2 q = rot(frag, angle);
    vec2 cq = (floor(q / cell) + 0.5) * cell;
    return vec3(rot(cq, -angle), length(q - cq));
  }

  vec4 sceneAt(vec2 p) {
    vec2 uv = clamp(p / uRes, 0.0, 1.0);
    vec4 s = texture2D(uScene, uv);
    s.rgb *= mix(1.0, texture2D(uOcclusion, uv).r, clamp(min(s.a, 2.0 - s.a), 0.0, 1.0));
    return s;
  }

  vec3 frostAt(vec2 p, float clarity) {
    vec2 uv = clamp(p / uRes, 0.0, 1.0);
    return mix(texture2D(uFrost, uv).rgb, min(texture2D(uScene, uv).rgb, 1.0), clarity);
  }

  vec3 frosted(vec2 frag, float clarity) {
    vec3 here = frostAt(frag, clarity);
    vec3 ink = cellAt(frag, ANG_INK, uCell * 1.35);
    vec3 acc = cellAt(frag, ANG_ACCENT, uCell * 1.35);
    vec3 accSample = frostAt(acc.xy, clarity);
    vec3 dots = screenInk(uPaper, uAccent, dotMask(accentSeparation(accSample), acc.z, uCell * 1.35));
    dots = screenInk(dots, uInk, dotMask(inkSeparation(frostAt(ink.xy, clarity)), ink.z, uCell * 1.35));
    vec3 solid = screenInk(uPaper, uAccent, accentSeparation(here) * 0.9);
    solid = screenInk(solid, uInk, inkSeparation(here) * 0.75);
    return mix(solid, dots, uScreen * 0.6);
  }

  float printedOf(float a) {
    return min(a, 1.0) - clamp(a - 1.0, 0.0, 1.0);
  }

  float exactOf(float a) {
    return clamp(a - 1.0, 0.0, 1.0);
  }

  void main() {
    vec2 frag = gl_FragCoord.xy;
    vec4 here = sceneAt(frag);
    float printedHere = printedOf(here.a);
    float exact = exactOf(here.a);

    vec3 ink = cellAt(frag, ANG_INK, uCell);
    vec4 inkSample = sceneAt(ink.xy);
    float inkTone = inkSeparation(inkSample.rgb) * printedOf(inkSample.a);

    vec3 acc = cellAt(frag + vec2(1.4, -1.0) * uDpr, ANG_ACCENT, uCell);
    vec4 accSample = sceneAt(acc.xy);
    float accTone = accentSeparation(accSample.rgb) * printedOf(accSample.a);

    float grain = (hash(floor(frag / uDpr) + floor(uTime * 12.0)) - 0.5) * 0.018;
    vec3 paper = uPaper + grain;
    vec3 dots = screenInk(paper, uAccent, dotMask(accTone, acc.z, uCell));
    dots = screenInk(dots, uInk, dotMask(inkTone, ink.z, uCell));

    vec3 solid = screenInk(paper, uAccent, accentSeparation(here.rgb) * printedHere * 0.85);
    solid = screenInk(solid, uInk, inkSeparation(here.rgb) * printedHere * 0.85);
    vec3 col = mix(solid, dots, uScreen);

    col = mix(here.rgb, col, printedHere);

    vec4 veil = texture2D(uVeil, vUv) * uVeiled;
    if (veil.r > 0.0) {
      col = mix(col, frosted(frag, veil.g) + uInk * (0.035 + veil.b * 0.42), veil.r);
    }

    col += texture2D(uGlow, vUv).rgb * uGlowStrength * (1.0 - exact) * (1.0 - veil.r * 0.65);

    vec2 v = vUv - 0.5;
    col *= 1.0 - dot(v, v) * 0.55 * (1.0 - exact);
    gl_FragColor = vec4(col, 1.0);
  }
`;


export const screenVertex =  `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const screenFragment =  `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform float uInvert;
  uniform float uDevelop;
  uniform float uShow;
  uniform vec2 uSize;
  uniform float uCell;
  uniform float uRadius;
  uniform float uLodBias;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float roundedBox(vec2 p, vec2 halfSize, float r) {
    vec2 q = abs(p) - halfSize + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }

  float dotFill(vec2 p, float t, float seed) {
    if (t >= 1.0) return 1.0;
    if (t <= 0.0) return 0.0;
    vec2 cell = floor(p / uCell);
    vec2 centre = (cell + 0.5) * uCell;
    float reach = length(centre / (uSize * 0.5)) * 0.7071;
    float start = reach * 0.62 + hash(cell + seed) * 0.28;
    float grow = clamp((t * 1.45 - start) / 0.45, 0.0, 1.0);
    float r = grow * 0.75 * uCell;
    float d = length(p - centre);
    float aa = fwidth(d);
    return 1.0 - smoothstep(r - aa, r + aa, d);
  }

  void main() {
    vec2 p = (vUv - 0.5) * uSize;
    if (uRadius > 0.0 && roundedBox(p, uSize * 0.5, uRadius) > 0.0) discard;
    if (dotFill(p, uShow, 17.0) < 0.5) discard;

    vec3 image = uHasMap > 0.5 ? texture2D(uMap, vUv, uLodBias).rgb : vec3(0.14);
    float lum = dot(image, vec3(0.299, 0.587, 0.114));
    vec3 printed = uInvert > 0.5 ? clamp(image + (1.0 - 2.0 * lum), 0.0, 1.0) : image;

    float developed = dotFill(p, uDevelop, 0.0);
    gl_FragColor = vec4(mix(printed * 0.9, image, developed), 1.0 + developed);
  }
`;
