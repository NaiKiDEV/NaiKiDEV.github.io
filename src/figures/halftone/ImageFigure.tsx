import { useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent, type PointerEvent } from "react";
import { createImageView, type ImageView } from "./image-view.ts";
import { onceSeen } from "./tween.ts";
import { percent, prefersStill, useMistake } from "./ui.ts";
import "../figures.css";
import "./halftone.css";

const SEEN = 0.3;
const MOVES: Record<string, readonly [dx: number, dy: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export default function ImageFigure() {
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [cell, setCell] = useState(6);
  const [tones, setTones] = useState({ source: 0, halftone: 0 });
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<ImageView | null>(null);
  const request = useRef(0);
  const mistake = useMistake();
  const hint = useId();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const view = createImageView({
      canvas,
      still: prefersStill,
      onTones: (source, halftone) => setTones({ source, halftone }),
    });
    viewRef.current = view;
    const observer = new ResizeObserver(() => view.resize());
    observer.observe(canvas);
    const forget = onceSeen(canvas, SEEN, () => view.reveal());
    return () => {
      forget();
      observer.disconnect();
      view.dispose();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    viewRef.current?.update({ image, cell, mistake });
  }, [image, cell, mistake]);

  useEffect(() => () => image?.close(), [image]);

  useEffect(
    () => () => {
      request.current += 1;
    },
    [],
  );

  const open = async (file: File | undefined) => {
    if (!file) return;
    request.current += 1;
    const ticket = request.current;
    try {
      const bitmap = await createImageBitmap(file);
      if (ticket !== request.current) {
        bitmap.close();
        return;
      }
      setImage(bitmap);
      setProblem(null);
    } catch {
      if (ticket === request.current) setProblem(`${file.name} couldn't be read as an image.`);
    }
  };

  const onDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    void open(event.dataTransfer.files[0]);
  };

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    void open(event.target.files?.[0]);
    event.target.value = "";
  };

  const onPoint = (event: PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    viewRef.current?.point(event.clientX - box.left, event.clientY - box.top);
  };

  const onKey = (event: KeyboardEvent<HTMLCanvasElement>) => {
    const move = MOVES[event.key];
    if (!move || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const stride = event.shiftKey ? 5 : 1;
    viewRef.current?.step(move[0] * stride, move[1] * stride);
  };

  return (
    <figure
      className={`fig ht-image${dragging ? " is-dragging" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <canvas
        ref={canvasRef}
        className="ht-work"
        tabIndex={0}
        role="application"
        aria-label={`Source image and its halftone in ${cell}px cells, with one cell followed from its pixels to its dot`}
        aria-describedby={hint}
        onPointerMove={onPoint}
        onPointerDown={onPoint}
        onKeyDown={onKey}
      />
      <span id={hint} className="visually-hidden">
        Arrow keys move the cell, Shift for bigger steps.
      </span>
      <div className="ht-foot">
        <dl className="ht-reads">
          <div>
            <dt>source</dt>
            <dd>{percent(tones.source)}</dd>
          </div>
          <div>
            <dt>halftone</dt>
            <dd>
              <output>{percent(tones.halftone)}</output>
            </dd>
          </div>
        </dl>
        <div className="ht-controls">
          <label className="ht-range">
            <span>cell</span>
            <input type="range" min="3" max="14" step="1" value={cell} onChange={(e) => setCell(Number(e.target.value))} />
            <span className="ht-value">{cell}px</span>
          </label>
          <div className="ht-chips">
            <label className="fig-button ht-file">
              Open image
              <input type="file" accept="image/*" onChange={onPick} />
            </label>
            {image && (
              <button
                type="button"
                className="fig-button"
                onClick={() => {
                  request.current += 1;
                  setImage(null);
                  setProblem(null);
                }}
              >
                Sample
              </button>
            )}
          </div>
        </div>
      </div>
      {problem && <p className="ht-problem">{problem}</p>}
    </figure>
  );
}
