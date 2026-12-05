export interface Lamp {
  pulse(strength?: number): void;
}

export interface LampRegistry {
  register(pieceId: string, lamps: readonly Lamp[]): void;
  get(pieceId: string): readonly Lamp[];
}

export function lampRegistry(): LampRegistry {
  const byPiece = new Map<string, readonly Lamp[]>();
  return {
    register(pieceId, lamps) {
      byPiece.set(pieceId, lamps);
    },
    get(pieceId) {
      return byPiece.get(pieceId) ?? [];
    },
  };
}
