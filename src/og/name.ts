export const OG_VERSION = 2;

export function ogName(key: string): string {
  return key.replace(":", "-");
}
