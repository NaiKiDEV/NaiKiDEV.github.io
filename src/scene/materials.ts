
import {
  AddEquation,
  Color,
  CustomBlending,
  GreaterDepth,
  LessEqualDepth,
  MeshLambertMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  SrcAlphaFactor,
  Vector3,
  ZeroFactor,
} from "three";
import { lineFragment, lineVertex, packetFragment, packetVertex } from "./shaders";

export const INK = new Vector3(0.925, 0.91, 0.875);
export const ACCENT = new Vector3(1.0, 0.698, 0.243);
export const HOT = new Vector3(1.0, 0.93, 0.78);

export function crispBlending(material: ShaderMaterial, additive: boolean): void {
  material.blending = CustomBlending;
  material.blendEquation = AddEquation;
  material.blendSrc = SrcAlphaFactor;
  material.blendDst = additive ? OneFactor : OneMinusSrcAlphaFactor;
  material.blendEquationAlpha = AddEquation;
  material.blendSrcAlpha = ZeroFactor;
  material.blendDstAlpha = OneMinusSrcAlphaFactor;
  material.transparent = true;
  material.depthWrite = false;
}

export interface LineOptions {
  color?: Vector3;
  opacity?: number;
  dash?: number;
  hidden?: boolean;
}

export type LineMaterial = ShaderMaterial & {
  uniforms: { uColor: { value: Vector3 }; uOpacity: { value: number }; uDash: { value: number } };
};

export function lineMaterial({ color = INK, opacity = 1, dash = 0, hidden = false }: LineOptions = {}): LineMaterial {
  const material = new ShaderMaterial({
    vertexShader: lineVertex,
    fragmentShader: lineFragment,
    uniforms: {
      uColor: { value: color.clone() },
      uOpacity: { value: opacity },
      uDash: { value: dash },
    },
  });
  crispBlending(material, false);
  material.depthFunc = hidden ? GreaterDepth : LessEqualDepth;
  return material as LineMaterial;
}

export type PacketMaterial = ShaderMaterial & { uniforms: { uScale: { value: number }; uMaxSize: { value: number } } };

export function packetMaterial(): PacketMaterial {
  const material = new ShaderMaterial({
    vertexShader: packetVertex,
    fragmentShader: packetFragment,
    uniforms: {
      uColor: { value: ACCENT.clone() },
      uHot: { value: HOT.clone() },
      uScale: { value: 300 },
      uMaxSize: { value: 22 },
    },
  });
  crispBlending(material, true);
  return material as PacketMaterial;
}

const indicatorVertex =  `
  attribute vec2 aCorner;
  attribute float aSize;
  attribute float aLevel;
  varying vec2 vUv;
  varying float vLevel;
  varying float vReach;
  void main() {
    vLevel = aLevel;
    vReach = 1.0 + aLevel * 2.4;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    mv.xyz += normalize(-mv.xyz) * aSize * 1.5;
    mv.xy += aCorner * aSize * vReach;
    vUv = aCorner * vReach;
    gl_Position = projectionMatrix * mv;
  }
`;

const indicatorFragment =  `
  uniform vec3 uInk;
  uniform vec3 uAccent;
  uniform vec3 uHot;
  uniform float uDim;
  varying vec2 vUv;
  varying float vLevel;
  varying float vReach;
  void main() {
    float r = length(vUv);
    if (r > vReach) discard;
    float aa = max(fwidth(r), 0.04);
    float bezel = 1.0 - smoothstep(0.11 - aa, 0.11 + aa, abs(r - 0.84));
    float lens = 1.0 - smoothstep(0.62 - aa, 0.62 + aa, r);
    float glint = 1.0 - smoothstep(0.17 - aa, 0.17 + aa, length(vUv - vec2(-0.24, 0.26)));
    float rest = max(bezel * 0.85, max(lens * 0.4, glint * 0.9));
    float lit = clamp(vLevel, 0.0, 1.0);
    float core = (1.0 - smoothstep(0.82 - aa, 0.82 + aa, r)) * lit;
    float halo = (1.0 - smoothstep(0.0, vReach, r)) * lit;
    vec3 col = mix(uInk, mix(uAccent, uHot, core * 0.7), smoothstep(0.0, 0.25, lit));
    float a = max(rest, core * 0.95 + halo * 0.6);
    gl_FragColor = vec4(col, a * uDim);
  }
`;

export type IndicatorMaterial = ShaderMaterial & { uniforms: { uDim: { value: number } } };

export function indicatorMaterial(): IndicatorMaterial {
  const material = new ShaderMaterial({
    vertexShader: indicatorVertex,
    fragmentShader: indicatorFragment,
    uniforms: {
      uInk: { value: INK.clone() },
      uAccent: { value: ACCENT.clone() },
      uHot: { value: HOT.clone() },
      uDim: { value: 1 },
    },
  });
  crispBlending(material, true);
  return material as IndicatorMaterial;
}

export function surfaceMaterial(tone = 0.62, opacity = 1): MeshLambertMaterial {
  const material = new MeshLambertMaterial({
    color: new Color(tone, tone, tone * 0.97),
    emissive: new Color(0, 0, 0),
    transparent: opacity < 1,
    opacity,
  });
  if (opacity < 1) material.depthWrite = false;
  return material;
}
