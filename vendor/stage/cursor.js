import { t as _defineProperty } from "./defineProperty-V_h3eZNW.js";
// src/cursor.ts
/** Deterministic zero-DOM cursor host for Node/Bun headless rendering and unit tests. */
function createHeadlessCursorHostBackend() {
	let sysVisible = true;
	let editable = false;
	const listeners = [];
	return {
		id: "headless-cursor-host",
		get systemCursorVisible() {
			return sysVisible;
		},
		get editableFocused() {
			return editable;
		},
		setSystemCursorVisible(visible) {
			sysVisible = Boolean(visible);
		},
		isEditableFocused() {
			return editable;
		},
		setEditableFocused(focused) {
			if (editable === focused) return;
			editable = focused;
			for (let i = 0; i < listeners.length; i++) listeners[i]();
		},
		onStateChange(listener) {
			listeners.push(listener);
			return () => {
				const idx = listeners.indexOf(listener);
				if (idx >= 0) listeners.splice(idx, 1);
			};
		},
		dispose() {
			sysVisible = true;
			listeners.length = 0;
		}
	};
}
function isEditableElement(el) {
	if (!el || typeof el !== "object") return false;
	if (typeof el.hasAttribute === "function" && el.hasAttribute("data-stage-custom-cursor")) return false;
	const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
	if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
	return Boolean(el.isContentEditable);
}
/** Browser Canvas cursor host managing `canvas.style.cursor = 'none'` and automatic restore on editable focus / blur. */
function createBrowserCursorHostBackend(canvas, win) {
	var _canvas$ownerDocument, _ref, _canvas$style$cursor;
	if (!canvas || !canvas.style) return createHeadlessCursorHostBackend();
	const doc = (_canvas$ownerDocument = canvas.ownerDocument) !== null && _canvas$ownerDocument !== void 0 ? _canvas$ownerDocument : typeof document !== "undefined" ? document : null;
	const hostWin = (_ref = win !== null && win !== void 0 ? win : doc === null || doc === void 0 ? void 0 : doc.defaultView) !== null && _ref !== void 0 ? _ref : typeof window !== "undefined" ? window : null;
	const savedCursor = (_canvas$style$cursor = canvas.style.cursor) !== null && _canvas$style$cursor !== void 0 ? _canvas$style$cursor : "";
	let systemVisible = true;
	const listeners = [];
	const cleanups = [];
	const notify = () => {
		for (let i = 0; i < listeners.length; i++) listeners[i]();
	};
	if (doc && typeof doc.addEventListener === "function") {
		doc.addEventListener("focusin", notify, true);
		doc.addEventListener("focusout", notify, true);
		cleanups.push(() => {
			doc.removeEventListener("focusin", notify, true);
			doc.removeEventListener("focusout", notify, true);
		});
	}
	if (hostWin && typeof hostWin.addEventListener === "function") {
		hostWin.addEventListener("blur", notify);
		cleanups.push(() => {
			hostWin.removeEventListener("blur", notify);
		});
	}
	return {
		id: "browser-canvas-cursor-host",
		setSystemCursorVisible(visible) {
			if (!canvas.style) return;
			if (visible) {
				if (!systemVisible) {
					systemVisible = true;
					canvas.style.cursor = savedCursor;
				}
			} else if (systemVisible) {
				systemVisible = false;
				canvas.style.cursor = "none";
			}
		},
		isEditableFocused() {
			return isEditableElement(doc === null || doc === void 0 ? void 0 : doc.activeElement);
		},
		onStateChange(listener) {
			listeners.push(listener);
			return () => {
				const idx = listeners.indexOf(listener);
				if (idx >= 0) listeners.splice(idx, 1);
			};
		},
		dispose() {
			for (let i = 0; i < cleanups.length; i++) try {
				cleanups[i]();
			} catch {}
			cleanups.length = 0;
			listeners.length = 0;
			if (canvas.style) canvas.style.cursor = savedCursor;
			systemVisible = true;
		}
	};
}
const DEFAULT_ARROW_VERTS = [
	[0, 0],
	[0, 17],
	[4.2, 13.2],
	[7.4, 20],
	[10.4, 18.6],
	[7.4, 12],
	[13, 12]
];
const POINTER_HAND_VERTS = [
	[0, 0],
	[0, 14.5],
	[4.4, 11.4],
	[8.6, 17.5],
	[11.6, 15.6],
	[7.6, 9.6],
	[13.4, 9.2]
];
/**
* Unified top-level custom cursor, gamepad virtual pointer, and UI focus ring layer for a Stage `Scene`.
*/
var CursorLayer = class {
	constructor(scene, options = {}) {
		var _options$enabled, _options$shape, _options$scale, _options$fillColor, _options$outlineColor, _options$accentColor, _options$focusRingCol, _options$focusRingRad, _options$showHoverRin, _options$autoHoverSce, _options$clickRipples, _options$gamepad, _options$host, _scAny$game$canvas, _scAny$game, _scAny$input, _scAny$game2, _options$depth, _options$trackId, _scAny$game3;
		_defineProperty(this, "scene", void 0);
		_defineProperty(this, "container", void 0);
		_defineProperty(this, "gfx", void 0);
		_defineProperty(this, "host", void 0);
		_defineProperty(this, "enabled", void 0);
		_defineProperty(this, "scale", void 0);
		_defineProperty(this, "fillColor", void 0);
		_defineProperty(this, "outlineColor", void 0);
		_defineProperty(this, "accentColor", void 0);
		_defineProperty(this, "focusRingColor", void 0);
		_defineProperty(this, "focusRingRadius", void 0);
		_defineProperty(this, "showHoverRing", void 0);
		_defineProperty(this, "autoHoverScene", void 0);
		_defineProperty(this, "clickRipples", void 0);
		_defineProperty(this, "surfaces", void 0);
		_defineProperty(this, "baseShape", void 0);
		_defineProperty(this, "overrideShape", null);
		_defineProperty(this, "hoveredShape", null);
		_defineProperty(this, "hoveredButtonRect", null);
		_defineProperty(this, "explicitGamepad", void 0);
		_defineProperty(this, "explicitFocusBounds", null);
		_defineProperty(this, "skins", /* @__PURE__ */ new Map());
		_defineProperty(this, "skinSprite", null);
		_defineProperty(this, "mouseX", 0);
		_defineProperty(this, "mouseY", 0);
		_defineProperty(this, "mouseInside", false);
		_defineProperty(this, "mouseDown", false);
		_defineProperty(this, "renderX", 0);
		_defineProperty(this, "renderY", 0);
		_defineProperty(this, "renderDown", false);
		_defineProperty(this, "resolvedShape", "default");
		_defineProperty(this, "_isVisible", false);
		_defineProperty(this, "_disposed", false);
		_defineProperty(this, "ripples", []);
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
		this.baseShape = (_options$shape = options.shape) !== null && _options$shape !== void 0 ? _options$shape : "default";
		this.scale = Math.max(.25, (_options$scale = options.scale) !== null && _options$scale !== void 0 ? _options$scale : 1.45);
		this.fillColor = (_options$fillColor = options.fillColor) !== null && _options$fillColor !== void 0 ? _options$fillColor : 0xffffff;
		this.outlineColor = (_options$outlineColor = options.outlineColor) !== null && _options$outlineColor !== void 0 ? _options$outlineColor : 1976635;
		this.accentColor = (_options$accentColor = options.accentColor) !== null && _options$accentColor !== void 0 ? _options$accentColor : 3718648;
		this.focusRingColor = (_options$focusRingCol = options.focusRingColor) !== null && _options$focusRingCol !== void 0 ? _options$focusRingCol : 0xffe066;
		this.focusRingRadius = (_options$focusRingRad = options.focusRingRadius) !== null && _options$focusRingRad !== void 0 ? _options$focusRingRad : 12;
		this.showHoverRing = (_options$showHoverRin = options.showHoverRing) !== null && _options$showHoverRin !== void 0 ? _options$showHoverRin : true;
		this.autoHoverScene = (_options$autoHoverSce = options.autoHoverScene) !== null && _options$autoHoverSce !== void 0 ? _options$autoHoverSce : true;
		this.clickRipples = (_options$clickRipples = options.clickRipples) !== null && _options$clickRipples !== void 0 ? _options$clickRipples : false;
		this.surfaces = options.surfaces;
		this.explicitGamepad = (_options$gamepad = options.gamepad) !== null && _options$gamepad !== void 0 ? _options$gamepad : null;
		if (options.skins) for (const [k, v] of Object.entries(options.skins)) this.skins.set(k, v);
		const scAny = scene;
		this.host = (_options$host = options.host) !== null && _options$host !== void 0 ? _options$host : createBrowserCursorHostBackend((_scAny$game$canvas = scAny === null || scAny === void 0 || (_scAny$game = scAny.game) === null || _scAny$game === void 0 ? void 0 : _scAny$game.canvas) !== null && _scAny$game$canvas !== void 0 ? _scAny$game$canvas : scAny === null || scAny === void 0 || (_scAny$input = scAny.input) === null || _scAny$input === void 0 || (_scAny$input = _scAny$input.manager) === null || _scAny$input === void 0 ? void 0 : _scAny$input.canvas, scAny === null || scAny === void 0 || (_scAny$game2 = scAny.game) === null || _scAny$game2 === void 0 ? void 0 : _scAny$game2.win);
		this.container = scene.add.container(0, 0);
		this.container.setScrollFactor(0, 0);
		this.container.setDepth((_options$depth = options.depth) !== null && _options$depth !== void 0 ? _options$depth : 18e5);
		this.container.role = "presentation";
		this.container.trackId = (_options$trackId = options.trackId) !== null && _options$trackId !== void 0 ? _options$trackId : "ui:cursor";
		this.container.visible = false;
		this.gfx = scene.make.graphics({
			x: 0,
			y: 0
		});
		this.container.add(this.gfx);
		scAny._cursorLayer = this;
		if (typeof this.host.onStateChange === "function") this.teardowns.push(this.host.onStateChange(() => this.sync()));
		const kernel = scAny === null || scAny === void 0 || (_scAny$game3 = scAny.game) === null || _scAny$game3 === void 0 ? void 0 : _scAny$game3.kernel;
		if (kernel && typeof kernel.onInputDeviceChange === "function") this.teardowns.push(kernel.onInputDeviceChange(() => this.sync()));
		const inp = scAny === null || scAny === void 0 ? void 0 : scAny.input;
		if (inp && typeof inp.on === "function") {
			const isGamepadPtr = (p) => {
				var _p$event, _p$event2;
				return (p === null || p === void 0 || (_p$event = p.event) === null || _p$event === void 0 ? void 0 : _p$event.pointerType) === "gamepad" || (p === null || p === void 0 || (_p$event2 = p.event) === null || _p$event2 === void 0 ? void 0 : _p$event2.source) === "gamepad";
			};
			const isTouchPtr = (p) => {
				var _p$event3, _p$event4;
				return Boolean((p === null || p === void 0 ? void 0 : p.wasTouch) || (p === null || p === void 0 || (_p$event3 = p.event) === null || _p$event3 === void 0 ? void 0 : _p$event3.pointerType) === "touch" || (p === null || p === void 0 || (_p$event4 = p.event) === null || _p$event4 === void 0 ? void 0 : _p$event4.source) === "touch");
			};
			const onMove = (p) => {
				var _p$x, _p$y;
				if (isTouchPtr(p)) return;
				if (isGamepadPtr(p)) {
					this.sync();
					return;
				}
				const { dpr } = this.resolveViewportMetrics();
				this.mouseX = ((_p$x = p === null || p === void 0 ? void 0 : p.x) !== null && _p$x !== void 0 ? _p$x : 0) / dpr;
				this.mouseY = ((_p$y = p === null || p === void 0 ? void 0 : p.y) !== null && _p$y !== void 0 ? _p$y : 0) / dpr;
				this.mouseInside = true;
				this.mouseDown = Boolean(p === null || p === void 0 ? void 0 : p.isDown);
				this.sync();
			};
			const onDown = (p) => {
				var _p$x2, _p$y2;
				if (isTouchPtr(p)) {
					this.sync();
					return;
				}
				const { dpr } = this.resolveViewportMetrics();
				const lx = ((_p$x2 = p === null || p === void 0 ? void 0 : p.x) !== null && _p$x2 !== void 0 ? _p$x2 : 0) / dpr;
				const ly = ((_p$y2 = p === null || p === void 0 ? void 0 : p.y) !== null && _p$y2 !== void 0 ? _p$y2 : 0) / dpr;
				if (!isGamepadPtr(p)) {
					this.mouseX = lx;
					this.mouseY = ly;
					this.mouseInside = true;
					this.mouseDown = true;
				}
				if (this.clickRipples && this.enabled) this.ripples.push({
					x: lx,
					y: ly,
					ageMs: 0
				});
				this.sync();
			};
			const onUp = (p) => {
				if (!isGamepadPtr(p) && !isTouchPtr(p)) this.mouseDown = false;
				this.sync();
			};
			const onOut = () => {
				this.mouseInside = false;
				this.mouseDown = false;
				this.sync();
			};
			inp.on("pointermove", onMove);
			inp.on("pointerdown", onDown);
			inp.on("pointerup", onUp);
			inp.on("pointerupoutside", onUp);
			inp.on("gameout", onOut);
			this.teardowns.push(() => {
				var _inp$off, _inp$off2, _inp$off3, _inp$off4, _inp$off5;
				(_inp$off = inp.off) === null || _inp$off === void 0 || _inp$off.call(inp, "pointermove", onMove);
				(_inp$off2 = inp.off) === null || _inp$off2 === void 0 || _inp$off2.call(inp, "pointerdown", onDown);
				(_inp$off3 = inp.off) === null || _inp$off3 === void 0 || _inp$off3.call(inp, "pointerup", onUp);
				(_inp$off4 = inp.off) === null || _inp$off4 === void 0 || _inp$off4.call(inp, "pointerupoutside", onUp);
				(_inp$off5 = inp.off) === null || _inp$off5 === void 0 || _inp$off5.call(inp, "gameout", onOut);
			});
		}
		this.sync();
	}
	/** True when the custom in-game cursor or gamepad virtual pointer is currently visible on screen. */
	get isVisible() {
		return this._isVisible;
	}
	/** Currently rendered semantic cursor shape (`'default'`, `'pointer'`, `'crosshair'`, etc.). */
	get currentShape() {
		return this.resolvedShape;
	}
	/** Logical viewport bounds of the currently hovered or focused UI button ring, or `null` when none is highlighted. */
	get hoveredBounds() {
		return this.hoveredButtonRect;
	}
	/** Current logical viewport coordinates `{ x, y, isDown }` of the active pointer. */
	get position() {
		return {
			x: this.renderX,
			y: this.renderY,
			isDown: this.renderDown
		};
	}
	configure(options) {
		if (options.enabled !== void 0) this.enabled = options.enabled;
		if (options.shape !== void 0) this.baseShape = options.shape;
		if (options.scale !== void 0) this.scale = Math.max(.25, options.scale);
		if (options.fillColor !== void 0) this.fillColor = options.fillColor;
		if (options.outlineColor !== void 0) this.outlineColor = options.outlineColor;
		if (options.accentColor !== void 0) this.accentColor = options.accentColor;
		if (options.focusRingColor !== void 0) this.focusRingColor = options.focusRingColor;
		if (options.focusRingRadius !== void 0) this.focusRingRadius = options.focusRingRadius;
		if (options.showHoverRing !== void 0) this.showHoverRing = options.showHoverRing;
		if (options.autoHoverScene !== void 0) this.autoHoverScene = options.autoHoverScene;
		if (options.clickRipples !== void 0) this.clickRipples = options.clickRipples;
		if (options.surfaces !== void 0) this.surfaces = options.surfaces;
		if (options.gamepad !== void 0) this.explicitGamepad = options.gamepad;
		if (options.depth !== void 0) this.container.setDepth(options.depth);
		if (options.trackId !== void 0) this.container.trackId = options.trackId;
		if (options.skins) for (const [k, v] of Object.entries(options.skins)) this.skins.set(k, v);
		this.sync();
		return this;
	}
	/** Set the base cursor shape used when no override or hover node applies (`'default'`, `'crosshair'`, etc.). */
	setShape(shape) {
		this.baseShape = shape;
		this.sync();
		return this;
	}
	/** Force a high-priority cursor shape override (e.g. `'grabbing'` during drag, or `null` to release). */
	setOverride(shape) {
		this.overrideShape = shape;
		this.sync();
		return this;
	}
	/** Register or update a custom texture/atlas skin with exact hotspot offset for a named cursor shape. */
	defineSkin(shape, skin) {
		this.skins.set(shape, skin);
		this.sync();
		return this;
	}
	removeSkin(shape) {
		const removed = this.skins.delete(shape);
		if (removed) this.sync();
		return removed;
	}
	/** Programmatically update mouse logical coordinates (useful in headless rendering & tests). */
	setMousePosition(x, y, isDown = this.mouseDown) {
		this.mouseX = x;
		this.mouseY = y;
		this.mouseInside = true;
		this.mouseDown = isDown;
		this.sync();
		return this;
	}
	/** Explicitly highlight a focused UI button rectangle (or pass `null` to fall back to `GamepadPlugin.cursor.focusedBounds`). */
	setFocusBounds(bounds) {
		this.explicitFocusBounds = bounds;
		this.sync();
		return this;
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
		const width = typeof (scale === null || scale === void 0 ? void 0 : scale.logicalWidth) === "number" && scale.logicalWidth > 0 ? scale.logicalWidth : typeof (scale === null || scale === void 0 ? void 0 : scale.width) === "number" && scale.width > 0 ? Math.round(scale.width / dpr) : typeof (cam === null || cam === void 0 ? void 0 : cam.width) === "number" && cam.width > 0 ? Math.round(cam.width / dpr) : 1280;
		const height = typeof (scale === null || scale === void 0 ? void 0 : scale.logicalHeight) === "number" && scale.logicalHeight > 0 ? scale.logicalHeight : typeof (scale === null || scale === void 0 ? void 0 : scale.height) === "number" && scale.height > 0 ? Math.round(scale.height / dpr) : typeof (cam === null || cam === void 0 ? void 0 : cam.height) === "number" && cam.height > 0 ? Math.round(cam.height / dpr) : 720;
		return {
			dpr,
			width: Math.max(1, width),
			height: Math.max(1, height)
		};
	}
	resolveGamepadPlugin() {
		var _ref2, _scAny$game4, _scAny$game4$getPlugi;
		if (this.explicitGamepad) return this.explicitGamepad;
		const scAny = this.scene;
		return (_ref2 = scAny === null || scAny === void 0 || (_scAny$game4 = scAny.game) === null || _scAny$game4 === void 0 || (_scAny$game4 = _scAny$game4.kernel) === null || _scAny$game4 === void 0 || (_scAny$game4$getPlugi = _scAny$game4.getPlugin) === null || _scAny$game4$getPlugi === void 0 ? void 0 : _scAny$game4$getPlugi.call(_scAny$game4, "stage.gamepad")) !== null && _ref2 !== void 0 ? _ref2 : null;
	}
	resolveActiveDevice() {
		var _ref3, _scAny$game5;
		const scAny = this.scene;
		return (_ref3 = scAny === null || scAny === void 0 || (_scAny$game5 = scAny.game) === null || _scAny$game5 === void 0 || (_scAny$game5 = _scAny$game5.kernel) === null || _scAny$game5 === void 0 ? void 0 : _scAny$game5.activeInputDevice) !== null && _ref3 !== void 0 ? _ref3 : "keyboard-mouse";
	}
	resolveSurfaces() {
		var _this$scene;
		if (this.surfaces !== void 0) return this.surfaces;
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
	resolveLocalHitBox(obj) {
		var _obj$width, _obj$height;
		const w = (_obj$width = obj.width) !== null && _obj$width !== void 0 ? _obj$width : 0;
		const h = (_obj$height = obj.height) !== null && _obj$height !== void 0 ? _obj$height : 0;
		if (w > 0 && h > 0) {
			var _obj$originX, _obj$originY;
			const ox = (_obj$originX = obj.originX) !== null && _obj$originX !== void 0 ? _obj$originX : .5;
			const oy = (_obj$originY = obj.originY) !== null && _obj$originY !== void 0 ? _obj$originY : .5;
			return {
				x: -w * ox,
				y: -h * oy,
				width: w,
				height: h
			};
		}
		if (obj.type === "Container" && Array.isArray(obj.list)) for (let i = 0; i < obj.list.length; i++) {
			var _ch$width, _ch$scaleX, _ch$height, _ch$scaleY;
			const ch = obj.list[i];
			if (!ch || !ch.visible) continue;
			const cw = Math.abs(((_ch$width = ch.width) !== null && _ch$width !== void 0 ? _ch$width : 0) * ((_ch$scaleX = ch.scaleX) !== null && _ch$scaleX !== void 0 ? _ch$scaleX : 1));
			const chH = Math.abs(((_ch$height = ch.height) !== null && _ch$height !== void 0 ? _ch$height : 0) * ((_ch$scaleY = ch.scaleY) !== null && _ch$scaleY !== void 0 ? _ch$scaleY : 1));
			if (cw > 0 && chH > 0 && (ch.type === "Panel" || ch.type === "Rectangle" || ch.type === "NineSlice" || ch.type === "Image" || ch.type === "Sprite")) {
				var _ch$x, _ch$originX, _ch$y, _ch$originY;
				return {
					x: ((_ch$x = ch.x) !== null && _ch$x !== void 0 ? _ch$x : 0) - cw * ((_ch$originX = ch.originX) !== null && _ch$originX !== void 0 ? _ch$originX : .5),
					y: ((_ch$y = ch.y) !== null && _ch$y !== void 0 ? _ch$y : 0) - chH * ((_ch$originY = ch.originY) !== null && _ch$originY !== void 0 ? _ch$originY : .5),
					width: cw,
					height: chH
				};
			}
		}
		return null;
	}
	resolveHoveredSceneHit(px, py) {
		var _scAny$children, _scAny$cameras;
		if (!this.autoHoverScene) return {
			shape: null,
			buttonRect: null
		};
		const scAny = this.scene;
		const il = scAny === null || scAny === void 0 ? void 0 : scAny._interactionLayer;
		if (il && il.enabled) {
			const hb = il.hoveredBounds;
			if (hb && px >= hb.x && px <= hb.x + hb.width && py >= hb.y && py <= hb.y + hb.height) {
				var _ref4;
				return {
					shape: (_ref4 = il.hoveredCursor) !== null && _ref4 !== void 0 ? _ref4 : "pointer",
					buttonRect: this.showHoverRing && il.hoveredWantsFocusRing ? hb : null
				};
			}
			if (il.hoveredCursor) return {
				shape: il.hoveredCursor,
				buttonRect: null
			};
		}
		const rootList = scAny === null || scAny === void 0 || (_scAny$children = scAny.children) === null || _scAny$children === void 0 ? void 0 : _scAny$children.list;
		if (!rootList || rootList.length === 0) return {
			shape: null,
			buttonRect: null
		};
		const cam = scAny === null || scAny === void 0 || (_scAny$cameras = scAny.cameras) === null || _scAny$cameras === void 0 ? void 0 : _scAny$cameras.main;
		const { dpr } = this.resolveViewportMetrics();
		const invDpr = dpr > 0 ? 1 / dpr : 1;
		let bestShape = null;
		let bestRect = null;
		let bestDepth = -1e400;
		let bestOrder = -1;
		let order = 0;
		const visit = (obj, parentX, parentY, parentSx, parentSy, effectiveDepth, inheritedSurface) => {
			var _scAny$_tooltipLayer, _obj$scaleX, _obj$scaleY, _obj$x, _obj$y, _obj$surface, _obj$button, _obj$button2, _obj$button3, _obj$cursor, _obj$scrollFactorX, _obj$scrollFactorY;
			if (!obj || !obj.visible || obj === this.container || obj === ((_scAny$_tooltipLayer = scAny._tooltipLayer) === null || _scAny$_tooltipLayer === void 0 ? void 0 : _scAny$_tooltipLayer.container)) return;
			const isButtonRole = obj.role === "button" || Boolean(obj.button);
			if (obj.alpha !== void 0 && obj.alpha <= 0 && !obj.cursor && !isButtonRole && obj.type !== "Container") return;
			const sx = parentSx * ((_obj$scaleX = obj.scaleX) !== null && _obj$scaleX !== void 0 ? _obj$scaleX : 1);
			const sy = parentSy * ((_obj$scaleY = obj.scaleY) !== null && _obj$scaleY !== void 0 ? _obj$scaleY : 1);
			const lx = parentX + ((_obj$x = obj.x) !== null && _obj$x !== void 0 ? _obj$x : 0) * parentSx;
			const ly = parentY + ((_obj$y = obj.y) !== null && _obj$y !== void 0 ? _obj$y : 0) * parentSy;
			const surf = (_obj$surface = obj.surface) !== null && _obj$surface !== void 0 ? _obj$surface : inheritedSurface;
			if (obj.type === "Container" && Array.isArray(obj.list)) {
				const kids = obj.list;
				for (let i = 0; i < kids.length; i++) visit(kids[i], lx, ly, sx, sy, effectiveDepth, surf);
			}
			const isDisabled = obj.interactionState === "disabled" || (typeof ((_obj$button = obj.button) === null || _obj$button === void 0 ? void 0 : _obj$button.disabled) === "function" ? Boolean(obj.button.disabled()) : Boolean((_obj$button2 = obj.button) === null || _obj$button2 === void 0 ? void 0 : _obj$button2.disabled));
			const nodeCursor = isDisabled ? ((_obj$button3 = obj.button) === null || _obj$button3 === void 0 ? void 0 : _obj$button3.disabledCursor) === void 0 ? "not-allowed" : obj.button.disabledCursor : (_obj$cursor = obj.cursor) !== null && _obj$cursor !== void 0 ? _obj$cursor : isButtonRole ? "pointer" : null;
			if (!nodeCursor && !isButtonRole) return;
			const localBox = this.resolveLocalHitBox(obj);
			if (!localBox || localBox.width <= 0 || localBox.height <= 0) return;
			const sfx = (_obj$scrollFactorX = obj.scrollFactorX) !== null && _obj$scrollFactorX !== void 0 ? _obj$scrollFactorX : 1;
			const sfy = (_obj$scrollFactorY = obj.scrollFactorY) !== null && _obj$scrollFactorY !== void 0 ? _obj$scrollFactorY : 1;
			const isWorld = sfx !== 0 || sfy !== 0;
			if (!this.isSurfaceAllowed(surf, isWorld)) return;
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
			const seq = ++order;
			if (px >= bx && px <= bx + bw && py >= by && py <= by + bh) {
				if (effectiveDepth > bestDepth || effectiveDepth === bestDepth && seq >= bestOrder) {
					var _obj$button4;
					bestDepth = effectiveDepth;
					bestOrder = seq;
					bestShape = nodeCursor;
					bestRect = this.showHoverRing && isButtonRole && !isDisabled && ((_obj$button4 = obj.button) === null || _obj$button4 === void 0 ? void 0 : _obj$button4.focusRing) !== false ? {
						x: bx,
						y: by,
						width: bw,
						height: bh
					} : null;
				}
			}
		};
		for (let i = 0; i < rootList.length; i++) {
			var _top$depth, _top$surface;
			const top = rootList[i];
			visit(top, 0, 0, 1, 1, (_top$depth = top === null || top === void 0 ? void 0 : top.depth) !== null && _top$depth !== void 0 ? _top$depth : 0, (_top$surface = top === null || top === void 0 ? void 0 : top.surface) !== null && _top$surface !== void 0 ? _top$surface : null);
		}
		return {
			shape: bestShape,
			buttonRect: bestRect
		};
	}
	/** Step ripple animations and keep gamepad virtual pointer & hover shapes synchronized each frame. */
	step(deltaMs) {
		if (this._disposed) return;
		if (this.ripples.length > 0 && deltaMs > 0) for (let i = this.ripples.length - 1; i >= 0; i--) {
			this.ripples[i].ageMs += deltaMs;
			if (this.ripples[i].ageMs >= 320) this.ripples.splice(i, 1);
		}
		this.sync();
	}
	/** Synchronize OS cursor hiding and redraw the top-level vector/skin cursor & focus ring. */
	sync() {
		var _this$host$isEditable, _this$host$isEditable2, _this$host, _ref5, _this$overrideShape;
		if (this._disposed) return;
		if (!this.enabled) {
			this._isVisible = false;
			this.hoveredButtonRect = null;
			this.container.visible = false;
			this.gfx.clear();
			if (this.skinSprite) this.skinSprite.visible = false;
			this.host.setSystemCursorVisible(true);
			return;
		}
		const activeDevice = this.resolveActiveDevice();
		const editableFocused = (_this$host$isEditable = (_this$host$isEditable2 = (_this$host = this.host).isEditableFocused) === null || _this$host$isEditable2 === void 0 ? void 0 : _this$host$isEditable2.call(_this$host)) !== null && _this$host$isEditable !== void 0 ? _this$host$isEditable : false;
		const pad = this.resolveGamepadPlugin();
		if (activeDevice === "touch" || editableFocused) {
			this._isVisible = false;
			this.hoveredButtonRect = null;
			this.container.visible = false;
			this.gfx.clear();
			if (this.skinSprite) this.skinSprite.visible = false;
			this.host.setSystemCursorVisible(true);
			return;
		}
		let showPointer = false;
		let focusRect = this.explicitFocusBounds;
		if (activeDevice === "gamepad") {
			if (pad && pad.cursor.visible) {
				this.renderX = pad.cursor.x;
				this.renderY = pad.cursor.y;
				this.renderDown = pad.cursor.isDown;
				if (!focusRect && pad.cursor.focusedBounds) focusRect = pad.cursor.focusedBounds;
				showPointer = true;
			}
			this.host.setSystemCursorVisible(!this.mouseInside);
		} else if (this.mouseInside) {
			this.renderX = this.mouseX;
			this.renderY = this.mouseY;
			this.renderDown = this.mouseDown;
			showPointer = true;
			this.host.setSystemCursorVisible(false);
		} else this.host.setSystemCursorVisible(true);
		if (!showPointer && this.ripples.length === 0 && !focusRect) {
			this._isVisible = false;
			this.hoveredButtonRect = null;
			this.container.visible = false;
			this.gfx.clear();
			if (this.skinSprite) this.skinSprite.visible = false;
			return;
		}
		if (showPointer) {
			const hit = this.resolveHoveredSceneHit(this.renderX, this.renderY);
			this.hoveredShape = hit.shape;
			if (!focusRect && hit.buttonRect) focusRect = hit.buttonRect;
		} else this.hoveredShape = null;
		this.hoveredButtonRect = focusRect;
		const effectiveShape = (_ref5 = (_this$overrideShape = this.overrideShape) !== null && _this$overrideShape !== void 0 ? _this$overrideShape : this.hoveredShape) !== null && _ref5 !== void 0 ? _ref5 : this.baseShape;
		this.resolvedShape = effectiveShape;
		if (effectiveShape === "hidden") showPointer = false;
		this._isVisible = showPointer;
		this.container.visible = showPointer || this.ripples.length > 0 || focusRect !== null;
		this.drawLayer(showPointer, effectiveShape, focusRect);
	}
	drawLayer(showPointer, shape, focusRect) {
		const g = this.gfx;
		g.clear();
		if (focusRect && focusRect.width > 0 && focusRect.height > 0) {
			g.lineStyle(3.5, this.focusRingColor, 1);
			g.strokeRoundedRect(focusRect.x - 4, focusRect.y - 4, focusRect.width + 8, focusRect.height + 8, this.focusRingRadius);
		}
		for (let i = 0; i < this.ripples.length; i++) {
			const rp = this.ripples[i];
			const t = Math.min(1, rp.ageMs / 320);
			g.lineStyle(2, this.accentColor, (1 - t) * .85);
			g.strokeCircle(rp.x, rp.y, 5 + t * 20);
		}
		if (!showPointer) {
			if (this.skinSprite) this.skinSprite.visible = false;
			return;
		}
		const pressScale = this.renderDown ? .88 : 1;
		const skin = this.skins.get(shape);
		if (skin) {
			var _skin$scale, _skin$hotspotX, _skin$hotspotY;
			if (!this.skinSprite) {
				this.skinSprite = this.scene.make.image(0, 0, skin.texture, skin.frame);
				this.skinSprite.setOrigin(0, 0);
				this.container.add(this.skinSprite);
			} else this.skinSprite.setTexture(skin.texture, skin.frame);
			const sp = this.skinSprite;
			const sk = ((_skin$scale = skin.scale) !== null && _skin$scale !== void 0 ? _skin$scale : 1) * pressScale;
			sp.visible = true;
			if (skin.width !== void 0 && skin.height !== void 0) sp.setDisplaySize(skin.width * pressScale, skin.height * pressScale);
			else sp.setScale(sk, sk);
			if (skin.tint !== void 0) sp.setTint(skin.tint);
			sp.x = this.renderX - ((_skin$hotspotX = skin.hotspotX) !== null && _skin$hotspotX !== void 0 ? _skin$hotspotX : 0) * sk;
			sp.y = this.renderY - ((_skin$hotspotY = skin.hotspotY) !== null && _skin$hotspotY !== void 0 ? _skin$hotspotY : 0) * sk;
			return;
		}
		if (this.skinSprite) this.skinSprite.visible = false;
		const k = this.scale * pressScale;
		const px = this.renderX;
		const py = this.renderY;
		switch (shape) {
			case "crosshair": {
				const gap = 4 * k;
				const arm = 10 * k;
				g.lineStyle(4, this.outlineColor, .85);
				g.lineBetween(px - gap - arm, py, px - gap, py);
				g.lineBetween(px + gap, py, px + gap + arm, py);
				g.lineBetween(px, py - gap - arm, px, py - gap);
				g.lineBetween(px, py + gap, px, py + gap + arm);
				g.lineStyle(2, this.fillColor, 1);
				g.lineBetween(px - gap - arm, py, px - gap, py);
				g.lineBetween(px + gap, py, px + gap + arm, py);
				g.lineBetween(px, py - gap - arm, px, py - gap);
				g.lineBetween(px, py + gap, px, py + gap + arm);
				g.fillStyle(this.accentColor, 1);
				g.fillCircle(px, py, 2 * k);
				break;
			}
			case "grab":
			case "grabbing": {
				const r = (shape === "grabbing" ? 6.5 : 8) * k;
				g.fillStyle(0, .3);
				g.fillCircle(px + 1.5, py + 2.5, r);
				g.fillStyle(this.fillColor, 1);
				g.fillCircle(px, py, r);
				g.lineStyle(2.2, this.outlineColor, 1);
				g.strokeCircle(px, py, r);
				g.fillStyle(this.accentColor, 1);
				g.fillCircle(px, py, 2.4 * k);
				break;
			}
			case "not-allowed": {
				const r = 8.5 * k;
				g.fillStyle(988970, .65);
				g.fillCircle(px, py, r);
				g.lineStyle(2.6, 0xef4444, 1);
				g.strokeCircle(px, py, r);
				const d = r * .68;
				g.lineBetween(px - d, py - d, px + d, py + d);
				break;
			}
			case "pointer": {
				const pts = POINTER_HAND_VERTS.map(([ax, ay]) => ({
					x: px + ax * k,
					y: py + ay * k
				}));
				g.fillStyle(0, .35);
				g.fillPoints(pts.map((q) => ({
					x: q.x + 2,
					y: q.y + 3
				})), true);
				g.fillStyle(this.fillColor, 1);
				g.fillPoints(pts, true);
				g.lineStyle(2.4, this.outlineColor, 1);
				g.strokePoints(pts, true);
				g.fillStyle(this.accentColor, 1);
				g.fillCircle(px + 10.5 * k, py + 4.2 * k, 2.4 * k);
				break;
			}
			default: {
				const pts = DEFAULT_ARROW_VERTS.map(([ax, ay]) => ({
					x: px + ax * k,
					y: py + ay * k
				}));
				g.fillStyle(0, .35);
				g.fillPoints(pts.map((q) => ({
					x: q.x + 2,
					y: q.y + 3
				})), true);
				g.fillStyle(this.fillColor, 1);
				g.fillPoints(pts, true);
				g.lineStyle(2.5, this.outlineColor, 1);
				g.strokePoints(pts, true);
				break;
			}
		}
	}
	destroy() {
		var _this$host$dispose, _this$host2;
		if (this._disposed) return;
		this._disposed = true;
		for (let i = 0; i < this.teardowns.length; i++) try {
			this.teardowns[i]();
		} catch {}
		this.teardowns.length = 0;
		this.host.setSystemCursorVisible(true);
		(_this$host$dispose = (_this$host2 = this.host).dispose) === null || _this$host$dispose === void 0 || _this$host$dispose.call(_this$host2);
		if (this.scene._cursorLayer === this) this.scene._cursorLayer = null;
		this.container.destroy(true);
		this.skinSprite = null;
	}
};
/**
* Mount (or return & reconfigure) the viewport singleton `CursorLayer` on a Stage `Scene`.
*/
function mountCursorLayer(scene, options) {
	const existing = scene._cursorLayer;
	if (existing) {
		if (options) existing.configure(options);
		return existing;
	}
	return new CursorLayer(scene, options);
}
export { CursorLayer, createBrowserCursorHostBackend, createHeadlessCursorHostBackend, mountCursorLayer };
