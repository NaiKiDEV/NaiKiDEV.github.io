import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { cellAt, lightOf, measureInk, sampleCells, toLinear, type Grid } from "./halftone.ts";
import { drawWith, lightOfBytes } from "./mistakes.ts";
import { drawCover, drawSample } from "./sample.ts";
import { INK, fitCanvas, percent, useMistake, useWidth } from "./ui.ts";
import "../figures.css";
import "./halftone.css";

const ANGLE = Math.PI / 4;
const LINEAR = Float64Array.from({ length: 256 }, (_, byte) => toLinear(byte / 255));

function meanLight(ctx: CanvasRenderingContext2D): number {
  const { width, height } = ctx.canvas;
  const pixels = ctx.getImageData(0, 0, width, height).data;
  let sum = 0;
  for (let k = 0; k < pixels.length; k += 4) {
    const light = 0.2126 * LINEAR[pixels[k]] + 0.7152 * LINEAR[pixels[k + 1]] + 0.0722 * LINEAR[pixels[k + 2]];
    sum += (light * pixels[k + 3]) / 255;
  }
  return sum / (width * height);
}

export default function ImageFigure() {
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [cell, setCell] = useState(6);
  const [sourceTone, setSourceTone] = useState(0);
  const [drawnTone, setDrawnTone] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const sourceRef = useRef<HTMLCanvasElement>(null);
  const halftoneRef = useRef<HTMLCanvasElement>(null);
  const width = useWidth(sourceRef);
  const height = Math.round((width * 2) / 3);
  const mistake = useMistake();
  const request = useRef(0);

  useEffect(() => {
    const sourceCanvas = sourceRef.current;
    if (!sourceCanvas || width === 0) return;
    const source = fitCanvas(sourceCanvas, width, height);
    if (image) drawCover(source, image, width, height);
    else drawSample(source, width, height);
    setSourceTone(meanLight(source));
  }, [image, width, height]);

  useEffect(() => {
    const sourceCanvas = sourceRef.current;
    const halftoneCanvas = halftoneRef.current;
    if (!sourceCanvas || !halftoneCanvas || width === 0) return;

    const grid: Grid = { width, height, cell, angle: ANGLE, shape: "circle" };
    const cells = sampleCells(sourceCanvas, grid);
    const light = mistake === "gamma" ? lightOfBytes : lightOf;

    const halftone = fitCanvas(halftoneCanvas, width, height);
    halftone.fillStyle = INK;
    drawWith(halftone, grid, (x, y) => light(cells.pixels, cellAt(cells, grid, x, y)), mistake);
    setDrawnTone(measureInk(halftone));
  }, [image, width, height, cell, mistake]);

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
      <div className="ht-panels">
        <div className="ht-panel">
          <canvas ref={sourceRef} className="ht-photo" style={{ height }} role="img" aria-label="Source image" />
          <p className="ht-read">
            <span>source</span> {percent(sourceTone)}
          </p>
        </div>
        <div className="ht-panel">
          <canvas ref={halftoneRef} className="ht-photo" style={{ height }} role="img" aria-label="Halftone of the source image" />
          <p className="ht-read">
            <span>halftone</span> <output>{percent(drawnTone)}</output>
          </p>
        </div>
      </div>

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
      {problem && <p className="ht-problem">{problem}</p>}
    </figure>
  );
}
