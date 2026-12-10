import { sanitizeTrackToken } from "./trace.js";
import { t as _defineProperty } from "./defineProperty-V_h3eZNW.js";
// src/kernel-core.ts
const GAMEPAD_TOKEN_ALIASES = {
	PADA: "PAD_A",
	GAMEPADA: "PAD_A",
	PADSOUTH: "PAD_A",
	GAMEPADSOUTH: "PAD_A",
	PADB: "PAD_B",
	GAMEPADB: "PAD_B",
	PADEAST: "PAD_B",
	GAMEPADEAST: "PAD_B",
	PADX: "PAD_X",
	GAMEPADX: "PAD_X",
	PADWEST: "PAD_X",
	GAMEPADWEST: "PAD_X",
	PADY: "PAD_Y",
	GAMEPADY: "PAD_Y",
	PADNORTH: "PAD_Y",
	GAMEPADNORTH: "PAD_Y",
	PADLB: "PAD_LB",
	PADL1: "PAD_LB",
	GAMEPADLB: "PAD_LB",
	GAMEPADL1: "PAD_LB",
	PADLEFTSHOULDER: "PAD_LB",
	PADRB: "PAD_RB",
	PADR1: "PAD_RB",
	GAMEPADRB: "PAD_RB",
	GAMEPADR1: "PAD_RB",
	PADRIGHTSHOULDER: "PAD_RB",
	PADLT: "PAD_LT",
	PADL2: "PAD_LT",
	GAMEPADLT: "PAD_LT",
	GAMEPADL2: "PAD_LT",
	PADLEFTTRIGGER: "PAD_LT",
	PADRT: "PAD_RT",
	PADR2: "PAD_RT",
	GAMEPADRT: "PAD_RT",
	GAMEPADR2: "PAD_RT",
	PADRIGHTTRIGGER: "PAD_RT",
	PADBACK: "PAD_BACK",
	PADSELECT: "PAD_BACK",
	GAMEPADBACK: "PAD_BACK",
	GAMEPADSELECT: "PAD_BACK",
	PADSTART: "PAD_START",
	PADMENU: "PAD_START",
	GAMEPADSTART: "PAD_START",
	GAMEPADMENU: "PAD_START",
	PADLS: "PAD_LS",
	PADL3: "PAD_LS",
	GAMEPADLS: "PAD_LS",
	GAMEPADL3: "PAD_LS",
	PADR3: "PAD_RS",
	PADRS: "PAD_RS",
	GAMEPADRS: "PAD_RS",
	GAMEPADR3: "PAD_RS",
	PADUP: "PAD_UP",
	PADDPADUP: "PAD_UP",
	GAMEPADUP: "PAD_UP",
	GAMEPADDPADUP: "PAD_UP",
	PADDOWN: "PAD_DOWN",
	PADDPADDOWN: "PAD_DOWN",
	GAMEPADDOWN: "PAD_DOWN",
	GAMEPADDPADDOWN: "PAD_DOWN",
	PADLEFT: "PAD_LEFT",
	PADDPADLEFT: "PAD_LEFT",
	GAMEPADLEFT: "PAD_LEFT",
	GAMEPADDPADLEFT: "PAD_LEFT",
	PADRIGHT: "PAD_RIGHT",
	PADDPADRIGHT: "PAD_RIGHT",
	GAMEPADRIGHT: "PAD_RIGHT",
	GAMEPADDPADRIGHT: "PAD_RIGHT",
	PADGUIDE: "PAD_GUIDE",
	PADHOME: "PAD_GUIDE",
	GAMEPADGUIDE: "PAD_GUIDE",
	GAMEPADHOME: "PAD_GUIDE",
	PADLEFTSTICKUP: "PAD_LS_UP",
	PADLSUP: "PAD_LS_UP",
	GAMEPADLEFTSTICKUP: "PAD_LS_UP",
	PADLEFTSTICKDOWN: "PAD_LS_DOWN",
	PADLSDOWN: "PAD_LS_DOWN",
	GAMEPADLEFTSTICKDOWN: "PAD_LS_DOWN",
	PADLEFTSTICKLEFT: "PAD_LS_LEFT",
	PADLSLEFT: "PAD_LS_LEFT",
	GAMEPADLEFTSTICKLEFT: "PAD_LS_LEFT",
	PADLEFTSTICKRIGHT: "PAD_LS_RIGHT",
	PADLSRIGHT: "PAD_LS_RIGHT",
	GAMEPADLEFTSTICKRIGHT: "PAD_LS_RIGHT",
	PADRIGHTSTICKUP: "PAD_RS_UP",
	PADRSUP: "PAD_RS_UP",
	GAMEPADRIGHTSTICKUP: "PAD_RS_UP",
	PADRIGHTSTICKDOWN: "PAD_RS_DOWN",
	PADRSDOWN: "PAD_RS_DOWN",
	GAMEPADRIGHTSTICKDOWN: "PAD_RS_DOWN",
	PADRIGHTSTICKLEFT: "PAD_RS_LEFT",
	PADRSLEFT: "PAD_RS_LEFT",
	GAMEPADRIGHTSTICKLEFT: "PAD_RS_LEFT",
	PADRIGHTSTICKRIGHT: "PAD_RS_RIGHT",
	PADRSRIGHT: "PAD_RS_RIGHT",
	GAMEPADRIGHTSTICKRIGHT: "PAD_RS_RIGHT"
};
/** Normalize a human-readable gamepad action token (`'PadA'`, `'GamepadRT'`, `'PadLeftStickUp'`) or return `null` if it is a keyboard code. */
function normalizeGamepadBindingToken(token) {
	var _GAMEPAD_TOKEN_ALIASE;
	if (!token) return null;
	const compact = token.trim().toUpperCase().replace(/[\s:_-]+/g, "");
	return (_GAMEPAD_TOKEN_ALIASE = GAMEPAD_TOKEN_ALIASES[compact]) !== null && _GAMEPAD_TOKEN_ALIASE !== void 0 ? _GAMEPAD_TOKEN_ALIASE : null;
}
/** Detect controller glyph family (`xbox`, `playstation`, `nintendo`, `steam-deck`, `generic`) from a W3C or SDL3 controller ID string. */
function detectGamepadGlyphProfile(gamepadId) {
	if (!gamepadId) return "xbox";
	const s = gamepadId.toLowerCase();
	if (s.includes("28de") || s.includes("steam deck") || s.includes("steam controller") || s.includes("neptune")) return "steam-deck";
	if (s.includes("054c") || s.includes("dualsense") || s.includes("dualshock") || s.includes("playstation") || s.includes("ps5") || s.includes("ps4")) return "playstation";
	if (s.includes("057e") || s.includes("nintendo") || s.includes("joy-con") || s.includes("pro controller") || s.includes("switch")) return "nintendo";
	if (s.includes("045e") || s.includes("xbox") || s.includes("xinput")) return "xbox";
	return "generic";
}
/** Format a canonical gamepad token into an on-screen glyph or button label for the active controller family. */
function formatGamepadTokenPrompt(token, profile = "xbox", style = "label") {
	if (profile === "playstation") switch (token) {
		case "PAD_A": return style === "symbol" ? "✕" : "Cross";
		case "PAD_B": return style === "symbol" ? "○" : "Circle";
		case "PAD_X": return style === "symbol" ? "□" : "Square";
		case "PAD_Y": return style === "symbol" ? "△" : "Triangle";
		case "PAD_LB": return "L1";
		case "PAD_RB": return "R1";
		case "PAD_LT": return "L2";
		case "PAD_RT": return "R2";
		case "PAD_BACK": return "Create";
		case "PAD_START": return "Options";
		case "PAD_LS": return "L3";
		case "PAD_RS": return "R3";
		case "PAD_GUIDE": return "PS";
	}
	else if (profile === "nintendo") switch (token) {
		case "PAD_A": return "B";
		case "PAD_B": return "A";
		case "PAD_X": return "Y";
		case "PAD_Y": return "X";
		case "PAD_LB": return "L";
		case "PAD_RB": return "R";
		case "PAD_LT": return "ZL";
		case "PAD_RT": return "ZR";
		case "PAD_BACK": return "-";
		case "PAD_START": return "+";
		case "PAD_LS": return "LS";
		case "PAD_RS": return "RS";
		case "PAD_GUIDE": return "Home";
	}
	switch (token) {
		case "PAD_A": return "A";
		case "PAD_B": return "B";
		case "PAD_X": return "X";
		case "PAD_Y": return "Y";
		case "PAD_LB": return "LB";
		case "PAD_RB": return "RB";
		case "PAD_LT": return "LT";
		case "PAD_RT": return "RT";
		case "PAD_BACK": return profile === "steam-deck" ? "View" : "Back";
		case "PAD_START": return profile === "steam-deck" ? "Menu" : "Start";
		case "PAD_LS": return "LS";
		case "PAD_RS": return "RS";
		case "PAD_UP": return style === "symbol" ? "↑" : "D-Up";
		case "PAD_DOWN": return style === "symbol" ? "↓" : "D-Down";
		case "PAD_LEFT": return style === "symbol" ? "←" : "D-Left";
		case "PAD_RIGHT": return style === "symbol" ? "→" : "D-Right";
		case "PAD_GUIDE": return profile === "steam-deck" ? "STEAM" : "Guide";
		case "PAD_LS_UP":
		case "PAD_LS_DOWN":
		case "PAD_LS_LEFT":
		case "PAD_LS_RIGHT": return "L-Stick";
		case "PAD_RS_UP":
		case "PAD_RS_DOWN":
		case "PAD_RS_LEFT":
		case "PAD_RS_RIGHT": return "R-Stick";
	}
}
function formatKeyboardCodePrompt(code) {
	const raw = code.trim();
	if (!raw) return "";
	const up = raw.toUpperCase();
	if (up === " " || up === "SPACE") return "Space";
	if (up === "ESCAPE" || up === "ESC") return "Esc";
	if (up === "ENTER" || up === "RETURN") return "Enter";
	if (up === "TAB") return "Tab";
	if (up === "SHIFTLEFT" || up === "SHIFTRIGHT" || up === "SHIFT") return "Shift";
	if (up === "CONTROLLEFT" || up === "CONTROLRIGHT" || up === "CTRL") return "Ctrl";
	if (up === "ALTLEFT" || up === "ALTRIGHT" || up === "ALT") return "Alt";
	if (up === "ARROWUP") return "↑";
	if (up === "ARROWDOWN") return "↓";
	if (up === "ARROWLEFT") return "←";
	if (up === "ARROWRIGHT") return "→";
	if (up.startsWith("KEY") && up.length === 4) return up.slice(3);
	if (up.startsWith("DIGIT") && up.length === 6) return up.slice(5);
	return raw;
}
/**
* Semantic action map binding logical game verbs (`'attack'`, `'interact'`, `'moveLeft'`)
* uniformly across keyboard key codes and standard gamepad buttons/axes.
*/
var ActionMap = class {
	constructor(game) {
		_defineProperty(this, "bindings", /* @__PURE__ */ new Map());
		_defineProperty(this, "game", void 0);
		_defineProperty(this, "gamepadSource", null);
		this.game = game;
	}
	/** @internal Attached by `StageKernel.setGamepadSource`. */
	_setGamepadSource(source) {
		this.gamepadSource = source;
	}
	bind(action, codes) {
		this.bindings.set(action, [...codes]);
		return this;
	}
	unbind(action) {
		this.bindings.delete(action);
		return this;
	}
	codesFor(action) {
		var _this$bindings$get;
		return (_this$bindings$get = this.bindings.get(action)) !== null && _this$bindings$get !== void 0 ? _this$bindings$get : [];
	}
	tokenDown(rawCode) {
		var _this$game$input;
		const padToken = normalizeGamepadBindingToken(rawCode);
		if (padToken) return this.gamepadSource ? this.gamepadSource.isDown(padToken) : false;
		return Boolean((_this$game$input = this.game.input) === null || _this$game$input === void 0 || (_this$game$input = _this$game$input.keyboard) === null || _this$game$input === void 0 ? void 0 : _this$game$input.isDown(rawCode));
	}
	tokenValue(rawCode) {
		var _this$game$input2;
		const padToken = normalizeGamepadBindingToken(rawCode);
		if (padToken) return this.gamepadSource ? Math.max(0, Math.min(1, this.gamepadSource.value(padToken))) : 0;
		return ((_this$game$input2 = this.game.input) === null || _this$game$input2 === void 0 || (_this$game$input2 = _this$game$input2.keyboard) === null || _this$game$input2 === void 0 ? void 0 : _this$game$input2.isDown(rawCode)) ? 1 : 0;
	}
	isDown(action) {
		const codes = this.bindings.get(action);
		if (!codes) return false;
		for (let i = 0; i < codes.length; i++) if (this.tokenDown(codes[i])) return true;
		return false;
	}
	justPressed(action) {
		var _this$game$input3;
		const codes = this.bindings.get(action);
		if (!codes) return false;
		const kb = (_this$game$input3 = this.game.input) === null || _this$game$input3 === void 0 ? void 0 : _this$game$input3.keyboard;
		const pad = this.gamepadSource;
		for (let i = 0; i < codes.length; i++) {
			const c = codes[i];
			const padToken = normalizeGamepadBindingToken(c);
			if (padToken) {
				if (pad === null || pad === void 0 ? void 0 : pad.justPressed(padToken)) return true;
			} else if (kb === null || kb === void 0 ? void 0 : kb.justPressed(c)) return true;
		}
		return false;
	}
	justReleased(action) {
		var _this$game$input4;
		const codes = this.bindings.get(action);
		if (!codes) return false;
		const kb = (_this$game$input4 = this.game.input) === null || _this$game$input4 === void 0 ? void 0 : _this$game$input4.keyboard;
		const pad = this.gamepadSource;
		for (let i = 0; i < codes.length; i++) {
			const c = codes[i];
			const padToken = normalizeGamepadBindingToken(c);
			if (padToken) {
				if (pad === null || pad === void 0 ? void 0 : pad.justReleased(padToken)) return true;
			} else if (kb === null || kb === void 0 ? void 0 : kb.justReleased(c)) return true;
		}
		return false;
	}
	/** Continuous analog `[0..1]` strength of `action` (max of held keyboard `1.0` and analog stick/trigger travel). */
	value(actionOrCode) {
		const codes = this.bindings.get(actionOrCode);
		if (!codes) return this.tokenValue(actionOrCode);
		let best = 0;
		for (let i = 0; i < codes.length; i++) {
			const v = this.tokenValue(codes[i]);
			if (v > best) best = v;
			if (best >= 1) return 1;
		}
		return best;
	}
	/** Compute signed `[-1..+1]` continuous or digital axis from negative/positive action names or tokens. */
	axis(negativeActionOrCode, positiveActionOrCode) {
		const neg = this.value(negativeActionOrCode);
		const pos = this.value(positiveActionOrCode);
		return Math.max(-1, Math.min(1, pos - neg));
	}
	/** Compute unit-clamped (`hypot <= 1`) 2D movement vector combining WASD/Arrows and radial-deadzone analog sticks. */
	vector(leftActionOrCode, rightActionOrCode, upActionOrCode, downActionOrCode) {
		const x = this.axis(leftActionOrCode, rightActionOrCode);
		const y = this.axis(upActionOrCode, downActionOrCode);
		const m = Math.hypot(x, y);
		if (m > 1) return {
			x: x / m,
			y: y / m
		};
		return {
			x,
			y
		};
	}
	/**
	* Resolve the live UI key/button prompt label for `action` matching `kernel.activeInputDevice`
	* and the connected controller family (`Xbox`, `PlayStation`, `Nintendo Switch`, `Steam Deck`).
	*/
	promptFor(action, options = {}) {
		var _ref, _options$device, _ref2, _options$profile, _options$style;
		const codes = this.bindings.get(action);
		if (!codes || codes.length === 0) return "";
		const kernel = this.game.kernel;
		const device = (_ref = (_options$device = options.device) !== null && _options$device !== void 0 ? _options$device : kernel === null || kernel === void 0 ? void 0 : kernel.activeInputDevice) !== null && _ref !== void 0 ? _ref : "keyboard-mouse";
		const profile = (_ref2 = (_options$profile = options.profile) !== null && _options$profile !== void 0 ? _options$profile : kernel === null || kernel === void 0 ? void 0 : kernel.gamepadProfile) !== null && _ref2 !== void 0 ? _ref2 : "xbox";
		const style = (_options$style = options.style) !== null && _options$style !== void 0 ? _options$style : "label";
		if (device === "gamepad") for (let i = 0; i < codes.length; i++) {
			const pt = normalizeGamepadBindingToken(codes[i]);
			if (pt) return formatGamepadTokenPrompt(pt, profile, style);
		}
		for (let i = 0; i < codes.length; i++) if (!normalizeGamepadBindingToken(codes[i])) return formatKeyboardCodePrompt(codes[i]);
		const firstPad = normalizeGamepadBindingToken(codes[0]);
		return firstPad ? formatGamepadTokenPrompt(firstPad, profile, style) : formatKeyboardCodePrompt(codes[0]);
	}
};
var StageKernel = class {
	constructor(game) {
		_defineProperty(this, "game", void 0);
		_defineProperty(this, "actions", void 0);
		_defineProperty(this, "plugins", /* @__PURE__ */ new Map());
		_defineProperty(this, "pluginOrder", []);
		_defineProperty(this, "providers", /* @__PURE__ */ new Map());
		_defineProperty(this, "providerOrder", []);
		_defineProperty(this, "inputListeners", []);
		_defineProperty(this, "deviceListeners", []);
		_defineProperty(this, "domTeardowns", []);
		_defineProperty(this, "inputGuard", null);
		_defineProperty(this, "boundCatalog", null);
		_defineProperty(this, "_gamepadSource", null);
		_defineProperty(this, "_deviceState", {
			device: "keyboard-mouse",
			gamepadProfile: "xbox",
			gamepadId: null,
			changedAtMs: 0
		});
		_defineProperty(this, "_mouseSwitchThresholdPx", 6);
		_defineProperty(this, "_mouseAnchorX", null);
		_defineProperty(this, "_mouseAnchorY", null);
		_defineProperty(this, "disposed", false);
		this.game = game;
		this.actions = new ActionMap(game);
		this._attachDomDeviceTracker();
	}
	/** Currently active primary input device (`'keyboard-mouse' | 'gamepad' | 'touch'`). */
	get activeInputDevice() {
		return this._deviceState.device;
	}
	/** Detected glyph profile of the active or most recently active gamepad (`'xbox' | 'playstation' | 'nintendo' | 'steam-deck' | 'generic'`). */
	get gamepadProfile() {
		return this._deviceState.gamepadProfile;
	}
	/** Full snapshot of active input device & controller family metadata. */
	get inputDeviceState() {
		return this._deviceState;
	}
	/** Minimum mouse movement distance in pixels required to reclaim active input from `'gamepad'` or `'touch'` (`default = 6`). */
	get mouseSwitchThresholdPx() {
		return this._mouseSwitchThresholdPx;
	}
	/** Configure anti-jitter pixel hysteresis before mouse movement switches `activeInputDevice` back from `'gamepad'`. */
	setMouseSwitchThreshold(px) {
		this._mouseSwitchThresholdPx = Math.max(0, Number.isFinite(px) ? px : 6);
		return this;
	}
	/** Register or clear the active `GamepadActionSource` feeding `kernel.actions`. */
	setGamepadSource(source) {
		this._gamepadSource = source;
		this.actions._setGamepadSource(source);
		return this;
	}
	get gamepadSource() {
		return this._gamepadSource;
	}
	/** Subscribe to real-time `activeInputDevice` or `gamepadProfile` transitions; returns an unsubscribe function. */
	onInputDeviceChange(listener) {
		this.deviceListeners.push(listener);
		return () => {
			const idx = this.deviceListeners.indexOf(listener);
			if (idx >= 0) this.deviceListeners.splice(idx, 1);
		};
	}
	/**
	* Transition `activeInputDevice` (and optional `gamepadId` / `gamepadProfile`) when user input arrives.
	* Returns `true` when either `device` or `gamepadProfile` changed.
	*/
	notifyInputDevice(device, meta) {
		var _meta$gamepadProfile, _this$game$clock$simT, _this$game;
		if (this.disposed) return false;
		const prev = this._deviceState;
		const nextGamepadId = (meta === null || meta === void 0 ? void 0 : meta.gamepadId) !== void 0 ? meta.gamepadId : prev.gamepadId;
		const nextProfile = (_meta$gamepadProfile = meta === null || meta === void 0 ? void 0 : meta.gamepadProfile) !== null && _meta$gamepadProfile !== void 0 ? _meta$gamepadProfile : (meta === null || meta === void 0 ? void 0 : meta.gamepadId) ? detectGamepadGlyphProfile(meta.gamepadId) : prev.gamepadProfile;
		if (device !== "keyboard-mouse") {
			this._mouseAnchorX = null;
			this._mouseAnchorY = null;
		}
		if (prev.device === device && prev.gamepadProfile === nextProfile && prev.gamepadId === nextGamepadId) return false;
		const changed = prev.device !== device || prev.gamepadProfile !== nextProfile;
		const next = {
			device,
			gamepadProfile: nextProfile,
			gamepadId: nextGamepadId,
			changedAtMs: (_this$game$clock$simT = (_this$game = this.game) === null || _this$game === void 0 || (_this$game = _this$game.clock) === null || _this$game === void 0 ? void 0 : _this$game.simTimeMs) !== null && _this$game$clock$simT !== void 0 ? _this$game$clock$simT : 0
		};
		this._deviceState = next;
		if (changed) {
			var _this$game2;
			for (let i = 0; i < this.deviceListeners.length; i++) this.deviceListeners[i](next, prev);
			(_this$game2 = this.game) === null || _this$game2 === void 0 || (_this$game2 = _this$game2.events) === null || _this$game2 === void 0 || _this$game2.emit("inputdevicechanged", next, prev);
		}
		return changed;
	}
	_handleMouseMoveHysteresis(x, y) {
		if (this._deviceState.device === "keyboard-mouse") return;
		if (this._mouseAnchorX === null || this._mouseAnchorY === null) {
			this._mouseAnchorX = x;
			this._mouseAnchorY = y;
			if (this._mouseSwitchThresholdPx <= 0) this.notifyInputDevice("keyboard-mouse");
			return;
		}
		if (Math.hypot(x - this._mouseAnchorX, y - this._mouseAnchorY) >= this._mouseSwitchThresholdPx) {
			this._mouseAnchorX = x;
			this._mouseAnchorY = y;
			this.notifyInputDevice("keyboard-mouse");
		}
	}
	_attachDomDeviceTracker() {
		var _this$game3;
		const inp = (_this$game3 = this.game) === null || _this$game3 === void 0 ? void 0 : _this$game3.input;
		if (!inp || typeof inp.on !== "function") return;
		const isPadPointer = (p) => {
			var _p$event, _p$event2;
			return (p === null || p === void 0 || (_p$event = p.event) === null || _p$event === void 0 ? void 0 : _p$event.pointerType) === "gamepad" || (p === null || p === void 0 || (_p$event2 = p.event) === null || _p$event2 === void 0 ? void 0 : _p$event2.source) === "gamepad";
		};
		const isTouchPointer = (p) => {
			var _p$event3, _p$event4;
			return Boolean((p === null || p === void 0 ? void 0 : p.wasTouch) || (p === null || p === void 0 || (_p$event3 = p.event) === null || _p$event3 === void 0 ? void 0 : _p$event3.pointerType) === "touch" || (p === null || p === void 0 || (_p$event4 = p.event) === null || _p$event4 === void 0 ? void 0 : _p$event4.source) === "touch");
		};
		const onPointerDown = (p) => {
			if (isPadPointer(p)) this.notifyInputDevice("gamepad");
			else if (isTouchPointer(p)) this.notifyInputDevice("touch");
			else {
				var _p$x, _p$y;
				this._mouseAnchorX = (_p$x = p === null || p === void 0 ? void 0 : p.x) !== null && _p$x !== void 0 ? _p$x : 0;
				this._mouseAnchorY = (_p$y = p === null || p === void 0 ? void 0 : p.y) !== null && _p$y !== void 0 ? _p$y : 0;
				this.notifyInputDevice("keyboard-mouse");
			}
		};
		const onPointerMove = (p) => {
			var _this$game4, _this$game4$getPrimar, _p$x2, _p$y2;
			if (isPadPointer(p)) return;
			if (isTouchPointer(p)) {
				if (p === null || p === void 0 ? void 0 : p.isDown) this.notifyInputDevice("touch");
				return;
			}
			const cam = (_this$game4 = this.game) === null || _this$game4 === void 0 || (_this$game4 = _this$game4.scene) === null || _this$game4 === void 0 || (_this$game4$getPrimar = _this$game4.getPrimaryCamera) === null || _this$game4$getPrimar === void 0 ? void 0 : _this$game4$getPrimar.call(_this$game4);
			const dpr = typeof (cam === null || cam === void 0 ? void 0 : cam.dpr) === "number" && cam.dpr > 0 ? cam.dpr : 1;
			this._handleMouseMoveHysteresis(((_p$x2 = p === null || p === void 0 ? void 0 : p.x) !== null && _p$x2 !== void 0 ? _p$x2 : 0) / dpr, ((_p$y2 = p === null || p === void 0 ? void 0 : p.y) !== null && _p$y2 !== void 0 ? _p$y2 : 0) / dpr);
		};
		const onWheel = () => {
			this.notifyInputDevice("keyboard-mouse");
		};
		inp.on("pointerdown", onPointerDown);
		inp.on("pointermove", onPointerMove);
		inp.on("wheel", onWheel);
		this.domTeardowns.push(() => {
			var _inp$off, _inp$off2, _inp$off3;
			(_inp$off = inp.off) === null || _inp$off === void 0 || _inp$off.call(inp, "pointerdown", onPointerDown);
			(_inp$off2 = inp.off) === null || _inp$off2 === void 0 || _inp$off2.call(inp, "pointermove", onPointerMove);
			(_inp$off3 = inp.off) === null || _inp$off3 === void 0 || _inp$off3.call(inp, "wheel", onWheel);
		});
		const kb = inp.keyboard;
		if (kb && typeof kb.on === "function") {
			const onKeyDown = (e) => {
				if ((e === null || e === void 0 ? void 0 : e.source) === "gamepad") return;
				this.notifyInputDevice("keyboard-mouse");
			};
			kb.on("keydown", onKeyDown);
			this.domTeardowns.push(() => {
				var _kb$off;
				(_kb$off = kb.off) === null || _kb$off === void 0 || _kb$off.call(kb, "keydown", onKeyDown);
			});
		}
	}
	/** Optional input barrier predicate (e.g. `() => !surfaces.isWorldBlocked()`). */
	setInputGuard(guard) {
		this.inputGuard = guard;
		return this;
	}
	/** Bind a `WorldCatalogRuntime` so Vite/Bun HMR or AI balance harnesses can hot-reload via `kernel.reloadCatalog()`. */
	bindCatalog(catalogRuntime) {
		this.boundCatalog = catalogRuntime;
		return this;
	}
	/** Hot-reload the bound `WorldCatalogRuntime` in-place without resetting live scene/world state! */
	reloadCatalog(nextCatalog) {
		if (!this.boundCatalog) throw new Error("StageKernel.reloadCatalog: no WorldCatalogRuntime bound (call kernel.bindCatalog(runtime) first)");
		const diff = this.boundCatalog.reload(nextCatalog);
		this.game.events.emit("catalogreloaded", diff, this.boundCatalog.catalog);
		return diff;
	}
	/** Subscribe to every normalized `StageInputEvent` flowing through the kernel (used by recorders/mods). */
	onInput(listener) {
		this.inputListeners.push(listener);
		return () => {
			const idx = this.inputListeners.indexOf(listener);
			if (idx >= 0) this.inputListeners.splice(idx, 1);
		};
	}
	/** Mount a `StagePlugin` (idempotent per `plugin.id`; LIFO-disposed on `remove` or `game.destroy()`). */
	use(plugin) {
		if (this.disposed) return plugin;
		if (this.plugins.has(plugin.id)) this.removePlugin(plugin.id);
		let teardown = null;
		if (typeof plugin.setup === "function") {
			const res = plugin.setup(this);
			if (typeof res === "function") teardown = res;
		}
		const entry = {
			plugin,
			teardown
		};
		this.plugins.set(plugin.id, entry);
		this.pluginOrder.push(entry);
		return plugin;
	}
	getPlugin(id) {
		var _ref3, _this$plugins$get;
		return (_ref3 = (_this$plugins$get = this.plugins.get(id)) === null || _this$plugins$get === void 0 ? void 0 : _this$plugins$get.plugin) !== null && _ref3 !== void 0 ? _ref3 : null;
	}
	removePlugin(id) {
		const entry = this.plugins.get(id);
		if (!entry) return false;
		this.plugins.delete(id);
		const idx = this.pluginOrder.indexOf(entry);
		if (idx >= 0) this.pluginOrder.splice(idx, 1);
		try {
			var _entry$teardown;
			(_entry$teardown = entry.teardown) === null || _entry$teardown === void 0 || _entry$teardown.call(entry);
		} catch {}
		try {
			var _entry$plugin$dispose, _entry$plugin;
			(_entry$plugin$dispose = (_entry$plugin = entry.plugin).dispose) === null || _entry$plugin$dispose === void 0 || _entry$plugin$dispose.call(_entry$plugin);
		} catch {}
		return true;
	}
	/** Register an `InputProvider` (DOM, gamepad, headless timeline, replay, or Mod controller). */
	addInputProvider(provider) {
		if (this.disposed) return provider;
		if (this.providers.has(provider.id)) this.removeInputProvider(provider.id);
		let teardown = null;
		if (typeof provider.attach === "function") {
			const res = provider.attach(this);
			if (typeof res === "function") teardown = res;
		}
		const entry = {
			provider,
			teardown
		};
		this.providers.set(provider.id, entry);
		this.providerOrder.push(entry);
		return provider;
	}
	removeInputProvider(id) {
		const entry = this.providers.get(id);
		if (!entry) return false;
		this.providers.delete(id);
		const idx = this.providerOrder.indexOf(entry);
		if (idx >= 0) this.providerOrder.splice(idx, 1);
		try {
			var _entry$teardown2;
			(_entry$teardown2 = entry.teardown) === null || _entry$teardown2 === void 0 || _entry$teardown2.call(entry);
		} catch {}
		try {
			var _entry$provider$dispo, _entry$provider;
			(_entry$provider$dispo = (_entry$provider = entry.provider).dispose) === null || _entry$provider$dispo === void 0 || _entry$provider$dispo.call(_entry$provider);
		} catch {}
		return true;
	}
	/** Dispatch a normalized input event into `Game.input` + `KeyboardPlugin` and notify listeners. */
	dispatchInput(event) {
		var _this$game$input5;
		if (this.disposed || !((_this$game$input5 = this.game.input) === null || _this$game$input5 === void 0 ? void 0 : _this$game$input5.enabled)) return false;
		if (this.inputGuard && !this.inputGuard(event)) return false;
		const frameSeq = this.game.clock.frameSeq;
		const simTimeMs = this.game.clock.simTimeMs;
		for (let i = 0; i < this.inputListeners.length; i++) this.inputListeners[i](event, frameSeq, simTimeMs);
		const input = this.game.input;
		const cam = this.game.scene.getPrimaryCamera();
		switch (event.kind) {
			case "pointerdown":
			case "pointermove":
			case "pointerup": {
				var _event$pointerType, _event$button, _event$source;
				const pointerType = (_event$pointerType = event.pointerType) !== null && _event$pointerType !== void 0 ? _event$pointerType : event.source === "gamepad" ? "gamepad" : event.source === "touch" ? "touch" : "mouse";
				const p = input.activePointer;
				p.x = event.x;
				p.y = event.y;
				p.wasTouch = pointerType === "touch";
				const btn = (_event$button = event.button) !== null && _event$button !== void 0 ? _event$button : 0;
				if (event.kind === "pointerdown") {
					p.isDown = true;
					p.button = btn;
					p.buttons = btn === 2 ? 2 : 1;
				} else if (event.kind === "pointerup") {
					p.isDown = false;
					p.button = btn;
					p.buttons = 0;
				}
				p.event = {
					type: event.kind,
					pointerType,
					source: (_event$source = event.source) !== null && _event$source !== void 0 ? _event$source : pointerType,
					button: btn,
					buttons: p.buttons,
					shiftKey: Boolean(event.shiftKey),
					ctrlKey: Boolean(event.ctrlKey),
					altKey: Boolean(event.altKey),
					metaKey: Boolean(event.metaKey)
				};
				p.updateWorldPoint(cam);
				input.emit(event.kind, p);
				return true;
			}
			case "wheel": {
				var _event$deltaZ;
				this.notifyInputDevice("keyboard-mouse");
				const p = input.activePointer;
				p.x = event.x;
				p.y = event.y;
				p.deltaX = event.deltaX;
				p.deltaY = event.deltaY;
				p.deltaZ = (_event$deltaZ = event.deltaZ) !== null && _event$deltaZ !== void 0 ? _event$deltaZ : 0;
				p.updateWorldPoint(cam);
				input.emit("wheel", p, [], p.deltaX, p.deltaY, p.deltaZ);
				return true;
			}
			case "keydown":
			case "keyup":
				var _input$keyboard;
				if (event.kind === "keydown" && event.source !== "gamepad") this.notifyInputDevice("keyboard-mouse");
				(_input$keyboard = input.keyboard) === null || _input$keyboard === void 0 || _input$keyboard.injectKey(event.kind, event.code, event.key);
				return true;
		}
	}
	/** Internal per-tick prestep invoked by `Game.step()` / `Game.stepSimOnly()`. */
	_prestep(timeMs, deltaMs) {
		const simTimeMs = this.game.clock.simTimeMs;
		for (let i = 0; i < this.providerOrder.length; i++) {
			var _this$providerOrder$i, _this$providerOrder$i2;
			(_this$providerOrder$i = (_this$providerOrder$i2 = this.providerOrder[i].provider).poll) === null || _this$providerOrder$i === void 0 || _this$providerOrder$i.call(_this$providerOrder$i2, this, simTimeMs, deltaMs);
		}
		for (let i = 0; i < this.pluginOrder.length; i++) {
			var _this$pluginOrder$i$p, _this$pluginOrder$i$p2;
			(_this$pluginOrder$i$p = (_this$pluginOrder$i$p2 = this.pluginOrder[i].plugin).prestep) === null || _this$pluginOrder$i$p === void 0 || _this$pluginOrder$i$p.call(_this$pluginOrder$i$p2, timeMs, deltaMs);
		}
	}
	/** Internal per-scene update hook invoked by `Game.step()` / `Game.stepSimOnly()`. */
	_updateScene(scene, timeMs, deltaMs) {
		for (let i = 0; i < this.pluginOrder.length; i++) {
			var _this$pluginOrder$i$p3, _this$pluginOrder$i$p4;
			(_this$pluginOrder$i$p3 = (_this$pluginOrder$i$p4 = this.pluginOrder[i].plugin).update) === null || _this$pluginOrder$i$p3 === void 0 || _this$pluginOrder$i$p3.call(_this$pluginOrder$i$p4, scene, timeMs, deltaMs);
		}
	}
	/** Internal per-scene prerender hook invoked ONLY by `Game.step()` (skipped during `stepSimOnly` / `fastForward`). */
	_prerenderScene(scene, renderer, timeMs, deltaMs) {
		for (let i = 0; i < this.pluginOrder.length; i++) {
			var _this$pluginOrder$i$p5, _this$pluginOrder$i$p6;
			(_this$pluginOrder$i$p5 = (_this$pluginOrder$i$p6 = this.pluginOrder[i].plugin).prerender) === null || _this$pluginOrder$i$p5 === void 0 || _this$pluginOrder$i$p5.call(_this$pluginOrder$i$p6, scene, renderer, timeMs, deltaMs);
		}
	}
	/** Internal postrender hook invoked by `Game.step()`. */
	_postrender(renderer) {
		for (let i = 0; i < this.pluginOrder.length; i++) {
			var _this$pluginOrder$i$p7, _this$pluginOrder$i$p8;
			(_this$pluginOrder$i$p7 = (_this$pluginOrder$i$p8 = this.pluginOrder[i].plugin).postrender) === null || _this$pluginOrder$i$p7 === void 0 || _this$pluginOrder$i$p7.call(_this$pluginOrder$i$p8, renderer);
		}
	}
	/** Collect sanitized plugin digests for `buildSceneDigest()`. */
	collectPluginDigests() {
		if (this.pluginOrder.length === 0) return null;
		let out = null;
		for (let i = 0; i < this.pluginOrder.length; i++) {
			const p = this.pluginOrder[i].plugin;
			if (typeof p.digest !== "function") continue;
			const safeId = sanitizeTrackToken(p.id);
			if (!safeId) continue;
			const raw = p.digest();
			if (!raw || typeof raw !== "object") continue;
			const clean = {};
			for (const [k, v] of Object.entries(raw)) {
				const sk = sanitizeTrackToken(k, 32);
				if (!sk) continue;
				if (v === null || typeof v === "boolean") clean[sk] = v;
				else if (typeof v === "number" && Number.isFinite(v)) clean[sk] = +v.toFixed(3);
				else if (typeof v === "string") clean[sk] = sanitizeTrackToken(v, 48);
			}
			if (!out) out = {};
			out[safeId] = clean;
		}
		return out;
	}
	/** LIFO teardown of all mounted input providers and plugins. */
	dispose() {
		if (this.disposed) return;
		this.disposed = true;
		for (let i = this.domTeardowns.length - 1; i >= 0; i--) try {
			this.domTeardowns[i]();
		} catch {}
		this.domTeardowns.length = 0;
		this.setGamepadSource(null);
		for (let i = this.providerOrder.length - 1; i >= 0; i--) {
			const e = this.providerOrder[i];
			try {
				var _e$teardown;
				(_e$teardown = e.teardown) === null || _e$teardown === void 0 || _e$teardown.call(e);
			} catch {}
			try {
				var _e$provider$dispose, _e$provider;
				(_e$provider$dispose = (_e$provider = e.provider).dispose) === null || _e$provider$dispose === void 0 || _e$provider$dispose.call(_e$provider);
			} catch {}
		}
		this.providerOrder.length = 0;
		this.providers.clear();
		for (let i = this.pluginOrder.length - 1; i >= 0; i--) {
			const e = this.pluginOrder[i];
			try {
				var _e$teardown2;
				(_e$teardown2 = e.teardown) === null || _e$teardown2 === void 0 || _e$teardown2.call(e);
			} catch {}
			try {
				var _e$plugin$dispose, _e$plugin;
				(_e$plugin$dispose = (_e$plugin = e.plugin).dispose) === null || _e$plugin$dispose === void 0 || _e$plugin$dispose.call(_e$plugin);
			} catch {}
		}
		this.pluginOrder.length = 0;
		this.plugins.clear();
		this.inputListeners.length = 0;
		this.deviceListeners.length = 0;
	}
};
export { normalizeGamepadBindingToken as a, formatGamepadTokenPrompt as i, StageKernel as n, detectGamepadGlyphProfile as r, ActionMap as t };
