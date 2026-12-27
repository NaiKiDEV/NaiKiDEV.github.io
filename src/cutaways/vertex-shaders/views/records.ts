export interface RecordField {
  readonly name: string;
  readonly offset: number;
  readonly size: number;
  readonly kind: "f32" | "u32";
}

export interface RecordSpec {
  readonly title: string;
  readonly binding: number;
  readonly by: "instance" | "vertex";
  readonly stride: number;
  readonly fields: readonly RecordField[];
}

export type RecordRow = Readonly<Record<string, readonly number[]>>;

export function readRecord(spec: RecordSpec, data: ArrayBuffer, index: number): RecordRow {
  const at = index * spec.stride;
  if (at + spec.stride > data.byteLength) return {};
  return Object.fromEntries(
    spec.fields.map((f) => {
      const list = f.kind === "u32" ? new Uint32Array(data, at + f.offset, f.size) : new Float32Array(data, at + f.offset, f.size);
      return [f.name, Array.from(list)];
    }),
  );
}
