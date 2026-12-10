import { t as _defineProperty } from "./defineProperty-V_h3eZNW.js";
import { n as _classPrivateFieldSet2, r as _classPrivateFieldInitSpec, t as _classPrivateFieldGet2 } from "./classPrivateFieldGet2-1RpFFIW_.js";
// src/nav.ts
const FLOW_DIRS = [
	[1, 0],
	[-1, 0],
	[0, 1],
	[0, -1],
	[1, 1],
	[1, -1],
	[-1, 1],
	[-1, -1]
];
const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
/**
* Bake a binary walkability mask (`1` = walkable, `0` = blocked) from static circle obstacles
* and optional arena wall margin. Plain `Uint8Array` suitable for reuse across ticks and workers.
*/
function buildCircleObstacleGrid(obstacles, opts) {
	var _opts$wallMargin, _opts$obstacleMargin, _opts$originX, _opts$originY;
	const cellSize = Math.max(1e-6, opts.cellSize);
	const cols = Math.max(1, Math.ceil(opts.width / cellSize));
	const rows = Math.max(1, Math.ceil(opts.height / cellSize));
	const wall = (_opts$wallMargin = opts.wallMargin) !== null && _opts$wallMargin !== void 0 ? _opts$wallMargin : 0;
	const pad = (_opts$obstacleMargin = opts.obstacleMargin) !== null && _opts$obstacleMargin !== void 0 ? _opts$obstacleMargin : 0;
	const ox = (_opts$originX = opts.originX) !== null && _opts$originX !== void 0 ? _opts$originX : 0;
	const oy = (_opts$originY = opts.originY) !== null && _opts$originY !== void 0 ? _opts$originY : 0;
	const free = new Uint8Array(cols * rows);
	const minX = ox + wall;
	const minY = oy + wall;
	const maxX = ox + opts.width - wall;
	const maxY = oy + opts.height - wall;
	for (let cy = 0; cy < rows; cy++) {
		const y = oy + (cy + .5) * cellSize;
		for (let cx = 0; cx < cols; cx++) {
			const x = ox + (cx + .5) * cellSize;
			if (!(x > minX && y > minY && x < maxX && y < maxY)) continue;
			let ok = true;
			for (let i = 0; i < obstacles.length; i++) {
				const k = obstacles[i];
				const dx = x - k.x;
				const dy = y - k.y;
				const r = k.r + pad;
				if (dx * dx + dy * dy < r * r) {
					ok = false;
					break;
				}
			}
			free[cy * cols + cx] = ok ? 1 : 0;
		}
	}
	return {
		free,
		cols,
		rows,
		cellSize,
		originX: ox,
		originY: oy
	};
}
/** Bake a binary walkability mask (`1` = walkable, `0` = blocked) from any tile predicate. */
function buildTileWalkGrid(cols, rows, tileOk, originTileX = 0, originTileY = 0) {
	const free = new Uint8Array(cols * rows);
	for (let cy = 0; cy < rows; cy++) {
		const ty = originTileY + cy;
		for (let cx = 0; cx < cols; cx++) free[cy * cols + cx] = tileOk(originTileX + cx, ty) ? 1 : 0;
	}
	return free;
}
/**
* Compute a 4-neighbor BFS distance field into `dist` (`-1` = unreachable) starting from `(targetX, targetY)`.
* Zero allocations — operates directly on caller-provided plain TypedArray buffers.
*/
function computeFlowField(free, dist, queue, cols, rows, cellSize, targetX, targetY, originX = 0, originY = 0) {
	dist.fill(-1);
	const sx = clamp(Math.floor((targetX - originX) / cellSize), 0, cols - 1);
	const sy = clamp(Math.floor((targetY - originY) / cellSize), 0, rows - 1);
	let head = 0;
	let tail = 0;
	const start = sy * cols + sx;
	dist[start] = 0;
	queue[tail++] = start;
	while (head < tail) {
		const c = queue[head++];
		const cx = c % cols;
		const cy = c / cols | 0;
		const nextDist = dist[c] + 1;
		for (let k = 0; k < 4; k++) {
			const nx = cx + FLOW_DIRS[k][0];
			const ny = cy + FLOW_DIRS[k][1];
			if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
			const j = ny * cols + nx;
			if (dist[j] >= 0 || !free[j]) continue;
			dist[j] = nextDist;
			queue[tail++] = j;
		}
	}
}
/** Sample straight-line clearance across a flow walkability grid. */
function isFlowLineClear(free, cols, rows, cellSize, x0, y0, x1, y1, distance, sampleStep = 8, skipSteps = 2, originX = 0, originY = 0) {
	const dd = distance !== null && distance !== void 0 ? distance : Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0));
	const n = Math.ceil(dd / Math.max(1e-6, sampleStep));
	for (let i = skipSteps; i < n; i++) {
		const k = i / n;
		const lx = clamp(Math.floor((x0 + (x1 - x0) * k - originX) / cellSize), 0, cols - 1);
		if (!free[clamp(Math.floor((y0 + (y1 - y0) * k - originY) / cellSize), 0, rows - 1) * cols + lx]) return false;
	}
	return true;
}
/**
* Sample the next waypoint around obstacles from `(x, y)` toward `(targetX, targetY)` using `dist`.
* Returns `null` when the straight line is unobstructed (go directly at target) or no gradient exists;
* otherwise returns `[wx, wy]` at the center of the best neighboring cell (without diagonal corner clipping,
* and with 2-cell recovery if pressed inside an obstacle margin).
*/
function sampleFlowStep(free, dist, cols, rows, cellSize, x, y, targetX, targetY, distance, opts) {
	var _opts$minDist, _opts$originX2, _opts$originY2, _opts$losStep, _opts$losSkip;
	const dd = distance !== null && distance !== void 0 ? distance : Math.sqrt((targetX - x) * (targetX - x) + (targetY - y) * (targetY - y));
	if (dd < ((_opts$minDist = opts === null || opts === void 0 ? void 0 : opts.minDist) !== null && _opts$minDist !== void 0 ? _opts$minDist : 0)) return null;
	const ox = (_opts$originX2 = opts === null || opts === void 0 ? void 0 : opts.originX) !== null && _opts$originX2 !== void 0 ? _opts$originX2 : 0;
	const oy = (_opts$originY2 = opts === null || opts === void 0 ? void 0 : opts.originY) !== null && _opts$originY2 !== void 0 ? _opts$originY2 : 0;
	if (isFlowLineClear(free, cols, rows, cellSize, x, y, targetX, targetY, dd, (_opts$losStep = opts === null || opts === void 0 ? void 0 : opts.losStep) !== null && _opts$losStep !== void 0 ? _opts$losStep : cellSize * .5, (_opts$losSkip = opts === null || opts === void 0 ? void 0 : opts.losSkip) !== null && _opts$losSkip !== void 0 ? _opts$losSkip : 2, ox, oy)) return null;
	const cx = clamp(Math.floor((x - ox) / cellSize), 0, cols - 1);
	const cy = clamp(Math.floor((y - oy) / cellSize), 0, rows - 1);
	const here = dist[cy * cols + cx];
	const onObstacle = here < 0;
	let best = onObstacle ? 32767 : here;
	let bx = -1;
	let by = -1;
	for (let k = 0; k < 8; k++) {
		const nx = cx + FLOW_DIRS[k][0];
		const ny = cy + FLOW_DIRS[k][1];
		if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
		if (k >= 4 && !onObstacle && (!free[cy * cols + nx] || !free[ny * cols + cx])) continue;
		const v = dist[ny * cols + nx];
		if (v >= 0 && v < best) {
			best = v;
			bx = nx;
			by = ny;
		}
	}
	if (onObstacle && bx < 0) {
		const ny0 = Math.max(0, cy - 2);
		const ny1 = Math.min(rows - 1, cy + 2);
		const nx0 = Math.max(0, cx - 2);
		const nx1 = Math.min(cols - 1, cx + 2);
		for (let ny = ny0; ny <= ny1; ny++) for (let nx = nx0; nx <= nx1; nx++) {
			const v = dist[ny * cols + nx];
			if (v >= 0 && v < best) {
				best = v;
				bx = nx;
				by = ny;
			}
		}
	}
	if (bx < 0) return null;
	const wx = ox + (bx + .5) * cellSize;
	const wy = oy + (by + .5) * cellSize;
	if (opts === null || opts === void 0 ? void 0 : opts.out) {
		opts.out[0] = wx;
		opts.out[1] = wy;
		return opts.out;
	}
	return [wx, wy];
}
var _queue = /* @__PURE__ */ new WeakMap();
/** Ergonomic multi-target FlowField manager for games, crowds, and Mods. */
var FlowFieldGrid = class FlowFieldGrid {
	constructor(opts) {
		var _opts$originX3, _opts$originY3, _opts$maxTargets;
		_defineProperty(this, "cols", void 0);
		_defineProperty(this, "rows", void 0);
		_defineProperty(this, "cellSize", void 0);
		_defineProperty(this, "originX", void 0);
		_defineProperty(this, "originY", void 0);
		_defineProperty(this, "free", void 0);
		_defineProperty(this, "fields", void 0);
		_defineProperty(this, "ready", void 0);
		_classPrivateFieldInitSpec(this, _queue, void 0);
		this.cols = opts.cols;
		this.rows = opts.rows;
		this.cellSize = opts.cellSize;
		this.originX = (_opts$originX3 = opts.originX) !== null && _opts$originX3 !== void 0 ? _opts$originX3 : 0;
		this.originY = (_opts$originY3 = opts.originY) !== null && _opts$originY3 !== void 0 ? _opts$originY3 : 0;
		this.free = opts.free;
		const slots = Math.max(1, (_opts$maxTargets = opts.maxTargets) !== null && _opts$maxTargets !== void 0 ? _opts$maxTargets : 1);
		const nCells = this.cols * this.rows;
		this.fields = Array.from({ length: slots }, () => new Int16Array(nCells).fill(-1));
		this.ready = new Uint8Array(slots);
		_classPrivateFieldSet2(_queue, this, new Int32Array(nCells));
	}
	static fromCircleObstacles(obstacles, opts) {
		const baked = buildCircleObstacleGrid(obstacles, opts);
		return new FlowFieldGrid({
			...baked,
			...opts.maxTargets !== void 0 ? { maxTargets: opts.maxTargets } : {}
		});
	}
	static fromTilePredicate(opts) {
		var _opts$cellSize, _opts$originTileX, _opts$originTileY, _opts$originTileX2, _opts$originTileY2;
		const cellSize = (_opts$cellSize = opts.cellSize) !== null && _opts$cellSize !== void 0 ? _opts$cellSize : 1;
		const ox = ((_opts$originTileX = opts.originTileX) !== null && _opts$originTileX !== void 0 ? _opts$originTileX : 0) * cellSize;
		const oy = ((_opts$originTileY = opts.originTileY) !== null && _opts$originTileY !== void 0 ? _opts$originTileY : 0) * cellSize;
		const free = buildTileWalkGrid(opts.cols, opts.rows, opts.tileOk, (_opts$originTileX2 = opts.originTileX) !== null && _opts$originTileX2 !== void 0 ? _opts$originTileX2 : 0, (_opts$originTileY2 = opts.originTileY) !== null && _opts$originTileY2 !== void 0 ? _opts$originTileY2 : 0);
		return new FlowFieldGrid({
			cols: opts.cols,
			rows: opts.rows,
			cellSize,
			free,
			originX: ox,
			originY: oy,
			...opts.maxTargets !== void 0 ? { maxTargets: opts.maxTargets } : {}
		});
	}
	reset() {
		this.ready.fill(0);
		for (const f of this.fields) f.fill(-1);
	}
	compute(slot, targetX, targetY) {
		if (slot < 0 || slot >= this.fields.length) return;
		computeFlowField(this.free, this.fields[slot], _classPrivateFieldGet2(_queue, this), this.cols, this.rows, this.cellSize, targetX, targetY, this.originX, this.originY);
		this.ready[slot] = 1;
	}
	sample(slot, x, y, targetX, targetY, distance, opts) {
		if (slot < 0 || slot >= this.fields.length || !this.ready[slot]) return null;
		return sampleFlowStep(this.free, this.fields[slot], this.cols, this.rows, this.cellSize, x, y, targetX, targetY, distance, {
			...opts,
			originX: this.originX,
			originY: this.originY
		});
	}
};
const tileKey = (tx, ty) => (ty + 32768) * 65536 + (tx + 32768);
/** True when the straight segment from `(x0, y0)` to `(x1, y1)` stays on walkable tiles. */
function hasGridLineOfSight(tileOk, x0, y0, x1, y1, opts) {
	var _opts$offset, _opts$step, _opts$minDist2;
	const offset = (_opts$offset = opts === null || opts === void 0 ? void 0 : opts.offset) !== null && _opts$offset !== void 0 ? _opts$offset : .5;
	const step = Math.max(.05, Math.min(.5, (_opts$step = opts === null || opts === void 0 ? void 0 : opts.step) !== null && _opts$step !== void 0 ? _opts$step : .35));
	const minDist = (_opts$minDist2 = opts === null || opts === void 0 ? void 0 : opts.minDist) !== null && _opts$minDist2 !== void 0 ? _opts$minDist2 : .05;
	const dist = Math.hypot(x1 - x0, y1 - y0);
	if (dist < minDist) return true;
	const steps = Math.max(2, Math.ceil(dist / step));
	let prevTx = Math.floor(x0 + offset);
	let prevTy = Math.floor(y0 + offset);
	for (let i = 1; i <= steps; i++) {
		const k = i / steps;
		const tx = Math.floor(x0 + (x1 - x0) * k + offset);
		const ty = Math.floor(y0 + (y1 - y0) * k + offset);
		if (!tileOk(tx, ty)) return false;
		if (tx !== prevTx && ty !== prevTy && (!tileOk(tx, prevTy) || !tileOk(prevTx, ty))) return false;
		prevTx = tx;
		prevTy = ty;
	}
	return true;
}
/**
* Deterministic bounded 8-neighbor BFS pathfinder (no diagonal corner clipping) with optional
* greedy line-of-sight string-pulling. Works with any tile walkability callback (NPCs,
* patrolling NPCs, Bosses, or Mod creatures). Returns `null` if unreachable within limits.
*/
function findGridPath(tileOk, x0, y0, x1, y1, opts) {
	var _opts$maxRadius, _opts$maxExpand, _opts$offset2, _opts$losStep2, _parent$get;
	const maxRadius = (_opts$maxRadius = opts === null || opts === void 0 ? void 0 : opts.maxRadius) !== null && _opts$maxRadius !== void 0 ? _opts$maxRadius : 6;
	const maxExpand = (_opts$maxExpand = opts === null || opts === void 0 ? void 0 : opts.maxExpand) !== null && _opts$maxExpand !== void 0 ? _opts$maxExpand : 96;
	const offset = (_opts$offset2 = opts === null || opts === void 0 ? void 0 : opts.offset) !== null && _opts$offset2 !== void 0 ? _opts$offset2 : .5;
	const losOpts = {
		offset,
		step: (_opts$losStep2 = opts === null || opts === void 0 ? void 0 : opts.losStep) !== null && _opts$losStep2 !== void 0 ? _opts$losStep2 : .35
	};
	if (Math.hypot(x1 - x0, y1 - y0) < .04) return [[x1, y1]];
	if (hasGridLineOfSight(tileOk, x0, y0, x1, y1, losOpts)) return [[x0, y0], [x1, y1]];
	const sx = Math.floor(x0 + offset);
	const sy = Math.floor(y0 + offset);
	const gx = Math.floor(x1 + offset);
	const gy = Math.floor(y1 + offset);
	if (!tileOk(sx, sy) || !tileOk(gx, gy)) return null;
	if (Math.max(Math.abs(gx - sx), Math.abs(gy - sy)) > maxRadius) return null;
	const startKey = tileKey(sx, sy);
	const goalKey = tileKey(gx, gy);
	if (startKey === goalKey) return [[x0, y0], [x1, y1]];
	const qx = [sx];
	const qy = [sy];
	const parent = /* @__PURE__ */ new Map([[startKey, -1]]);
	let head = 0;
	let found = false;
	while (head < qx.length && head < maxExpand) {
		const cx = qx[head];
		const cy = qy[head];
		head++;
		const ck = tileKey(cx, cy);
		for (let i = 0; i < FLOW_DIRS.length; i++) {
			const dx = FLOW_DIRS[i][0];
			const dy = FLOW_DIRS[i][1];
			const nx = cx + dx;
			const ny = cy + dy;
			if (Math.abs(nx - sx) > maxRadius || Math.abs(ny - sy) > maxRadius) continue;
			if (!tileOk(nx, ny)) continue;
			if (dx !== 0 && dy !== 0 && (!tileOk(cx + dx, cy) || !tileOk(cx, cy + dy))) continue;
			const nk = tileKey(nx, ny);
			if (parent.has(nk)) continue;
			parent.set(nk, ck);
			if (nk === goalKey) {
				found = true;
				break;
			}
			qx.push(nx);
			qy.push(ny);
		}
		if (found) break;
	}
	if (!found) return null;
	const raw = [[x1, y1]];
	let cur = (_parent$get = parent.get(goalKey)) !== null && _parent$get !== void 0 ? _parent$get : -1;
	while (cur >= 0 && cur !== startKey) {
		var _parent$get2;
		const tx = cur % 65536 - 32768;
		const ty = Math.floor(cur / 65536) - 32768;
		raw.push([tx, ty]);
		cur = (_parent$get2 = parent.get(cur)) !== null && _parent$get2 !== void 0 ? _parent$get2 : -1;
	}
	raw.push([x0, y0]);
	raw.reverse();
	if ((opts === null || opts === void 0 ? void 0 : opts.smooth) === false) return raw;
	const smooth = [raw[0]];
	let i = 0;
	while (i < raw.length - 1) {
		let next = i + 1;
		for (let j = raw.length - 1; j > i + 1; j--) if (hasGridLineOfSight(tileOk, raw[i][0], raw[i][1], raw[j][0], raw[j][1], losOpts)) {
			next = j;
			break;
		}
		smooth.push(raw[next]);
		i = next;
	}
	return smooth;
}
/** Write normalized seek velocity from `(x, y)` toward `(targetX, targetY)` at `speed` into `out`. */
function steerToward(x, y, targetX, targetY, speed, out) {
	const dx = targetX - x;
	const dy = targetY - y;
	const d = Math.sqrt(dx * dx + dy * dy);
	if (d < 1e-9) {
		out.x = 0;
		out.y = 0;
		return out;
	}
	const s = speed / d;
	out.x = dx * s;
	out.y = dy * s;
	return out;
}
export { FlowFieldGrid, buildCircleObstacleGrid, buildTileWalkGrid, computeFlowField, findGridPath, hasGridLineOfSight, isFlowLineClear, sampleFlowStep, steerToward };
