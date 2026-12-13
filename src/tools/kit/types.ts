import type { TopicId } from "../../data/topics";

export interface ToolFile {
  readonly id: string;
  readonly label: string;
}

export interface ToolPanel {
  readonly id: string;
  readonly label: string;
}

export interface Preset {
  readonly files: Readonly<Record<string, string>>;
}

export interface Snippet {
  readonly lang: string;
  readonly code: string;
}

export interface ToolSection<P extends Preset = Preset> {
  readonly id: string;
  readonly title: string;
  readonly body: readonly string[];
  readonly snippet?: Snippet;
  readonly preset?: P;
  readonly focus?: readonly string[];
}

export interface ToolMeta {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  readonly topics: readonly TopicId[];
  readonly order: number;
}

export interface Tool<P extends Preset = Preset> extends ToolMeta {
  readonly intro: readonly string[];
  readonly instrument: {
    readonly label: string;
    readonly files: readonly ToolFile[];
    readonly panels?: readonly ToolPanel[];
  };
  readonly sections: readonly ToolSection<P>[];
  readonly related?: readonly { readonly label: string; readonly href: string }[];
}

export interface ToolLink {
  readonly slug: string;
  readonly title: string;
  readonly href: string;
}

export type Tone = "run" | "hit" | "warn" | "error" | "dim";

export interface GutterMark {
  readonly tone: Tone;
}

export type TokenKind = "key" | "flag" | "var" | "str" | "comment";

export interface Token {
  readonly text: string;
  readonly kind?: TokenKind;
}

export interface InstrumentHost {
  readonly output: HTMLElement;
  panel(id: string): HTMLElement | null;
  files(): Readonly<Record<string, string>>;
  edited(): void;
  refresh(): void;
  mark(file: string, lines: readonly number[]): void;
  announce(text: string): void;
}

export interface Instrument<P extends Preset = Preset> {
  mount(host: InstrumentHost): void;
  apply(preset: P): void;
  update(files: Readonly<Record<string, string>>): void;
  gutter?(file: string): Readonly<Record<number, GutterMark>>;
  paint?(file: string, text: string): readonly (readonly Token[])[];
  focus?(ids: readonly string[], on: boolean): void;
}
