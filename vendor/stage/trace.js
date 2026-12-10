import "./types-ByQrZXka.js";
import { resolveNodeLocalBox } from "./interaction.js";
// src/trace.ts
const TRACK_TOKEN_RE = /^[\w:.\-/>]+$/;
const MAX_KEY_LEN = 64;
const MAX_ALT_LEN = 64;
const DEFAULT_MAX_NODES = 120;
const MAX_SURFACE_ENTRIES = 32;
/** Sanitize a privacy-safe semantic identifier (`trackId`, `role`, `surface`). Returns null if invalid or empty. */
function sanitizeTrackToken(raw, maxLen = MAX_KEY_LEN) {
	if (typeof raw !== "string") return null;
	const trimmed = raw.trim();
	if (!trimmed) return null;
	const cleaned = trimmed.replace(/[^\w:.\-/>]/g, "").slice(0, maxLen);
	return cleaned && TRACK_TOKEN_RE.test(cleaned) ? cleaned : null;
}
function sanitizeAlt(raw) {
	if (typeof raw !== "string") return null;
	const cleaned = raw.replace(/\s+/g, " ").trim();
	return cleaned ? cleaned.slice(0, MAX_ALT_LEN) : null;
}
function roundBounds(x, y, w, h) {
	return [
		Math.round(x),
		Math.round(y),
		Math.round(w),
		Math.round(h)
	];
}
function sanitizeSurfaceEntry(raw) {
	var _sanitizeTrackToken, _sanitizeTrackToken2;
	if (!raw || typeof raw !== "object") return null;
	const id = sanitizeTrackToken(raw.id);
	if (!id) return null;
	return {
		id,
		priority: typeof raw.priority === "number" && Number.isFinite(raw.priority) ? raw.priority : 0,
		seq: typeof raw.seq === "number" && Number.isFinite(raw.seq) ? raw.seq : 0,
		scope: (_sanitizeTrackToken = sanitizeTrackToken(raw.scope, 16)) !== null && _sanitizeTrackToken !== void 0 ? _sanitizeTrackToken : "global",
		barrier: (_sanitizeTrackToken2 = sanitizeTrackToken(raw.barrier, 16)) !== null && _sanitizeTrackToken2 !== void 0 ? _sanitizeTrackToken2 : "none",
		parent: sanitizeTrackToken(raw.parent)
	};
}
function sanitizeSurfaces(src) {
	if (!src) return null;
	const activeRaw = typeof src.active === "function" ? src.active() : [];
	const active = [];
	if (Array.isArray(activeRaw)) {
		const cap = Math.min(activeRaw.length, MAX_SURFACE_ENTRIES);
		for (let i = 0; i < cap; i++) {
			const entry = sanitizeSurfaceEntry(activeRaw[i]);
			if (entry) active.push(entry);
		}
	}
	const topBarrier = typeof src.topBarrier === "function" ? sanitizeSurfaceEntry(src.topBarrier()) : null;
	const worldBlocked = typeof src.isWorldBlocked === "function" ? Boolean(src.isWorldBlocked()) : false;
	let domZ = null;
	if (typeof src.domZ === "function") {
		const rawZ = src.domZ();
		if (rawZ && typeof rawZ === "object") {
			const out = {};
			let count = 0;
			for (const [k, v] of Object.entries(rawZ)) {
				if (count >= MAX_SURFACE_ENTRIES) break;
				const sk = sanitizeTrackToken(k);
				if (sk && typeof v === "number" && Number.isFinite(v)) {
					out[sk] = Math.round(v);
					count++;
				}
			}
			domZ = out;
		}
	}
	let activeFocus = null;
	if (typeof src.activeFocus === "function") {
		const rawFocus = src.activeFocus();
		if (rawFocus && typeof rawFocus === "object") {
			const tag = sanitizeTrackToken(rawFocus.tag, 24);
			if (tag) activeFocus = {
				tag,
				ui: sanitizeTrackToken(rawFocus.ui),
				role: sanitizeTrackToken(rawFocus.role, 32)
			};
		}
	}
	return {
		active,
		topBarrier,
		worldBlocked,
		domZ,
		activeFocus
	};
}
function nonNegInt(v) {
	return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;
}
function sanitizeSandbox(src) {
	const raw = typeof src === "function" ? src() : src;
	if (!raw || typeof raw !== "object") return null;
	let engine = null;
	if (raw.engine && typeof raw.engine === "object") {
		const modId = sanitizeTrackToken(raw.engine.modId);
		if (modId) engine = {
			modId,
			ready: Boolean(raw.engine.ready),
			uptimeMs: nonNegInt(raw.engine.uptimeMs),
			renderer: sanitizeTrackToken(raw.engine.renderer, 16),
			apps: nonNegInt(raw.engine.apps),
			frames: nonNegInt(raw.engine.frames),
			longFrames: nonNegInt(raw.engine.longFrames),
			drawCalls: nonNegInt(raw.engine.drawCalls),
			texBinds: nonNegInt(raw.engine.texBinds),
			errors: nonNegInt(raw.engine.errors),
			violations: nonNegInt(raw.engine.violations),
			lastHeartbeatMs: typeof raw.engine.lastHeartbeatMs === "number" && Number.isFinite(raw.engine.lastHeartbeatMs) && raw.engine.lastHeartbeatMs >= 0 ? Math.round(raw.engine.lastHeartbeatMs) : null
		};
	}
	return {
		engine,
		mountedWorkers: nonNegInt(raw.mountedWorkers)
	};
}
/**
* Build a privacy-safe structural snapshot of a Stage2D scene and optional UiRoot.
* Never reads arbitrary `TextObject.text` or user-typed strings; only emits sanitized `trackId`/`role`/`surface`
* tokens and explicitly declared semantic `alt` labels.
*/
function buildSceneDigest(scene, opts = {}) {
	var _opts$maxNodes, _opts$ui, _opts$ui$list, _scene$renderer, _scene$game, _cameras, _ref, _ref2, _ref3, _ref4, _opts$dpr, _opts$ui2, _opts$ui$view$w, _opts$ui3, _scene$scale$width, _scene$scale, _opts$ui$view$h, _opts$ui4, _scene$scale$height, _scene$scale2, _scene$game$clock$sna, _scene$game2, _opts$traceId, _scene$game4;
	const maxNodes = Math.max(1, (_opts$maxNodes = opts.maxNodes) !== null && _opts$maxNodes !== void 0 ? _opts$maxNodes : DEFAULT_MAX_NODES);
	const nodes = [];
	const seenTrackIds = /* @__PURE__ */ new Set();
	let truncated = false;
	let uiCount = 0;
	const pushNode = (n) => {
		if (nodes.length >= maxNodes) {
			truncated = true;
			return false;
		}
		nodes.push(n);
		return true;
	};
	const uiList = (_opts$ui = opts.ui) === null || _opts$ui === void 0 || (_opts$ui = _opts$ui.registry) === null || _opts$ui === void 0 || (_opts$ui = _opts$ui.api) === null || _opts$ui === void 0 || (_opts$ui$list = _opts$ui.list) === null || _opts$ui$list === void 0 ? void 0 : _opts$ui$list.call(_opts$ui);
	if (Array.isArray(uiList)) {
		uiCount = uiList.length;
		for (let i = 0; i < uiList.length; i++) {
			var _info$trackId, _info$role, _info$bounds;
			const info = uiList[i];
			if (!info) continue;
			const trackId = sanitizeTrackToken((_info$trackId = info.trackId) !== null && _info$trackId !== void 0 ? _info$trackId : info.id);
			const role = sanitizeTrackToken((_info$role = info.role) !== null && _info$role !== void 0 ? _info$role : info.kind, 32);
			const alt = sanitizeAlt(info.alt);
			const surface = sanitizeTrackToken(info.surface, 32);
			if (trackId) seenTrackIds.add(trackId);
			const b = (_info$bounds = info.bounds) !== null && _info$bounds !== void 0 ? _info$bounds : {
				x: 0,
				y: 0,
				w: 0,
				h: 0
			};
			if (!pushNode({
				trackId,
				role,
				alt,
				surface,
				type: "UiElement",
				visible: Boolean(info.visible),
				enabled: info.enabled !== false,
				zIndex: typeof info.zIndex === "number" ? info.zIndex : 0,
				depth: typeof info.depth === "number" ? info.depth : 0,
				alpha: typeof info.alpha === "number" ? +info.alpha.toFixed(2) : 1,
				bounds: roundBounds(b.x || 0, b.y || 0, b.w || 0, b.h || 0)
			})) break;
		}
	}
	let fallbackHoveredTrackId = null;
	let fallbackPressedTrackId = null;
	const walk = (list, parentVisible, parentAlpha, px, py) => {
		for (let i = 0; i < list.length; i++) {
			if (nodes.length >= maxNodes) {
				truncated = true;
				return;
			}
			const o = list[i];
			if (!o || !o.active) continue;
			const vis = parentVisible && o.visible;
			const alpha = parentAlpha * o.alpha;
			const wx = px + o.x;
			const wy = py + o.y;
			if (o.trackId || o.role || o.alt) {
				const trackId = sanitizeTrackToken(o.trackId);
				if (!trackId || !seenTrackIds.has(trackId)) {
					var _frame$name, _frame, _o$interactionState, _o$button2, _o$button3;
					if (trackId) seenTrackIds.add(trackId);
					const isSprite = o.type === "Sprite";
					const isImageLike = isSprite || o.type === "Image";
					const rawAnim = isSprite ? o.currentAnimKey : null;
					const rawFrame = isImageLike ? String((_frame$name = (_frame = o.frame) === null || _frame === void 0 ? void 0 : _frame.name) !== null && _frame$name !== void 0 ? _frame$name : "") : null;
					const iState = (_o$interactionState = o.interactionState) !== null && _o$interactionState !== void 0 ? _o$interactionState : null;
					if (trackId && vis && alpha > 0) {
						if (iState === "pressed") {
							fallbackPressedTrackId = trackId;
							if (!fallbackHoveredTrackId) fallbackHoveredTrackId = trackId;
						} else if (iState === "hover") fallbackHoveredTrackId = trackId;
					}
					let bx = wx - o.displayOriginX * Math.abs(o.scaleX);
					let by = wy - o.displayOriginY * Math.abs(o.scaleY);
					let bw = o.displayWidth;
					let bh = o.displayHeight;
					if (bw <= 0 && bh <= 0 && o.type === "Container") {
						var _o$button;
						const cBox = resolveNodeLocalBox(o, (_o$button = o.button) === null || _o$button === void 0 ? void 0 : _o$button.target);
						if (cBox) {
							bx = wx + cBox.x * o.scaleX;
							by = wy + cBox.y * o.scaleY;
							bw = cBox.width * Math.abs(o.scaleX);
							bh = cBox.height * Math.abs(o.scaleY);
						}
					}
					const isDisabled = iState === "disabled" || (typeof ((_o$button2 = o.button) === null || _o$button2 === void 0 ? void 0 : _o$button2.disabled) === "function" ? Boolean(o.button.disabled()) : Boolean((_o$button3 = o.button) === null || _o$button3 === void 0 ? void 0 : _o$button3.disabled));
					pushNode({
						trackId,
						role: sanitizeTrackToken(o.role, 32),
						alt: sanitizeAlt(o.alt),
						surface: sanitizeTrackToken(o.surface, 32),
						type: o.type,
						visible: vis && alpha > 0,
						enabled: isDisabled ? false : o.uiEl ? Boolean(o.uiEl.enabled) : true,
						zIndex: o.zIndex || 0,
						depth: o.depth || 0,
						alpha: +alpha.toFixed(2),
						bounds: roundBounds(bx, by, bw, bh),
						...isSprite ? { anim: sanitizeTrackToken(rawAnim) } : {},
						...isImageLike && rawFrame && rawFrame !== "__BASE" ? { frame: sanitizeTrackToken(rawFrame) } : {},
						...iState ? { interactionState: iState } : {}
					});
				}
			}
			if (o.type === "Container") walk(o.list, vis, alpha, wx, wy);
		}
	};
	walk(scene.children.list, true, 1, 0, 0);
	const r = (_scene$renderer = scene.renderer) !== null && _scene$renderer !== void 0 ? _scene$renderer : (_scene$game = scene.game) === null || _scene$game === void 0 ? void 0 : _scene$game.renderer;
	const rendererType = (r === null || r === void 0 ? void 0 : r.type) === 3 ? "webgpu" : (r === null || r === void 0 ? void 0 : r.type) === 2 ? r.isWebGL2 ? "webgl2" : "webgl" : "canvas2d";
	const rStats = typeof (r === null || r === void 0 ? void 0 : r.stats) === "function" ? r.stats() : null;
	const camDpr = (_cameras = scene.cameras) === null || _cameras === void 0 || (_cameras = _cameras.main) === null || _cameras === void 0 ? void 0 : _cameras.dpr;
	const scaleAny = scene.scale;
	const inferredScaleDpr = typeof (scaleAny === null || scaleAny === void 0 ? void 0 : scaleAny.logicalWidth) === "number" && scaleAny.logicalWidth > 0 && typeof (scaleAny === null || scaleAny === void 0 ? void 0 : scaleAny.width) === "number" && scaleAny.width > 0 ? scaleAny.width / scaleAny.logicalWidth : void 0;
	const dpr = (_ref = (_ref2 = (_ref3 = (_ref4 = (_opts$dpr = opts.dpr) !== null && _opts$dpr !== void 0 ? _opts$dpr : (_opts$ui2 = opts.ui) === null || _opts$ui2 === void 0 ? void 0 : _opts$ui2.dpr) !== null && _ref4 !== void 0 ? _ref4 : typeof camDpr === "number" && Number.isFinite(camDpr) && camDpr > 0 ? camDpr : void 0) !== null && _ref3 !== void 0 ? _ref3 : inferredScaleDpr) !== null && _ref2 !== void 0 ? _ref2 : scene.dpr) !== null && _ref !== void 0 ? _ref : 1;
	const vw = (_opts$ui$view$w = (_opts$ui3 = opts.ui) === null || _opts$ui3 === void 0 || (_opts$ui3 = _opts$ui3.view) === null || _opts$ui3 === void 0 ? void 0 : _opts$ui3.w) !== null && _opts$ui$view$w !== void 0 ? _opts$ui$view$w : typeof (scaleAny === null || scaleAny === void 0 ? void 0 : scaleAny.logicalWidth) === "number" && scaleAny.logicalWidth > 0 ? scaleAny.logicalWidth : Math.round(((_scene$scale$width = (_scene$scale = scene.scale) === null || _scene$scale === void 0 ? void 0 : _scene$scale.width) !== null && _scene$scale$width !== void 0 ? _scene$scale$width : 0) / (dpr || 1));
	const vh = (_opts$ui$view$h = (_opts$ui4 = opts.ui) === null || _opts$ui4 === void 0 || (_opts$ui4 = _opts$ui4.view) === null || _opts$ui4 === void 0 ? void 0 : _opts$ui4.h) !== null && _opts$ui$view$h !== void 0 ? _opts$ui$view$h : typeof (scaleAny === null || scaleAny === void 0 ? void 0 : scaleAny.logicalHeight) === "number" && scaleAny.logicalHeight > 0 ? scaleAny.logicalHeight : Math.round(((_scene$scale$height = (_scene$scale2 = scene.scale) === null || _scene$scale2 === void 0 ? void 0 : _scene$scale2.height) !== null && _scene$scale$height !== void 0 ? _scene$scale$height : 0) / (dpr || 1));
	return {
		clock: scene.clock ? scene.clock.snapshot() : (_scene$game$clock$sna = (_scene$game2 = scene.game) === null || _scene$game2 === void 0 || (_scene$game2 = _scene$game2.clock) === null || _scene$game2 === void 0 ? void 0 : _scene$game2.snapshot()) !== null && _scene$game$clock$sna !== void 0 ? _scene$game$clock$sna : null,
		traceId: (_opts$traceId = opts.traceId) !== null && _opts$traceId !== void 0 ? _opts$traceId : null,
		viewport: {
			w: Math.round(vw),
			h: Math.round(vh),
			dpr
		},
		renderer: rStats ? {
			type: rendererType,
			drawCalls: rStats.drawCalls,
			flushes: rStats.flushes,
			tris: rStats.tris,
			culled: rStats.culled,
			texBinds: rStats.texBinds,
			sdfPanels: rStats.sdfPanels,
			sdfDraws: rStats.sdfDraws,
			msdfIcons: rStats.msdfIcons,
			msdfDraws: rStats.msdfDraws,
			pixelAaIcons: rStats.pixelAaIcons,
			pixelAaDraws: rStats.pixelAaDraws
		} : { type: rendererType },
		lifecycle: typeof scene.lifecycleStats === "function" ? scene.lifecycleStats() : null,
		tweens: typeof scene.tweenStats === "function" ? scene.tweenStats() : null,
		overlays: (() => {
			var _scene$game$kernel$ac, _scene$game3, _intLayer$hoveredTrac, _intLayer$pressedTrac, _opts$ui5;
			const tipLayer = scene._tooltipLayer;
			const curLayer = scene._cursorLayer;
			const intLayer = scene._interactionLayer;
			const activeDev = sanitizeTrackToken((_scene$game$kernel$ac = (_scene$game3 = scene.game) === null || _scene$game3 === void 0 || (_scene$game3 = _scene$game3.kernel) === null || _scene$game3 === void 0 ? void 0 : _scene$game3.activeInputDevice) !== null && _scene$game$kernel$ac !== void 0 ? _scene$game$kernel$ac : null, 24);
			const hoveredId = sanitizeTrackToken((_intLayer$hoveredTrac = intLayer === null || intLayer === void 0 ? void 0 : intLayer.hoveredTrackId) !== null && _intLayer$hoveredTrac !== void 0 ? _intLayer$hoveredTrac : fallbackHoveredTrackId);
			const pressedId = sanitizeTrackToken((_intLayer$pressedTrac = intLayer === null || intLayer === void 0 ? void 0 : intLayer.pressedTrackId) !== null && _intLayer$pressedTrac !== void 0 ? _intLayer$pressedTrac : fallbackPressedTrackId);
			const fromUi = typeof ((_opts$ui5 = opts.ui) === null || _opts$ui5 === void 0 || (_opts$ui5 = _opts$ui5.__overlays) === null || _opts$ui5 === void 0 ? void 0 : _opts$ui5.stats) === "function" ? opts.ui.__overlays.stats() : null;
			const extraFields = {
				...curLayer ? {
					cursorVisible: Boolean(curLayer.isVisible),
					cursorShape: sanitizeTrackToken(curLayer.currentShape, 32)
				} : null,
				...activeDev ? { activeInputDevice: activeDev } : null,
				...intLayer || hoveredId || pressedId ? {
					hoveredTrackId: hoveredId,
					pressedTrackId: pressedId
				} : null
			};
			const hasExtra = Object.keys(extraFields).length > 0;
			if (fromUi) return {
				...fromUi,
				...tipLayer ? { tooltipVisible: Boolean(fromUi.tooltipVisible || tipLayer.isVisible) } : null,
				...extraFields
			};
			if (tipLayer || curLayer || intLayer || hasExtra) return {
				popovers: 0,
				dropdowns: 0,
				tooltipVisible: Boolean(tipLayer === null || tipLayer === void 0 ? void 0 : tipLayer.isVisible),
				toasts: 0,
				queuedToasts: 0,
				...extraFields
			};
			return null;
		})(),
		surfaces: sanitizeSurfaces(opts.surfaces),
		sandbox: sanitizeSandbox(opts.sandbox),
		plugins: typeof ((_scene$game4 = scene.game) === null || _scene$game4 === void 0 || (_scene$game4 = _scene$game4.kernel) === null || _scene$game4 === void 0 ? void 0 : _scene$game4.collectPluginDigests) === "function" ? scene.game.kernel.collectPluginDigests() : null,
		displayListCount: scene.children.list.length,
		uiCount,
		truncated,
		nodes
	};
}
export { buildSceneDigest, sanitizeTrackToken };
