export function drawSample(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const horizon = height * 0.6;
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#0d1b2c");
  sky.addColorStop(0.55, "#45708f");
  sky.addColorStop(1, "#f0c48e");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, horizon);

  const sunX = width * 0.74;
  const sunY = horizon - height * 0.1;
  const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, height * 0.42);
  glow.addColorStop(0, "rgb(255 250 235)");
  glow.addColorStop(0.12, "rgb(255 236 200 / 0.9)");
  glow.addColorStop(1, "rgb(255 210 160 / 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, horizon);

  ridge(ctx, width, horizon, height * 0.07, 3.1, "#5d6f7c");
  ridge(ctx, width, horizon + height * 0.03, height * 0.05, 5.3, "#2a3a46");

  const ground = ctx.createLinearGradient(0, horizon, 0, height);
  ground.addColorStop(0, "#33402f");
  ground.addColorStop(1, "#0c0f0b");
  ctx.fillStyle = ground;
  ctx.fillRect(0, horizon + height * 0.03, width, height);

  const ballX = width * 0.3;
  const ballY = height * 0.62;
  const radius = height * 0.2;
  const shade = ctx.createRadialGradient(ballX + radius * 0.4, ballY - radius * 0.45, radius * 0.05, ballX, ballY, radius);
  shade.addColorStop(0, "#fff6e6");
  shade.addColorStop(0.35, "#d79a5c");
  shade.addColorStop(0.8, "#5a2f17");
  shade.addColorStop(1, "#1c0f08");
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.arc(ballX, ballY, radius, 0, 2 * Math.PI);
  ctx.fill();

  const steps = 11;
  const top = height * 0.88;
  for (let k = 0; k < steps; k++) {
    const level = Math.round((k / (steps - 1)) * 255);
    ctx.fillStyle = `rgb(${level} ${level} ${level})`;
    ctx.fillRect((k * width) / steps, top, width / steps + 0.5, height - top);
  }
}

function ridge(ctx: CanvasRenderingContext2D, width: number, base: number, rise: number, phase: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, base);
  for (let x = 0; x <= width; x += 4) {
    const t = x / width;
    ctx.lineTo(x, base - rise * (0.6 + 0.4 * Math.sin(t * 7 + phase) * Math.cos(t * 3.3 - phase)));
  }
  ctx.lineTo(width, base + rise);
  ctx.lineTo(0, base + rise);
  ctx.closePath();
  ctx.fill();
}

export function drawCover(ctx: CanvasRenderingContext2D, image: ImageBitmap, width: number, height: number): void {
  const scale = Math.max(width / image.width, height / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
}
