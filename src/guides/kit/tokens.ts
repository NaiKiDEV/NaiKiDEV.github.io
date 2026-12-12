export type Mode = "light" | "dark";

export const MODES: readonly Mode[] = ["light", "dark"];

export type Tier = "primitive" | "semantic" | "component";

export const TIERS: readonly Tier[] = ["primitive", "semantic", "component"];

export type TokenType = "color" | "dimension" | "fontFamily" | "fontWeight" | "number" | "duration" | "cubicBezier" | "shadow";

export type TokenValue = string | Readonly<Record<Mode, string>>;

export interface TokenDef {
  readonly type: TokenType;
  readonly value: TokenValue;
}

export type TokenGroup = Readonly<Record<string, TokenDef>>;

export type TokenSet = Readonly<Record<Tier, TokenGroup>>;

const color = (value: TokenValue): TokenDef => ({ type: "color", value });
const dimension = (value: TokenValue): TokenDef => ({ type: "dimension", value });
const modes = (light: string, dark: string): Readonly<Record<Mode, string>> => ({ light, dark });

const SANS = '"Segoe UI Variable Text", "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
const CONDENSED = 'Bahnschrift, "DIN Alternate", "DIN Condensed", "Roboto Condensed", "Arial Narrow", sans-serif';
const MONO = 'ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace';

const primitive: TokenGroup = {
  "color.neutral.0": color("#ffffff"),
  "color.neutral.50": color("#f6f3ee"),
  "color.neutral.100": color("#ebe6dd"),
  "color.neutral.200": color("#d8d0c3"),
  "color.neutral.300": color("#bfb5a5"),
  "color.neutral.500": color("#8a8070"),
  "color.neutral.600": color("#665d51"),
  "color.neutral.700": color("#4f473d"),
  "color.neutral.800": color("#2f2a24"),
  "color.neutral.900": color("#1f1b17"),
  "color.neutral.950": color("#151210"),
  "color.red.200": color("#f9b8b2"),
  "color.red.300": color("#f4938b"),
  "color.red.600": color("#b42a24"),
  "color.red.700": color("#8f1e1a"),
  "color.teal.200": color("#a3e6da"),
  "color.teal.300": color("#6fd3c2"),
  "color.teal.600": color("#0d7268"),
  "color.teal.700": color("#0a5a52"),
  "color.indigo.200": color("#cdd2ff"),
  "color.indigo.300": color("#aab4ff"),
  "color.indigo.600": color("#4a3fd0"),
  "color.indigo.700": color("#3a2fb0"),
  "color.gold.300": color("#f3c969"),
  "color.gold.600": color("#a5720b"),
  "color.green.300": color("#86d6a0"),
  "color.green.600": color("#237a43"),
  "color.scrim.light": color("rgb(21 18 16 / 0.42)"),
  "color.scrim.dark": color("rgb(0 0 0 / 0.6)"),
  "radius.none": dimension("0px"),
  "radius.sm": dimension("4px"),
  "radius.md": dimension("8px"),
  "radius.lg": dimension("14px"),
  "radius.xl": dimension("22px"),
  "radius.pill": dimension("999px"),
  "space.1": dimension("4px"),
  "space.2": dimension("8px"),
  "space.3": dimension("12px"),
  "space.4": dimension("16px"),
  "space.5": dimension("20px"),
  "space.6": dimension("24px"),
  "space.8": dimension("32px"),
  "font.family.sans": { type: "fontFamily", value: SANS },
  "font.family.condensed": { type: "fontFamily", value: CONDENSED },
  "font.family.mono": { type: "fontFamily", value: MONO },
  "font.size.100": dimension("12px"),
  "font.size.200": dimension("13px"),
  "font.size.300": dimension("15px"),
  "font.size.400": dimension("18px"),
  "font.size.500": dimension("22px"),
  "font.size.600": dimension("28px"),
  "font.weight.400": { type: "fontWeight", value: "400" },
  "font.weight.600": { type: "fontWeight", value: "600" },
  "font.weight.700": { type: "fontWeight", value: "700" },
  "shadow.1": { type: "shadow", value: "0 1px 2px rgb(20 16 12 / 0.12)" },
  "shadow.2": { type: "shadow", value: "0 10px 30px rgb(20 16 12 / 0.24)" },
  "duration.fast": { type: "duration", value: "120ms" },
  "duration.base": { type: "duration", value: "200ms" },
  "easing.standard": { type: "cubicBezier", value: "cubic-bezier(0.2, 0, 0, 1)" },
};

