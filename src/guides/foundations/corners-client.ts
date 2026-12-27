import { choiceValues, onChoice } from "../kit/client.ts";
import { tween } from "../kit/motion.ts";
import { cornerOf, cornerState, drawing, measures, type Corner } from "./corners.ts";

const fig = document.querySelector<HTMLElement>('[data-specimen="corners"]');
const zoom = fig?.querySelector<SVGSVGElement>("[data-zoom]");
const card = fig?.querySelector<HTMLElement>("[data-card]");

if (fig && zoom && card) {
  const shapes = new Map([...zoom.querySelectorAll<SVGPathElement>("[data-shape]")].map((el) => [el.dataset.shape, el]));
  const marks = [...zoom.querySelectorAll<SVGGElement>("[data-mark]")].map((el) => ({ id: el.dataset.mark, path: el.querySelector("path"), text: el.querySelector("text"), circle: el.querySelector("circle") }));
  let shown: Corner = cornerOf(cornerState(choiceValues(fig)));
  let stop = () => {};

  const draw = (c: Corner) => {
    shown = c;
    const view = drawing(c);
    shapes.get("outer")?.setAttribute("d", view.outer);
    shapes.get("inner")?.setAttribute("d", view.inner);
    for (const mark of marks) {
      const next = view.marks.find((m) => m.id === mark.id);
      if (!next) continue;
      mark.path?.setAttribute("d", next.path);
      mark.text?.setAttribute("x", next.x.toFixed(1));
      mark.text?.setAttribute("y", next.y.toFixed(1));
      if (mark.circle && next.circle) {
        mark.circle.setAttribute("cx", next.circle.x.toFixed(1));
        mark.circle.setAttribute("cy", next.circle.y.toFixed(1));
        mark.circle.setAttribute("r", next.circle.r.toFixed(1));
      }
    }
  };

  const update = () => {
    const to = cornerOf(cornerState(choiceValues(fig)));
    const from = shown;
    const between = (a: number, b: number, t: number) => a + (b - a) * t;
    card.style.setProperty("--fd-outer", `${to.outer}px`);
    card.style.setProperty("--fd-inner", `${to.inner}px`);
    card.style.setProperty("--fd-pad", `${to.pad}px`);
    for (const { id, value } of measures(to)) {
      const cell = fig.querySelector(`[data-measure="${id}"]`);
      if (cell && cell.textContent !== value) cell.textContent = value;
    }
    for (const m of drawing(to).marks) {
      const text = marks.find((mark) => mark.id === m.id)?.text;
      if (text) text.textContent = m.label;
    }
    stop();
    stop = tween(300, (t) => draw({ outer: between(from.outer, to.outer, t), pad: between(from.pad, to.pad, t), inner: between(from.inner, to.inner, t) }));
  };

  onChoice(fig, update);
}
