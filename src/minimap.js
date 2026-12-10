// The minimap: a small north-up plan of the town on a 2D canvas, outside the 3D scene.
// The static layer (sea, ground, roads, squares, district names) is drawn once; icons are redrawn a few times a second.
import { DECKS, DISTRICTS, PATHS, PLAZAS, ROADS, WORLD } from './logic/layout.js';
import { arrowRotation, clampToMap, createMapFrame } from './logic/minimap.js';

const SIZE = 168;
const EXTENT = 96;
const ICON = { bike: '#ffc83d', car: '#ffc83d', heli: '#ff6b5e' };

function drawStatic(ctx, frame, dpr) {
  const s = frame.scale;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#3f7fae'; // sea
  ctx.fillRect(0, 0, frame.size, frame.size);
  const [, quay] = frame.toMap(0, WORLD.quayZ);
  ctx.fillStyle = '#7fae6a'; // land
  ctx.fillRect(0, 0, frame.size, quay);

  ctx.fillStyle = '#c9c2b2'; // squares and quay
  for (const p of PLAZAS) {
    const [x, y] = frame.toMap(p.x - p.hx, p.z - p.hz);
    ctx.fillRect(x, y, p.hx * 2 * s, p.hz * 2 * s);
  }
  ctx.fillStyle = '#a98a5c'; // piers
  for (const d of DECKS) {
    const [x, y] = frame.toMap(d.x - d.hx, d.z - d.hz);
    ctx.fillRect(x, y, Math.max(2, d.hx * 2 * s), d.hz * 2 * s);
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const stroke = (points, width, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, width * s);
    ctx.beginPath();
    points.forEach(([x, z], i) => {
      const [px, py] = frame.toMap(x, z);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  };
  for (const p of PATHS) stroke(p.points, p.halfWidth * 2, '#d8cfa8');
  for (const r of ROADS) stroke(r.points, WORLD.roadHalfWidth * 2, '#4a4f58');

  ctx.font = '600 9px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(20, 28, 40, 0.75)';
  ctx.fillStyle = '#ffffff';
  for (const d of DISTRICTS) {
    if (d.id === 'transit') continue;
    const [px, py] = clampToMap(frame, ...frame.toMap(d.x, d.z), 12);
    ctx.strokeText(d.name, px, py);
    ctx.fillText(d.name, px, py);
  }
}

export function createMinimap(host) {
  const canvas = document.createElement('canvas');
  canvas.id = 'minimap';
  canvas.setAttribute('aria-label', '小地图');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = SIZE * dpr;
  canvas.height = SIZE * dpr;
  host.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const frame = createMapFrame(SIZE, EXTENT);

  const base = document.createElement('canvas');
  base.width = canvas.width;
  base.height = canvas.height;
  drawStatic(base.getContext('2d'), frame, dpr);

  let wait = 0;
  /** `player` {x, z, yaw}; `things` [{kind, x, z, id}]; `operatedId` is the thing being driven (not drawn). */
  function update(dt, player, things, operatedId) {
    wait -= dt;
    if (wait > 0) return;
    wait = 0.1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(base, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    for (const t of things) {
      if (t.id === operatedId) continue;
      const [px, py] = clampToMap(frame, ...frame.toMap(t.x, t.z));
      ctx.fillStyle = t.wrecked ? '#4a4f57' : ICON[t.kind] || '#ffffff';
      ctx.strokeStyle = 'rgba(20, 28, 40, 0.9)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      if (t.kind === 'heli') {
        ctx.moveTo(px, py - 5);
        ctx.lineTo(px + 5, py + 4);
        ctx.lineTo(px - 5, py + 4);
        ctx.closePath();
      } else if (t.kind === 'car') {
        ctx.rect(px - 3.2, py - 3.2, 6.4, 6.4);
      } else {
        ctx.arc(px, py, 3.2, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
    }

    const [px, py] = clampToMap(frame, ...frame.toMap(player.x, player.z));
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(arrowRotation(player.yaw));
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(20, 28, 40, 0.95)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5.5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-5, 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  return { canvas, update };
}
