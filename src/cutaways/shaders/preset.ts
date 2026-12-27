export interface ShaderFile {
  readonly id: string;
  readonly label: string;
  readonly code: string;
  readonly locked?: boolean;
}

export type CullSetting = "back" | "front" | "none";
export type DepthSetting = "less" | "always";
export type BlendSetting = "off" | "alpha" | "add";

export interface ComputeSettings {
  readonly dispatch: readonly [number, number, number];
  readonly texture?: readonly [number, number];
}

export interface CameraSettings {
  readonly distance?: number;
  readonly tilt?: number;
  readonly fov?: number;
  readonly near?: number;
  readonly far?: number;
}

export interface SceneSettings {
  readonly mesh?: string;
  readonly instances?: number;
  readonly cull?: CullSetting;
  readonly depth?: DepthSetting;
  readonly depthWrite?: boolean;
  readonly blend?: BlendSetting;
  readonly compute?: ComputeSettings;
  readonly cells?: number;
  readonly camera?: CameraSettings;
  readonly spin?: number;
  readonly clear?: readonly [number, number, number];
}

export interface ShaderPreset {
  readonly files: readonly ShaderFile[];
  readonly scene?: SceneSettings;
  readonly stage?: string;
  readonly pick?: readonly [number, number];
  readonly time?: number;
  readonly play?: boolean;
  readonly mark?: string;
  readonly inspect?: Readonly<Record<string, unknown>>;
}

export interface ResolvedScene {
  readonly mesh: string;
  readonly instances: number;
  readonly cull: CullSetting;
  readonly depth: DepthSetting;
  readonly depthWrite: boolean;
  readonly blend: BlendSetting;
  readonly compute: { readonly dispatch: readonly [number, number, number]; readonly texture: readonly [number, number] } | null;
  readonly cells: number;
  readonly camera: { readonly distance: number; readonly tilt: number; readonly fov: number; readonly near: number; readonly far: number };
  readonly spin: number;
  readonly clear: readonly [number, number, number];
}

export function resolveScene(s: SceneSettings = {}): ResolvedScene {
  return {
    mesh: s.mesh ?? "ring",
    instances: Math.max(1, Math.floor(s.instances ?? 1)),
    cull: s.cull ?? "back",
    depth: s.depth ?? "less",
    depthWrite: s.depthWrite ?? true,
    blend: s.blend ?? "off",
    compute: s.compute ? { dispatch: s.compute.dispatch, texture: s.compute.texture ?? [256, 256] } : null,
    cells: Math.max(1, Math.floor(s.cells ?? 1024)),
    camera: { distance: s.camera?.distance ?? 3.2, tilt: s.camera?.tilt ?? 0.55, fov: s.camera?.fov ?? 0.9, near: s.camera?.near ?? 0.1, far: s.camera?.far ?? 20 },
    spin: s.spin ?? 0.35,
    clear: s.clear ?? [0.055, 0.06, 0.07],
  };
}
