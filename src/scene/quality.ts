const SLOW_FRAME = 0.024;
const QUALITY_WINDOW = 2;
const QUALITY_STEPS = [1, 0.85, 0.7, 0.6] as const;

export interface QualityGovernor {
  measure(rawDt: number): void;
}

export function createQualityGovernor(apply: (scale: number) => void): QualityGovernor {
  let quality = 0;
  let time = 0;
  let frames = 0;
  return {
    measure(rawDt) {
      if (quality >= QUALITY_STEPS.length - 1 || document.hidden) return;
      if (rawDt > 0.25) {
        time = 0;
        frames = 0;
        return;
      }
      time += rawDt;
      frames++;
      if (time < QUALITY_WINDOW) return;
      const average = time / frames;
      time = 0;
      frames = 0;
      if (average > SLOW_FRAME) {
        quality++;
        apply(QUALITY_STEPS[quality]);
      }
    },
  };
}

export function canRunScene(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return false;
    const ok = gl.getExtension("EXT_color_buffer_float") !== null || gl.getExtension("EXT_color_buffer_half_float") !== null;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return ok;
  } catch {
    return false;
  }
}
