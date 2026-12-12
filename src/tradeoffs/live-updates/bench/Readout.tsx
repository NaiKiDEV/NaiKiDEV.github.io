import { Dots } from "../../kit/Dots.tsx";
import { metricsAt, type Metrics } from "../model/metrics.ts";
import type { Run } from "../model/run.ts";
import { OPTIONS } from "../options.ts";

export interface ReadoutProps {
  readonly run: Run | null;
  readonly t: number;
}

const DASH = "-";

export function formatWait(ms: number | null): string {
  if (ms === null) return DASH;
  if (ms < 1_000) return `${Math.round(ms)} ms`;
  if (ms < 10_000) return `${(ms / 1_000).toFixed(1)} s`;
  return `${Math.round(ms / 1_000)} s`;
}

export function formatBytes(bytes: number): string {
  const kb = bytes / 1024;
  if (kb < 100) return `${kb.toFixed(1)} KB`;
  if (kb < 1000) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

const most = (values: readonly number[]) => Math.max(1, ...values);

interface CellProps {
  readonly label: string;
  readonly value: string;
  readonly tone?: "ok" | "error";
  readonly meter?: number;
}

function Cell({ label, value, tone, meter }: CellProps) {
  return (
    <td data-label={label} data-tone={tone}>
      {meter !== undefined && <Dots value={meter} />}
      <span className="lu-value">{value}</span>
    </td>
  );
}

export function Readout({ run, t }: ReadoutProps) {
  const metrics: readonly (Metrics | null)[] = OPTIONS.map((option) => (run ? metricsAt(run.traces[option.id], run.plan, t) : null));
  const waits = most(metrics.map((m) => m?.median ?? 0));
  const bytes = most(metrics.map((m) => m?.bytes ?? 0));

  return (
    <table className="lu-readout">
      <thead>
        <tr>
          <th scope="col">
            <span className="visually-hidden">Option</span>
          </th>
          <th scope="col">median wait</th>
          <th scope="col">longest wait</th>
          <th scope="col">requests</th>
          <th scope="col">held open</th>
          <th scope="col">on the wire</th>
          <th scope="col">dropped</th>
          <th scope="col">missed</th>
        </tr>
      </thead>
      <tbody>
        {OPTIONS.map((option, index) => {
          const m = metrics[index];
          return (
            <tr key={option.id} data-option={option.id}>
              <th scope="row">{option.name}</th>
              <Cell label="median wait" value={formatWait(m?.median ?? null)} meter={m?.median != null ? m.median / waits : 0} />
              <Cell label="longest wait" value={formatWait(m?.worst ?? null)} />
              <Cell label="requests" value={m ? String(m.requests) : DASH} />
              <Cell label="held open" value={m ? `${Math.round(m.held * 100)}%` : DASH} />
              <Cell label="on the wire" value={m ? formatBytes(m.bytes) : DASH} meter={m ? m.bytes / bytes : 0} />
              <Cell label="dropped" value={m ? String(m.dropped) : DASH} tone={m && m.dropped > 0 ? "error" : undefined} />
              <Cell label="missed" value={m ? String(m.missed) : DASH} tone={m ? (m.missed > 0 ? "error" : "ok") : undefined} />
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
