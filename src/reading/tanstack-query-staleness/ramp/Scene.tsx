import { groupRefs, lineId } from "../../kit/source";
import { Plot } from "./Plot";
import { Band, Wedge } from "./Strip";
import type { Piece, Scene as SceneData, Word } from "./scenes";

const ROOM = 0.115;

function Lines({ refs }: { readonly refs: readonly string[] }) {
  return groupRefs(refs).map(({ file, label, first }, i) => (
    <a key={file} data-next={i > 0 || undefined} href={`#${lineId(file, first)}`} aria-label={`${file} line ${label}`}>
      {label}
    </a>
  ));
}

function PieceView({ piece, length }: { readonly piece: Piece; readonly length: number }) {
  const { from, to, due, shape, tone, text, refs } = piece;
  const frame = { start: 0, length };
  const roomy = shape === "wedge" || (to - from) / length > ROOM;
  const words = (
    <span className="rp-piece-text">
      {refs && <Lines refs={refs} />}
      {roomy && text}
    </span>
  );
  if (shape === "wedge") {
    return (
      <Wedge {...frame} from={from} to={to} due={due ?? to} tone={tone}>
        {words}
      </Wedge>
    );
  }
  if (shape === "tick") {
    return (
      <span className="rp-tick" data-tone={tone} style={{ left: `${(from / length) * 100}%` }}>
        {text} {refs && <Lines refs={refs} />}
      </span>
    );
  }
  return (
    <Band {...frame} from={from} to={to} tone={tone}>
      {words}
    </Band>
  );
}

function WordView({ word, length }: { readonly word: Word; readonly length: number }) {
  const share = word.t / length;
  return (
    <span className="rp-word" data-tone={word.tone} data-row={word.row} data-end={share > 0.86 || undefined} style={{ left: `${share * 100}%` }}>
      <span>{word.text}</span> <Lines refs={word.refs} />
    </span>
  );
}

export function Scene({ scene }: { readonly scene: SceneData }) {
  const { length, lanes, words } = scene;
  const step = length > 8_000 ? 2_000 : 1_000;
  const ticks = Array.from({ length: Math.floor(length / step) + 1 }, (_, i) => i * step);
  const pc = (t: number) => `${(t / length) * 100}%`;
  return (
    <div className="rp rp-scene">
      <div className="rp-over" aria-hidden="true">
        <svg className="rp-guides" width="100%" height="100%">
          {ticks.map((t) => (
            <line key={t} className="rp-grid" x1={pc(t)} x2={pc(t)} y1="0" y2="100%" />
          ))}
        </svg>
      </div>
      {words.length > 0 && (
        <div className="rp-cell rp-words" data-rows={words.some((w) => w.row) ? 2 : 1}>
          {words.map((word) => (
            <WordView key={word.t} word={word} length={length} />
          ))}
        </div>
      )}
      {lanes.map((lane) => (
        <div key={lane.title} className="rp-lane">
          <p className="rp-lane-name">
            <b>{lane.title}</b>
            <span>{lane.setting}</span>
          </p>
          <div className="rp-cell">
            <Plot track={lane.track} start={0} length={length} now={length} height={lane.plot} ageMax={lane.ageMax} limits={lane.limits} plain={lane.plain} named="start" />
          </div>
          {lane.strips.map((strip) => (
            <div key={strip.name} className="rp-row">
              <p>{strip.name}</p>
              <div className="rp-cell rp-strip">
                {strip.pieces.map((piece) => (
                  <PieceView key={piece.from} piece={piece} length={length} />
                ))}
              </div>
            </div>
          ))}
        </div>
      ))}
      <div className="rp-axis" aria-hidden="true">
        {ticks.map((t) => (
          <span key={t} style={{ left: pc(t) }} data-end={t === length || undefined}>
            {t / 1000}
            {t === 0 || t === length ? " s" : ""}
          </span>
        ))}
      </div>
      <div className="rp-over rp-front" aria-hidden="true" data-floating>
        <svg className="rp-guides" width="100%" height="100%">
          {words.map((word) => (
            <line key={word.t} className="rp-global" data-tone={word.tone} x1={pc(word.t)} x2={pc(word.t)} y1={word.row ? 30 : 14} y2="100%" />
          ))}
        </svg>
        <i className="rp-playhead" />
      </div>
    </div>
  );
}
