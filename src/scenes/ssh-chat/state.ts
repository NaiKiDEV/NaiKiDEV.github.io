export const chat = {
  posted: 0,
  slowSession: -1,
};

export interface HubControl {
  dropRoom(index: number): void;
  restoreRoom(index: number): void;
  wipe(): void;
}

export const hubControl: { current: HubControl | null } = { current: null };

export function resetChat(): void {
  chat.slowSession = -1;
  for (const index of [0, 1]) hubControl.current?.restoreRoom(index);
}

export const profileControl: { current: { highlight(row: number): void } | null } = { current: null };
