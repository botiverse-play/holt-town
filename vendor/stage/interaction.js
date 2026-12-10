import { t as _defineProperty } from "./defineProperty-V_h3eZNW.js";
// src/interaction.ts
/** Perceptually clean channel-wise RGB color interpolation (`t` clamped to `[0, 1]`). */
function mixRgbColor(rgbA, rgbB, t) {
	const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
	const inv = 1 - k;
	const ar = rgbA >>> 16 & 255;
	const ag = rgbA >>> 8 & 255;
	const ab = rgbA & 255;
	const br = rgbB >>> 16 & 255;
	const bg = rgbB >>> 8 & 255;
	const bb = rgbB & 255;
	const r = Math.round(ar * inv + br * k) & 255;
	const g = Math.round(ag * inv + bg * k) & 255;
	const b = Math.round(ab * inv + bb * k) & 255;
	return r << 16 | g << 8 | b;
}
function isBackgroundCandidate(obj) {
	if (!obj || !obj.visible) return false;
	const tp = obj.type;
	return tp === "Panel" || tp === "Rectangle" || tp === "NineSlice" || tp === "Image" || tp === "Sprite";
}
/** Resolve the primary visual background object for a standalone node or composite `Container` button. */
function resolveButtonVisualTarget(node, explicitTarget) {
	if (explicitTarget) return explicitTarget;
	const anyNode = node;
	if (isBackgroundCandidate(anyNode)) return anyNode;
	if (anyNode.type === "Container" && Array.isArray(anyNode.list)) for (let i = 0; i < anyNode.list.length; i++) {
		var _ch$width, _ch$height;
		const ch = anyNode.list[i];
		if (isBackgroundCandidate(ch) && ((_ch$width = ch.width) !== null && _ch$width !== void 0 ? _ch$width : 0) > 0 && ((_ch$height = ch.height) !== null && _ch$height !== void 0 ? _ch$height : 0) > 0) return ch;
	}
	return anyNode;
}
/** Compute local unscaled/origin-adjusted bounding box `{ x, y, width, height }` of a node or composite `Container`. */
function resolveNodeLocalBox(node, explicitTarget) {
	var _node$width, _node$height, _bg$width, _bg$height;
	if (!node) return null;
	const w = (_node$width = node.width) !== null && _node$width !== void 0 ? _node$width : 0;
	const h = (_node$height = node.height) !== null && _node$height !== void 0 ? _node$height : 0;
	if (w > 0 && h > 0) {
		var _node$displayOriginX, _node$originX, _node$originX2, _node$displayOriginY, _node$originY, _node$originY2;
		const ox = node.customOrigin ? (_node$displayOriginX = node.displayOriginX) !== null && _node$displayOriginX !== void 0 ? _node$displayOriginX : w * ((_node$originX = node.originX) !== null && _node$originX !== void 0 ? _node$originX : .5) : w * ((_node$originX2 = node.originX) !== null && _node$originX2 !== void 0 ? _node$originX2 : .5);
		const oy = node.customOrigin ? (_node$displayOriginY = node.displayOriginY) !== null && _node$displayOriginY !== void 0 ? _node$displayOriginY : h * ((_node$originY = node.originY) !== null && _node$originY !== void 0 ? _node$originY : .5) : h * ((_node$originY2 = node.originY) !== null && _node$originY2 !== void 0 ? _node$originY2 : .5);
		return {
			x: -ox,
			y: -oy,
			width: w,
			height: h
		};
	}
	const bg = resolveButtonVisualTarget(node, explicitTarget);
	if (bg && bg !== node && ((_bg$width = bg.width) !== null && _bg$width !== void 0 ? _bg$width : 0) > 0 && ((_bg$height = bg.height) !== null && _bg$height !== void 0 ? _bg$height : 0) > 0) {
		var _bg$width2, _bg$scaleX, _bg$height2, _bg$scaleY, _bg$originX, _bg$originY, _bg$x, _bg$y;
		const bw = Math.abs(((_bg$width2 = bg.width) !== null && _bg$width2 !== void 0 ? _bg$width2 : 0) * ((_bg$scaleX = bg.scaleX) !== null && _bg$scaleX !== void 0 ? _bg$scaleX : 1));
		const bh = Math.abs(((_bg$height2 = bg.height) !== null && _bg$height2 !== void 0 ? _bg$height2 : 0) * ((_bg$scaleY = bg.scaleY) !== null && _bg$scaleY !== void 0 ? _bg$scaleY : 1));
		const ox = (_bg$originX = bg.originX) !== null && _bg$originX !== void 0 ? _bg$originX : .5;
		const oy = (_bg$originY = bg.originY) !== null && _bg$originY !== void 0 ? _bg$originY : .5;
		return {
			x: ((_bg$x = bg.x) !== null && _bg$x !== void 0 ? _bg$x : 0) - bw * ox,
			y: ((_bg$y = bg.y) !== null && _bg$y !== void 0 ? _bg$y : 0) - bh * oy,
			width: bw,
			height: bh
		};
	}
	if (node.type === "Container" && Array.isArray(node.list) && node.list.length > 0) {
		let minX = 1e400;
		let minY = 1e400;
		let maxX = -1e400;
		let maxY = -1e400;
		for (let i = 0; i < node.list.length; i++) {
			var _ch$width2, _ch$scaleX, _ch$height2, _ch$scaleY, _ch$x, _ch$originX, _ch$y, _ch$originY;
			const ch = node.list[i];
			if (!ch || !ch.visible) continue;
			const cw = Math.abs(((_ch$width2 = ch.width) !== null && _ch$width2 !== void 0 ? _ch$width2 : 0) * ((_ch$scaleX = ch.scaleX) !== null && _ch$scaleX !== void 0 ? _ch$scaleX : 1));
			const chH = Math.abs(((_ch$height2 = ch.height) !== null && _ch$height2 !== void 0 ? _ch$height2 : 0) * ((_ch$scaleY = ch.scaleY) !== null && _ch$scaleY !== void 0 ? _ch$scaleY : 1));
			if (cw <= 0 || chH <= 0) continue;
			const lx = ((_ch$x = ch.x) !== null && _ch$x !== void 0 ? _ch$x : 0) - cw * ((_ch$originX = ch.originX) !== null && _ch$originX !== void 0 ? _ch$originX : .5);
			const ly = ((_ch$y = ch.y) !== null && _ch$y !== void 0 ? _ch$y : 0) - chH * ((_ch$originY = ch.originY) !== null && _ch$originY !== void 0 ? _ch$originY : .5);
			if (lx < minX) minX = lx;
			if (ly < minY) minY = ly;
			if (lx + cw > maxX) maxX = lx + cw;
			if (ly + chH > maxY) maxY = ly + chH;
		}
		if (minX < maxX && minY < maxY) return {
			x: minX,
			y: minY,
			width: maxX - minX,
			height: maxY - minY
		};
	}
	return null;
}
function captureBackgroundSnapshot(bg) {
	const hasFill = typeof (bg === null || bg === void 0 ? void 0 : bg.fillColor) === "number";
	const hasBorder = typeof (bg === null || bg === void 0 ? void 0 : bg.borderColor) === "number" && typeof (bg === null || bg === void 0 ? void 0 : bg.borderWidth) === "number";
	const hasTopGlint = typeof (bg === null || bg === void 0 ? void 0 : bg.topGlintAlpha) === "number" && typeof (bg === null || bg === void 0 ? void 0 : bg.topGlintHeight) === "number";
	const hasTint = typeof (bg === null || bg === void 0 ? void 0 : bg.tintTopLeft) === "number" || typeof (bg === null || bg === void 0 ? void 0 : bg.setTint) === "function";
	return {
		target: bg,
		hasFill,
		fillColor: hasFill ? bg.fillColor : 0xffffff,
		fillAlpha: typeof (bg === null || bg === void 0 ? void 0 : bg.fillAlpha) === "number" ? bg.fillAlpha : 1,
		hasBorder,
		borderColor: hasBorder ? bg.borderColor : 0,
		borderAlpha: typeof (bg === null || bg === void 0 ? void 0 : bg.borderAlpha) === "number" ? bg.borderAlpha : 1,
		borderWidth: hasBorder ? bg.borderWidth : 0,
		hasTopGlint,
		topGlintColor: typeof (bg === null || bg === void 0 ? void 0 : bg.topGlintColor) === "number" ? bg.topGlintColor : 0xffffff,
		topGlintAlpha: hasTopGlint ? bg.topGlintAlpha : 0,
		topGlintHeight: hasTopGlint ? bg.topGlintHeight : 0,
		hasTint,
		tint: typeof (bg === null || bg === void 0 ? void 0 : bg.tintTopLeft) === "number" ? bg.tintTopLeft : 0xffffff
	};
}
function collectTextTargets(node, companions) {
	const out = [];
	if ((node === null || node === void 0 ? void 0 : node.type) === "Text") out.push(node);
	if ((node === null || node === void 0 ? void 0 : node.type) === "Container" && Array.isArray(node.list)) for (let i = 0; i < node.list.length; i++) {
		var _node$list$i;
		if (((_node$list$i = node.list[i]) === null || _node$list$i === void 0 ? void 0 : _node$list$i.type) === "Text") out.push(node.list[i]);
	}
	if (companions) for (let i = 0; i < companions.length; i++) {
		const c = companions[i];
		if ((c === null || c === void 0 ? void 0 : c.type) === "Text" && out.indexOf(c) < 0) out.push(c);
	}
	return out;
}
/**
* Viewport-singleton interactive button & control state coordinator for a Stage `Scene`.
*/
var InteractionLayer = class {
	constructor(scene, options = {}) {
		var _options$enabled, _options$triggerOn, _options$gamepadSouth, _scAny$game;
		_defineProperty(this, "scene", void 0);
		_defineProperty(this, "enabled", void 0);
		_defineProperty(this, "triggerOn", void 0);
		_defineProperty(this, "gamepadSouthVisualPress", void 0);
		_defineProperty(this, "explicitSurfaces", void 0);
		_defineProperty(this, "records", /* @__PURE__ */ new WeakMap());
		_defineProperty(this, "activeNodes", /* @__PURE__ */ new Set());
		_defineProperty(this, "virtualTargets", /* @__PURE__ */ new Map());
		_defineProperty(this, "virtualStates", /* @__PURE__ */ new Map());
		_defineProperty(this, "pointerX", 0);
		_defineProperty(this, "pointerY", 0);
		_defineProperty(this, "pointerInside", false);
		_defineProperty(this, "pointerDown", false);
		_defineProperty(this, "pointerButton", 0);
		_defineProperty(this, "pointerShift", false);
		_defineProperty(this, "pointerSource", "mouse");
		_defineProperty(this, "pressCandidateId", null);
		_defineProperty(this, "rightPressCandidateId", null);
		_defineProperty(this, "_hoveredTrackId", null);
		_defineProperty(this, "_pressedTrackId", null);
		_defineProperty(this, "_hoveredBounds", null);
		_defineProperty(this, "_hoveredFocusRing", false);
		_defineProperty(this, "_hoveredCursor", null);
		_defineProperty(this, "_disposed", false);
		_defineProperty(this, "_tmpCamMat", {
			a: 1,
			b: 0,
			c: 0,
			d: 1,
			tx: 0,
			ty: 0,
			scaleX: 1,
			scaleY: 1
		});
		_defineProperty(this, "teardowns", []);
		this.scene = scene;
		this.enabled = (_options$enabled = options.enabled) !== null && _options$enabled !== void 0 ? _options$enabled : true;
		this.explicitSurfaces = options.surfaces;
		this.triggerOn = (_options$triggerOn = options.triggerOn) !== null && _options$triggerOn !== void 0 ? _options$triggerOn : "up";
		this.gamepadSouthVisualPress = (_options$gamepadSouth = options.gamepadSouthVisualPress) !== null && _options$gamepadSouth !== void 0 ? _options$gamepadSouth : true;
		const scAny = scene;
		scAny._interactionLayer = this;
		const kernel = scAny === null || scAny === void 0 || (_scAny$game = scAny.game) === null || _scAny$game === void 0 ? void 0 : _scAny$game.kernel;
		if (kernel && typeof kernel.onInputDeviceChange === "function") this.teardowns.push(kernel.onInputDeviceChange(() => this.sync()));
		const inp = scAny === null || scAny === void 0 ? void 0 : scAny.input;
		if (inp && typeof inp.on === "function") {
			const classifySource = (p) => {
				var _p$event, _p$event2, _p$event3, _p$event4;
				if ((p === null || p === void 0 ? void 0 : p.wasTouch) || (p === null || p === void 0 || (_p$event = p.event) === null || _p$event === void 0 ? void 0 : _p$event.pointerType) === "touch" || (p === null || p === void 0 || (_p$event2 = p.event) === null || _p$event2 === void 0 ? void 0 : _p$event2.source) === "touch") return "touch";
				if ((p === null || p === void 0 || (_p$event3 = p.event) === null || _p$event3 === void 0 ? void 0 : _p$event3.pointerType) === "gamepad" || (p === null || p === void 0 || (_p$event4 = p.event) === null || _p$event4 === void 0 ? void 0 : _p$event4.source) === "gamepad") return "gamepad";
				return "mouse";
			};
			const toLogical = (p) => {
				var _p$x, _p$y;
				const { dpr } = this.resolveViewportMetrics();
				return {
					x: ((_p$x = p === null || p === void 0 ? void 0 : p.x) !== null && _p$x !== void 0 ? _p$x : 0) / dpr,
					y: ((_p$y = p === null || p === void 0 ? void 0 : p.y) !== null && _p$y !== void 0 ? _p$y : 0) / dpr
				};
			};
			const onMove = (p) => {
				var _p$event5;
				if (this._disposed || !this.enabled) return;
				const src = classifySource(p);
				const pt = toLogical(p);
				this.pointerX = pt.x;
				this.pointerY = pt.y;
				this.pointerSource = src;
				this.pointerShift = Boolean(p === null || p === void 0 || (_p$event5 = p.event) === null || _p$event5 === void 0 ? void 0 : _p$event5.shiftKey);
				if (src === "touch") {
					if (!this.pointerDown) this.pointerInside = false;
				} else this.pointerInside = true;
				this.sync();
			};
			const onDown = (p) => {
				var _p$event6, _p$event7;
				if (this._disposed || !this.enabled) return;
				const src = classifySource(p);
				const pt = toLogical(p);
				const btn = typeof (p === null || p === void 0 ? void 0 : p.button) === "number" ? p.button : typeof (p === null || p === void 0 || (_p$event6 = p.event) === null || _p$event6 === void 0 ? void 0 : _p$event6.button) === "number" ? p.event.button : 0;
				const shift = Boolean(p === null || p === void 0 || (_p$event7 = p.event) === null || _p$event7 === void 0 ? void 0 : _p$event7.shiftKey);
				this.handlePointerDown(pt.x, pt.y, btn, src, shift);
			};
			const onUp = (p) => {
				var _p$event8, _p$event9;
				if (this._disposed) return;
				const src = classifySource(p);
				const pt = toLogical(p);
				const btn = typeof (p === null || p === void 0 ? void 0 : p.button) === "number" ? p.button : typeof (p === null || p === void 0 || (_p$event8 = p.event) === null || _p$event8 === void 0 ? void 0 : _p$event8.button) === "number" ? p.event.button : this.pointerButton;
				const shift = Boolean(p === null || p === void 0 || (_p$event9 = p.event) === null || _p$event9 === void 0 ? void 0 : _p$event9.shiftKey);
				this.handlePointerUp(pt.x, pt.y, btn, src, shift, false);
			};
			const onUpOutside = (p) => {
				var _p$event10, _p$event11;
				if (this._disposed) return;
				const src = classifySource(p);
				const pt = toLogical(p);
				const btn = typeof (p === null || p === void 0 ? void 0 : p.button) === "number" ? p.button : typeof (p === null || p === void 0 || (_p$event10 = p.event) === null || _p$event10 === void 0 ? void 0 : _p$event10.button) === "number" ? p.event.button : this.pointerButton;
				const shift = Boolean(p === null || p === void 0 || (_p$event11 = p.event) === null || _p$event11 === void 0 ? void 0 : _p$event11.shiftKey);
				this.handlePointerUp(pt.x, pt.y, btn, src, shift, true);
			};
			const onOut = () => {
				if (this._disposed) return;
				this.pointerInside = false;
				this.pointerDown = false;
				this.pressCandidateId = null;
				this.rightPressCandidateId = null;
				this.sync();
			};
			inp.on("pointermove", onMove);
			inp.on("pointerdown", onDown);
			inp.on("pointerup", onUp);
			inp.on("pointerupoutside", onUpOutside);
			inp.on("gameout", onOut);
			this.teardowns.push(() => {
				var _inp$off, _inp$off2, _inp$off3, _inp$off4, _inp$off5;
				(_inp$off = inp.off) === null || _inp$off === void 0 || _inp$off.call(inp, "pointermove", onMove);
				(_inp$off2 = inp.off) === null || _inp$off2 === void 0 || _inp$off2.call(inp, "pointerdown", onDown);
				(_inp$off3 = inp.off) === null || _inp$off3 === void 0 || _inp$off3.call(inp, "pointerup", onUp);
				(_inp$off4 = inp.off) === null || _inp$off4 === void 0 || _inp$off4.call(inp, "pointerupoutside", onUpOutside);
				(_inp$off5 = inp.off) === null || _inp$off5 === void 0 || _inp$off5.call(inp, "gameout", onOut);
			});
		}
		this.sync();
	}
	/** Sanitized `trackId` (or `id`) of the currently hovered interactive button, or `null`. */
	get hoveredTrackId() {
		return this._hoveredTrackId;
	}
	/** Sanitized `trackId` (or `id`) of the currently pressed interactive button, or `null`. */
	get pressedTrackId() {
		return this._pressedTrackId;
	}
	/** Logical viewport rectangle `{ x, y, width, height }` of the currently hovered interactive button (resting slot, jitter-free). */
	get hoveredBounds() {
		return this._hoveredBounds;
	}
	/** True when the hovered button wants `CursorLayer` to draw its focus/hover highlight ring around `hoveredBounds`. */
	get hoveredWantsFocusRing() {
		return this._hoveredFocusRing;
	}
	/** Resolved semantic cursor shape (`'pointer'`, `'not-allowed'`, etc.) for the currently hovered interactive control, or `null`. */
	get hoveredCursor() {
		return this._hoveredCursor;
	}
	configure(options) {
		if (options.enabled !== void 0) this.enabled = options.enabled;
		if (options.surfaces !== void 0) this.explicitSurfaces = options.surfaces;
		if (options.triggerOn !== void 0) this.triggerOn = options.triggerOn;
		if (options.gamepadSouthVisualPress !== void 0) this.gamepadSouthVisualPress = options.gamepadSouthVisualPress;
		this.sync();
		return this;
	}
	/** Register a virtual interactive button region (e.g. HUD slot or procedural region). Returns an idempotent disposer. */
	registerTarget(target) {
		var _target$disabled;
		this.virtualTargets.set(target.id, target);
		this.virtualStates.set(target.id, ((_target$disabled = target.disabled) === null || _target$disabled === void 0 ? void 0 : _target$disabled.call(target)) ? "disabled" : "normal");
		this.sync();
		let disposed = false;
		return () => {
			if (disposed) return;
			disposed = true;
			if (this.virtualTargets.get(target.id) === target) {
				this.virtualTargets.delete(target.id);
				this.virtualStates.delete(target.id);
				if (this.pressCandidateId === target.id) this.pressCandidateId = null;
				if (this.rightPressCandidateId === target.id) this.rightPressCandidateId = null;
				this.sync();
			}
		};
	}
	/** Read the current `InteractionState` of a registered virtual target id. */
	getVirtualState(id) {
		var _this$virtualStates$g;
		return (_this$virtualStates$g = this.virtualStates.get(id)) !== null && _this$virtualStates$g !== void 0 ? _this$virtualStates$g : null;
	}
	/** Programmatically move the logical pointer (for headless simulations, tests, and replays). */
	setPointer(x, y, source = "mouse") {
		this.pointerX = x;
		this.pointerY = y;
		this.pointerSource = source;
		this.pointerInside = source !== "touch" || this.pointerDown;
		this.sync();
		return this;
	}
	/** Clear pointer hover (e.g. leaving the viewport). */
	clearPointer() {
		this.pointerInside = false;
		this.pointerDown = false;
		this.pressCandidateId = null;
		this.rightPressCandidateId = null;
		this.sync();
		return this;
	}
	/** Programmatically begin a press at logical coordinates `(x, y)`. */
	pressAt(x, y, options = {}) {
		var _options$button, _options$source;
		return this.handlePointerDown(x, y, (_options$button = options.button) !== null && _options$button !== void 0 ? _options$button : 0, (_options$source = options.source) !== null && _options$source !== void 0 ? _options$source : "mouse", Boolean(options.shiftKey));
	}
	/** Programmatically release a press at logical coordinates `(x, y)`. */
	releaseAt(x, y, options = {}) {
		var _options$button2, _options$source2;
		return this.handlePointerUp(x, y, (_options$button2 = options.button) !== null && _options$button2 !== void 0 ? _options$button2 : this.pointerButton, (_options$source2 = options.source) !== null && _options$source2 !== void 0 ? _options$source2 : this.pointerSource, Boolean(options.shiftKey), false);
	}
	/** Programmatically perform a complete press + release tap/click at logical coordinates `(x, y)`. */
	clickAt(x, y, options = {}) {
		const downHit = this.pressAt(x, y, options);
		const upFired = this.releaseAt(x, y, options);
		return downHit || upFired;
	}
	/** Reset any applied visual state deltas on `node` and recapture its resting baseline on the next sync. */
	resetNodeBaseline(node) {
		const rec = this.records.get(node);
		if (rec) {
			this.applyVisualState(node, node.button, rec, "normal", true);
			rec.baseBg = null;
			rec.baseTextColors.clear();
		}
	}
	resolveViewportMetrics() {
		var _sc$cameras;
		const sc = this.scene;
		const cam = sc === null || sc === void 0 || (_sc$cameras = sc.cameras) === null || _sc$cameras === void 0 ? void 0 : _sc$cameras.main;
		const scale = sc === null || sc === void 0 ? void 0 : sc.scale;
		let dpr = 1;
		if (typeof (cam === null || cam === void 0 ? void 0 : cam.dpr) === "number" && Number.isFinite(cam.dpr) && cam.dpr > 0) dpr = cam.dpr;
		else if (typeof (scale === null || scale === void 0 ? void 0 : scale.logicalWidth) === "number" && scale.logicalWidth > 0 && typeof (scale === null || scale === void 0 ? void 0 : scale.width) === "number" && scale.width > 0) dpr = scale.width / scale.logicalWidth;
		else if (typeof (sc === null || sc === void 0 ? void 0 : sc.dpr) === "number" && Number.isFinite(sc.dpr) && sc.dpr > 0) dpr = sc.dpr;
		const width = typeof (scale === null || scale === void 0 ? void 0 : scale.logicalWidth) === "number" && scale.logicalWidth > 0 ? scale.logicalWidth : typeof (scale === null || scale === void 0 ? void 0 : scale.width) === "number" && scale.width > 0 ? Math.round(scale.width / dpr) : 1280;
		const height = typeof (scale === null || scale === void 0 ? void 0 : scale.logicalHeight) === "number" && scale.logicalHeight > 0 ? scale.logicalHeight : typeof (scale === null || scale === void 0 ? void 0 : scale.height) === "number" && scale.height > 0 ? Math.round(scale.height / dpr) : 720;
		return {
			dpr,
			width: Math.max(1, width),
			height: Math.max(1, height)
		};
	}
	resolveSurfaces() {
		var _this$scene;
		if (this.explicitSurfaces !== void 0) return this.explicitSurfaces;
		const scSurf = (_this$scene = this.scene) === null || _this$scene === void 0 ? void 0 : _this$scene.surfaces;
		if (scSurf && typeof scSurf.isBlocked === "function") return scSurf;
		return null;
	}
	isSurfaceAllowed(surfaceId, isWorldSpace) {
		const surfaces = this.resolveSurfaces();
		if (!surfaces) return true;
		if (surfaceId) return !surfaces.isBlocked(surfaceId);
		if (isWorldSpace && typeof surfaces.isWorldBlocked === "function") return !surfaces.isWorldBlocked();
		return true;
	}
	resolveGamepadPlugin() {
		var _ref, _scAny$game2, _scAny$game2$getPlugi;
		const scAny = this.scene;
		return (_ref = scAny === null || scAny === void 0 || (_scAny$game2 = scAny.game) === null || _scAny$game2 === void 0 || (_scAny$game2 = _scAny$game2.kernel) === null || _scAny$game2 === void 0 || (_scAny$game2$getPlugi = _scAny$game2.getPlugin) === null || _scAny$game2$getPlugi === void 0 ? void 0 : _scAny$game2$getPlugi.call(_scAny$game2, "stage.gamepad")) !== null && _ref !== void 0 ? _ref : null;
	}
	resolveActiveDevice() {
		var _ref2, _scAny$game3;
		const scAny = this.scene;
		return (_ref2 = scAny === null || scAny === void 0 || (_scAny$game3 = scAny.game) === null || _scAny$game3 === void 0 || (_scAny$game3 = _scAny$game3.kernel) === null || _scAny$game3 === void 0 ? void 0 : _scAny$game3.activeInputDevice) !== null && _ref2 !== void 0 ? _ref2 : "keyboard-mouse";
	}
	collectCandidates() {
		var _scAny$children, _scAny$cameras;
		const scAny = this.scene;
		const rootList = scAny === null || scAny === void 0 || (_scAny$children = scAny.children) === null || _scAny$children === void 0 ? void 0 : _scAny$children.list;
		const cam = scAny === null || scAny === void 0 || (_scAny$cameras = scAny.cameras) === null || _scAny$cameras === void 0 ? void 0 : _scAny$cameras.main;
		const { dpr } = this.resolveViewportMetrics();
		const invDpr = dpr > 0 ? 1 / dpr : 1;
		const candidates = [];
		let order = 0;
		if (rootList && rootList.length > 0) {
			const visit = (obj, parentX, parentY, parentSx, parentSy, effectiveDepth, inheritedSurface) => {
				var _scAny$_cursorLayer, _scAny$_tooltipLayer, _obj$scaleX, _obj$scaleY, _obj$x, _obj$y, _obj$surface, _obj$button;
				if (!obj || !obj.active || !obj.visible || obj === ((_scAny$_cursorLayer = scAny._cursorLayer) === null || _scAny$_cursorLayer === void 0 ? void 0 : _scAny$_cursorLayer.container) || obj === ((_scAny$_tooltipLayer = scAny._tooltipLayer) === null || _scAny$_tooltipLayer === void 0 ? void 0 : _scAny$_tooltipLayer.container)) return;
				const rec = this.records.get(obj);
				const ownScaleMul = rec ? rec.appliedScaleMul : 1;
				const rawScaleX = ((_obj$scaleX = obj.scaleX) !== null && _obj$scaleX !== void 0 ? _obj$scaleX : 1) / (ownScaleMul || 1);
				const rawScaleY = ((_obj$scaleY = obj.scaleY) !== null && _obj$scaleY !== void 0 ? _obj$scaleY : 1) / (ownScaleMul || 1);
				const rawObjX = ((_obj$x = obj.x) !== null && _obj$x !== void 0 ? _obj$x : 0) - (rec ? rec.appliedDx : 0);
				const rawObjY = ((_obj$y = obj.y) !== null && _obj$y !== void 0 ? _obj$y : 0) - (rec ? rec.appliedDy : 0);
				const sx = parentSx * rawScaleX;
				const sy = parentSy * rawScaleY;
				const lx = parentX + rawObjX * parentSx;
				const ly = parentY + rawObjY * parentSy;
				const surf = (_obj$surface = obj.surface) !== null && _obj$surface !== void 0 ? _obj$surface : inheritedSurface;
				const spec = (_obj$button = obj.button) !== null && _obj$button !== void 0 ? _obj$button : null;
				if (spec) {
					const localBox = resolveNodeLocalBox(obj, spec.target);
					if (localBox && localBox.width > 0 && localBox.height > 0) {
						var _obj$scrollFactorX, _obj$scrollFactorY;
						const sfx = (_obj$scrollFactorX = obj.scrollFactorX) !== null && _obj$scrollFactorX !== void 0 ? _obj$scrollFactorX : 1;
						const sfy = (_obj$scrollFactorY = obj.scrollFactorY) !== null && _obj$scrollFactorY !== void 0 ? _obj$scrollFactorY : 1;
						const isWorld = sfx !== 0 || sfy !== 0;
						const leftWorld = lx + localBox.x * sx;
						const topWorld = ly + localBox.y * sy;
						const widthWorld = localBox.width * Math.abs(sx);
						const heightWorld = localBox.height * Math.abs(sy);
						let bx = leftWorld;
						let by = topWorld;
						let bw = widthWorld;
						let bh = heightWorld;
						if (cam && typeof cam.matrixForScrollFactor === "function") {
							const m = cam.matrixForScrollFactor(sfx, sfy, this._tmpCamMat);
							bx = (leftWorld * m.a + m.tx) * invDpr;
							by = (topWorld * m.d + m.ty) * invDpr;
							bw = widthWorld * Math.abs(m.a) * invDpr;
							bh = heightWorld * Math.abs(m.d) * invDpr;
						}
						const disabled = typeof spec.disabled === "function" ? Boolean(spec.disabled()) : Boolean(spec.disabled);
						if (this.isSurfaceAllowed(surf, isWorld)) {
							var _obj$trackId, _obj$trackId2, _obj$cursor;
							candidates.push({
								kind: "node",
								node: obj,
								virtual: null,
								spec,
								id: (_obj$trackId = obj.trackId) !== null && _obj$trackId !== void 0 ? _obj$trackId : null,
								trackId: (_obj$trackId2 = obj.trackId) !== null && _obj$trackId2 !== void 0 ? _obj$trackId2 : null,
								disabled,
								focusRing: spec.focusRing !== false,
								cursor: disabled ? spec.disabledCursor === void 0 ? "not-allowed" : spec.disabledCursor : spec.cursor === void 0 ? (_obj$cursor = obj.cursor) !== null && _obj$cursor !== void 0 ? _obj$cursor : "pointer" : spec.cursor,
								bounds: {
									x: bx,
									y: by,
									width: bw,
									height: bh
								},
								depth: effectiveDepth,
								order: ++order
							});
						} else this.syncSingleNodeState(obj, spec, disabled ? "disabled" : "normal");
					}
				}
				if (obj.type === "Container" && Array.isArray(obj.list)) {
					const kids = obj.list;
					for (let i = 0; i < kids.length; i++) visit(kids[i], lx, ly, sx, sy, effectiveDepth, surf);
				}
			};
			for (let i = 0; i < rootList.length; i++) {
				var _top$depth, _top$surface;
				const top = rootList[i];
				visit(top, 0, 0, 1, 1, (_top$depth = top === null || top === void 0 ? void 0 : top.depth) !== null && _top$depth !== void 0 ? _top$depth : 0, (_top$surface = top === null || top === void 0 ? void 0 : top.surface) !== null && _top$surface !== void 0 ? _top$surface : null);
			}
		}
		for (const vt of this.virtualTargets.values()) {
			var _vt$surface, _vt$trackId, _vt$depth;
			if (vt.enabled && !vt.enabled()) continue;
			const b = vt.bounds();
			if (!b || b.width <= 0 || b.height <= 0) continue;
			const disabled = vt.disabled ? Boolean(vt.disabled()) : false;
			if (!this.isSurfaceAllowed((_vt$surface = vt.surface) !== null && _vt$surface !== void 0 ? _vt$surface : null, false)) {
				this.syncVirtualTargetState(vt, disabled ? "disabled" : "normal");
				continue;
			}
			candidates.push({
				kind: "virtual",
				node: null,
				virtual: vt,
				spec: null,
				id: vt.id,
				trackId: (_vt$trackId = vt.trackId) !== null && _vt$trackId !== void 0 ? _vt$trackId : vt.id,
				disabled,
				focusRing: vt.focusRing !== false,
				cursor: disabled ? vt.disabledCursor === void 0 ? "not-allowed" : vt.disabledCursor : vt.cursor === void 0 ? "pointer" : vt.cursor,
				bounds: b,
				depth: (_vt$depth = vt.depth) !== null && _vt$depth !== void 0 ? _vt$depth : 1e6,
				order: ++order
			});
		}
		return candidates;
	}
	hitTestTopCandidate(candidates, px, py) {
		let best = null;
		for (let i = 0; i < candidates.length; i++) {
			const c = candidates[i];
			const b = c.bounds;
			if (px >= b.x && px <= b.x + b.width && py >= b.y && py <= b.y + b.height) {
				if (!best || c.depth > best.depth || c.depth === best.depth && c.order >= best.order) best = c;
			}
		}
		return best;
	}
	candidateKey(c) {
		return c.kind === "node" ? c.node : c.virtual.id;
	}
	resolveTriggerMode(c) {
		var _c$spec$triggerOn, _c$spec, _c$virtual$triggerOn, _c$virtual;
		if (c.kind === "node") return (_c$spec$triggerOn = (_c$spec = c.spec) === null || _c$spec === void 0 ? void 0 : _c$spec.triggerOn) !== null && _c$spec$triggerOn !== void 0 ? _c$spec$triggerOn : this.triggerOn;
		return (_c$virtual$triggerOn = (_c$virtual = c.virtual) === null || _c$virtual === void 0 ? void 0 : _c$virtual.triggerOn) !== null && _c$virtual$triggerOn !== void 0 ? _c$virtual$triggerOn : this.triggerOn;
	}
	invokePrimaryClick(c, x, y, button, source, shiftKey) {
		var _c$spec2, _c$virtual2;
		const fn = c.kind === "node" ? (_c$spec2 = c.spec) === null || _c$spec2 === void 0 ? void 0 : _c$spec2.onClick : (_c$virtual2 = c.virtual) === null || _c$virtual2 === void 0 ? void 0 : _c$virtual2.onClick;
		if (typeof fn !== "function") return false;
		fn({
			x,
			y,
			button,
			shiftKey,
			source,
			bounds: c.bounds,
			target: c.node,
			id: c.trackId
		});
		return true;
	}
	invokeRightClick(c, x, y, button, source, shiftKey) {
		var _c$spec3, _c$virtual3;
		const fn = c.kind === "node" ? (_c$spec3 = c.spec) === null || _c$spec3 === void 0 ? void 0 : _c$spec3.onRightClick : (_c$virtual3 = c.virtual) === null || _c$virtual3 === void 0 ? void 0 : _c$virtual3.onRightClick;
		if (typeof fn !== "function") return false;
		fn({
			x,
			y,
			button,
			shiftKey,
			source,
			bounds: c.bounds,
			target: c.node,
			id: c.trackId
		});
		return true;
	}
	handlePointerDown(x, y, button, source, shiftKey) {
		var _this$scene2;
		this.pointerX = x;
		this.pointerY = y;
		this.pointerSource = source;
		this.pointerButton = button;
		this.pointerShift = shiftKey;
		this.pointerInside = true;
		if (button === 0) this.pointerDown = true;
		const kernel = (_this$scene2 = this.scene) === null || _this$scene2 === void 0 || (_this$scene2 = _this$scene2.game) === null || _this$scene2 === void 0 ? void 0 : _this$scene2.kernel;
		if (source === "touch" && typeof (kernel === null || kernel === void 0 ? void 0 : kernel.notifyInputDevice) === "function") kernel.notifyInputDevice("touch");
		else if (source === "mouse" && typeof (kernel === null || kernel === void 0 ? void 0 : kernel.notifyInputDevice) === "function" && kernel.activeInputDevice === "touch") kernel.notifyInputDevice("keyboard-mouse");
		this.pointerInside = true;
		const candidates = this.collectCandidates();
		const hit = this.hitTestTopCandidate(candidates, x, y);
		if (button === 2) {
			if (hit && !hit.disabled) {
				const key = this.candidateKey(hit);
				if (this.resolveTriggerMode(hit) === "down") {
					this.syncWithCandidates(candidates);
					const fired = this.invokeRightClick(hit, x, y, button, source, shiftKey);
					if (!this._disposed) this.sync();
					return fired;
				}
				this.rightPressCandidateId = key;
				this.syncWithCandidates(candidates);
				return true;
			}
			this.syncWithCandidates(candidates);
			return false;
		}
		if (button !== 0) {
			this.syncWithCandidates(candidates);
			return false;
		}
		this.pointerDown = true;
		if (hit && !hit.disabled) {
			this.pressCandidateId = this.candidateKey(hit);
			this.syncWithCandidates(candidates);
			if (this.resolveTriggerMode(hit) === "down") {
				this.invokePrimaryClick(hit, x, y, button, source, shiftKey);
				if (!this._disposed) this.sync();
			}
			return true;
		}
		this.pressCandidateId = null;
		this.syncWithCandidates(candidates);
		return false;
	}
	handlePointerUp(x, y, button, source, shiftKey, outside) {
		this.pointerX = x;
		this.pointerY = y;
		this.pointerSource = source;
		this.pointerShift = shiftKey;
		const prevPrimaryKey = this.pressCandidateId;
		const prevRightKey = this.rightPressCandidateId;
		if (button === 2) this.rightPressCandidateId = null;
		else {
			this.pointerDown = false;
			this.pressCandidateId = null;
		}
		if (source === "touch" || outside) this.pointerInside = false;
		const candidates = this.collectCandidates();
		const hit = outside ? null : this.hitTestTopCandidate(candidates, x, y);
		this.syncWithCandidates(candidates);
		let fired = false;
		if (button === 2 && prevRightKey !== null && hit && !hit.disabled && this.candidateKey(hit) === prevRightKey) {
			if (this.resolveTriggerMode(hit) !== "down") fired = this.invokeRightClick(hit, x, y, button, source, shiftKey);
		} else if (button === 0 && prevPrimaryKey !== null && hit && !hit.disabled && this.candidateKey(hit) === prevPrimaryKey) {
			if (this.resolveTriggerMode(hit) !== "down") fired = this.invokePrimaryClick(hit, x, y, button, source, shiftKey);
		}
		if (fired && !this._disposed) this.sync();
		return fired;
	}
	step(_deltaMs) {
		if (this._disposed) return;
		this.sync();
	}
	/** Synchronize all interactive controls, visual state deltas, `CursorLayer` hover ring metadata, and `SceneDigest` states. */
	sync() {
		if (this._disposed) return;
		if (!this.enabled) {
			for (const node of Array.from(this.activeNodes)) if (node.active && node.button) this.syncSingleNodeState(node, node.button, "normal");
			this._hoveredTrackId = null;
			this._pressedTrackId = null;
			this._hoveredBounds = null;
			this._hoveredFocusRing = false;
			this._hoveredCursor = null;
			return;
		}
		const activeDev = this.resolveActiveDevice();
		const pad = this.resolveGamepadPlugin();
		if (activeDev === "gamepad" && pad && pad.cursor.visible) {
			this.pointerX = pad.cursor.x;
			this.pointerY = pad.cursor.y;
			this.pointerInside = true;
			this.pointerSource = "gamepad";
		} else if (activeDev === "touch" && !this.pointerDown) this.pointerInside = false;
		const candidates = this.collectCandidates();
		this.syncWithCandidates(candidates);
	}
	syncWithCandidates(candidates) {
		var _this$scene3;
		const activeDev = this.resolveActiveDevice();
		const pad = this.resolveGamepadPlugin();
		const padSouthHeld = this.gamepadSouthVisualPress && activeDev === "gamepad" && Boolean((pad === null || pad === void 0 ? void 0 : pad.cursor.visible) && pad.isDown("PAD_A"));
		const padTriggerHeld = activeDev === "gamepad" && Boolean((pad === null || pad === void 0 ? void 0 : pad.cursor.visible) && pad.cursor.isDown);
		const hit = this.pointerInside ? this.hitTestTopCandidate(candidates, this.pointerX, this.pointerY) : null;
		let hoveredTrackId = null;
		let pressedTrackId = null;
		let hoveredBounds = null;
		let hoveredFocusRing = false;
		let hoveredCursor = null;
		const seenNodes = /* @__PURE__ */ new Set();
		for (let i = 0; i < candidates.length; i++) {
			const c = candidates[i];
			const key = this.candidateKey(c);
			const isHit = hit === c;
			let nextState = "normal";
			if (c.disabled) {
				nextState = "disabled";
				if (isHit && activeDev !== "touch") hoveredCursor = c.cursor;
			} else if (this.pointerDown && this.pressCandidateId !== null) {
				if (this.pressCandidateId === key && isHit) {
					nextState = "pressed";
					pressedTrackId = c.trackId;
					if (activeDev !== "touch") {
						hoveredTrackId = c.trackId;
						hoveredBounds = c.bounds;
						hoveredFocusRing = c.focusRing;
						hoveredCursor = c.cursor;
					}
				}
			} else if (isHit) {
				if (padSouthHeld || padTriggerHeld) {
					nextState = "pressed";
					pressedTrackId = c.trackId;
				} else if (activeDev !== "touch" && this.pointerSource !== "touch") nextState = "hover";
				if (activeDev !== "touch" && this.pointerSource !== "touch") {
					hoveredTrackId = c.trackId;
					hoveredBounds = c.bounds;
					hoveredFocusRing = c.focusRing;
					hoveredCursor = c.cursor;
				}
			}
			if (c.kind === "node" && c.node) {
				seenNodes.add(c.node);
				this.activeNodes.add(c.node);
				this.syncSingleNodeState(c.node, c.spec, nextState);
			} else if (c.kind === "virtual" && c.virtual) this.syncVirtualTargetState(c.virtual, nextState);
		}
		for (const node of Array.from(this.activeNodes)) if (!node.active || !node.button) {
			const rec = this.records.get(node);
			if (rec && node.active) this.applyVisualState(node, null, rec, "normal", true);
			node.interactionState = null;
			this.activeNodes.delete(node);
		} else if (!seenNodes.has(node)) {
			const spec = node.button;
			const disabled = typeof spec.disabled === "function" ? Boolean(spec.disabled()) : Boolean(spec.disabled);
			this.syncSingleNodeState(node, spec, disabled ? "disabled" : "normal");
		}
		this._hoveredTrackId = hoveredTrackId;
		this._pressedTrackId = pressedTrackId;
		this._hoveredBounds = hoveredBounds;
		this._hoveredFocusRing = hoveredFocusRing;
		this._hoveredCursor = hoveredCursor;
		const curLayer = (_this$scene3 = this.scene) === null || _this$scene3 === void 0 ? void 0 : _this$scene3._cursorLayer;
		if (curLayer && typeof curLayer.sync === "function" && !curLayer._inInteractionSync) {
			curLayer._inInteractionSync = true;
			try {
				curLayer.sync();
			} finally {
				curLayer._inInteractionSync = false;
			}
		}
	}
	syncVirtualTargetState(vt, nextState) {
		var _this$virtualStates$g2;
		const prev = (_this$virtualStates$g2 = this.virtualStates.get(vt.id)) !== null && _this$virtualStates$g2 !== void 0 ? _this$virtualStates$g2 : "normal";
		if (prev !== nextState) {
			var _vt$onStateChange;
			this.virtualStates.set(vt.id, nextState);
			(_vt$onStateChange = vt.onStateChange) === null || _vt$onStateChange === void 0 || _vt$onStateChange.call(vt, nextState, prev);
		}
	}
	syncSingleNodeState(node, spec, nextState) {
		let rec = this.records.get(node);
		if (!rec) {
			rec = {
				state: "normal",
				appliedDx: 0,
				appliedDy: 0,
				appliedScaleMul: 1,
				appliedAlphaMul: 1,
				baseBg: null,
				baseTextColors: /* @__PURE__ */ new Map(),
				companionDeltas: /* @__PURE__ */ new Map()
			};
			this.records.set(node, rec);
		}
		const prevState = rec.state;
		const firstBind = node.interactionState === null;
		if (prevState === nextState && !firstBind) return;
		const bg = resolveButtonVisualTarget(node, spec.target);
		if (!rec.baseBg || rec.baseBg.target !== bg || prevState === "normal") {
			rec.baseBg = captureBackgroundSnapshot(bg);
			rec.baseTextColors.clear();
			const texts = collectTextTargets(node, spec.companions);
			for (let i = 0; i < texts.length; i++) {
				var _tx$style;
				const tx = texts[i];
				if (typeof (tx === null || tx === void 0 || (_tx$style = tx.style) === null || _tx$style === void 0 ? void 0 : _tx$style.color) === "string") rec.baseTextColors.set(tx, tx.style.color);
			}
		}
		this.applyVisualState(node, spec, rec, nextState, false);
		rec.state = nextState;
		node.interactionState = nextState;
		if (prevState !== nextState) {
			var _spec$onStateChange;
			(_spec$onStateChange = spec.onStateChange) === null || _spec$onStateChange === void 0 || _spec$onStateChange.call(spec, nextState, prevState, node);
		}
	}
	resolveEffectiveStyle(spec, baseBg, state) {
		var _baseBg$fillColor, _baseBg$fillAlpha, _baseBg$borderColor, _baseBg$borderAlpha, _baseBg$borderWidth, _baseBg$topGlintColor, _baseBg$topGlintAlpha, _baseBg$topGlintHeigh, _baseBg$tint, _ov$fillColor3, _ov$fillAlpha3, _ov$borderColor3, _ov$borderAlpha3, _ov$borderWidth3, _ov$topGlintColor3, _ov$topGlintAlpha3, _ov$topGlintHeight3, _ov$tint3, _ov$alpha3, _ov$scale3, _ov$offsetX3, _ov$offsetY3, _ov$textColor3;
		const bFill = (_baseBg$fillColor = baseBg === null || baseBg === void 0 ? void 0 : baseBg.fillColor) !== null && _baseBg$fillColor !== void 0 ? _baseBg$fillColor : 0xffffff;
		const bFillA = (_baseBg$fillAlpha = baseBg === null || baseBg === void 0 ? void 0 : baseBg.fillAlpha) !== null && _baseBg$fillAlpha !== void 0 ? _baseBg$fillAlpha : 1;
		const bBorder = (_baseBg$borderColor = baseBg === null || baseBg === void 0 ? void 0 : baseBg.borderColor) !== null && _baseBg$borderColor !== void 0 ? _baseBg$borderColor : 0;
		const bBorderA = (_baseBg$borderAlpha = baseBg === null || baseBg === void 0 ? void 0 : baseBg.borderAlpha) !== null && _baseBg$borderAlpha !== void 0 ? _baseBg$borderAlpha : 1;
		const bBorderW = (_baseBg$borderWidth = baseBg === null || baseBg === void 0 ? void 0 : baseBg.borderWidth) !== null && _baseBg$borderWidth !== void 0 ? _baseBg$borderWidth : 0;
		const bGlintC = (_baseBg$topGlintColor = baseBg === null || baseBg === void 0 ? void 0 : baseBg.topGlintColor) !== null && _baseBg$topGlintColor !== void 0 ? _baseBg$topGlintColor : 0xffffff;
		const bGlintA = (_baseBg$topGlintAlpha = baseBg === null || baseBg === void 0 ? void 0 : baseBg.topGlintAlpha) !== null && _baseBg$topGlintAlpha !== void 0 ? _baseBg$topGlintAlpha : 0;
		const bGlintH = (_baseBg$topGlintHeigh = baseBg === null || baseBg === void 0 ? void 0 : baseBg.topGlintHeight) !== null && _baseBg$topGlintHeigh !== void 0 ? _baseBg$topGlintHeigh : 0;
		const bTint = (_baseBg$tint = baseBg === null || baseBg === void 0 ? void 0 : baseBg.tint) !== null && _baseBg$tint !== void 0 ? _baseBg$tint : 0xffffff;
		if (!spec || state === "normal") return {
			fillColor: bFill,
			fillAlpha: bFillA,
			borderColor: bBorder,
			borderAlpha: bBorderA,
			borderWidth: bBorderW,
			topGlintColor: bGlintC,
			topGlintAlpha: bGlintA,
			topGlintHeight: bGlintH,
			tint: bTint,
			alpha: 1,
			scale: 1,
			offsetX: 0,
			offsetY: 0,
			textColor: null
		};
		const auto = spec.autoStyle !== false;
		const ov = state === "hover" ? spec.hover : state === "pressed" ? spec.pressed : spec.disabledStyle;
		if (state === "hover") {
			var _ov$fillColor, _ov$fillAlpha, _ov$borderColor, _ov$borderAlpha, _ov$borderWidth, _ov$topGlintColor, _ov$topGlintAlpha, _ov$topGlintHeight, _ov$tint, _ov$alpha, _ov$scale, _ov$offsetX, _ov$offsetY, _ov$textColor;
			return {
				fillColor: (_ov$fillColor = ov === null || ov === void 0 ? void 0 : ov.fillColor) !== null && _ov$fillColor !== void 0 ? _ov$fillColor : auto ? mixRgbColor(bFill, 0xffffff, .16) : bFill,
				fillAlpha: (_ov$fillAlpha = ov === null || ov === void 0 ? void 0 : ov.fillAlpha) !== null && _ov$fillAlpha !== void 0 ? _ov$fillAlpha : bFillA,
				borderColor: (_ov$borderColor = ov === null || ov === void 0 ? void 0 : ov.borderColor) !== null && _ov$borderColor !== void 0 ? _ov$borderColor : bBorder,
				borderAlpha: (_ov$borderAlpha = ov === null || ov === void 0 ? void 0 : ov.borderAlpha) !== null && _ov$borderAlpha !== void 0 ? _ov$borderAlpha : bBorderA,
				borderWidth: (_ov$borderWidth = ov === null || ov === void 0 ? void 0 : ov.borderWidth) !== null && _ov$borderWidth !== void 0 ? _ov$borderWidth : bBorderW,
				topGlintColor: (_ov$topGlintColor = ov === null || ov === void 0 ? void 0 : ov.topGlintColor) !== null && _ov$topGlintColor !== void 0 ? _ov$topGlintColor : bGlintC,
				topGlintAlpha: (_ov$topGlintAlpha = ov === null || ov === void 0 ? void 0 : ov.topGlintAlpha) !== null && _ov$topGlintAlpha !== void 0 ? _ov$topGlintAlpha : auto && bGlintH > 0 ? Math.min(1, bGlintA + .18) : bGlintA,
				topGlintHeight: (_ov$topGlintHeight = ov === null || ov === void 0 ? void 0 : ov.topGlintHeight) !== null && _ov$topGlintHeight !== void 0 ? _ov$topGlintHeight : bGlintH,
				tint: (_ov$tint = ov === null || ov === void 0 ? void 0 : ov.tint) !== null && _ov$tint !== void 0 ? _ov$tint : auto && !(baseBg === null || baseBg === void 0 ? void 0 : baseBg.hasFill) ? mixRgbColor(bTint, 0xffffff, .14) : bTint,
				alpha: (_ov$alpha = ov === null || ov === void 0 ? void 0 : ov.alpha) !== null && _ov$alpha !== void 0 ? _ov$alpha : 1,
				scale: (_ov$scale = ov === null || ov === void 0 ? void 0 : ov.scale) !== null && _ov$scale !== void 0 ? _ov$scale : 1,
				offsetX: (_ov$offsetX = ov === null || ov === void 0 ? void 0 : ov.offsetX) !== null && _ov$offsetX !== void 0 ? _ov$offsetX : 0,
				offsetY: (_ov$offsetY = ov === null || ov === void 0 ? void 0 : ov.offsetY) !== null && _ov$offsetY !== void 0 ? _ov$offsetY : 0,
				textColor: (_ov$textColor = ov === null || ov === void 0 ? void 0 : ov.textColor) !== null && _ov$textColor !== void 0 ? _ov$textColor : null
			};
		}
		if (state === "pressed") {
			var _ov$fillColor2, _ov$fillAlpha2, _ov$borderColor2, _ov$borderAlpha2, _ov$borderWidth2, _ov$topGlintColor2, _ov$topGlintAlpha2, _ov$topGlintHeight2, _ov$tint2, _ov$alpha2, _ov$scale2, _ov$offsetX2, _ov$offsetY2, _ov$textColor2;
			return {
				fillColor: (_ov$fillColor2 = ov === null || ov === void 0 ? void 0 : ov.fillColor) !== null && _ov$fillColor2 !== void 0 ? _ov$fillColor2 : auto ? mixRgbColor(bFill, 0, .14) : bFill,
				fillAlpha: (_ov$fillAlpha2 = ov === null || ov === void 0 ? void 0 : ov.fillAlpha) !== null && _ov$fillAlpha2 !== void 0 ? _ov$fillAlpha2 : bFillA,
				borderColor: (_ov$borderColor2 = ov === null || ov === void 0 ? void 0 : ov.borderColor) !== null && _ov$borderColor2 !== void 0 ? _ov$borderColor2 : bBorder,
				borderAlpha: (_ov$borderAlpha2 = ov === null || ov === void 0 ? void 0 : ov.borderAlpha) !== null && _ov$borderAlpha2 !== void 0 ? _ov$borderAlpha2 : bBorderA,
				borderWidth: (_ov$borderWidth2 = ov === null || ov === void 0 ? void 0 : ov.borderWidth) !== null && _ov$borderWidth2 !== void 0 ? _ov$borderWidth2 : bBorderW,
				topGlintColor: (_ov$topGlintColor2 = ov === null || ov === void 0 ? void 0 : ov.topGlintColor) !== null && _ov$topGlintColor2 !== void 0 ? _ov$topGlintColor2 : bGlintC,
				topGlintAlpha: (_ov$topGlintAlpha2 = ov === null || ov === void 0 ? void 0 : ov.topGlintAlpha) !== null && _ov$topGlintAlpha2 !== void 0 ? _ov$topGlintAlpha2 : auto ? bGlintA * .4 : bGlintA,
				topGlintHeight: (_ov$topGlintHeight2 = ov === null || ov === void 0 ? void 0 : ov.topGlintHeight) !== null && _ov$topGlintHeight2 !== void 0 ? _ov$topGlintHeight2 : bGlintH,
				tint: (_ov$tint2 = ov === null || ov === void 0 ? void 0 : ov.tint) !== null && _ov$tint2 !== void 0 ? _ov$tint2 : auto && !(baseBg === null || baseBg === void 0 ? void 0 : baseBg.hasFill) ? mixRgbColor(bTint, 0, .15) : bTint,
				alpha: (_ov$alpha2 = ov === null || ov === void 0 ? void 0 : ov.alpha) !== null && _ov$alpha2 !== void 0 ? _ov$alpha2 : 1,
				scale: (_ov$scale2 = ov === null || ov === void 0 ? void 0 : ov.scale) !== null && _ov$scale2 !== void 0 ? _ov$scale2 : 1,
				offsetX: (_ov$offsetX2 = ov === null || ov === void 0 ? void 0 : ov.offsetX) !== null && _ov$offsetX2 !== void 0 ? _ov$offsetX2 : 0,
				offsetY: (_ov$offsetY2 = ov === null || ov === void 0 ? void 0 : ov.offsetY) !== null && _ov$offsetY2 !== void 0 ? _ov$offsetY2 : auto ? 1.5 : 0,
				textColor: (_ov$textColor2 = ov === null || ov === void 0 ? void 0 : ov.textColor) !== null && _ov$textColor2 !== void 0 ? _ov$textColor2 : null
			};
		}
		return {
			fillColor: (_ov$fillColor3 = ov === null || ov === void 0 ? void 0 : ov.fillColor) !== null && _ov$fillColor3 !== void 0 ? _ov$fillColor3 : bFill,
			fillAlpha: (_ov$fillAlpha3 = ov === null || ov === void 0 ? void 0 : ov.fillAlpha) !== null && _ov$fillAlpha3 !== void 0 ? _ov$fillAlpha3 : bFillA,
			borderColor: (_ov$borderColor3 = ov === null || ov === void 0 ? void 0 : ov.borderColor) !== null && _ov$borderColor3 !== void 0 ? _ov$borderColor3 : bBorder,
			borderAlpha: (_ov$borderAlpha3 = ov === null || ov === void 0 ? void 0 : ov.borderAlpha) !== null && _ov$borderAlpha3 !== void 0 ? _ov$borderAlpha3 : bBorderA,
			borderWidth: (_ov$borderWidth3 = ov === null || ov === void 0 ? void 0 : ov.borderWidth) !== null && _ov$borderWidth3 !== void 0 ? _ov$borderWidth3 : bBorderW,
			topGlintColor: (_ov$topGlintColor3 = ov === null || ov === void 0 ? void 0 : ov.topGlintColor) !== null && _ov$topGlintColor3 !== void 0 ? _ov$topGlintColor3 : bGlintC,
			topGlintAlpha: (_ov$topGlintAlpha3 = ov === null || ov === void 0 ? void 0 : ov.topGlintAlpha) !== null && _ov$topGlintAlpha3 !== void 0 ? _ov$topGlintAlpha3 : auto ? bGlintA * .35 : bGlintA,
			topGlintHeight: (_ov$topGlintHeight3 = ov === null || ov === void 0 ? void 0 : ov.topGlintHeight) !== null && _ov$topGlintHeight3 !== void 0 ? _ov$topGlintHeight3 : bGlintH,
			tint: (_ov$tint3 = ov === null || ov === void 0 ? void 0 : ov.tint) !== null && _ov$tint3 !== void 0 ? _ov$tint3 : bTint,
			alpha: (_ov$alpha3 = ov === null || ov === void 0 ? void 0 : ov.alpha) !== null && _ov$alpha3 !== void 0 ? _ov$alpha3 : auto ? .58 : 1,
			scale: (_ov$scale3 = ov === null || ov === void 0 ? void 0 : ov.scale) !== null && _ov$scale3 !== void 0 ? _ov$scale3 : 1,
			offsetX: (_ov$offsetX3 = ov === null || ov === void 0 ? void 0 : ov.offsetX) !== null && _ov$offsetX3 !== void 0 ? _ov$offsetX3 : 0,
			offsetY: (_ov$offsetY3 = ov === null || ov === void 0 ? void 0 : ov.offsetY) !== null && _ov$offsetY3 !== void 0 ? _ov$offsetY3 : 0,
			textColor: (_ov$textColor3 = ov === null || ov === void 0 ? void 0 : ov.textColor) !== null && _ov$textColor3 !== void 0 ? _ov$textColor3 : null
		};
	}
	applyVisualState(node, spec, rec, nextState, forceRestore) {
		const baseBg = rec.baseBg;
		const style = this.resolveEffectiveStyle(forceRestore ? null : spec, baseBg, nextState);
		if (baseBg && baseBg.target && baseBg.target.active !== false) {
			const bg = baseBg.target;
			if (baseBg.hasFill) {
				bg.fillColor = style.fillColor;
				bg.fillAlpha = style.fillAlpha;
			}
			if (baseBg.hasBorder) {
				bg.borderColor = style.borderColor;
				bg.borderAlpha = style.borderAlpha;
				bg.borderWidth = style.borderWidth;
			}
			if (baseBg.hasTopGlint) {
				bg.topGlintColor = style.topGlintColor;
				bg.topGlintAlpha = style.topGlintAlpha;
				bg.topGlintHeight = style.topGlintHeight;
			}
			if (baseBg.hasTint && typeof bg.setTint === "function" && !baseBg.hasFill) bg.setTint(style.tint);
		}
		const nextDx = style.offsetX;
		const nextDy = style.offsetY;
		if (nextDx !== rec.appliedDx) {
			var _node$x;
			node.x = ((_node$x = node.x) !== null && _node$x !== void 0 ? _node$x : 0) + (nextDx - rec.appliedDx);
			rec.appliedDx = nextDx;
		}
		if (nextDy !== rec.appliedDy) {
			var _node$y;
			node.y = ((_node$y = node.y) !== null && _node$y !== void 0 ? _node$y : 0) + (nextDy - rec.appliedDy);
			rec.appliedDy = nextDy;
		}
		const nextScale = style.scale > 0 ? style.scale : 1;
		if (nextScale !== rec.appliedScaleMul) {
			var _node$scaleX, _node$scaleY;
			const ratio = nextScale / (rec.appliedScaleMul || 1);
			node.scaleX = ((_node$scaleX = node.scaleX) !== null && _node$scaleX !== void 0 ? _node$scaleX : 1) * ratio;
			node.scaleY = ((_node$scaleY = node.scaleY) !== null && _node$scaleY !== void 0 ? _node$scaleY : 1) * ratio;
			rec.appliedScaleMul = nextScale;
		}
		const nextAlpha = style.alpha >= 0 ? style.alpha : 1;
		if (nextAlpha !== rec.appliedAlphaMul) {
			var _node$alpha;
			const ratio = rec.appliedAlphaMul > 0 ? nextAlpha / rec.appliedAlphaMul : nextAlpha;
			node.alpha = ((_node$alpha = node.alpha) !== null && _node$alpha !== void 0 ? _node$alpha : 1) * ratio;
			rec.appliedAlphaMul = nextAlpha;
		}
		const companions = spec === null || spec === void 0 ? void 0 : spec.companions;
		if (companions && companions.length > 0) for (let i = 0; i < companions.length; i++) {
			const comp = companions[i];
			if (!comp || comp.active === false) continue;
			let cd = rec.companionDeltas.get(comp);
			if (!cd) {
				cd = {
					dx: 0,
					dy: 0,
					alphaMul: 1
				};
				rec.companionDeltas.set(comp, cd);
			}
			if (nextDx !== cd.dx) {
				var _comp$x;
				comp.x = ((_comp$x = comp.x) !== null && _comp$x !== void 0 ? _comp$x : 0) + (nextDx - cd.dx);
				cd.dx = nextDx;
			}
			if (nextDy !== cd.dy) {
				var _comp$y;
				comp.y = ((_comp$y = comp.y) !== null && _comp$y !== void 0 ? _comp$y : 0) + (nextDy - cd.dy);
				cd.dy = nextDy;
			}
			if (nextAlpha !== cd.alphaMul) {
				var _comp$alpha;
				const ratio = cd.alphaMul > 0 ? nextAlpha / cd.alphaMul : nextAlpha;
				comp.alpha = ((_comp$alpha = comp.alpha) !== null && _comp$alpha !== void 0 ? _comp$alpha : 1) * ratio;
				cd.alphaMul = nextAlpha;
			}
		}
		else if (rec.companionDeltas.size > 0) {
			for (const [comp, cd] of rec.companionDeltas) if (comp && comp.active !== false) {
				var _comp$x2, _comp$y2, _comp$alpha2;
				comp.x = ((_comp$x2 = comp.x) !== null && _comp$x2 !== void 0 ? _comp$x2 : 0) - cd.dx;
				comp.y = ((_comp$y2 = comp.y) !== null && _comp$y2 !== void 0 ? _comp$y2 : 0) - cd.dy;
				if (cd.alphaMul > 0) comp.alpha = ((_comp$alpha2 = comp.alpha) !== null && _comp$alpha2 !== void 0 ? _comp$alpha2 : 1) / cd.alphaMul;
			}
			rec.companionDeltas.clear();
		}
		if (rec.baseTextColors.size > 0) {
			for (const [tx, baseColor] of rec.baseTextColors) if (tx && tx.active !== false && typeof tx.setColor === "function") {
				var _style$textColor;
				tx.setColor((_style$textColor = style.textColor) !== null && _style$textColor !== void 0 ? _style$textColor : baseColor);
			}
		}
	}
	destroy() {
		if (this._disposed) return;
		this._disposed = true;
		for (let i = 0; i < this.teardowns.length; i++) try {
			this.teardowns[i]();
		} catch {}
		this.teardowns.length = 0;
		this.virtualTargets.clear();
		this.virtualStates.clear();
		this.activeNodes.clear();
		if (this.scene._interactionLayer === this) this.scene._interactionLayer = null;
	}
};
/**
* Mount (or return & reconfigure) the viewport-singleton `InteractionLayer` on a Stage `Scene`.
*/
function mountInteractionLayer(scene, options) {
	const existing = scene._interactionLayer;
	if (existing) {
		if (options) existing.configure(options);
		return existing;
	}
	return new InteractionLayer(scene, options);
}
export { InteractionLayer, mixRgbColor, mountInteractionLayer, resolveButtonVisualTarget, resolveNodeLocalBox };
