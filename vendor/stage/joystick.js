import { p as WHITE_RGB } from "./types-ByQrZXka.js";
import { t as _defineProperty } from "./defineProperty-V_h3eZNW.js";
// src/joystick.ts
/**
* Pure radial deadzone & clamping math for a virtual joystick.
* Inside `deadzone * maxRadius`, returns zero output; outside, smoothly remaps magnitude across `[0, 1]`.
*/
function computeJoystickVector(dx, dy, maxRadius, deadzone = .12) {
	const r = Math.max(1e-6, maxRadius);
	const dz = Math.max(0, Math.min(.95, Number.isFinite(deadzone) ? deadzone : 0));
	const rawDistance = Math.hypot(dx, dy);
	if (!Number.isFinite(rawDistance) || rawDistance < 1e-6) return {
		x: 0,
		y: 0,
		magnitude: 0,
		angle: 0,
		rawDistance: 0,
		knobDx: 0,
		knobDy: 0
	};
	const ux = dx / rawDistance;
	const uy = dy / rawDistance;
	const clamped = Math.min(r, rawDistance);
	const knobDx = ux * clamped;
	const knobDy = uy * clamped;
	const dzPx = dz * r;
	if (rawDistance <= dzPx) return {
		x: 0,
		y: 0,
		magnitude: 0,
		angle: 0,
		rawDistance,
		knobDx,
		knobDy
	};
	const span = Math.max(1e-6, r - dzPx);
	const magnitude = Math.min(1, (rawDistance - dzPx) / span);
	return {
		x: ux * magnitude,
		y: uy * magnitude,
		magnitude,
		angle: Math.atan2(dy, dx),
		rawDistance,
		knobDx,
		knobDy
	};
}
function resolveZoneEdge(edge, extent, fallback) {
	if (edge === void 0 || !Number.isFinite(edge)) return fallback;
	return edge >= 0 && edge <= 1 ? edge * extent : edge;
}
/** Test whether screen-space point `(x, y)` lies inside a `JoystickZone` rect or predicate. */
function isInJoystickZone(zone, x, y, w, h) {
	if (typeof zone === "function") return zone(x, y, w, h);
	const x0 = resolveZoneEdge(zone.left, w, 0);
	const y0 = resolveZoneEdge(zone.top, h, 0);
	const x1 = resolveZoneEdge(zone.right, w, w);
	const y1 = resolveZoneEdge(zone.bottom, h, h);
	return x >= x0 && x <= x1 && y >= y0 && y <= y1;
}
/** Clamp a floating joystick origin cleanly within viewport bounds + safe-area insets + `margin`. */
function clampJoystickOrigin(x, y, margin, vp) {
	var _vp$safeLeft, _vp$safeRight, _vp$safeTop, _vp$safeBottom;
	const pad = Math.max(0, Number.isFinite(margin) ? margin : 0);
	const minX = ((_vp$safeLeft = vp.safeLeft) !== null && _vp$safeLeft !== void 0 ? _vp$safeLeft : 0) + pad;
	const maxX = Math.max(minX, vp.w - ((_vp$safeRight = vp.safeRight) !== null && _vp$safeRight !== void 0 ? _vp$safeRight : 0) - pad);
	const minY = ((_vp$safeTop = vp.safeTop) !== null && _vp$safeTop !== void 0 ? _vp$safeTop : 0) + pad;
	const maxY = Math.max(minY, vp.h - ((_vp$safeBottom = vp.safeBottom) !== null && _vp$safeBottom !== void 0 ? _vp$safeBottom : 0) - pad);
	return {
		x: Math.max(minX, Math.min(maxX, x)),
		y: Math.max(minY, Math.min(maxY, y))
	};
}
/**
* Pull a floating/follow joystick origin along whenever the pointer `(px, py)` extends past `pullRadius`,
* optionally clamping the new origin via `clamp`.
*/
function pullJoystickOrigin(originX, originY, px, py, pullRadius, clamp) {
	const limit = Number.isFinite(pullRadius) ? Math.max(1e-6, pullRadius) : 1e-6;
	const dx = px - originX;
	const dy = py - originY;
	const dist = Math.hypot(dx, dy);
	if (!Number.isFinite(dist) || dist <= limit) return {
		originX,
		originY
	};
	const pull = dist - limit;
	const rawX = originX + dx / dist * pull;
	const rawY = originY + dy / dist * pull;
	if (!clamp) return {
		originX: rawX,
		originY: rawY
	};
	const clamped = clamp(rawX, rawY);
	return {
		originX: clamped.x,
		originY: clamped.y
	};
}
/**
* Quantize a normalized joystick vector into crisp 8-way (or 4-way) directional booleans with
* optional hysteresis so dragging smoothly around the rim never flickers on sector boundaries.
*/
function quantizeJoystickDpad(v, opts = {}) {
	var _opts$prev;
	if (!Number.isFinite(v.magnitude) || v.magnitude <= 0) return {
		up: false,
		down: false,
		left: false,
		right: false
	};
	const len = Math.hypot(v.x, v.y);
	if (!Number.isFinite(len) || len < 1e-6) return {
		up: false,
		down: false,
		left: false,
		right: false
	};
	const ux = v.x / len;
	const uy = v.y / len;
	const prev = (_opts$prev = opts.prev) !== null && _opts$prev !== void 0 ? _opts$prev : null;
	const hyst = Math.max(0, Math.min(.25, Number.isFinite(opts.hysteresis) ? opts.hysteresis : .06));
	if (opts.fourWay) {
		const ax = Math.abs(ux);
		const ay = Math.abs(uy);
		const prevH = Boolean(prev && (prev.left || prev.right));
		const prevV = Boolean(prev && (prev.up || prev.down));
		if (ax + (prevH && !prevV ? hyst : prevV && !prevH ? -hyst : 0) >= ay) return {
			up: false,
			down: false,
			left: ux < 0,
			right: ux >= 0
		};
		return {
			up: uy < 0,
			down: uy >= 0,
			left: false,
			right: false
		};
	}
	const baseTh = Math.max(.1, Math.min(.95, Number.isFinite(opts.axisThreshold) ? opts.axisThreshold : .44));
	const halfH = prev ? hyst * .5 : 0;
	const enter = Math.min(.95, baseTh + halfH);
	const keep = Math.max(.05, baseTh - halfH);
	let left = ux <= -((prev === null || prev === void 0 ? void 0 : prev.left) ? keep : enter);
	let right = ux >= ((prev === null || prev === void 0 ? void 0 : prev.right) ? keep : enter);
	let up = uy <= -((prev === null || prev === void 0 ? void 0 : prev.up) ? keep : enter);
	let down = uy >= ((prev === null || prev === void 0 ? void 0 : prev.down) ? keep : enter);
	if (!left && !right && !up && !down) {
		if (Math.abs(ux) >= Math.abs(uy)) {
			left = ux < 0;
			right = ux >= 0;
		} else {
			up = uy < 0;
			down = uy >= 0;
		}
	}
	return {
		up,
		down,
		left,
		right
	};
}
const CARDINAL_DIRS = [
	"up",
	"down",
	"left",
	"right"
];
var VirtualJoystick = class {
	constructor(scene, opts = {}) {
		var _opts$mode, _opts$baseRadius, _opts$maxTravel, _opts$knobRadius, _opts$deadzone, _opts$followSlack, _opts$captureRadius, _opts$zone, _opts$coordScale, _opts$viewport, _opts$style, _st$knobFill, _st$knobAlpha, _st$knobBorder, _st$knobBorderAlpha, _st$baseBorder, _st$baseFill, _st$baseAlpha, _st$baseBorderAlpha, _st$baseBorderWidth, _st$innerRingColor, _st$innerRingAlpha, _st$knobBorderWidth, _st$activeKnobFill, _st$activeKnobAlpha, _st$activeKnobBorder, _st$activeKnobBorderA, _st$tickColor, _st$tickAlpha, _ref, _st$tickActiveColor, _st$tickActiveBorder, _st$idleAlpha, _st$activeAlpha, _opts$x, _opts$y;
		_defineProperty(this, "scene", void 0);
		_defineProperty(this, "container", void 0);
		_defineProperty(this, "basePanel", void 0);
		_defineProperty(this, "knobPanel", void 0);
		_defineProperty(this, "mode", void 0);
		_defineProperty(this, "baseRadius", void 0);
		_defineProperty(this, "maxTravel", void 0);
		_defineProperty(this, "knobRadius", void 0);
		_defineProperty(this, "deadzone", void 0);
		_defineProperty(this, "follow", void 0);
		_defineProperty(this, "followSlack", void 0);
		_defineProperty(this, "captureRadius", void 0);
		_defineProperty(this, "touchOnly", void 0);
		_defineProperty(this, "enabled", true);
		_defineProperty(this, "destroyed", false);
		_defineProperty(this, "state", void 0);
		_defineProperty(this, "zone", void 0);
		_defineProperty(this, "canCapture", void 0);
		_defineProperty(this, "getScale", void 0);
		_defineProperty(this, "getViewport", void 0);
		_defineProperty(this, "resolvedStyle", void 0);
		_defineProperty(this, "knobGroup", void 0);
		_defineProperty(this, "innerRingPanel", void 0);
		_defineProperty(this, "knobInnerPanel", void 0);
		_defineProperty(this, "tickPanels", void 0);
		_defineProperty(this, "highlightSig", "");
		_defineProperty(this, "highlightedDpad", {
			up: false,
			down: false,
			left: false,
			right: false
		});
		_defineProperty(this, "startListeners", /* @__PURE__ */ new Set());
		_defineProperty(this, "changeListeners", /* @__PURE__ */ new Set());
		_defineProperty(this, "endListeners", /* @__PURE__ */ new Set());
		_defineProperty(this, "fadeTween", null);
		_defineProperty(this, "springX", null);
		_defineProperty(this, "springY", null);
		_defineProperty(this, "handleDown", void 0);
		_defineProperty(this, "handleMove", void 0);
		_defineProperty(this, "handleUp", void 0);
		_defineProperty(this, "handleSceneDestroy", void 0);
		_defineProperty(this, "detachContainerDispose", null);
		this.scene = scene;
		this.mode = (_opts$mode = opts.mode) !== null && _opts$mode !== void 0 ? _opts$mode : "floating";
		this.baseRadius = Math.max(16, (_opts$baseRadius = opts.baseRadius) !== null && _opts$baseRadius !== void 0 ? _opts$baseRadius : 52);
		this.maxTravel = Math.max(8, (_opts$maxTravel = opts.maxTravel) !== null && _opts$maxTravel !== void 0 ? _opts$maxTravel : this.baseRadius);
		this.knobRadius = Math.max(8, Math.min(this.baseRadius - 2, (_opts$knobRadius = opts.knobRadius) !== null && _opts$knobRadius !== void 0 ? _opts$knobRadius : 22));
		this.deadzone = Math.max(0, Math.min(.95, (_opts$deadzone = opts.deadzone) !== null && _opts$deadzone !== void 0 ? _opts$deadzone : .12));
		this.follow = Boolean(opts.follow);
		this.followSlack = Math.max(0, (_opts$followSlack = opts.followSlack) !== null && _opts$followSlack !== void 0 ? _opts$followSlack : 12);
		this.captureRadius = Math.max(this.baseRadius, (_opts$captureRadius = opts.captureRadius) !== null && _opts$captureRadius !== void 0 ? _opts$captureRadius : this.baseRadius * 1.45);
		this.touchOnly = Boolean(opts.touchOnly);
		this.zone = (_opts$zone = opts.zone) !== null && _opts$zone !== void 0 ? _opts$zone : {
			left: 0,
			top: 0,
			right: .55,
			bottom: 1
		};
		this.canCapture = opts.canCapture;
		this.getScale = (_opts$coordScale = opts.coordScale) !== null && _opts$coordScale !== void 0 ? _opts$coordScale : (() => scene.dpr || 1);
		this.getViewport = (_opts$viewport = opts.viewport) !== null && _opts$viewport !== void 0 ? _opts$viewport : (() => {
			var _scene$scale$width, _scene$scale, _scene$scale$height, _scene$scale2;
			const s = this.getScale() || 1;
			return {
				w: ((_scene$scale$width = (_scene$scale = scene.scale) === null || _scene$scale === void 0 ? void 0 : _scene$scale.width) !== null && _scene$scale$width !== void 0 ? _scene$scale$width : 0) / s,
				h: ((_scene$scale$height = (_scene$scale2 = scene.scale) === null || _scene$scale2 === void 0 ? void 0 : _scene$scale2.height) !== null && _scene$scale$height !== void 0 ? _scene$scale$height : 0) / s
			};
		});
		const st = (_opts$style = opts.style) !== null && _opts$style !== void 0 ? _opts$style : {};
		const knobFill = (_st$knobFill = st.knobFill) !== null && _st$knobFill !== void 0 ? _st$knobFill : WHITE_RGB;
		const knobAlpha = (_st$knobAlpha = st.knobAlpha) !== null && _st$knobAlpha !== void 0 ? _st$knobAlpha : .88;
		const knobBorder = (_st$knobBorder = st.knobBorder) !== null && _st$knobBorder !== void 0 ? _st$knobBorder : 0;
		const knobBorderAlpha = (_st$knobBorderAlpha = st.knobBorderAlpha) !== null && _st$knobBorderAlpha !== void 0 ? _st$knobBorderAlpha : .35;
		const baseBorder = (_st$baseBorder = st.baseBorder) !== null && _st$baseBorder !== void 0 ? _st$baseBorder : WHITE_RGB;
		this.resolvedStyle = {
			baseFill: (_st$baseFill = st.baseFill) !== null && _st$baseFill !== void 0 ? _st$baseFill : 0,
			baseAlpha: (_st$baseAlpha = st.baseAlpha) !== null && _st$baseAlpha !== void 0 ? _st$baseAlpha : .24,
			baseBorder,
			baseBorderAlpha: (_st$baseBorderAlpha = st.baseBorderAlpha) !== null && _st$baseBorderAlpha !== void 0 ? _st$baseBorderAlpha : .55,
			baseBorderWidth: (_st$baseBorderWidth = st.baseBorderWidth) !== null && _st$baseBorderWidth !== void 0 ? _st$baseBorderWidth : 2,
			innerRingColor: (_st$innerRingColor = st.innerRingColor) !== null && _st$innerRingColor !== void 0 ? _st$innerRingColor : baseBorder,
			innerRingAlpha: (_st$innerRingAlpha = st.innerRingAlpha) !== null && _st$innerRingAlpha !== void 0 ? _st$innerRingAlpha : .22,
			knobFill,
			knobAlpha,
			knobBorder,
			knobBorderAlpha,
			knobBorderWidth: (_st$knobBorderWidth = st.knobBorderWidth) !== null && _st$knobBorderWidth !== void 0 ? _st$knobBorderWidth : 2,
			activeKnobFill: (_st$activeKnobFill = st.activeKnobFill) !== null && _st$activeKnobFill !== void 0 ? _st$activeKnobFill : knobFill,
			activeKnobAlpha: (_st$activeKnobAlpha = st.activeKnobAlpha) !== null && _st$activeKnobAlpha !== void 0 ? _st$activeKnobAlpha : knobAlpha,
			activeKnobBorder: (_st$activeKnobBorder = st.activeKnobBorder) !== null && _st$activeKnobBorder !== void 0 ? _st$activeKnobBorder : knobBorder,
			activeKnobBorderAlpha: (_st$activeKnobBorderA = st.activeKnobBorderAlpha) !== null && _st$activeKnobBorderA !== void 0 ? _st$activeKnobBorderA : knobBorderAlpha,
			tickColor: (_st$tickColor = st.tickColor) !== null && _st$tickColor !== void 0 ? _st$tickColor : baseBorder,
			tickAlpha: (_st$tickAlpha = st.tickAlpha) !== null && _st$tickAlpha !== void 0 ? _st$tickAlpha : .32,
			tickActiveColor: (_ref = (_st$tickActiveColor = st.tickActiveColor) !== null && _st$tickActiveColor !== void 0 ? _st$tickActiveColor : st.activeKnobFill) !== null && _ref !== void 0 ? _ref : WHITE_RGB,
			tickActiveBorder: (_st$tickActiveBorder = st.tickActiveBorder) !== null && _st$tickActiveBorder !== void 0 ? _st$tickActiveBorder : knobBorder,
			idleAlpha: (_st$idleAlpha = st.idleAlpha) !== null && _st$idleAlpha !== void 0 ? _st$idleAlpha : this.mode === "fixed" ? .55 : 0,
			activeAlpha: (_st$activeAlpha = st.activeAlpha) !== null && _st$activeAlpha !== void 0 ? _st$activeAlpha : .92
		};
		const x0 = (_opts$x = opts.x) !== null && _opts$x !== void 0 ? _opts$x : 96;
		const y0 = (_opts$y = opts.y) !== null && _opts$y !== void 0 ? _opts$y : 96;
		this.state = {
			active: false,
			pointerId: null,
			x: 0,
			y: 0,
			magnitude: 0,
			angle: 0,
			rawDistance: 0,
			knobDx: 0,
			knobDy: 0,
			originX: x0,
			originY: y0,
			knobX: x0,
			knobY: y0
		};
		if (opts.onStart) this.startListeners.add(opts.onStart);
		if (opts.onChange) this.changeListeners.add(opts.onChange);
		if (opts.onEnd) this.endListeners.add(opts.onEnd);
		if (opts.headless) {
			this.container = null;
			this.basePanel = null;
			this.knobPanel = null;
			this.knobGroup = null;
			this.innerRingPanel = null;
			this.knobInnerPanel = null;
			this.tickPanels = null;
		} else {
			var _opts$trackId, _opts$surface;
			const c = scene.add.container(x0, y0);
			c.setSemantics({
				trackId: (_opts$trackId = opts.trackId) !== null && _opts$trackId !== void 0 ? _opts$trackId : "stage2d:joystick",
				role: "joystick",
				surface: (_opts$surface = opts.surface) !== null && _opts$surface !== void 0 ? _opts$surface : "hud"
			});
			if (opts.parent) opts.parent.add(c);
			else {
				var _opts$depth;
				c.setDepth((_opts$depth = opts.depth) !== null && _opts$depth !== void 0 ? _opts$depth : 35e5);
			}
			const rB = this.baseRadius;
			const rK = this.knobRadius;
			const rs = this.resolvedStyle;
			const base = scene.add.panel(-rB, -rB, rB * 2, rB * 2, {
				fillColor: rs.baseFill,
				fillAlpha: rs.baseAlpha,
				borderColor: rs.baseBorder,
				borderAlpha: rs.baseBorderAlpha,
				borderWidth: rs.baseBorderWidth,
				radius: rB,
				pixelStep: 0
			});
			c.add(base);
			if (opts.innerRing) {
				const rI = Math.max(8, Math.round(rB * .52));
				const innerRing = scene.add.panel(-rI, -rI, rI * 2, rI * 2, {
					fillAlpha: 0,
					borderColor: rs.innerRingColor,
					borderAlpha: rs.innerRingAlpha,
					borderWidth: 1.5,
					radius: rI,
					pixelStep: 0
				});
				c.add(innerRing);
				this.innerRingPanel = innerRing;
			} else this.innerRingPanel = null;
			if (opts.cardinalTicks) {
				const dist = Math.max(10, rB - 8);
				const makeTick = (tx, ty, tw, th) => scene.add.panel(tx, ty, tw, th, {
					fillColor: rs.tickColor,
					fillAlpha: rs.tickAlpha,
					borderColor: rs.tickActiveBorder,
					borderAlpha: 0,
					borderWidth: 0,
					radius: Math.min(tw, th) * .5,
					pixelStep: 0
				});
				const upTick = makeTick(-5, -dist - 2, 10, 4);
				const downTick = makeTick(-5, dist - 2, 10, 4);
				const leftTick = makeTick(-dist - 2, -5, 4, 10);
				const rightTick = makeTick(dist - 2, -5, 4, 10);
				c.add([
					upTick,
					downTick,
					leftTick,
					rightTick
				]);
				this.tickPanels = {
					up: upTick,
					down: downTick,
					left: leftTick,
					right: rightTick
				};
			} else this.tickPanels = null;
			const knobGroup = scene.add.container(0, 0);
			const knob = scene.add.panel(-rK, -rK, rK * 2, rK * 2, {
				fillColor: rs.knobFill,
				fillAlpha: rs.knobAlpha,
				borderColor: rs.knobBorder,
				borderAlpha: rs.knobBorderAlpha,
				borderWidth: rs.knobBorderWidth,
				radius: rK,
				pixelStep: 0
			});
			knobGroup.add(knob);
			if (opts.innerRing && rK >= 13) {
				const rKI = rK - 5;
				const knobInner = scene.add.panel(-rKI, -rKI, rKI * 2, rKI * 2, {
					fillAlpha: 0,
					borderColor: rs.knobBorder,
					borderAlpha: .16,
					borderWidth: 1.5,
					radius: rKI,
					pixelStep: 0
				});
				knobGroup.add(knobInner);
				this.knobInnerPanel = knobInner;
			} else this.knobInnerPanel = null;
			c.add(knobGroup);
			c.setAlpha(rs.idleAlpha);
			c.setVisible(rs.idleAlpha > .001);
			this.container = c;
			this.basePanel = base;
			this.knobPanel = knob;
			this.knobGroup = knobGroup;
			this.detachContainerDispose = c.onDispose(() => {
				if (!this.destroyed) this.teardown(false);
			});
		}
		this.handleDown = (p) => this.onPointerDown(p);
		this.handleMove = (p) => this.onPointerMove(p);
		this.handleUp = (p) => this.onPointerUp(p);
		this.handleSceneDestroy = () => this.destroy();
		scene.input.on("pointerdown", this.handleDown);
		scene.input.on("pointermove", this.handleMove);
		scene.input.on("pointerup", this.handleUp);
		scene.input.on("pointerupoutside", this.handleUp);
		scene.events.once("destroy", this.handleSceneDestroy);
	}
	/** Live read-only snapshot of joystick output (zero allocation). */
	get value() {
		return this.state;
	}
	get active() {
		return this.state.active;
	}
	get x() {
		return this.state.x;
	}
	get y() {
		return this.state.y;
	}
	get magnitude() {
		return this.state.magnitude;
	}
	get angle() {
		return this.state.angle;
	}
	get pointerId() {
		return this.state.pointerId;
	}
	onStart(fn) {
		this.startListeners.add(fn);
		return () => {
			this.startListeners.delete(fn);
		};
	}
	onChange(fn) {
		this.changeListeners.add(fn);
		return () => {
			this.changeListeners.delete(fn);
		};
	}
	onEnd(fn) {
		this.endListeners.add(fn);
		return () => {
			this.endListeners.delete(fn);
		};
	}
	setZone(zone) {
		this.zone = zone;
		return this;
	}
	/** Hot-update visual palette (e.g. Data Pack `touchTheme` changes) without recreating the joystick. */
	setStyle(patch) {
		var _this$basePanel, _this$innerRingPanel, _this$fadeTween;
		if (this.destroyed) return this;
		const rs = this.resolvedStyle;
		const alphaPatched = patch.idleAlpha !== void 0 || patch.activeAlpha !== void 0;
		if (patch.baseFill !== void 0) rs.baseFill = patch.baseFill;
		if (patch.baseAlpha !== void 0) rs.baseAlpha = patch.baseAlpha;
		if (patch.baseBorder !== void 0) rs.baseBorder = patch.baseBorder;
		if (patch.baseBorderAlpha !== void 0) rs.baseBorderAlpha = patch.baseBorderAlpha;
		if (patch.baseBorderWidth !== void 0) rs.baseBorderWidth = patch.baseBorderWidth;
		if (patch.innerRingColor !== void 0) rs.innerRingColor = patch.innerRingColor;
		if (patch.innerRingAlpha !== void 0) rs.innerRingAlpha = patch.innerRingAlpha;
		if (patch.knobFill !== void 0) rs.knobFill = patch.knobFill;
		if (patch.knobAlpha !== void 0) rs.knobAlpha = patch.knobAlpha;
		if (patch.knobBorder !== void 0) rs.knobBorder = patch.knobBorder;
		if (patch.knobBorderAlpha !== void 0) rs.knobBorderAlpha = patch.knobBorderAlpha;
		if (patch.knobBorderWidth !== void 0) rs.knobBorderWidth = patch.knobBorderWidth;
		if (patch.activeKnobFill !== void 0) rs.activeKnobFill = patch.activeKnobFill;
		if (patch.activeKnobAlpha !== void 0) rs.activeKnobAlpha = patch.activeKnobAlpha;
		if (patch.activeKnobBorder !== void 0) rs.activeKnobBorder = patch.activeKnobBorder;
		if (patch.activeKnobBorderAlpha !== void 0) rs.activeKnobBorderAlpha = patch.activeKnobBorderAlpha;
		if (patch.tickColor !== void 0) rs.tickColor = patch.tickColor;
		if (patch.tickAlpha !== void 0) rs.tickAlpha = patch.tickAlpha;
		if (patch.tickActiveColor !== void 0) rs.tickActiveColor = patch.tickActiveColor;
		if (patch.tickActiveBorder !== void 0) rs.tickActiveBorder = patch.tickActiveBorder;
		if (patch.idleAlpha !== void 0) rs.idleAlpha = patch.idleAlpha;
		if (patch.activeAlpha !== void 0) rs.activeAlpha = patch.activeAlpha;
		(_this$basePanel = this.basePanel) === null || _this$basePanel === void 0 || _this$basePanel.setFillStyle(rs.baseFill, rs.baseAlpha).setBorderStyle(rs.baseBorderWidth, rs.baseBorder, rs.baseBorderAlpha);
		(_this$innerRingPanel = this.innerRingPanel) === null || _this$innerRingPanel === void 0 || _this$innerRingPanel.setBorderStyle(1.5, rs.innerRingColor, rs.innerRingAlpha);
		this.syncKnobStyle();
		this.highlightSig = "";
		this.syncTickStyles();
		if (alphaPatched && this.fadeTween) {
			this.fadeTween.cancel();
			this.fadeTween = null;
		}
		if (this.container && !((_this$fadeTween = this.fadeTween) === null || _this$fadeTween === void 0 ? void 0 : _this$fadeTween.active)) {
			const targetAlpha = this.state.active ? rs.activeAlpha : this.enabled ? rs.idleAlpha : 0;
			this.container.setAlpha(targetAlpha);
			this.container.setVisible(this.state.active || this.enabled && rs.idleAlpha > .001);
		}
		this.wakeScene(160);
		return this;
	}
	/** Highlight active cardinal rim ticks (when constructed with `cardinalTicks: true`). */
	setCardinalHighlight(dpad) {
		if (this.destroyed) return this;
		const next = dpad ? {
			up: Boolean(dpad.up),
			down: Boolean(dpad.down),
			left: Boolean(dpad.left),
			right: Boolean(dpad.right)
		} : {
			up: false,
			down: false,
			left: false,
			right: false
		};
		const sig = `${next.up ? 1 : 0}${next.down ? 1 : 0}${next.left ? 1 : 0}${next.right ? 1 : 0}`;
		if (sig === this.highlightSig) return this;
		this.highlightedDpad = next;
		this.highlightSig = sig;
		this.syncTickStyles();
		this.wakeScene(120);
		return this;
	}
	setPosition(x, y) {
		if (this.state.active && this.mode !== "fixed") return this;
		this.state.originX = x;
		this.state.originY = y;
		if (!this.state.active) {
			var _this$container;
			this.state.knobX = x;
			this.state.knobY = y;
			(_this$container = this.container) === null || _this$container === void 0 || _this$container.setPosition(x, y);
		} else {
			var _this$container2;
			this.state.knobX = x + this.state.knobDx;
			this.state.knobY = y + this.state.knobDy;
			(_this$container2 = this.container) === null || _this$container2 === void 0 || _this$container2.setPosition(x, y);
		}
		return this;
	}
	setEnabled(on) {
		const wasEnabled = this.enabled;
		this.enabled = on;
		if (on && wasEnabled) return this;
		if (!on) {
			if (this.state.active) this.release(true);
			else {
				var _this$knobGroup, _this$container3;
				this.stopAnimations();
				(_this$knobGroup = this.knobGroup) === null || _this$knobGroup === void 0 || _this$knobGroup.setPosition(0, 0);
				(_this$container3 = this.container) === null || _this$container3 === void 0 || _this$container3.setVisible(false);
			}
			this.setCardinalHighlight(null);
			return this;
		}
		if (this.container && !this.state.active) {
			var _this$knobGroup2;
			this.stopAnimations();
			(_this$knobGroup2 = this.knobGroup) === null || _this$knobGroup2 === void 0 || _this$knobGroup2.setPosition(0, 0);
			this.syncKnobStyle();
			this.container.setAlpha(this.resolvedStyle.idleAlpha);
			this.container.setVisible(this.resolvedStyle.idleAlpha > .001);
		}
		return this;
	}
	/** Force-release any captured finger and zero the vector. */
	reset() {
		if (this.state.active) this.release(true);
		this.setCardinalHighlight(null);
		return this;
	}
	wakeScene(ms = 220) {
		var _wake, _ref2;
		(_wake = (_ref2 = this.scene).wake) === null || _wake === void 0 || _wake.call(_ref2, ms);
	}
	syncKnobStyle() {
		var _this$knobInnerPanel;
		if (!this.knobPanel) return;
		const rs = this.resolvedStyle;
		const on = this.state.active;
		this.knobPanel.setFillStyle(on ? rs.activeKnobFill : rs.knobFill, on ? rs.activeKnobAlpha : rs.knobAlpha).setBorderStyle(rs.knobBorderWidth, on ? rs.activeKnobBorder : rs.knobBorder, on ? rs.activeKnobBorderAlpha : rs.knobBorderAlpha);
		(_this$knobInnerPanel = this.knobInnerPanel) === null || _this$knobInnerPanel === void 0 || _this$knobInnerPanel.setBorderStyle(1.5, on ? rs.activeKnobBorder : rs.knobBorder, on ? .28 : .16);
	}
	syncTickStyles() {
		if (!this.tickPanels) return;
		const rs = this.resolvedStyle;
		for (let i = 0; i < CARDINAL_DIRS.length; i++) {
			const dir = CARDINAL_DIRS[i];
			const on = this.highlightedDpad[dir];
			const p = this.tickPanels[dir];
			if (on) p.setFillStyle(rs.tickActiveColor, 1).setBorderStyle(1, rs.tickActiveBorder, .9);
			else p.setFillStyle(rs.tickColor, rs.tickAlpha).setBorderStyle(0, rs.tickActiveBorder, 0);
		}
	}
	toScreen(p) {
		const s = this.getScale() || 1;
		return {
			x: p.x / s,
			y: p.y / s
		};
	}
	clampOrigin(x, y) {
		return clampJoystickOrigin(x, y, this.baseRadius + 8, this.getViewport());
	}
	stopAnimations() {
		var _this$fadeTween2, _this$springX, _this$springY;
		(_this$fadeTween2 = this.fadeTween) === null || _this$fadeTween2 === void 0 || _this$fadeTween2.cancel();
		this.fadeTween = null;
		(_this$springX = this.springX) === null || _this$springX === void 0 || _this$springX.cancel();
		this.springX = null;
		(_this$springY = this.springY) === null || _this$springY === void 0 || _this$springY.cancel();
		this.springY = null;
	}
	onPointerDown(p) {
		if (this.destroyed || !this.enabled || this.state.active) return;
		if (this.touchOnly && !p.wasTouch) return;
		if (!p.wasTouch && p.button !== 0) return;
		const pt = this.toScreen(p);
		const vp = this.getViewport();
		if (this.mode === "fixed") {
			if (Math.hypot(pt.x - this.state.originX, pt.y - this.state.originY) > this.captureRadius) return;
		} else if (!isInJoystickZone(this.zone, pt.x, pt.y, vp.w, vp.h)) return;
		if (this.canCapture && !this.canCapture(p, pt.x, pt.y)) return;
		this.stopAnimations();
		this.state.active = true;
		this.state.pointerId = p.id;
		if (this.mode === "floating") {
			const o = this.clampOrigin(pt.x, pt.y);
			this.state.originX = o.x;
			this.state.originY = o.y;
		}
		this.syncKnobStyle();
		this.updateFromPoint(pt.x, pt.y);
		if (this.container) {
			const c = this.container;
			c.setPosition(this.state.originX, this.state.originY);
			c.setVisible(true);
			const tw = this.scene.tweens.to({
				from: c.alpha,
				to: this.resolvedStyle.activeAlpha,
				durationMs: 90,
				ease: "outQuad",
				owner: c,
				onUpdate: (v) => c.setAlpha(v),
				onComplete: () => {
					if (this.fadeTween === tw) this.fadeTween = null;
				}
			});
			this.fadeTween = tw;
		}
		this.wakeScene(220);
		this.emit(this.startListeners);
		this.emit(this.changeListeners);
	}
	onPointerMove(p) {
		if (this.destroyed || !this.state.active || p.id !== this.state.pointerId) return;
		const pt = this.toScreen(p);
		if (this.mode === "floating" && this.follow) {
			const next = pullJoystickOrigin(this.state.originX, this.state.originY, pt.x, pt.y, this.maxTravel + this.followSlack, (x, y) => this.clampOrigin(x, y));
			if (next.originX !== this.state.originX || next.originY !== this.state.originY) {
				var _this$container4;
				this.state.originX = next.originX;
				this.state.originY = next.originY;
				(_this$container4 = this.container) === null || _this$container4 === void 0 || _this$container4.setPosition(next.originX, next.originY);
			}
		}
		this.updateFromPoint(pt.x, pt.y);
		this.wakeScene(160);
		this.emit(this.changeListeners);
	}
	onPointerUp(p) {
		if (this.destroyed || !this.state.active || p.id !== this.state.pointerId) return;
		this.release(false);
	}
	updateFromPoint(px, py) {
		const v = computeJoystickVector(px - this.state.originX, py - this.state.originY, this.maxTravel, this.deadzone);
		this.state.x = v.x;
		this.state.y = v.y;
		this.state.magnitude = v.magnitude;
		this.state.angle = v.angle;
		this.state.rawDistance = v.rawDistance;
		this.state.knobDx = v.knobDx;
		this.state.knobDy = v.knobDy;
		this.state.knobX = this.state.originX + v.knobDx;
		this.state.knobY = this.state.originY + v.knobDy;
		if (this.knobGroup) this.knobGroup.setPosition(v.knobDx, v.knobDy);
	}
	release(immediate) {
		this.state.active = false;
		this.state.pointerId = null;
		this.state.x = 0;
		this.state.y = 0;
		this.state.magnitude = 0;
		this.state.angle = 0;
		this.state.rawDistance = 0;
		this.state.knobDx = 0;
		this.state.knobDy = 0;
		this.state.knobX = this.state.originX;
		this.state.knobY = this.state.originY;
		this.stopAnimations();
		this.syncKnobStyle();
		const idleAlpha = this.resolvedStyle.idleAlpha;
		if (this.container && this.knobGroup) {
			if (immediate) {
				this.knobGroup.setPosition(0, 0);
				this.container.setAlpha(idleAlpha);
				this.container.setVisible(this.enabled && idleAlpha > .001);
			} else {
				const c = this.container;
				const g = this.knobGroup;
				this.springX = this.scene.tweens.spring({
					from: g.x,
					to: 0,
					stiffness: 360,
					damping: 26,
					owner: c,
					onUpdate: (v) => {
						g.x = v;
					}
				});
				this.springY = this.scene.tweens.spring({
					from: g.y,
					to: 0,
					stiffness: 360,
					damping: 26,
					owner: c,
					onUpdate: (v) => {
						g.y = v;
					}
				});
				const targetAlpha = this.enabled ? idleAlpha : 0;
				const tw = this.scene.tweens.to({
					from: c.alpha,
					to: targetAlpha,
					durationMs: 140,
					ease: "outQuad",
					owner: c,
					onUpdate: (v) => c.setAlpha(v),
					onComplete: () => {
						if (this.fadeTween === tw) this.fadeTween = null;
						if (!this.state.active && targetAlpha <= .001 && !this.destroyed) c.setVisible(false);
					}
				});
				this.fadeTween = tw;
				this.wakeScene(420);
			}
		}
		this.emit(this.changeListeners);
		this.emit(this.endListeners);
	}
	emit(listeners) {
		for (const fn of listeners) try {
			fn(this.state);
		} catch (e) {
			console.error("[Stage2D VirtualJoystick]", e);
		}
	}
	teardown(destroyContainer) {
		var _this$scene$input, _this$scene$input2, _this$scene$input3, _this$scene$input4, _this$scene$events;
		if (this.destroyed) return;
		this.destroyed = true;
		this.stopAnimations();
		(_this$scene$input = this.scene.input) === null || _this$scene$input === void 0 || _this$scene$input.off("pointerdown", this.handleDown);
		(_this$scene$input2 = this.scene.input) === null || _this$scene$input2 === void 0 || _this$scene$input2.off("pointermove", this.handleMove);
		(_this$scene$input3 = this.scene.input) === null || _this$scene$input3 === void 0 || _this$scene$input3.off("pointerup", this.handleUp);
		(_this$scene$input4 = this.scene.input) === null || _this$scene$input4 === void 0 || _this$scene$input4.off("pointerupoutside", this.handleUp);
		(_this$scene$events = this.scene.events) === null || _this$scene$events === void 0 || _this$scene$events.off("destroy", this.handleSceneDestroy);
		this.startListeners.clear();
		this.changeListeners.clear();
		this.endListeners.clear();
		if (this.detachContainerDispose) {
			const off = this.detachContainerDispose;
			this.detachContainerDispose = null;
			off();
		}
		if (destroyContainer && this.container && this.container.active) this.container.destroy(true);
	}
	destroy() {
		this.teardown(true);
	}
};
export { VirtualJoystick, clampJoystickOrigin, computeJoystickVector, isInJoystickZone, pullJoystickOrigin, quantizeJoystickDpad };