const semantic: TokenGroup = {
  "color.surface.page": color(modes("{color.neutral.50}", "{color.neutral.950}")),
  "color.surface.raised": color(modes("{color.neutral.0}", "{color.neutral.900}")),
  "color.surface.sunken": color(modes("{color.neutral.100}", "{color.neutral.800}")),
  "color.surface.scrim": color(modes("{color.scrim.light}", "{color.scrim.dark}")),
  "color.text.default": color(modes("{color.neutral.900}", "{color.neutral.50}")),
  "color.text.muted": color(modes("{color.neutral.600}", "{color.neutral.300}")),
  "color.text.on-action": color(modes("{color.neutral.0}", "{color.neutral.950}")),
  "color.border.default": color(modes("{color.neutral.200}", "{color.neutral.800}")),
  "color.border.strong": color(modes("{color.neutral.500}", "{color.neutral.500}")),
  "color.action.background": color(modes("{color.red.600}", "{color.red.300}")),
  "color.action.background-hover": color(modes("{color.red.700}", "{color.red.200}")),
  "color.focus.ring": color(modes("{color.indigo.600}", "{color.indigo.300}")),
  "color.status.danger": color(modes("{color.red.600}", "{color.red.300}")),
  "color.status.success": color(modes("{color.green.600}", "{color.green.300}")),
  "color.seat.held": color(modes("{color.gold.600}", "{color.gold.300}")),
  "radius.control": dimension("{radius.md}"),
  "radius.surface": dimension("{radius.lg}"),
  "space.control.x": dimension("{space.4}"),
  "space.control.y": dimension("{space.2}"),
  "space.stack": dimension("{space.3}"),
  "space.inset": dimension("{space.4}"),
  "font.family.display": { type: "fontFamily", value: "{font.family.condensed}" },
  "font.family.text": { type: "fontFamily", value: "{font.family.sans}" },
  "font.family.numeric": { type: "fontFamily", value: "{font.family.mono}" },
  "font.size.small": dimension("{font.size.100}"),
  "font.size.body": dimension("{font.size.200}"),
  "font.size.label": dimension("{font.size.200}"),
  "font.size.title": dimension("{font.size.400}"),
  "font.size.display": dimension("{font.size.600}"),
  "font.weight.regular": { type: "fontWeight", value: "{font.weight.400}" },
  "font.weight.strong": { type: "fontWeight", value: "{font.weight.600}" },
  "font.weight.display": { type: "fontWeight", value: "{font.weight.700}" },
  "elevation.raised": { type: "shadow", value: "{shadow.1}" },
  "elevation.overlay": { type: "shadow", value: "{shadow.2}" },
  "motion.duration": { type: "duration", value: "{duration.base}" },
  "motion.easing": { type: "cubicBezier", value: "{easing.standard}" },
};

const component: TokenGroup = {
  "screen.background": color("{color.surface.page}"),
  "screen.text": color("{color.text.default}"),
  "screen.muted": color("{color.text.muted}"),
  "bar.background": color("{color.surface.raised}"),
  "bar.border": color("{color.border.default}"),
  "button.primary.background": color("{color.action.background}"),
  "button.primary.background-hover": color("{color.action.background-hover}"),
  "button.primary.text": color("{color.text.on-action}"),
  "button.secondary.border": color("{color.border.strong}"),
  "button.secondary.text": color("{color.text.default}"),
  "button.radius": dimension("{radius.control}"),
  "button.padding-x": dimension("{space.control.x}"),
  "button.padding-y": dimension("{space.control.y}"),
  "button.font-weight": { type: "fontWeight", value: "{font.weight.strong}" },
  "field.background": color("{color.surface.raised}"),
  "field.border": color("{color.border.strong}"),
  "field.text": color("{color.text.default}"),
  "field.error": color("{color.status.danger}"),
  "field.radius": dimension("{radius.control}"),
  "check.selected": color("{color.action.background}"),
  "check.mark": color("{color.text.on-action}"),
  "seat.available.background": color("{color.surface.raised}"),
  "seat.available.border": color("{color.border.strong}"),
  "seat.held.background": color("{color.seat.held}"),
  "seat.selected.background": color("{color.action.background}"),
  "seat.selected.text": color("{color.text.on-action}"),
  "seat.sold.background": color("{color.surface.sunken}"),
  "seat.radius": dimension("{radius.control}"),
  "card.background": color("{color.surface.raised}"),
  "card.border": color("{color.border.default}"),
  "card.radius": dimension("{radius.surface}"),
  "card.padding": dimension("{space.inset}"),
  "dialog.background": color("{color.surface.raised}"),
  "dialog.radius": dimension("{radius.surface}"),
  "dialog.shadow": { type: "shadow", value: "{elevation.overlay}" },
  "dialog.scrim": color("{color.surface.scrim}"),
  "notice.success": color("{color.status.success}"),
  "focus.ring": color("{color.focus.ring}"),
};

export const BOX_OFFICE: TokenSet = { primitive, semantic, component };
