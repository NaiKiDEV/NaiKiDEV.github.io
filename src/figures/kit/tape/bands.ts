import { longestFit, textWidth } from "./labels.ts";
import { rightOf, xAt, type Scale } from "./scale.ts";

export type Tone = "plain" | "live" | "good" | "bad" | "quiet";

export interface Piece {
  readonly from: number;
  readonly to: number;
  readonly tone: Tone;
  readonly texts: readonly string[];
  readonly landed: boolean;
}

export interface BandShape {
  readonly key: string;
  readonly from: number;
  readonly to: number;
  readonly tone: Tone;
  readonly landed: boolean;
  readonly now: { readonly text: string; readonly x: number; readonly width: number } | null;
  readonly past: { readonly text: string; readonly x: number; readonly width: number } | null;
}

const PAD = 5;

export function shapeBands(pieces: readonly Piece[], scale: Scale, size: number): BandShape[] {
  const right = rightOf(scale);
  return pieces.map((piece, index) => {
    const x = xAt(scale, piece.from) + PAD;
    const place = (text: string | null) => {
      if (text === null) return null;
      const width = textWidth(text, size);
      return { text, width, x: Math.min(x, right - width - 1) };
    };
    const shortest = piece.texts[piece.texts.length - 1];
    return {
      key: `${index}:${piece.from}`,
      from: piece.from,
      to: piece.to,
      tone: piece.tone,
      landed: piece.landed,
      now: place(piece.texts.length === 0 ? null : (longestFit(piece.texts, right - x - 1, size) ?? shortest)),
      past: place(longestFit(piece.texts, xAt(scale, piece.to) - x - 2, size)),
    };
  });
}
