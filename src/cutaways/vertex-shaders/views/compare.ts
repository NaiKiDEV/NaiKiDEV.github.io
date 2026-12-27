import type { Gpu } from "../../shaders/gpu.ts";
import type { PageFrame } from "../../shaders/page.ts";
import { makeTargets, type Targets } from "../../shaders/pipeline/targets.ts";
import type { ResolvedScene, ShaderFile } from "../../shaders/preset.ts";
import { encodeFrame } from "../../shaders/probe.ts";
import { assemble, buildProgram, type Program } from "../../shaders/program.ts";
import type { Scene } from "../../shaders/scene.ts";

export class Compare {
  result: { view: GPUTextureView; fragments: number } | null = null;
  private readonly gpu: Gpu;
  private readonly scene: Scene;
  private readonly ready: () => void;
  private files: readonly ShaderFile[] | null = null;
  private settings: ResolvedScene | null = null;
  private program: Program | null = null;
  private targets: Targets | null = null;
  private fragments = 0;
  private due = false;

  constructor(gpu: Gpu, scene: Scene, ready: () => void) {
    this.gpu = gpu;
    this.scene = scene;
    this.ready = ready;
  }

  choose(files: readonly ShaderFile[] | null): void {
    this.files = files;
    this.result = null;
    this.due = true;
    if (files) void this.build();
  }

  settle(settings: ResolvedScene): void {
    this.settings = settings;
    if (this.files) void this.build();
  }

  private async build(): Promise<void> {
    if (!this.files || !this.settings || this.program?.scene === this.settings) return;
    const settings = this.settings;
    const { program } = await buildProgram(this.gpu, this.scene, assemble(this.files), settings);
    if (settings !== this.settings) return;
    this.program = program;
    this.due = true;
    this.ready();
  }

  encode(f: PageFrame): void {
    if (!this.files || !this.program || (!f.fresh && !this.due)) return;
    this.due = false;
    if (!this.targets || this.targets.width !== f.width || this.targets.height !== f.height) {
      this.targets?.destroy();
      this.targets = makeTargets(this.gpu.device, this.gpu.format, f.width, f.height);
    }
    encodeFrame(f.encoder, this.program, f.scene, f.groups, this.targets.colorView, this.targets.passed.view, null, 0, false);
    this.result = { view: this.targets.colorView, fragments: this.fragments };
  }

  count(fragments: number): void {
    this.fragments = fragments;
    if (this.result) this.result = { ...this.result, fragments };
  }
}
