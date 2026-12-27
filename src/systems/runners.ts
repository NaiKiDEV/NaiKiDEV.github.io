export type Runner = (root: HTMLElement) => Promise<() => void>;

export const RUNNERS: Record<string, () => Promise<Runner>> = {
  "photo-uploads": () =>
    Promise.all([import("./photo-uploads"), import("./kit/run")]).then(([{ system }, { runSystem }]): Runner => (root) => runSystem(root, system)),
  chat: () =>
    Promise.all([import("./chat"), import("./kit/run")]).then(([{ system }, { runSystem }]): Runner => (root) => runSystem(root, system)),
};
