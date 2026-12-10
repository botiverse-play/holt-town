import { t as _defineProperty } from "./defineProperty-V_h3eZNW.js";
// src/tooltip.ts
/**
* Pure deterministic tooltip placement solver with right/bottom edge flipping and strict viewport clamping.
* Default placement is bottom-right of the pointer (`pointerX + offsetX`, `pointerY + offsetY`) so the hovered
* item is never occluded; near the right or bottom viewport edge, flips cleanly to the opposite side of the
* pointer/rect before clamping into `[margin, viewport - margin]`.
*/
function computeTooltipPlacement(input) {
	var _input$margin, _input$offsetX, _input$offsetY, _input$rectGap, _input$anchor, _input$targetBounds;
	const tw = Math.max(0, input.tooltipWidth);
	const th = Math.max(0, input.tooltipHeight);
	const vw = Math.max(1, input.viewportWidth);
	const vh = Math.max(1, input.viewportHeight);
	const margin = Math.max(0, (_input$margin = input.margin) !== null && _input$margin !== void 0 ? _input$margin : 8);
	const ox = (_input$offsetX = input.offsetX) !== null && _input$offsetX !== void 0 ? _input$offsetX : 14;
	const oy = (_input$offsetY = input.offsetY) !== null && _input$offsetY !== void 0 ? _input$offsetY : 16;
	const gap = (_input$rectGap = input.rectGap) !== null && _input$rectGap !== void 0 ? _input$rectGap : 8;
	const anchor = (_input$anchor = input.anchor) !== null && _input$anchor !== void 0 ? _input$anchor : "pointer";
	const rect = typeof anchor === "object" && anchor !== null ? anchor : anchor === "target" ? (_input$targetBounds = input.targetBounds) !== null && _input$targetBounds !== void 0 ? _input$targetBounds : null : null;
	let x = 0;
	let y = 0;
	let flippedX = false;
	let flippedY = false;
	if (rect) {
		x = rect.x;
		y = rect.y + rect.height + gap;
		if (y + th > vh - margin) {
			const aboveY = rect.y - gap - th;
			if (aboveY >= margin || aboveY > vh - margin - (y + th)) {
				y = aboveY;
				flippedY = true;
			}
		}
		if (x + tw > vw - margin) {
			x = rect.x + rect.width - tw;
			flippedX = true;
		}
	} else {
		const px = input.pointerX;
		const py = input.pointerY;
		x = px + ox;
		y = py + oy;
		if (x + tw > vw - margin) {
			const leftX = px - ox - tw;
			if (leftX >= margin || px > vw * .5) {
				x = leftX;
				flippedX = true;
			}
		}
		if (y + th > vh - margin) {
			const topY = py - oy - th;
			if (topY >= margin || py > vh * .5) {
				y = topY;
				flippedY = true;
			}
		}
	}
	const maxX = Math.max(margin, vw - margin - tw);
	const maxY = Math.max(margin, vh - margin - th);
	return {
		x: Math.round(Math.max(margin, Math.min(maxX, x))),
		y: Math.round(Math.max(margin, Math.min(maxY, y))),
		flippedX,
		flippedY
	};
}
function isCjkCodePoint(cp) {
	return cp >= 11904 && cp <= 40959 || cp >= 44032 && cp <= 55215 || cp >= 63744 && cp <= 64255 || cp >= 65072 && cp <= 65103 || cp >= 65280 && cp <= 65376 || cp >= 131072 && cp <= 195103;
}
/** Deterministic fallback glyph width estimator when no Canvas2D font rasterizer exists in pure Node tests. */
function createFallbackTextMeasurer(fontSizePx = 13) {
	return (str) => {
		let w = 0;
		for (const ch of str) {
			var _ch$codePointAt;
			const cp = (_ch$codePointAt = ch.codePointAt(0)) !== null && _ch$codePointAt !== void 0 ? _ch$codePointAt : 0;
			if (cp === 32) w += fontSizePx * .32;
			else if (isCjkCodePoint(cp) || cp > 126976) w += fontSizePx * 1;
			else if (cp >= 65 && cp <= 90 || ch === "m" || ch === "w") w += fontSizePx * .66;
			else w += fontSizePx * .55;
		}
		return w;
	};
}
/**
* Wrap mixed CJK & Latin multi-line text to `maxContentWidth` using exact font `measureWidth(str)`.
* Preserves explicit `\n` breaks, keeps Latin words intact at spaces whenever a word fits on its own line,
* and breaks CJK or oversized tokens cleanly at glyph boundaries.
*/
function wrapTooltipText(rawText, maxContentWidth, measureWidth) {
	const normalized = String(rawText !== null && rawText !== void 0 ? rawText : "").replace(/\r\n?/g, "\n");
	if (!normalized) return {
		lines: [],
		maxLineWidth: 0
	};
	const limit = Math.max(16, maxContentWidth);
	const paragraphs = normalized.split("\n");
	const lines = [];
	let maxLineWidth = 0;
	const commitLine = (line) => {
		const trimmedRight = line.replace(/[ \t]+$/g, "");
		lines.push(trimmedRight);
		const w = measureWidth(trimmedRight);
		if (w > maxLineWidth) maxLineWidth = w;
	};
	const tokenize = (para) => {
		const tokens = [];
		let wordBuf = "";
		let spaceBuf = "";
		const flushWord = () => {
			if (wordBuf) {
				tokens.push(wordBuf);
				wordBuf = "";
			}
		};
		const flushSpace = () => {
			if (spaceBuf) {
				tokens.push(spaceBuf);
				spaceBuf = "";
			}
		};
		for (const ch of para) {
			var _ch$codePointAt2;
			const cp = (_ch$codePointAt2 = ch.codePointAt(0)) !== null && _ch$codePointAt2 !== void 0 ? _ch$codePointAt2 : 0;
			if (ch === " " || ch === "	") {
				flushWord();
				spaceBuf += " ";
			} else if (isCjkCodePoint(cp) || cp > 126976) {
				flushSpace();
				flushWord();
				tokens.push(ch);
			} else {
				flushSpace();
				wordBuf += ch;
			}
		}
		flushSpace();
		flushWord();
		return tokens;
	};
	for (let p = 0; p < paragraphs.length; p++) {
		const para = paragraphs[p];
		if (para.length === 0) {
			lines.push("");
			continue;
		}
		const tokens = tokenize(para);
		let current = "";
		for (let i = 0; i < tokens.length; i++) {
			const tok = tokens[i];
			if (!current && tok.trim().length === 0) continue;
			const candidate = current + tok;
			if (measureWidth(candidate) <= limit) {
				current = candidate;
				continue;
			}
			if (current.length > 0) {
				commitLine(current);
				current = "";
				if (tok.trim().length === 0) continue;
			}
			if (measureWidth(tok) > limit) {
				let chunk = "";
				for (const ch of tok) {
					const nextChunk = chunk + ch;
					if (chunk.length > 0 && measureWidth(nextChunk) > limit) {
						commitLine(chunk);
						chunk = ch;
					} else chunk = nextChunk;
				}
				current = chunk;
			} else current = tok;
		}
		if (current.length > 0) commitLine(current);
	}
	return {
		lines,
		maxLineWidth: Math.ceil(maxLineWidth)
	};
}
function getSharedCanvasMeasurer(doc, cssFont, fallbackPx) {
	if (doc && typeof doc.createElement === "function") try {
		var _c$getContext;
		const c = doc.createElement("canvas");
		const ctx = c === null || c === void 0 || (_c$getContext = c.getContext) === null || _c$getContext === void 0 ? void 0 : _c$getContext.call(c, "2d");
		if (ctx && typeof ctx.measureText === "function") {
			ctx.font = cssFont;
			const probe = ctx.measureText("M");
			if (probe && probe.width > 0) return (s) => {
				ctx.font = cssFont;
				return ctx.measureText(s).width;
			};
		}
	} catch {}
	return createFallbackTextMeasurer(fallbackPx);
}
/**
* Engine-level viewport singleton tooltip layer for a Stage `Scene`.
* Automatically hit-tests `DisplayObject`s with `.tooltip` and registered virtual/Flex targets,
* enforces dwell delay (`0.2s` default) + instant leave dismissal, measures & wraps text, flips at viewport
* edges, unifies mouse + gamepad pointers/focus, and exposes `role="tooltip"` + `alt` to `buildSceneDigest`.
*/
var TooltipLayer = class {
	constructor(scene, options = {}) {
		var _options$delayMs, _options$focusDelayMs, _options$maxStepDelta, _options$maxWidth, _options$margin, _options$offsetX, _options$offsetY, _options$padding$x, _options$padding, _options$padding$y, _options$padding2, _options$surfaces, _options$depth, _options$trackId;
		_defineProperty(this, "scene", void 0);
		_defineProperty(this, "container", void 0);
		_defineProperty(this, "panel", void 0);
		_defineProperty(this, "titleText", void 0);
		_defineProperty(this, "bodyText", void 0);
		_defineProperty(this, "delayMs", void 0);
		_defineProperty(this, "focusDelayMs", void 0);
		_defineProperty(this, "maxStepDeltaMs", void 0);
		_defineProperty(this, "maxWidth", void 0);
		_defineProperty(this, "margin", void 0);
		_defineProperty(this, "offsetX", void 0);
		_defineProperty(this, "offsetY", void 0);
		_defineProperty(this, "padX", void 0);
		_defineProperty(this, "padY", void 0);
		_defineProperty(this, "surfaces", void 0);
		_defineProperty(this, "virtualTargets", /* @__PURE__ */ new Map());
		_defineProperty(this, "customChild", null);
		_defineProperty(this, "activeTarget", null);
		_defineProperty(this, "focusTarget", null);
		_defineProperty(this, "pointerX", -1e6);
		_defineProperty(this, "pointerY", -1e6);
		_defineProperty(this, "pointerInside", false);
		_defineProperty(this, "pointerSource", "mouse");
		_defineProperty(this, "dwellMs", 0);
		_defineProperty(this, "_visible", false);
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
		_defineProperty(this, "unbindListeners", []);
		this.scene = scene;
		this.delayMs = Math.max(0, (_options$delayMs = options.delayMs) !== null && _options$delayMs !== void 0 ? _options$delayMs : 200);
		this.focusDelayMs = Math.max(0, (_options$focusDelayMs = options.focusDelayMs) !== null && _options$focusDelayMs !== void 0 ? _options$focusDelayMs : this.delayMs);
		this.maxStepDeltaMs = Math.max(1, (_options$maxStepDelta = options.maxStepDeltaMs) !== null && _options$maxStepDelta !== void 0 ? _options$maxStepDelta : 50);
		this.maxWidth = Math.max(64, (_options$maxWidth = options.maxWidth) !== null && _options$maxWidth !== void 0 ? _options$maxWidth : 260);
		this.margin = Math.max(0, (_options$margin = options.margin) !== null && _options$margin !== void 0 ? _options$margin : 8);
		this.offsetX = (_options$offsetX = options.offsetX) !== null && _options$offsetX !== void 0 ? _options$offsetX : 14;
		this.offsetY = (_options$offsetY = options.offsetY) !== null && _options$offsetY !== void 0 ? _options$offsetY : 16;
		this.padX = Math.max(2, (_options$padding$x = (_options$padding = options.padding) === null || _options$padding === void 0 ? void 0 : _options$padding.x) !== null && _options$padding$x !== void 0 ? _options$padding$x : 10);
		this.padY = Math.max(2, (_options$padding$y = (_options$padding2 = options.padding) === null || _options$padding2 === void 0 ? void 0 : _options$padding2.y) !== null && _options$padding$y !== void 0 ? _options$padding$y : 7);
		this.surfaces = (_options$surfaces = options.surfaces) !== null && _options$surfaces !== void 0 ? _options$surfaces : null;
		const depth = (_options$depth = options.depth) !== null && _options$depth !== void 0 ? _options$depth : 95e4;
		this.container = scene.add.container(0, 0);
		this.container.setScrollFactor(0, 0);
		this.container.setDepth(depth);
		this.container.role = "tooltip";
		this.container.trackId = (_options$trackId = options.trackId) !== null && _options$trackId !== void 0 ? _options$trackId : "ui:tooltip";
		this.container.alt = null;
		this.container.visible = false;
		this.container.active = false;
		this.panel = scene.make.panel(0, 0, 10, 10, {
			fillColor: 725536,
			fillAlpha: .95,
			borderColor: 4674921,
			borderAlpha: .85,
			borderWidth: 1,
			radius: 7,
			...options.panelStyle
		});
		this.panel.setOrigin(0, 0);
		this.titleText = scene.make.text(this.padX, this.padY, "", {
			fontFamily: "system-ui, -apple-system, \"PingFang SC\", sans-serif",
			fontSize: 13,
			fontStyle: "bold",
			color: "#f8fafc",
			lineSpacing: 3,
			...options.titleStyle
		});
		this.titleText.setOrigin(0, 0);
		this.titleText.visible = false;
		this.bodyText = scene.make.text(this.padX, this.padY, "", {
			fontFamily: "system-ui, -apple-system, \"PingFang SC\", sans-serif",
			fontSize: 13,
			color: "#e2e8f0",
			lineSpacing: 3,
			...options.textStyle
		});
		this.bodyText.setOrigin(0, 0);
		this.container.add([
			this.panel,
			this.titleText,
			this.bodyText
		]);
		scene._tooltipLayer = this;
		const inp = scene.input;
		if (inp && typeof inp.on === "function") {
			const onMove = (p) => {
				var _p$event, _p$event2, _p$event3;
				if (p.wasTouch || ((_p$event = p.event) === null || _p$event === void 0 ? void 0 : _p$event.pointerType) === "touch") return;
				if (p.isDown) {
					this.hide();
					return;
				}
				const { dpr } = this.resolveViewportMetrics();
				const src = ((_p$event2 = p.event) === null || _p$event2 === void 0 ? void 0 : _p$event2.pointerType) === "gamepad" || ((_p$event3 = p.event) === null || _p$event3 === void 0 ? void 0 : _p$event3.source) === "gamepad" ? "gamepad" : "mouse";
				this.setPointer(p.x / dpr, p.y / dpr, src);
			};
			const onDown = () => {
				this.hide();
			};
			const onOut = () => {
				this.clearPointer();
			};
			inp.on("pointermove", onMove);
			inp.on("pointerdown", onDown);
			inp.on("gameout", onOut);
			this.unbindListeners.push(() => {
				var _inp$off, _inp$off2, _inp$off3;
				(_inp$off = inp.off) === null || _inp$off === void 0 || _inp$off.call(inp, "pointermove", onMove);
				(_inp$off2 = inp.off) === null || _inp$off2 === void 0 || _inp$off2.call(inp, "pointerdown", onDown);
				(_inp$off3 = inp.off) === null || _inp$off3 === void 0 || _inp$off3.call(inp, "gameout", onOut);
			});
		}
	}
	/** True when the floating tooltip card is currently open on screen. */
	get isVisible() {
		return this._visible;
	}
	/** Current sanitized `alt` text exposed to `buildSceneDigest`, or `null` when hidden. */
	get currentAlt() {
		return this._visible ? this.container.alt : null;
	}
	/** Current screen-space bounding rectangle `[x, y, width, height]` of the tooltip card. */
	get bounds() {
		return {
			x: this.container.x,
			y: this.container.y,
			width: this.container.width,
			height: this.container.height
		};
	}
	/** Configure or update options on an existing scene `TooltipLayer`. */
	configure(options) {
		var _options$padding3, _options$padding4;
		if (options.delayMs !== void 0) this.delayMs = Math.max(0, options.delayMs);
		if (options.focusDelayMs !== void 0) this.focusDelayMs = Math.max(0, options.focusDelayMs);
		if (options.maxStepDeltaMs !== void 0) this.maxStepDeltaMs = Math.max(1, options.maxStepDeltaMs);
		if (options.maxWidth !== void 0) this.maxWidth = Math.max(64, options.maxWidth);
		if (options.margin !== void 0) this.margin = Math.max(0, options.margin);
		if (options.offsetX !== void 0) this.offsetX = options.offsetX;
		if (options.offsetY !== void 0) this.offsetY = options.offsetY;
		if (((_options$padding3 = options.padding) === null || _options$padding3 === void 0 ? void 0 : _options$padding3.x) !== void 0) this.padX = Math.max(2, options.padding.x);
		if (((_options$padding4 = options.padding) === null || _options$padding4 === void 0 ? void 0 : _options$padding4.y) !== void 0) this.padY = Math.max(2, options.padding.y);
		if (options.surfaces !== void 0) this.surfaces = options.surfaces;
		if (options.depth !== void 0) this.container.setDepth(options.depth);
		if (options.trackId !== void 0) this.container.trackId = options.trackId;
		if (options.panelStyle) this.panel.setPanelStyle(options.panelStyle);
		if (options.textStyle) this.bodyText.setStyle(options.textStyle);
		if (options.titleStyle) this.titleText.setStyle(options.titleStyle);
		return this;
	}
	/**
	* Register a virtual hover target (such as a Flexbox node, ECS entity, or projected 3D `Entity` rect).
	* Returns an idempotent disposer that unregisters the target and dismisses its tooltip if currently active.
	*/
	registerTarget(target) {
		this.virtualTargets.set(target.id, target);
		let disposed = false;
		return () => {
			if (disposed) return;
			disposed = true;
			if (this.virtualTargets.get(target.id) === target) {
				var _this$activeTarget;
				this.virtualTargets.delete(target.id);
				if (((_this$activeTarget = this.activeTarget) === null || _this$activeTarget === void 0 ? void 0 : _this$activeTarget.key) === target || this.focusTarget === target) {
					if (this.focusTarget === target) this.focusTarget = null;
					this.hide();
				}
			}
		};
	}
	/**
	* Resolve active HiDPI device-pixel ratio and logical game-viewport dimensions `(width, height)`.
	* When `Camera.configureHiDpi(scale, vw, vh, dpr)` is active, `scale.width / height` hold physical backing pixels
	* (`vw * dpr`, `vh * dpr`) while `scale.logicalWidth / logicalHeight` and `scrollFactor = 0` UI nodes remain in
	* logical game pixels `(vw, vh)`.
	*/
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
	/**
	* Update pointer coordinates in logical game-viewport pixels from either a mouse or a gamepad virtual cursor.
	* (Note: raw `scene.input` `'pointermove'` canvas-pixel samples are divided by `dpr` automatically.)
	* Moving the mouse by > 2 px overrides discrete `setFocusTarget`; moving onto a new target resets dwell
	* and immediately hides any open tooltip from the previous target.
	*/
	setPointer(x, y, source = "mouse") {
		if (this._disposed) return;
		const moved = Math.abs(x - this.pointerX) + Math.abs(y - this.pointerY) > 2;
		this.pointerX = x;
		this.pointerY = y;
		this.pointerInside = true;
		this.pointerSource = source;
		if (moved && this.focusTarget !== null) this.focusTarget = null;
		const hit = this.resolveCurrentCandidate();
		this.applyCandidateTransition(hit);
		if (this._visible && hit) this.renderAndPosition(hit);
	}
	/** Clear pointer presence (e.g. cursor left the game canvas) and immediately dismiss pointer-driven tooltips. */
	clearPointer() {
		this.pointerInside = false;
		if (!this.focusTarget) {
			this.activeTarget = null;
			this.dwellMs = 0;
			this.setVisibleInternal(false);
		}
	}
	/**
	* Drive the tooltip via discrete gamepad D-pad / keyboard UI focus.
	* Passing `null` immediately dismisses any focus-driven tooltip.
	*/
	setFocusTarget(target) {
		if (this._disposed) return;
		this.focusTarget = target;
		if (!target) {
			this.activeTarget = null;
			this.dwellMs = 0;
			this.setVisibleInternal(false);
			return;
		}
		this.pointerSource = "focus";
		const candidate = this.resolveCurrentCandidate();
		this.applyCandidateTransition(candidate);
		if (candidate && this.focusDelayMs === 0) this.openForCandidate(candidate);
	}
	/** Immediately hide any open tooltip and reset the dwell timer. */
	hide() {
		this.activeTarget = null;
		this.dwellMs = 0;
		this.setVisibleInternal(false);
	}
	/**
	* Advance the deterministic dwell timer by `deltaMs` (called automatically each `Scene` update step,
	* and callable directly in headless unit tests).
	*/
	step(deltaMs) {
		if (this._disposed) return;
		const dt = deltaMs > 0 ? Math.min(deltaMs, this.maxStepDeltaMs) : 0;
		const candidate = this.resolveCurrentCandidate();
		if (!candidate) {
			if (this._visible || this.activeTarget) this.hide();
			return;
		}
		if (!this.activeTarget || this.activeTarget.key !== candidate.key) {
			this.applyCandidateTransition(candidate);
			if (!this.activeTarget) return;
		} else {
			this.activeTarget.bounds = candidate.bounds;
			this.activeTarget.tooltip = candidate.tooltip;
		}
		if (!this._visible) {
			this.dwellMs += dt;
			const specPreview = this.evaluateSpec(this.activeTarget);
			if (!specPreview) {
				this.setVisibleInternal(false);
				return;
			}
			const requiredDelay = specPreview.delayMs !== void 0 ? Math.max(0, specPreview.delayMs) : this.pointerSource === "focus" ? this.focusDelayMs : this.delayMs;
			if (this.dwellMs >= requiredDelay) this.openForCandidate(this.activeTarget, specPreview);
		} else this.renderAndPosition(this.activeTarget);
	}
	isSurfaceAllowed(surfaceId, isWorldSpace) {
		if (!this.surfaces) return true;
		if (surfaceId) return !this.surfaces.isBlocked(surfaceId);
		if (isWorldSpace && typeof this.surfaces.isWorldBlocked === "function") return !this.surfaces.isWorldBlocked();
		return true;
	}
	computeDisplayObjectScreenBounds(obj, parentX, parentY, parentSx, parentSy) {
		var _cameras;
		const cam = (_cameras = this.scene.cameras) === null || _cameras === void 0 ? void 0 : _cameras.main;
		const { dpr } = this.resolveViewportMetrics();
		const invDpr = 1 / (dpr || 1);
		if (cam && typeof cam.matrixForScrollFactor === "function") {
			const m = cam.matrixForScrollFactor(obj.scrollFactorX, obj.scrollFactorY, this._tmpCamMat);
			const localX = parentX + obj.x;
			const localY = parentY + obj.y;
			const wx = (localX * m.a + m.tx) * invDpr;
			const wy = (localY * m.d + m.ty) * invDpr;
			const sx = parentSx * obj.scaleX * m.a * invDpr;
			const sy = parentSy * obj.scaleY * m.d * invDpr;
			const w = Math.abs(obj.width * sx);
			const h = Math.abs(obj.height * sy);
			return {
				x: wx - obj.displayOriginX * Math.abs(sx),
				y: wy - obj.displayOriginY * Math.abs(sy),
				width: w,
				height: h
			};
		}
		const scrollX = cam ? (cam.scrollX || 0) * obj.scrollFactorX : 0;
		const scrollY = cam ? (cam.scrollY || 0) * obj.scrollFactorY : 0;
		const zoom = cam && obj.scrollFactorX !== 0 ? (cam.zoom || 1) * invDpr : 1;
		const wx = (parentX + obj.x - scrollX) * zoom;
		const wy = (parentY + obj.y - scrollY) * zoom;
		const sx = parentSx * obj.scaleX * zoom;
		const sy = parentSy * obj.scaleY * zoom;
		const w = Math.abs(obj.width * sx);
		const h = Math.abs(obj.height * sy);
		return {
			x: wx - obj.displayOriginX * Math.abs(sx),
			y: wy - obj.displayOriginY * Math.abs(sy),
			width: w,
			height: h
		};
	}
	resolveFocusCandidate(target) {
		var _vt$surface, _vt$surface2;
		if ("type" in target) {
			const obj = target;
			if (!obj.active || !obj.visible || obj.alpha <= 0 || !obj.tooltip) return null;
			if (obj.uiEl && obj.uiEl.enabled === false) return null;
			if (!this.isSurfaceAllowed(obj.surface, obj.scrollFactorX !== 0 || obj.scrollFactorY !== 0)) return null;
			let px = 0;
			let py = 0;
			let sx = 1;
			let sy = 1;
			let p = obj.parentContainer;
			const chain = [];
			while (p) {
				if (!p.active || !p.visible || p.alpha <= 0) return null;
				chain.push(p);
				p = p.parentContainer;
			}
			for (let i = chain.length - 1; i >= 0; i--) {
				px = px + chain[i].x * sx;
				py = py + chain[i].y * sy;
				sx *= chain[i].scaleX;
				sy *= chain[i].scaleY;
			}
			return {
				key: obj,
				bounds: this.computeDisplayObjectScreenBounds(obj, px, py, sx, sy),
				tooltip: obj.tooltip,
				surface: obj.surface,
				targetRef: obj
			};
		}
		const vt = target;
		if (vt.enabled && !vt.enabled()) return null;
		if (!this.isSurfaceAllowed((_vt$surface = vt.surface) !== null && _vt$surface !== void 0 ? _vt$surface : null, false)) return null;
		const b = typeof vt.bounds === "function" ? vt.bounds() : vt.bounds;
		if (!b || b.width <= 0 || b.height <= 0) return null;
		return {
			key: vt,
			bounds: b,
			tooltip: vt.tooltip,
			surface: (_vt$surface2 = vt.surface) !== null && _vt$surface2 !== void 0 ? _vt$surface2 : null,
			targetRef: vt
		};
	}
	resolveCurrentCandidate() {
		var _ref, _ref2, _displayList$list, _displayList, _sys, _children;
		if (this.focusTarget) return this.resolveFocusCandidate(this.focusTarget);
		if (!this.pointerInside) return null;
		const px = this.pointerX;
		const py = this.pointerY;
		let best = null;
		let bestDepth = -1e400;
		let bestOrder = -1;
		let orderSeq = 0;
		for (const vt of this.virtualTargets.values()) {
			var _vt$surface3;
			const ord = ++orderSeq;
			if (vt.enabled && !vt.enabled()) continue;
			if (!this.isSurfaceAllowed((_vt$surface3 = vt.surface) !== null && _vt$surface3 !== void 0 ? _vt$surface3 : null, false)) continue;
			const b = typeof vt.bounds === "function" ? vt.bounds() : vt.bounds;
			if (!b || b.width <= 0 || b.height <= 0) continue;
			if (px >= b.x && px <= b.x + b.width && py >= b.y && py <= b.y + b.height) {
				var _vt$depth;
				const d = (_vt$depth = vt.depth) !== null && _vt$depth !== void 0 ? _vt$depth : 6e5;
				if (d > bestDepth || d === bestDepth && ord >= bestOrder) {
					var _vt$surface4;
					bestDepth = d;
					bestOrder = ord;
					best = {
						key: vt,
						bounds: b,
						tooltip: vt.tooltip,
						surface: (_vt$surface4 = vt.surface) !== null && _vt$surface4 !== void 0 ? _vt$surface4 : null,
						targetRef: vt
					};
				}
			}
		}
		const walk = (list, parentX, parentY, parentSx, parentSy, inheritedDepth) => {
			for (let i = 0; i < list.length; i++) {
				const obj = list[i];
				if (!obj || obj === this.container || !obj.active || !obj.visible || obj.alpha <= 0) continue;
				if (obj.uiEl && obj.uiEl.enabled === false) continue;
				const effDepth = obj.parentContainer ? inheritedDepth + (obj.zIndex || 0) * .001 : obj.depth || 0;
				if (obj.type === "Container") {
					const c = obj;
					const nx = parentX + c.x * parentSx;
					const ny = parentY + c.y * parentSy;
					const nsx = parentSx * c.scaleX;
					const nsy = parentSy * c.scaleY;
					walk(c.list, nx, ny, nsx, nsy, effDepth);
				}
				if (obj.tooltip) {
					const ord = ++orderSeq;
					const isWorld = obj.scrollFactorX !== 0 || obj.scrollFactorY !== 0;
					if (!this.isSurfaceAllowed(obj.surface, isWorld)) continue;
					const b = this.computeDisplayObjectScreenBounds(obj, parentX, parentY, parentSx, parentSy);
					if (b.width > 0 && b.height > 0 && px >= b.x && px <= b.x + b.width && py >= b.y && py <= b.y + b.height) {
						if (effDepth > bestDepth || effDepth === bestDepth && ord >= bestOrder) {
							bestDepth = effDepth;
							bestOrder = ord;
							best = {
								key: obj,
								bounds: b,
								tooltip: obj.tooltip,
								surface: obj.surface,
								targetRef: obj
							};
						}
					}
				}
			}
		};
		walk((_ref = (_ref2 = (_displayList$list = (_displayList = this.scene._displayList) === null || _displayList === void 0 ? void 0 : _displayList.list) !== null && _displayList$list !== void 0 ? _displayList$list : (_sys = this.scene.sys) === null || _sys === void 0 || (_sys = _sys.displayList) === null || _sys === void 0 ? void 0 : _sys.list) !== null && _ref2 !== void 0 ? _ref2 : (_children = this.scene.children) === null || _children === void 0 ? void 0 : _children.list) !== null && _ref !== void 0 ? _ref : [], 0, 0, 1, 1, 0);
		return best;
	}
	applyCandidateTransition(next) {
		if (!next) {
			if (this.activeTarget || this._visible) {
				this.activeTarget = null;
				this.dwellMs = 0;
				this.setVisibleInternal(false);
			}
			return;
		}
		if (!this.activeTarget || this.activeTarget.key !== next.key) {
			this.activeTarget = next;
			this.dwellMs = 0;
			this.setVisibleInternal(false);
		} else {
			this.activeTarget.bounds = next.bounds;
			this.activeTarget.tooltip = next.tooltip;
		}
	}
	evaluateSpec(cand) {
		const b = cand.bounds;
		const qx = this.pointerSource === "focus" ? b.x + b.width * .5 : this.pointerX;
		const qy = this.pointerSource === "focus" ? b.y + b.height * .5 : this.pointerY;
		const ctx = {
			x: qx,
			y: qy,
			localX: qx - b.x,
			localY: qy - b.y,
			targetBounds: b,
			source: this.pointerSource,
			target: cand.targetRef
		};
		const raw = typeof cand.tooltip === "function" ? cand.tooltip(ctx) : cand.tooltip;
		if (!raw) return null;
		if (typeof raw === "string") {
			const trimmed = raw.trim();
			return trimmed ? { text: trimmed } : null;
		}
		if (!raw.text && !raw.title && !raw.makeCustom) return null;
		return raw;
	}
	destroyCustomChild() {
		if (this.customChild) {
			this.container.remove(this.customChild);
			this.customChild.destroy();
			this.customChild = null;
		}
	}
	setVisibleInternal(vis) {
		if (this._visible === vis && this.container.visible === vis) return;
		this._visible = vis;
		this.container.visible = vis;
		this.container.active = vis;
		if (!vis) {
			this.container.alt = null;
			this.destroyCustomChild();
		}
	}
	openForCandidate(cand, preEvaluated) {
		const ok = this.renderAndPosition(cand, preEvaluated, true);
		this.setVisibleInternal(ok);
	}
	renderAndPosition(cand, preEvaluated, rebuildCustom = false) {
		var _spec$alt, _spec$anchor, _spec$offsetX, _spec$offsetY;
		const spec = preEvaluated !== void 0 ? preEvaluated : this.evaluateSpec(cand);
		if (!spec) {
			this.setVisibleInternal(false);
			return false;
		}
		const b = cand.bounds;
		const qx = this.pointerSource === "focus" ? b.x + b.width * .5 : this.pointerX;
		const qy = this.pointerSource === "focus" ? b.y + b.height * .5 : this.pointerY;
		let cardW = 0;
		let cardH = 0;
		if (spec.makeCustom) {
			if (rebuildCustom || !this.customChild) {
				this.destroyCustomChild();
				const ctx = {
					x: qx,
					y: qy,
					localX: qx - b.x,
					localY: qy - b.y,
					targetBounds: b,
					source: this.pointerSource,
					target: cand.targetRef
				};
				const custom = spec.makeCustom(ctx, this.scene);
				this.customChild = custom;
				this.container.add(custom);
			}
			this.panel.visible = false;
			this.titleText.visible = false;
			this.bodyText.visible = false;
			cardW = Math.max(16, this.customChild.displayWidth || this.customChild.width || 120);
			cardH = Math.max(16, this.customChild.displayHeight || this.customChild.height || 32);
		} else {
			var _spec$maxWidth;
			this.destroyCustomChild();
			this.panel.visible = true;
			const maxCardW = Math.max(64, (_spec$maxWidth = spec.maxWidth) !== null && _spec$maxWidth !== void 0 ? _spec$maxWidth : this.maxWidth);
			const maxContentW = Math.max(32, maxCardW - this.padX * 2);
			const bodyPx = parseFloat(this.bodyText.style.fontSize) || 13;
			const bodyCssFont = `${this.bodyText.style.fontStyle ? this.bodyText.style.fontStyle + " " : ""}${this.bodyText.style.fontSize} ${this.bodyText.style.fontFamily}`;
			const measureBody = getSharedCanvasMeasurer(this.scene.doc, bodyCssFont, bodyPx);
			let contentW = 0;
			let cursorY = this.padY;
			if (spec.title && spec.title.trim().length > 0) {
				const titlePx = parseFloat(this.titleText.style.fontSize) || 13;
				const titleCssFont = `${this.titleText.style.fontStyle ? this.titleText.style.fontStyle + " " : ""}${this.titleText.style.fontSize} ${this.titleText.style.fontFamily}`;
				const measureTitle = getSharedCanvasMeasurer(this.scene.doc, titleCssFont, titlePx);
				const wrappedTitle = wrapTooltipText(spec.title.trim(), maxContentW, measureTitle);
				this.titleText.visible = true;
				this.titleText.setPosition(this.padX, cursorY);
				this.titleText.setText(wrappedTitle.lines.join("\n"));
				contentW = Math.max(contentW, Math.min(maxContentW, Math.max(wrappedTitle.maxLineWidth, this.titleText.width)));
				cursorY += this.titleText.height + 4;
			} else this.titleText.visible = false;
			if (spec.text && spec.text.trim().length > 0) {
				const wrappedBody = wrapTooltipText(spec.text, maxContentW, measureBody);
				this.bodyText.visible = true;
				this.bodyText.setPosition(this.padX, cursorY);
				this.bodyText.setText(wrappedBody.lines.join("\n"));
				contentW = Math.max(contentW, Math.min(maxContentW, Math.max(wrappedBody.maxLineWidth, this.bodyText.width)));
				cursorY += this.bodyText.height;
			} else this.bodyText.visible = false;
			cardW = Math.min(maxCardW, Math.ceil(contentW + this.padX * 2));
			cardH = Math.ceil(cursorY + this.padY);
			this.panel.width = cardW;
			this.panel.height = cardH;
		}
		this.container.width = cardW;
		this.container.height = cardH;
		this.container.originX = 0;
		this.container.originY = 0;
		const rawAlt = (_spec$alt = spec.alt) !== null && _spec$alt !== void 0 ? _spec$alt : spec.title && spec.text ? `${spec.title}: ${spec.text}` : spec.title || spec.text || "tooltip";
		this.container.alt = rawAlt.replace(/\s+/g, " ").trim();
		this.container.role = "tooltip";
		const { width: vw, height: vh } = this.resolveViewportMetrics();
		const effectiveAnchor = (_spec$anchor = spec.anchor) !== null && _spec$anchor !== void 0 ? _spec$anchor : this.pointerSource === "focus" ? "target" : "pointer";
		const placed = computeTooltipPlacement({
			tooltipWidth: cardW,
			tooltipHeight: cardH,
			viewportWidth: vw,
			viewportHeight: vh,
			pointerX: qx,
			pointerY: qy,
			anchor: effectiveAnchor,
			targetBounds: b,
			offsetX: (_spec$offsetX = spec.offsetX) !== null && _spec$offsetX !== void 0 ? _spec$offsetX : this.offsetX,
			offsetY: (_spec$offsetY = spec.offsetY) !== null && _spec$offsetY !== void 0 ? _spec$offsetY : this.offsetY,
			margin: this.margin
		});
		this.container.setPosition(placed.x, placed.y);
		return true;
	}
	destroy() {
		if (this._disposed) return;
		this._disposed = true;
		for (let i = 0; i < this.unbindListeners.length; i++) this.unbindListeners[i]();
		this.unbindListeners.length = 0;
		this.virtualTargets.clear();
		this.destroyCustomChild();
		if (this.scene._tooltipLayer === this) this.scene._tooltipLayer = null;
		this.container.destroy();
	}
};
/**
* Mount (or retrieve & reconfigure) the singleton engine `TooltipLayer` on `scene`.
* Calling `mountTooltipLayer` multiple times on the same `Scene` reuses the single top-level layer.
*/
function mountTooltipLayer(scene, options = {}) {
	const existing = scene._tooltipLayer;
	if (existing) return existing.configure(options);
	return new TooltipLayer(scene, options);
}
export { TooltipLayer, computeTooltipPlacement, createFallbackTextMeasurer, mountTooltipLayer, wrapTooltipText };
