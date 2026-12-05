export const RUN_MS = 150_000;
export const CHANGES_UNTIL_MS = 120_000;
export const HIDDEN_FROM_MS = 30_000;
export const HIDDEN_UNTIL_MS = 90_000;

export const RTT_MS = 80;
export const JITTER_MS = 24;
export const HANDSHAKE_RTTS = 2;
export const HANDSHAKE_BYTES = 4_600;
export const SYN_RETRY_MS = [0, 1_000, 3_000, 7_000, 15_000, 31_000] as const;
export const KEEPALIVE_MS = 30_000;

export const REQUEST_HEADER_BYTES = 520;
export const RESPONSE_HEADER_BYTES = 290;
export const EMPTY_RESPONSE_BYTES = 180;
export const CHUNK_BYTES = 7;
export const UPGRADE_REQUEST_BYTES = 560;
export const UPGRADE_RESPONSE_BYTES = 190;
export const WS_CLIENT_FRAME_BYTES = 6;
export const WS_CLOSE_BYTES = 8;

export const LONG_POLL_HOLD_MS = 25_000;
export const SSE_PING_MS = 15_000;
export const SSE_RETRY_MS = 2_000;

export const IDLE_CUT_MS = 20_000;
export const PROXY_FLUSH_BYTES = 8_192;

export const DROP_WINDOWS = [
  [18_000, 38_000],
  [56_000, 76_000],
  [94_000, 112_000],
] as const;
export const DROP_MIN_MS = 3_000;
export const DROP_MAX_MS = 11_000;
