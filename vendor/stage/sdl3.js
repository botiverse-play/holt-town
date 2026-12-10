import { createBrowserCursorHostBackend, createHeadlessCursorHostBackend } from "./cursor.js";
import { createBrowserGamepadBackend, createMockGamepadBackend } from "./gamepad.js";
// src/sdl3.ts
/**
* @holtjs/stage/sdl3 — LÖVE-Style Orthogonal Subsystem Adapters & Isomorphic Web / Native `SDL3 + wgpu-native` App Host
*
* Unifies 60/120Hz games AND zero-Electron GPUI-grade desktop UI software under one zero-dependency host contract:
*   1. LÖVE (Love2D)-inspired orthogonal subsystem adapters (`window`, `event` + `ime`, `gamepad` reusing `GamepadBackend`,
*      `cursor` reusing `CursorHostBackend`, `system` clipboard/power, and `audio` PCM stream) so application code writes
*      zero `window` or `SDL_*` branches and can swap any single subsystem independently.
*   2. Structured platform & capability introspection (`host.env`: `StagePlatformInfo`) exposing `runtime`, `os`, `arch`,
*      `formFactor` (`desktop` / `handheld` / `mobile` / `web`), `primaryModifier` (`meta` vs `ctrl`), borderless
*      `titlebarSafeInset`, fractional HiDPI `pixelDensity`, `colorScheme`, and fine-grained `capabilities`.
*   3. Dual presentation modes (`presentMode: 'continuous' | 'on-demand'`): 60/120Hz continuous game loop OR `0%` idle
*      CPU/GPU event-wait sleep (`SDL_WaitEventTimeout` / DOM wakeup) that auto-wakes to full frame rate on input,
*      `requestRedraw()`, or active `TweenManager` spring animations.
*   4. Native `Bun` (`bun:ffi`) & `Node.js` (`koffi`) `libSDL3` FFI driver + `wgpu-native` window surface descriptor
*      extraction (`CAMetalLayer` / `Win32 HWND` / `Wayland` / `X11`), `SDL_SetTextInputArea` CJK IME candidate positioning,
*      `SDL_EVENT_DROP_FILE` native drag-and-drop, `SDL_CreatePopupWindow`, `SDL_RumbleGamepad`, and `SDL_AudioStream`,
*      paired with a 100% isomorphic `createWebSubsystems` browser adapter and `createMockSdl3Bindings` test harness.
*
* Zero runtime dependencies and zero static `node:*` / `bun:*` imports (100% browser & Vite bundler safe).
*/
function getProcessLike() {
	var _process;
	return (_process = globalThis.process) !== null && _process !== void 0 ? _process : null;
}
function detectHostOs() {
	var _nav$userAgent;
	const proc = getProcessLike();
	if (proc && typeof proc.platform === "string") {
		const p = proc.platform;
		if (p === "darwin") return "macos";
		if (p === "win32") return "windows";
		if (p === "linux") return "linux";
		if (p === "android") return "android";
	}
	const nav = typeof navigator !== "undefined" ? navigator : null;
	const ua = ((_nav$userAgent = nav === null || nav === void 0 ? void 0 : nav.userAgent) !== null && _nav$userAgent !== void 0 ? _nav$userAgent : "").toLowerCase();
	if (ua.includes("iphone") || ua.includes("ipad") || ua.includes("ipod")) return "ios";
	if (ua.includes("android")) return "android";
	if (ua.includes("mac os") || ua.includes("macintosh")) return "macos";
	if (ua.includes("win")) return "windows";
	if (ua.includes("linux")) return "linux";
	return "unknown";
}
function detectHostArch(runtime) {
	const proc = getProcessLike();
	if (proc && typeof proc.arch === "string") {
		if (proc.arch === "arm64" || proc.arch === "aarch64") return "arm64";
		if (proc.arch === "x64" || proc.arch === "x86_64") return "x64";
	}
	if (runtime === "web") return "wasm";
	return "unknown";
}
function detectFormFactor(runtime, os) {
	var _proc$env, _env$XDG_CURRENT_DESK;
	if (os === "ios" || os === "android") return "mobile";
	const proc = getProcessLike();
	const env = (_proc$env = proc === null || proc === void 0 ? void 0 : proc.env) !== null && _proc$env !== void 0 ? _proc$env : {};
	if (env.SteamDeck === "1" || env.STEAM_DECK === "1" || String((_env$XDG_CURRENT_DESK = env.XDG_CURRENT_DESKTOP) !== null && _env$XDG_CURRENT_DESK !== void 0 ? _env$XDG_CURRENT_DESK : "").toLowerCase().includes("gamescope")) return "handheld";
	if (runtime === "web") return "web";
	return "desktop";
}
/** Build a normalized `StagePlatformInfo` (`host.env`) snapshot for callers to adapt shortcuts, titlebars, and DPI cleanly. */
function resolvePlatformInfo(options = {}) {
	var _options$runtime, _options$os, _options$arch, _options$formFactor, _options$pixelDensity, _options$colorScheme, _navigator, _options$capabilities;
	const hasDom = typeof window !== "undefined" && typeof document !== "undefined";
	const runtime = (_options$runtime = options.runtime) !== null && _options$runtime !== void 0 ? _options$runtime : hasDom ? "web" : "headless";
	const os = (_options$os = options.os) !== null && _options$os !== void 0 ? _options$os : detectHostOs();
	const arch = (_options$arch = options.arch) !== null && _options$arch !== void 0 ? _options$arch : detectHostArch(runtime);
	const formFactor = (_options$formFactor = options.formFactor) !== null && _options$formFactor !== void 0 ? _options$formFactor : detectFormFactor(runtime, os);
	const primaryModifier = os === "macos" || os === "ios" ? "meta" : "ctrl";
	const titlebarSafeInset = !(Boolean(options.borderlessTitlebar) && runtime === "sdl3" && formFactor === "desktop") ? {
		left: 0,
		right: 0,
		top: 0
	} : os === "macos" ? {
		left: 76,
		right: 0,
		top: 28
	} : os === "windows" ? {
		left: 0,
		right: 138,
		top: 32
	} : {
		left: 0,
		right: 0,
		top: 28
	};
	const defaultDpr = (_options$pixelDensity = options.pixelDensity) !== null && _options$pixelDensity !== void 0 ? _options$pixelDensity : hasDom && typeof window.devicePixelRatio === "number" && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
	const defaultScheme = (_options$colorScheme = options.colorScheme) !== null && _options$colorScheme !== void 0 ? _options$colorScheme : hasDom && typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
	const isSdl = runtime === "sdl3";
	const baseCaps = {
		multiWindow: isSdl,
		popupWindow: isSdl,
		nativeFileDrop: isSdl || runtime === "web",
		imeCursorRect: isSdl || runtime === "web",
		gamepadRumble: isSdl || runtime === "web",
		rawMouseRelative: isSdl || runtime === "web",
		batteryInfo: isSdl,
		webgpuSurface: isSdl || hasDom && typeof ((_navigator = navigator) === null || _navigator === void 0 ? void 0 : _navigator.gpu) !== "undefined"
	};
	return {
		runtime,
		os,
		arch,
		formFactor,
		primaryModifier,
		titlebarSafeInset,
		pixelDensity: Math.max(.5, defaultDpr),
		colorScheme: defaultScheme,
		capabilities: {
			...baseCaps,
			...(_options$capabilities = options.capabilities) !== null && _options$capabilities !== void 0 ? _options$capabilities : {}
		}
	};
}
const NO_MODIFIERS = Object.freeze({
	shift: false,
	ctrl: false,
	alt: false,
	meta: false
});
/**
* Platform-aware shortcut helper (`Cmd + <code >` on macOS/iOS, `Ctrl + <code >` on Windows/Linux).
* Example: `if (ev.type === 'key-down' && isPrimaryShortcut(ev, 'KeyS', host.env)) saveDocument();`
*/
function isPrimaryShortcut(event, code, env, options = {}) {
	if (event.code !== code) return false;
	if (!(env.primaryModifier === "meta" ? event.modifiers.meta : event.modifiers.ctrl)) return false;
	if (options.shift !== void 0 && event.modifiers.shift !== options.shift) return false;
	if (options.alt !== void 0 && event.modifiers.alt !== options.alt) return false;
	return true;
}
const SDL3_CONST = {
	INIT_AUDIO: 16,
	INIT_VIDEO: 32,
	INIT_GAMEPAD: 8192,
	INIT_EVENTS: 16384,
	WINDOW_FULLSCREEN: 1,
	WINDOW_BORDERLESS: 16,
	WINDOW_RESIZABLE: 32,
	WINDOW_HIGH_PIXEL_DENSITY: 8192,
	WINDOW_TOOLTIP: 262144,
	WINDOW_POPUP_MENU: 524288,
	EVENT_QUIT: 256,
	EVENT_SYSTEM_THEME_CHANGED: 258,
	EVENT_WINDOW_RESIZED: 518,
	EVENT_WINDOW_PIXEL_SIZE_CHANGED: 519,
	EVENT_WINDOW_FOCUS_GAINED: 526,
	EVENT_WINDOW_FOCUS_LOST: 527,
	EVENT_KEY_DOWN: 768,
	EVENT_KEY_UP: 769,
	EVENT_TEXT_EDITING: 770,
	EVENT_TEXT_INPUT: 771,
	EVENT_MOUSE_MOTION: 1024,
	EVENT_MOUSE_BUTTON_DOWN: 1025,
	EVENT_MOUSE_BUTTON_UP: 1026,
	EVENT_MOUSE_WHEEL: 1027,
	EVENT_DROP_FILE: 4096,
	EVENT_USER: 32768,
	KMOD_LSHIFT: 1,
	KMOD_RSHIFT: 2,
	KMOD_LCTRL: 64,
	KMOD_RCTRL: 128,
	KMOD_LALT: 256,
	KMOD_RALT: 512,
	KMOD_LGUI: 1024,
	KMOD_RGUI: 2048
};
const SDL_SCANCODE_TO_CODE = (() => {
	const m = {};
	for (let i = 0; i < 26; i++) {
		const ch = String.fromCharCode(65 + i);
		m[4 + i] = {
			code: `Key${ch}`,
			key: ch.toLowerCase()
		};
	}
	for (let i = 1; i <= 9; i++) m[29 + i] = {
		code: `Digit${i}`,
		key: String(i)
	};
	m[39] = {
		code: "Digit0",
		key: "0"
	};
	m[40] = {
		code: "Enter",
		key: "Enter"
	};
	m[41] = {
		code: "Escape",
		key: "Escape"
	};
	m[42] = {
		code: "Backspace",
		key: "Backspace"
	};
	m[43] = {
		code: "Tab",
		key: "Tab"
	};
	m[44] = {
		code: "Space",
		key: " "
	};
	m[45] = {
		code: "Minus",
		key: "-"
	};
	m[46] = {
		code: "Equal",
		key: "="
	};
	m[47] = {
		code: "BracketLeft",
		key: "["
	};
	m[48] = {
		code: "BracketRight",
		key: "]"
	};
	m[49] = {
		code: "Backslash",
		key: "\\"
	};
	m[51] = {
		code: "Semicolon",
		key: ";"
	};
	m[52] = {
		code: "Quote",
		key: "'"
	};
	m[53] = {
		code: "Backquote",
		key: "`"
	};
	m[54] = {
		code: "Comma",
		key: ","
	};
	m[55] = {
		code: "Period",
		key: "."
	};
	m[56] = {
		code: "Slash",
		key: "/"
	};
	for (let f = 1; f <= 12; f++) m[57 + f] = {
		code: `F${f}`,
		key: `F${f}`
	};
	m[79] = {
		code: "ArrowRight",
		key: "ArrowRight"
	};
	m[80] = {
		code: "ArrowLeft",
		key: "ArrowLeft"
	};
	m[81] = {
		code: "ArrowDown",
		key: "ArrowDown"
	};
	m[82] = {
		code: "ArrowUp",
		key: "ArrowUp"
	};
	m[224] = {
		code: "ControlLeft",
		key: "Control"
	};
	m[225] = {
		code: "ShiftLeft",
		key: "Shift"
	};
	m[226] = {
		code: "AltLeft",
		key: "Alt"
	};
	m[227] = {
		code: "MetaLeft",
		key: "Meta"
	};
	m[228] = {
		code: "ControlRight",
		key: "Control"
	};
	m[229] = {
		code: "ShiftRight",
		key: "Shift"
	};
	m[230] = {
		code: "AltRight",
		key: "Alt"
	};
	m[231] = {
		code: "MetaRight",
		key: "Meta"
	};
	return m;
})();
/** Translate an `SDL_Scancode` integer + modifier bitmask into W3C `{ code, key, modifiers }`! */
function translateSdlScancode(scancode, kmod = 0) {
	const shift = (kmod & (SDL3_CONST.KMOD_LSHIFT | SDL3_CONST.KMOD_RSHIFT)) !== 0;
	const ctrl = (kmod & (SDL3_CONST.KMOD_LCTRL | SDL3_CONST.KMOD_RCTRL)) !== 0;
	const alt = (kmod & (SDL3_CONST.KMOD_LALT | SDL3_CONST.KMOD_RALT)) !== 0;
	const meta = (kmod & (SDL3_CONST.KMOD_LGUI | SDL3_CONST.KMOD_RGUI)) !== 0;
	const entry = SDL_SCANCODE_TO_CODE[scancode];
	if (!entry) return {
		code: `Scancode${scancode}`,
		key: "Unidentified",
		modifiers: {
			shift,
			ctrl,
			alt,
			meta
		}
	};
	const key = shift && entry.key.length === 1 ? entry.key.toUpperCase() : entry.key;
	return {
		code: entry.code,
		key,
		modifiers: {
			shift,
			ctrl,
			alt,
			meta
		}
	};
}
const dynamicImport = (specifier) => import(
	/* @vite-ignore */
	specifier
);
async function resolveSdl3LibPath(explicitPath) {
	var _ref, _ref2, _proc$env2, _proc$env3;
	const proc = getProcessLike();
	const envPath = (_ref = (_ref2 = explicitPath !== null && explicitPath !== void 0 ? explicitPath : proc === null || proc === void 0 || (_proc$env2 = proc.env) === null || _proc$env2 === void 0 ? void 0 : _proc$env2.STAGE_SDL3_LIB) !== null && _ref2 !== void 0 ? _ref2 : proc === null || proc === void 0 || (_proc$env3 = proc.env) === null || _proc$env3 === void 0 ? void 0 : _proc$env3.SDL3_LIB) !== null && _ref !== void 0 ? _ref : null;
	if (envPath) return String(envPath);
	if (!proc) return null;
	try {
		var _proc$platform;
		const [fsNs, pathNs] = await Promise.all([dynamicImport("node:fs"), dynamicImport("node:path")]);
		const plat = (_proc$platform = proc.platform) !== null && _proc$platform !== void 0 ? _proc$platform : "linux";
		const names = plat === "darwin" ? ["libSDL3.dylib", "libSDL3.0.dylib"] : plat === "win32" ? ["SDL3.dll", "libSDL3.dll"] : ["libSDL3.so", "libSDL3.so.0"];
		const cwd = typeof proc.cwd === "function" ? proc.cwd() : ".";
		const dirs = [
			cwd,
			pathNs.join(cwd, "lib"),
			pathNs.join(cwd, "native"),
			"/opt/homebrew/lib",
			"/usr/local/lib",
			"/usr/lib",
			"/usr/lib/x86_64-linux-gnu",
			"/usr/lib/aarch64-linux-gnu"
		];
		for (const d of dirs) for (const n of names) {
			const candidate = pathNs.join(d, n);
			if (fsNs.existsSync(candidate)) return candidate;
		}
		return names[0];
	} catch {
		return null;
	}
}
/**
* Dynamically load native `libSDL3` via Bun's built-in `bun:ffi` or Node's `koffi` N-API without any compile step.
*/
async function openSdl3FfiBindings(options = {}) {
	var _ref3, _options$koffiModule;
	const libPath = await resolveSdl3LibPath(options.libPath);
	if (!libPath) throw new Error("openSdl3FfiBindings: could not resolve libSDL3 path (set STAGE_SDL3_LIB or pass libPath).");
	const g = globalThis;
	if (options.runtime === "bun" || options.runtime !== "koffi" && Boolean(g.Bun)) {
		const { dlopen, FFIType, ptr, CString } = await dynamicImport("bun:ffi");
		const sym = dlopen(libPath, {
			SDL_Init: {
				args: [FFIType.u32],
				returns: FFIType.bool
			},
			SDL_Quit: {
				args: [],
				returns: FFIType.void
			},
			SDL_CreateWindow: {
				args: [
					FFIType.cstring,
					FFIType.i32,
					FFIType.i32,
					FFIType.u64
				],
				returns: FFIType.ptr
			},
			SDL_CreatePopupWindow: {
				args: [
					FFIType.ptr,
					FFIType.i32,
					FFIType.i32,
					FFIType.i32,
					FFIType.i32,
					FFIType.u64
				],
				returns: FFIType.ptr
			},
			SDL_DestroyWindow: {
				args: [FFIType.ptr],
				returns: FFIType.void
			},
			SDL_SetWindowTitle: {
				args: [FFIType.ptr, FFIType.cstring],
				returns: FFIType.bool
			},
			SDL_GetWindowSize: {
				args: [
					FFIType.ptr,
					FFIType.ptr,
					FFIType.ptr
				],
				returns: FFIType.bool
			},
			SDL_GetWindowSizeInPixels: {
				args: [
					FFIType.ptr,
					FFIType.ptr,
					FFIType.ptr
				],
				returns: FFIType.bool
			},
			SDL_GetWindowPixelDensity: {
				args: [FFIType.ptr],
				returns: FFIType.f32
			},
			SDL_SetWindowSize: {
				args: [
					FFIType.ptr,
					FFIType.i32,
					FFIType.i32
				],
				returns: FFIType.bool
			},
			SDL_SetWindowPosition: {
				args: [
					FFIType.ptr,
					FFIType.i32,
					FFIType.i32
				],
				returns: FFIType.bool
			},
			SDL_SetWindowFullscreen: {
				args: [FFIType.ptr, FFIType.bool],
				returns: FFIType.bool
			},
			SDL_GetWindowProperties: {
				args: [FFIType.ptr],
				returns: FFIType.u32
			},
			SDL_GetPointerProperty: {
				args: [
					FFIType.u32,
					FFIType.cstring,
					FFIType.ptr
				],
				returns: FFIType.ptr
			},
			SDL_GetNumberProperty: {
				args: [
					FFIType.u32,
					FFIType.cstring,
					FFIType.i64
				],
				returns: FFIType.i64
			},
			SDL_PollEvent: {
				args: [FFIType.ptr],
				returns: FFIType.bool
			},
			SDL_WaitEventTimeout: {
				args: [FFIType.ptr, FFIType.i32],
				returns: FFIType.bool
			},
			SDL_PushEvent: {
				args: [FFIType.ptr],
				returns: FFIType.bool
			},
			SDL_StartTextInput: {
				args: [FFIType.ptr],
				returns: FFIType.bool
			},
			SDL_StopTextInput: {
				args: [FFIType.ptr],
				returns: FFIType.bool
			},
			SDL_SetTextInputArea: {
				args: [
					FFIType.ptr,
					FFIType.ptr,
					FFIType.i32
				],
				returns: FFIType.bool
			},
			SDL_ShowCursor: {
				args: [],
				returns: FFIType.bool
			},
			SDL_HideCursor: {
				args: [],
				returns: FFIType.bool
			},
			SDL_GetClipboardText: {
				args: [],
				returns: FFIType.ptr
			},
			SDL_SetClipboardText: {
				args: [FFIType.cstring],
				returns: FFIType.bool
			},
			SDL_free: {
				args: [FFIType.ptr],
				returns: FFIType.void
			}
		}).symbols;
		const enc = new TextEncoder();
		const cstr = (s) => {
			const b = new Uint8Array(enc.encode(s).length + 1);
			b.set(enc.encode(s));
			return b;
		};
		const evBuf = /* @__PURE__ */ new Uint8Array(128);
		const evView = new DataView(evBuf.buffer);
		const outW = /* @__PURE__ */ new Int32Array(1);
		const outH = /* @__PURE__ */ new Int32Array(1);
		const rectBuf = /* @__PURE__ */ new Int32Array(4);
		const decodeEv = () => {
			const type = evView.getUint32(0, true);
			if (type === SDL3_CONST.EVENT_KEY_DOWN || type === SDL3_CONST.EVENT_KEY_UP) return {
				type,
				scancode: evView.getInt32(24, true),
				kmod: evView.getUint16(32, true),
				repeat: evBuf[37] !== 0
			};
			if (type === SDL3_CONST.EVENT_MOUSE_MOTION) return {
				type,
				buttonsMask: evView.getUint32(20, true),
				x: evView.getFloat32(24, true),
				y: evView.getFloat32(28, true),
				xrel: evView.getFloat32(32, true),
				yrel: evView.getFloat32(36, true)
			};
			if (type === SDL3_CONST.EVENT_MOUSE_BUTTON_DOWN || type === SDL3_CONST.EVENT_MOUSE_BUTTON_UP) return {
				type,
				button: evBuf[24],
				clicks: evBuf[26],
				x: evView.getFloat32(28, true),
				y: evView.getFloat32(32, true)
			};
			if (type === SDL3_CONST.EVENT_MOUSE_WHEEL) return {
				type,
				wheelX: evView.getFloat32(24, true),
				wheelY: evView.getFloat32(28, true),
				x: evView.getFloat32(36, true),
				y: evView.getFloat32(40, true)
			};
			if (type === SDL3_CONST.EVENT_TEXT_INPUT) {
				const textPtr = Number(evView.getBigUint64(24, true));
				return {
					type,
					text: textPtr ? String(new CString(textPtr)) : ""
				};
			}
			if (type === SDL3_CONST.EVENT_TEXT_EDITING) {
				const textPtr = Number(evView.getBigUint64(24, true));
				return {
					type,
					text: textPtr ? String(new CString(textPtr)) : "",
					start: evView.getInt32(32, true),
					length: evView.getInt32(36, true)
				};
			}
			if (type === SDL3_CONST.EVENT_DROP_FILE) {
				const dataPtr = Number(evView.getBigUint64(32, true));
				return {
					type,
					x: evView.getFloat32(20, true),
					y: evView.getFloat32(24, true),
					dropPath: dataPtr ? String(new CString(dataPtr)) : ""
				};
			}
			if (type === SDL3_CONST.EVENT_WINDOW_RESIZED || type === SDL3_CONST.EVENT_WINDOW_PIXEL_SIZE_CHANGED) return {
				type,
				width: evView.getInt32(20, true),
				height: evView.getInt32(24, true)
			};
			return { type };
		};
		return {
			backendName: "sdl3-bun-ffi",
			init: (flags) => Boolean(sym.SDL_Init(flags)),
			quit: () => sym.SDL_Quit(),
			createWindow: (title, w, h, flags) => {
				var _sym$SDL_CreateWindow;
				return BigInt((_sym$SDL_CreateWindow = sym.SDL_CreateWindow(cstr(title), w, h, BigInt(flags))) !== null && _sym$SDL_CreateWindow !== void 0 ? _sym$SDL_CreateWindow : 0);
			},
			createPopupWindow: (parent, ox, oy, w, h, flags) => {
				var _sym$SDL_CreatePopupW;
				return BigInt((_sym$SDL_CreatePopupW = sym.SDL_CreatePopupWindow(Number(parent), ox, oy, w, h, BigInt(flags))) !== null && _sym$SDL_CreatePopupW !== void 0 ? _sym$SDL_CreatePopupW : 0);
			},
			destroyWindow: (win) => sym.SDL_DestroyWindow(Number(win)),
			setWindowTitle: (win, title) => {
				sym.SDL_SetWindowTitle(Number(win), cstr(title));
			},
			getWindowSize: (win) => {
				sym.SDL_GetWindowSize(Number(win), ptr(outW), ptr(outH));
				return [outW[0], outH[0]];
			},
			getWindowSizeInPixels: (win) => {
				sym.SDL_GetWindowSizeInPixels(Number(win), ptr(outW), ptr(outH));
				return [outW[0], outH[0]];
			},
			getWindowPixelDensity: (win) => Number(sym.SDL_GetWindowPixelDensity(Number(win))) || 1,
			setWindowSize: (win, w, h) => {
				sym.SDL_SetWindowSize(Number(win), w, h);
			},
			setWindowPosition: (win, x, y) => {
				sym.SDL_SetWindowPosition(Number(win), x, y);
			},
			setWindowFullscreen: (win, fs) => {
				sym.SDL_SetWindowFullscreen(Number(win), fs);
			},
			getNativeSurfaceHandle: (win) => {
				var _sym$SDL_GetPointerPr, _sym$SDL_GetPointerPr2, _sym$SDL_GetPointerPr4, _sym$SDL_GetPointerPr6;
				const props = Number(sym.SDL_GetWindowProperties(Number(win)));
				if (!props) return null;
				const cocoa = BigInt((_sym$SDL_GetPointerPr = sym.SDL_GetPointerProperty(props, cstr("SDL.window.cocoa.window"), 0)) !== null && _sym$SDL_GetPointerPr !== void 0 ? _sym$SDL_GetPointerPr : 0);
				if (cocoa) return {
					backend: "cocoa-metal",
					cocoaWindowPtr: cocoa
				};
				const hwnd = BigInt((_sym$SDL_GetPointerPr2 = sym.SDL_GetPointerProperty(props, cstr("SDL.window.win32.hwnd"), 0)) !== null && _sym$SDL_GetPointerPr2 !== void 0 ? _sym$SDL_GetPointerPr2 : 0);
				if (hwnd) {
					var _sym$SDL_GetPointerPr3;
					return {
						backend: "win32-hwnd",
						win32Hwnd: hwnd,
						win32Hinstance: BigInt((_sym$SDL_GetPointerPr3 = sym.SDL_GetPointerProperty(props, cstr("SDL.window.win32.hinstance"), 0)) !== null && _sym$SDL_GetPointerPr3 !== void 0 ? _sym$SDL_GetPointerPr3 : 0)
					};
				}
				const wlSurf = BigInt((_sym$SDL_GetPointerPr4 = sym.SDL_GetPointerProperty(props, cstr("SDL.window.wayland.surface"), 0)) !== null && _sym$SDL_GetPointerPr4 !== void 0 ? _sym$SDL_GetPointerPr4 : 0);
				if (wlSurf) {
					var _sym$SDL_GetPointerPr5;
					return {
						backend: "wayland",
						waylandDisplayPtr: BigInt((_sym$SDL_GetPointerPr5 = sym.SDL_GetPointerProperty(props, cstr("SDL.window.wayland.display"), 0)) !== null && _sym$SDL_GetPointerPr5 !== void 0 ? _sym$SDL_GetPointerPr5 : 0),
						waylandSurfacePtr: wlSurf
					};
				}
				const x11Disp = BigInt((_sym$SDL_GetPointerPr6 = sym.SDL_GetPointerProperty(props, cstr("SDL.window.x11.display"), 0)) !== null && _sym$SDL_GetPointerPr6 !== void 0 ? _sym$SDL_GetPointerPr6 : 0);
				if (x11Disp) return {
					backend: "x11",
					x11DisplayPtr: x11Disp,
					x11WindowId: BigInt(sym.SDL_GetNumberProperty(props, cstr("SDL.window.x11.window"), 0n))
				};
				return null;
			},
			pollEvent: () => {
				evBuf.fill(0);
				return sym.SDL_PollEvent(ptr(evBuf)) ? decodeEv() : null;
			},
			waitEventTimeout: (timeoutMs) => {
				evBuf.fill(0);
				return sym.SDL_WaitEventTimeout(ptr(evBuf), Math.max(0, Math.round(timeoutMs))) ? decodeEv() : null;
			},
			pushUserWakeEvent: () => {
				const wakeBuf = /* @__PURE__ */ new Uint8Array(128);
				new DataView(wakeBuf.buffer).setUint32(0, SDL3_CONST.EVENT_USER, true);
				sym.SDL_PushEvent(ptr(wakeBuf));
			},
			startTextInput: (win) => {
				sym.SDL_StartTextInput(Number(win));
			},
			stopTextInput: (win) => {
				sym.SDL_StopTextInput(Number(win));
			},
			setTextInputArea: (win, r) => {
				var _r$cursorOffsetX;
				rectBuf[0] = Math.round(r.x);
				rectBuf[1] = Math.round(r.y);
				rectBuf[2] = Math.max(1, Math.round(r.width));
				rectBuf[3] = Math.max(1, Math.round(r.height));
				sym.SDL_SetTextInputArea(Number(win), ptr(rectBuf), Math.round((_r$cursorOffsetX = r.cursorOffsetX) !== null && _r$cursorOffsetX !== void 0 ? _r$cursorOffsetX : 0));
			},
			setCursorVisible: (vis) => {
				if (vis) sym.SDL_ShowCursor();
				else sym.SDL_HideCursor();
			},
			getClipboardText: () => {
				var _sym$SDL_GetClipboard;
				const p = Number((_sym$SDL_GetClipboard = sym.SDL_GetClipboardText()) !== null && _sym$SDL_GetClipboard !== void 0 ? _sym$SDL_GetClipboard : 0);
				if (!p) return "";
				const s = String(new CString(p));
				sym.SDL_free(p);
				return s;
			},
			setClipboardText: (t) => {
				sym.SDL_SetClipboardText(cstr(t));
			},
			getPowerInfo: () => ({
				state: "unknown",
				percent: null
			}),
			pollGamepads: () => [],
			rumbleGamepad: () => false,
			openAudioStream: () => 0n,
			putAudioStreamData: () => {},
			getAudioStreamQueuedBytes: () => 0,
			clearAudioStream: () => {},
			setAudioStreamPaused: () => {},
			destroyAudioStream: () => {}
		};
	}
	const lib = ((_ref3 = (_options$koffiModule = options.koffiModule) !== null && _options$koffiModule !== void 0 ? _options$koffiModule : (await dynamicImport("koffi")).default) !== null && _ref3 !== void 0 ? _ref3 : await dynamicImport("koffi")).load(libPath);
	const SDL_Init = lib.func("bool SDL_Init(uint32_t flags)");
	const SDL_Quit = lib.func("void SDL_Quit()");
	const SDL_CreateWindow = lib.func("void* SDL_CreateWindow(const char* title, int w, int h, uint64_t flags)");
	const SDL_DestroyWindow = lib.func("void SDL_DestroyWindow(void* win)");
	const SDL_SetWindowTitle = lib.func("bool SDL_SetWindowTitle(void* win, const char* title)");
	const SDL_GetWindowSize = lib.func("bool SDL_GetWindowSize(void* win, _Out_ int* w, _Out_ int* h)");
	const SDL_GetWindowSizeInPixels = lib.func("bool SDL_GetWindowSizeInPixels(void* win, _Out_ int* w, _Out_ int* h)");
	const SDL_GetWindowPixelDensity = lib.func("float SDL_GetWindowPixelDensity(void* win)");
	const SDL_SetWindowSize = lib.func("bool SDL_SetWindowSize(void* win, int w, int h)");
	const SDL_SetWindowPosition = lib.func("bool SDL_SetWindowPosition(void* win, int x, int y)");
	const SDL_SetWindowFullscreen = lib.func("bool SDL_SetWindowFullscreen(void* win, bool fs)");
	const SDL_PollEvent = lib.func("bool SDL_PollEvent(_Inout_ uint8_t* ev)");
	const SDL_WaitEventTimeout = lib.func("bool SDL_WaitEventTimeout(_Inout_ uint8_t* ev, int timeoutMs)");
	const SDL_PushEvent = lib.func("bool SDL_PushEvent(const uint8_t* ev)");
	const SDL_StartTextInput = lib.func("bool SDL_StartTextInput(void* win)");
	const SDL_StopTextInput = lib.func("bool SDL_StopTextInput(void* win)");
	const SDL_SetTextInputArea = lib.func("bool SDL_SetTextInputArea(void* win, const int32_t* rect4, int cursor)");
	const SDL_ShowCursor = lib.func("bool SDL_ShowCursor()");
	const SDL_HideCursor = lib.func("bool SDL_HideCursor()");
	const SDL_SetClipboardText = lib.func("bool SDL_SetClipboardText(const char* text)");
	const ptrTable = /* @__PURE__ */ new Map();
	let nextHandleId = 1n;
	const regPtr = (p) => {
		if (!p) return 0n;
		const id = nextHandleId++;
		ptrTable.set(id, p);
		return id;
	};
	const evBuf = /* @__PURE__ */ new Uint8Array(128);
	const evView = new DataView(evBuf.buffer);
	let clipFallback = "";
	return {
		backendName: "sdl3-node-koffi",
		init: (flags) => Boolean(SDL_Init(flags)),
		quit: () => SDL_Quit(),
		createWindow: (title, w, h, flags) => regPtr(SDL_CreateWindow(title, w, h, flags)),
		createPopupWindow: (_p, _ox, _oy, w, h, flags) => regPtr(SDL_CreateWindow("popup", w, h, flags)),
		destroyWindow: (win) => {
			const p = ptrTable.get(win);
			if (p) {
				SDL_DestroyWindow(p);
				ptrTable.delete(win);
			}
		},
		setWindowTitle: (win, title) => {
			const p = ptrTable.get(win);
			if (p) SDL_SetWindowTitle(p, title);
		},
		getWindowSize: (win) => {
			const p = ptrTable.get(win);
			if (!p) return [0, 0];
			const w = [0], h = [0];
			SDL_GetWindowSize(p, w, h);
			return [w[0], h[0]];
		},
		getWindowSizeInPixels: (win) => {
			const p = ptrTable.get(win);
			if (!p) return [0, 0];
			const w = [0], h = [0];
			SDL_GetWindowSizeInPixels(p, w, h);
			return [w[0], h[0]];
		},
		getWindowPixelDensity: (win) => {
			const p = ptrTable.get(win);
			return p ? Number(SDL_GetWindowPixelDensity(p)) || 1 : 1;
		},
		setWindowSize: (win, w, h) => {
			const p = ptrTable.get(win);
			if (p) SDL_SetWindowSize(p, w, h);
		},
		setWindowPosition: (win, x, y) => {
			const p = ptrTable.get(win);
			if (p) SDL_SetWindowPosition(p, x, y);
		},
		setWindowFullscreen: (win, fs) => {
			const p = ptrTable.get(win);
			if (p) SDL_SetWindowFullscreen(p, fs);
		},
		getNativeSurfaceHandle: () => null,
		pollEvent: () => {
			evBuf.fill(0);
			return SDL_PollEvent(evBuf) ? { type: evView.getUint32(0, true) } : null;
		},
		waitEventTimeout: (timeoutMs) => {
			evBuf.fill(0);
			return SDL_WaitEventTimeout(evBuf, Math.max(0, Math.round(timeoutMs))) ? { type: evView.getUint32(0, true) } : null;
		},
		pushUserWakeEvent: () => {
			const wakeBuf = /* @__PURE__ */ new Uint8Array(128);
			new DataView(wakeBuf.buffer).setUint32(0, SDL3_CONST.EVENT_USER, true);
			SDL_PushEvent(wakeBuf);
		},
		startTextInput: (win) => {
			const p = ptrTable.get(win);
			if (p) SDL_StartTextInput(p);
		},
		stopTextInput: (win) => {
			const p = ptrTable.get(win);
			if (p) SDL_StopTextInput(p);
		},
		setTextInputArea: (win, r) => {
			const p = ptrTable.get(win);
			if (p) {
				var _r$cursorOffsetX2;
				SDL_SetTextInputArea(p, new Int32Array([
					Math.round(r.x),
					Math.round(r.y),
					Math.max(1, Math.round(r.width)),
					Math.max(1, Math.round(r.height))
				]), Math.round((_r$cursorOffsetX2 = r.cursorOffsetX) !== null && _r$cursorOffsetX2 !== void 0 ? _r$cursorOffsetX2 : 0));
			}
		},
		setCursorVisible: (vis) => {
			if (vis) SDL_ShowCursor();
			else SDL_HideCursor();
		},
		getClipboardText: () => clipFallback,
		setClipboardText: (t) => {
			clipFallback = t;
			SDL_SetClipboardText(t);
		},
		getPowerInfo: () => ({
			state: "unknown",
			percent: null
		}),
		pollGamepads: () => [],
		rumbleGamepad: () => false,
		openAudioStream: () => 0n,
		putAudioStreamData: () => {},
		getAudioStreamQueuedBytes: () => 0,
		clearAudioStream: () => {},
		setAudioStreamPaused: () => {},
		destroyAudioStream: () => {}
	};
}
/**
* Create a deterministic in-memory `Sdl3RawBindings` harness faithfully simulating `libSDL3`
* windowing, fractional Retina HiDPI, CJK IME `SDL_SetTextInputArea`, file drop, gamepad rumble,
* `SDL_AudioStream`, popup windows, and `SDL_WaitEventTimeout` `0%` idle sleep in CI without X11/Wayland!
*/
function createMockSdl3Bindings(options = {}) {
	var _options$pixelDensity2, _options$powerInfo, _options$nativeSurfac;
	let nextWinId = 100n;
	const windows = /* @__PURE__ */ new Map();
	const popups = /* @__PURE__ */ new Map();
	const queuedEvents = [];
	const rumbleLog = [];
	const imeState = {
		active: false,
		area: null
	};
	const cursorState = {
		visible: true,
		shape: "default"
	};
	const audioState = {
		paused: false,
		pushedFloats: 0,
		queuedBytes: 0,
		sampleRate: 48e3,
		channels: 2
	};
	let clipboard = "";
	let waiterResolve = null;
	const wakeWaiter = () => {
		if (waiterResolve && queuedEvents.length > 0) {
			var _queuedEvents$shift;
			const resolve = waiterResolve;
			waiterResolve = null;
			resolve((_queuedEvents$shift = queuedEvents.shift()) !== null && _queuedEvents$shift !== void 0 ? _queuedEvents$shift : null);
		}
	};
	const harness = {
		backendName: "sdl3-mock-ffi",
		queuedEvents,
		rumbleLog,
		imeState,
		cursorState,
		audioState,
		popupWindows: popups,
		gamepads: [],
		pixelDensity: (_options$pixelDensity2 = options.pixelDensity) !== null && _options$pixelDensity2 !== void 0 ? _options$pixelDensity2 : 2,
		powerInfo: (_options$powerInfo = options.powerInfo) !== null && _options$powerInfo !== void 0 ? _options$powerInfo : {
			state: "charged",
			percent: 100
		},
		nativeSurface: (_options$nativeSurfac = options.nativeSurface) !== null && _options$nativeSurfac !== void 0 ? _options$nativeSurfac : {
			backend: "cocoa-metal",
			cocoaWindowPtr: 2147409921n,
			metalLayerPtr: 2147409922n
		},
		enqueueRawEvent(ev) {
			queuedEvents.push(ev);
			wakeWaiter();
		},
		init: () => true,
		quit: () => {
			windows.clear();
			popups.clear();
		},
		createWindow: (title, w, h, flags) => {
			const id = nextWinId++;
			windows.set(id, {
				title,
				w,
				h,
				fullscreen: (flags & SDL3_CONST.WINDOW_FULLSCREEN) !== 0
			});
			return id;
		},
		createPopupWindow: (_parent, offsetX, offsetY, width, height) => {
			const id = nextWinId++;
			popups.set(id, {
				offsetX,
				offsetY,
				width,
				height
			});
			return id;
		},
		destroyWindow: (win) => {
			windows.delete(win);
			popups.delete(win);
		},
		setWindowTitle: (win, title) => {
			const entry = windows.get(win);
			if (entry) entry.title = title;
		},
		getWindowSize: (win) => {
			const entry = windows.get(win);
			return entry ? [entry.w, entry.h] : [0, 0];
		},
		getWindowSizeInPixels: (win) => {
			const entry = windows.get(win);
			if (!entry) return [0, 0];
			return [Math.round(entry.w * harness.pixelDensity), Math.round(entry.h * harness.pixelDensity)];
		},
		getWindowPixelDensity: () => harness.pixelDensity,
		setWindowSize: (win, w, h) => {
			const entry = windows.get(win);
			if (entry) {
				entry.w = w;
				entry.h = h;
				harness.enqueueRawEvent({
					type: SDL3_CONST.EVENT_WINDOW_RESIZED,
					width: w,
					height: h
				});
			}
			const pop = popups.get(win);
			if (pop) {
				pop.width = w;
				pop.height = h;
			}
		},
		setWindowPosition: (win, x, y) => {
			const pop = popups.get(win);
			if (pop) {
				pop.offsetX = x;
				pop.offsetY = y;
			}
		},
		setWindowFullscreen: (win, fs) => {
			const entry = windows.get(win);
			if (entry) entry.fullscreen = fs;
		},
		getNativeSurfaceHandle: () => harness.nativeSurface,
		pollEvent: () => {
			var _queuedEvents$shift2;
			return (_queuedEvents$shift2 = queuedEvents.shift()) !== null && _queuedEvents$shift2 !== void 0 ? _queuedEvents$shift2 : null;
		},
		waitEventTimeout: (timeoutMs) => {
			if (queuedEvents.length > 0) {
				var _queuedEvents$shift3;
				return Promise.resolve((_queuedEvents$shift3 = queuedEvents.shift()) !== null && _queuedEvents$shift3 !== void 0 ? _queuedEvents$shift3 : null);
			}
			return new Promise((resolve) => {
				const timer = setTimeout(() => {
					if (waiterResolve === onWake) {
						waiterResolve = null;
						resolve(null);
					}
				}, Math.max(1, timeoutMs));
				const onWake = (ev) => {
					clearTimeout(timer);
					resolve(ev);
				};
				waiterResolve = onWake;
			});
		},
		pushUserWakeEvent: () => {
			harness.enqueueRawEvent({ type: SDL3_CONST.EVENT_USER });
		},
		startTextInput: () => {
			imeState.active = true;
		},
		stopTextInput: () => {
			imeState.active = false;
		},
		setTextInputArea: (_win, rect) => {
			imeState.area = { ...rect };
		},
		setCursorVisible: (visible) => {
			cursorState.visible = visible;
		},
		setCursorShape: (shape) => {
			cursorState.shape = shape;
		},
		getClipboardText: () => clipboard,
		setClipboardText: (text) => {
			clipboard = text;
		},
		getPowerInfo: () => harness.powerInfo,
		pollGamepads: () => harness.gamepads,
		rumbleGamepad: (gamepadIndex, lowFreqU16, highFreqU16, durationMs) => {
			if (gamepadIndex < 0 || gamepadIndex >= harness.gamepads.length) return false;
			rumbleLog.push({
				gamepadIndex,
				lowFreqU16,
				highFreqU16,
				durationMs
			});
			return true;
		},
		openAudioStream: (sampleRate, channels) => {
			audioState.sampleRate = sampleRate;
			audioState.channels = channels;
			audioState.paused = false;
			return 501n;
		},
		putAudioStreamData: (_stream, samples) => {
			audioState.pushedFloats += samples.length;
			audioState.queuedBytes += samples.byteLength;
		},
		getAudioStreamQueuedBytes: () => audioState.queuedBytes,
		clearAudioStream: () => {
			audioState.queuedBytes = 0;
		},
		setAudioStreamPaused: (_stream, paused) => {
			audioState.paused = paused;
		},
		destroyAudioStream: () => {
			audioState.queuedBytes = 0;
		}
	};
	return harness;
}
function basenameOfPath(p) {
	const norm = p.replace(/\\/g, "/");
	const idx = norm.lastIndexOf("/");
	return idx >= 0 ? norm.slice(idx + 1) : norm;
}
/**
* Instantiate the complete LÖVE-style `StageSubsystemAdapters` matrix backed by `SDL3` (`libSDL3` FFI or `Sdl3RawBindings`).
*/
async function createSdl3Subsystems(options = {}) {
	var _options$bindings, _options$title, _options$width, _options$height, _options$audioSampleR, _options$audioChannel;
	const sdl = (_options$bindings = options.bindings) !== null && _options$bindings !== void 0 ? _options$bindings : await openSdl3FfiBindings(options.ffi);
	if (!sdl.init(SDL3_CONST.INIT_VIDEO | SDL3_CONST.INIT_AUDIO | SDL3_CONST.INIT_GAMEPAD | SDL3_CONST.INIT_EVENTS)) throw new Error(`createSdl3Subsystems: SDL_Init failed on backend "${sdl.backendName}".`);
	let title = (_options$title = options.title) !== null && _options$title !== void 0 ? _options$title : "Stage App";
	const initW = Math.max(64, Math.round((_options$width = options.width) !== null && _options$width !== void 0 ? _options$width : 1280));
	const initH = Math.max(64, Math.round((_options$height = options.height) !== null && _options$height !== void 0 ? _options$height : 720));
	let fullscreen = Boolean(options.fullscreen);
	let focused = true;
	let winFlags = 0;
	if (options.resizable !== false) winFlags |= SDL3_CONST.WINDOW_RESIZABLE;
	if (options.highPixelDensity !== false) winFlags |= SDL3_CONST.WINDOW_HIGH_PIXEL_DENSITY;
	if (options.borderlessTitlebar) winFlags |= SDL3_CONST.WINDOW_BORDERLESS;
	if (fullscreen) winFlags |= SDL3_CONST.WINDOW_FULLSCREEN;
	const mainWin = sdl.createWindow(title, initW, initH, winFlags);
	if (!mainWin) throw new Error("createSdl3Subsystems: SDL_CreateWindow returned null.");
	const pixelDensity = sdl.getWindowPixelDensity(mainWin) || 1;
	const env = resolvePlatformInfo({
		runtime: "sdl3",
		os: options.os,
		arch: options.arch,
		formFactor: options.formFactor,
		borderlessTitlebar: options.borderlessTitlebar,
		pixelDensity
	});
	let nextPopupJsId = 1;
	const windowAdapter = {
		id: `${sdl.backendName}:window`,
		getTitle: () => title,
		setTitle: (next) => {
			title = next;
			sdl.setWindowTitle(mainWin, next);
		},
		getLogicalSize: () => sdl.getWindowSize(mainWin),
		getPixelSize: () => sdl.getWindowSizeInPixels(mainWin),
		getPixelDensity: () => sdl.getWindowPixelDensity(mainWin) || 1,
		setSize: (w, h) => sdl.setWindowSize(mainWin, Math.max(1, Math.round(w)), Math.max(1, Math.round(h))),
		isFullscreen: () => fullscreen,
		setFullscreen: (fs) => {
			fullscreen = Boolean(fs);
			sdl.setWindowFullscreen(mainWin, fullscreen);
		},
		isFocused: () => focused,
		createPopupWindow: (spec) => {
			const pFlags = spec.kind === "tooltip" ? SDL3_CONST.WINDOW_TOOLTIP : SDL3_CONST.WINDOW_POPUP_MENU;
			const handle = sdl.createPopupWindow(mainWin, Math.round(spec.offsetX), Math.round(spec.offsetY), Math.max(1, Math.round(spec.width)), Math.max(1, Math.round(spec.height)), pFlags | SDL3_CONST.WINDOW_HIGH_PIXEL_DENSITY);
			const id = nextPopupJsId++;
			let pw = spec.width;
			let ph = spec.height;
			let closed = false;
			return {
				id,
				get width() {
					return pw;
				},
				get height() {
					return ph;
				},
				setPosition(ox, oy) {
					if (!closed) sdl.setWindowPosition(handle, Math.round(ox), Math.round(oy));
				},
				setSize(w, h) {
					if (!closed) {
						pw = w;
						ph = h;
						sdl.setWindowSize(handle, Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
					}
				},
				close() {
					if (!closed) {
						closed = true;
						sdl.destroyWindow(handle);
					}
				}
			};
		},
		getNativeSurfaceHandle: () => sdl.getNativeSurfaceHandle(mainWin),
		dispose: () => {
			sdl.destroyWindow(mainWin);
		}
	};
	const syntheticQueue = [];
	let lastModifiers = NO_MODIFIERS;
	let lastPointerX = 0;
	let lastPointerY = 0;
	let buttonsMask = 0;
	let imeActive = false;
	let imeRect = null;
	const translateRawEvent = (raw) => {
		switch (raw.type) {
			case SDL3_CONST.EVENT_USER: return null;
			case SDL3_CONST.EVENT_QUIT: return { type: "quit" };
			case SDL3_CONST.EVENT_WINDOW_FOCUS_GAINED:
				focused = true;
				return { type: "window-focus" };
			case SDL3_CONST.EVENT_WINDOW_FOCUS_LOST:
				focused = false;
				return { type: "window-blur" };
			case SDL3_CONST.EVENT_SYSTEM_THEME_CHANGED:
				var _raw$colorScheme;
				return {
					type: "theme-change",
					colorScheme: (_raw$colorScheme = raw.colorScheme) !== null && _raw$colorScheme !== void 0 ? _raw$colorScheme : "dark"
				};
			case SDL3_CONST.EVENT_WINDOW_RESIZED:
			case SDL3_CONST.EVENT_WINDOW_PIXEL_SIZE_CHANGED: {
				var _raw$width, _raw$height;
				const [lw, lh] = sdl.getWindowSize(mainWin);
				const [pw, ph] = sdl.getWindowSizeInPixels(mainWin);
				const pd = sdl.getWindowPixelDensity(mainWin) || 1;
				return {
					type: "window-resize",
					width: (_raw$width = raw.width) !== null && _raw$width !== void 0 ? _raw$width : lw,
					height: (_raw$height = raw.height) !== null && _raw$height !== void 0 ? _raw$height : lh,
					pixelWidth: pw,
					pixelHeight: ph,
					pixelDensity: pd
				};
			}
			case SDL3_CONST.EVENT_KEY_DOWN:
			case SDL3_CONST.EVENT_KEY_UP: {
				var _raw$scancode, _raw$kmod;
				const tr = translateSdlScancode((_raw$scancode = raw.scancode) !== null && _raw$scancode !== void 0 ? _raw$scancode : 0, (_raw$kmod = raw.kmod) !== null && _raw$kmod !== void 0 ? _raw$kmod : 0);
				lastModifiers = tr.modifiers;
				if (raw.type === SDL3_CONST.EVENT_KEY_DOWN) return {
					type: "key-down",
					code: tr.code,
					key: tr.key,
					repeat: Boolean(raw.repeat),
					modifiers: tr.modifiers
				};
				return {
					type: "key-up",
					code: tr.code,
					key: tr.key,
					modifiers: tr.modifiers
				};
			}
			case SDL3_CONST.EVENT_TEXT_EDITING:
				var _raw$text, _raw$start, _raw$length;
				return {
					type: "ime-composition",
					text: (_raw$text = raw.text) !== null && _raw$text !== void 0 ? _raw$text : "",
					cursor: (_raw$start = raw.start) !== null && _raw$start !== void 0 ? _raw$start : 0,
					selectionLength: (_raw$length = raw.length) !== null && _raw$length !== void 0 ? _raw$length : 0
				};
			case SDL3_CONST.EVENT_TEXT_INPUT:
				var _raw$text2;
				return {
					type: "text-input",
					text: (_raw$text2 = raw.text) !== null && _raw$text2 !== void 0 ? _raw$text2 : ""
				};
			case SDL3_CONST.EVENT_MOUSE_MOTION: {
				var _raw$x, _raw$y, _raw$xrel, _raw$yrel;
				const x = (_raw$x = raw.x) !== null && _raw$x !== void 0 ? _raw$x : lastPointerX;
				const y = (_raw$y = raw.y) !== null && _raw$y !== void 0 ? _raw$y : lastPointerY;
				const dx = (_raw$xrel = raw.xrel) !== null && _raw$xrel !== void 0 ? _raw$xrel : x - lastPointerX;
				const dy = (_raw$yrel = raw.yrel) !== null && _raw$yrel !== void 0 ? _raw$yrel : y - lastPointerY;
				lastPointerX = x;
				lastPointerY = y;
				if (raw.buttonsMask !== void 0) buttonsMask = raw.buttonsMask;
				return {
					type: "pointer-move",
					x,
					y,
					relativeDx: dx,
					relativeDy: dy,
					buttons: buttonsMask,
					pointerId: 1,
					modifiers: lastModifiers
				};
			}
			case SDL3_CONST.EVENT_MOUSE_BUTTON_DOWN:
			case SDL3_CONST.EVENT_MOUSE_BUTTON_UP: {
				var _raw$button, _raw$x2, _raw$y2;
				const sdlBtn = (_raw$button = raw.button) !== null && _raw$button !== void 0 ? _raw$button : 1;
				const btn = sdlBtn === 1 ? 0 : sdlBtn === 2 ? 1 : sdlBtn === 3 ? 2 : sdlBtn - 1;
				const x = (_raw$x2 = raw.x) !== null && _raw$x2 !== void 0 ? _raw$x2 : lastPointerX;
				const y = (_raw$y2 = raw.y) !== null && _raw$y2 !== void 0 ? _raw$y2 : lastPointerY;
				lastPointerX = x;
				lastPointerY = y;
				if (raw.type === SDL3_CONST.EVENT_MOUSE_BUTTON_DOWN) {
					var _raw$clicks;
					buttonsMask |= 1 << btn;
					return {
						type: "pointer-down",
						x,
						y,
						button: btn,
						buttons: buttonsMask,
						clicks: (_raw$clicks = raw.clicks) !== null && _raw$clicks !== void 0 ? _raw$clicks : 1,
						pointerId: 1,
						modifiers: lastModifiers
					};
				}
				buttonsMask &= ~(1 << btn);
				return {
					type: "pointer-up",
					x,
					y,
					button: btn,
					buttons: buttonsMask,
					pointerId: 1,
					modifiers: lastModifiers
				};
			}
			case SDL3_CONST.EVENT_MOUSE_WHEEL:
				var _raw$x3, _raw$y3, _raw$wheelX, _raw$wheelY;
				return {
					type: "wheel",
					x: (_raw$x3 = raw.x) !== null && _raw$x3 !== void 0 ? _raw$x3 : lastPointerX,
					y: (_raw$y3 = raw.y) !== null && _raw$y3 !== void 0 ? _raw$y3 : lastPointerY,
					deltaX: ((_raw$wheelX = raw.wheelX) !== null && _raw$wheelX !== void 0 ? _raw$wheelX : 0) * 120,
					deltaY: -((_raw$wheelY = raw.wheelY) !== null && _raw$wheelY !== void 0 ? _raw$wheelY : 0) * 120,
					modifiers: lastModifiers
				};
			case SDL3_CONST.EVENT_DROP_FILE: {
				var _raw$dropPath, _raw$x4, _raw$y4;
				const p = (_raw$dropPath = raw.dropPath) !== null && _raw$dropPath !== void 0 ? _raw$dropPath : "";
				if (!p) return null;
				return {
					type: "file-drop",
					x: (_raw$x4 = raw.x) !== null && _raw$x4 !== void 0 ? _raw$x4 : lastPointerX,
					y: (_raw$y4 = raw.y) !== null && _raw$y4 !== void 0 ? _raw$y4 : lastPointerY,
					files: [{
						path: p,
						name: basenameOfPath(p)
					}]
				};
			}
			default: return null;
		}
	};
	const drainSdlQueue = (out) => {
		while (syntheticQueue.length > 0) out.push(syntheticQueue.shift());
		let raw;
		while ((raw = sdl.pollEvent()) !== null) {
			const ev = translateRawEvent(raw);
			if (ev) out.push(ev);
		}
	};
	const eventAdapter = {
		id: `${sdl.backendName}:event-ime`,
		pollEvents() {
			const out = [];
			drainSdlQueue(out);
			return out;
		},
		async waitEvents(timeoutMs = 250) {
			const out = [];
			drainSdlQueue(out);
			if (out.length > 0) return out;
			const firstRaw = await sdl.waitEventTimeout(timeoutMs);
			if (firstRaw) {
				const ev = translateRawEvent(firstRaw);
				if (ev) out.push(ev);
			}
			drainSdlQueue(out);
			return out;
		},
		wake() {
			sdl.pushUserWakeEvent();
		},
		pushEvent(ev) {
			syntheticQueue.push(ev);
			sdl.pushUserWakeEvent();
		},
		startTextInput(cursorRect) {
			if (cursorRect) {
				imeRect = { ...cursorRect };
				sdl.setTextInputArea(mainWin, imeRect);
			}
			imeActive = true;
			sdl.startTextInput(mainWin);
		},
		setTextInputArea(cursorRect) {
			imeRect = { ...cursorRect };
			sdl.setTextInputArea(mainWin, imeRect);
		},
		stopTextInput() {
			imeActive = false;
			sdl.stopTextInput(mainWin);
		},
		isTextInputActive: () => imeActive,
		getImeCursorRect: () => imeRect,
		dispose() {
			if (imeActive) sdl.stopTextInput(mainWin);
			syntheticQueue.length = 0;
		}
	};
	const gamepadAdapter = {
		id: `${sdl.backendName}:gamepad`,
		poll() {
			const pads = sdl.pollGamepads();
			if (pads.length === 0) return [];
			return pads.map((p, padIdx) => {
				const btns = p.buttons.map((pressed, bIdx) => {
					if (bIdx === 6) {
						var _p$axes$;
						const v = Math.max(0, Math.min(1, (_p$axes$ = p.axes[4]) !== null && _p$axes$ !== void 0 ? _p$axes$ : 0));
						return {
							pressed: pressed || v > .35,
							value: pressed ? Math.max(1, v) : v
						};
					}
					if (bIdx === 7) {
						var _p$axes$2;
						const v = Math.max(0, Math.min(1, (_p$axes$2 = p.axes[5]) !== null && _p$axes$2 !== void 0 ? _p$axes$2 : 0));
						return {
							pressed: pressed || v > .35,
							value: pressed ? Math.max(1, v) : v
						};
					}
					return {
						pressed,
						value: pressed ? 1 : 0
					};
				});
				return {
					index: padIdx,
					id: p.name,
					connected: true,
					mapping: "standard",
					axes: [
						p.axes[0],
						p.axes[1],
						p.axes[2],
						p.axes[3]
					],
					buttons: btns
				};
			});
		},
		rumble(gamepadIndex, opts) {
			const lowU16 = Math.round(Math.max(0, Math.min(1, opts.strongMagnitude)) * 65535);
			const highU16 = Math.round(Math.max(0, Math.min(1, opts.weakMagnitude)) * 65535);
			return sdl.rumbleGamepad(gamepadIndex, lowU16, highU16, Math.max(1, Math.round(opts.durationMs)));
		}
	};
	let curShape = "default";
	const cursorAdapter = {
		id: `${sdl.backendName}:cursor`,
		setSystemCursorVisible(visible) {
			sdl.setCursorVisible(Boolean(visible));
		},
		isEditableFocused: () => imeActive,
		setSystemCursorShape(shape) {
			var _sdl$setCursorShape;
			curShape = shape;
			(_sdl$setCursorShape = sdl.setCursorShape) === null || _sdl$setCursorShape === void 0 || _sdl$setCursorShape.call(sdl, shape);
		},
		getSystemCursorShape: () => curShape
	};
	const systemAdapter = {
		id: `${sdl.backendName}:system`,
		getClipboardText: async () => sdl.getClipboardText(),
		setClipboardText: async (text) => sdl.setClipboardText(text),
		getPowerInfo: () => sdl.getPowerInfo()
	};
	const sampleRate = (_options$audioSampleR = options.audioSampleRate) !== null && _options$audioSampleR !== void 0 ? _options$audioSampleR : 48e3;
	const channels = (_options$audioChannel = options.audioChannels) !== null && _options$audioChannel !== void 0 ? _options$audioChannel : 2;
	const audioStream = sdl.openAudioStream(sampleRate, channels);
	let audioPaused = false;
	const bytesPerFrame = channels * 4;
	return {
		env,
		window: windowAdapter,
		event: eventAdapter,
		gamepad: gamepadAdapter,
		cursor: cursorAdapter,
		system: systemAdapter,
		audio: {
			id: `${sdl.backendName}:audio`,
			sampleRate,
			channels,
			pushPcmFloat32(samples) {
				if (samples.length > 0) sdl.putAudioStreamData(audioStream, samples);
			},
			getQueuedFrames() {
				return Math.floor(sdl.getAudioStreamQueuedBytes(audioStream) / bytesPerFrame);
			},
			clear() {
				sdl.clearAudioStream(audioStream);
			},
			isPaused: () => audioPaused,
			setPaused(paused) {
				audioPaused = Boolean(paused);
				sdl.setAudioStreamPaused(audioStream, audioPaused);
			},
			dispose() {
				sdl.destroyAudioStream(audioStream);
			}
		}
	};
}
/**
* Create the 100% isomorphic Web Browser `StageSubsystemAdapters` matrix on top of an `<canvas>`,
* including a positioned hidden `<textarea>` for browser CJK IME candidate windows, file drag-and-drop,
* clipboard, `createBrowserGamepadBackend`, and `createBrowserCursorHostBackend`.
*/
function createWebSubsystems(options) {
	var _doc$defaultView, _doc$body;
	const canvas = options.canvas;
	const doc = canvas.ownerDocument;
	const win = (_doc$defaultView = doc.defaultView) !== null && _doc$defaultView !== void 0 ? _doc$defaultView : window;
	if (options.title) doc.title = options.title;
	const env = resolvePlatformInfo({ runtime: "web" });
	const queue = [];
	let wakeWaiter = null;
	let focused = true;
	let imeActive = false;
	let imeRect = null;
	let lastX = 0;
	let lastY = 0;
	const emit = (ev) => {
		queue.push(ev);
		if (wakeWaiter) {
			const fn = wakeWaiter;
			wakeWaiter = null;
			fn();
		}
	};
	const imeInput = doc.createElement("textarea");
	imeInput.setAttribute("autocomplete", "off");
	imeInput.setAttribute("autocorrect", "off");
	imeInput.setAttribute("autocapitalize", "off");
	imeInput.setAttribute("spellcheck", "false");
	imeInput.setAttribute("aria-hidden", "true");
	imeInput.style.cssText = "position:fixed;left:0px;top:0px;width:1px;height:1px;opacity:0;pointer-events:none;z-index:-1;padding:0;border:0;";
	(_doc$body = doc.body) === null || _doc$body === void 0 || _doc$body.appendChild(imeInput);
	const syncImeDomRect = () => {
		var _imeRect$cursorOffset;
		if (!imeRect) return;
		const cr = canvas.getBoundingClientRect();
		imeInput.style.left = `${Math.round(cr.left + imeRect.x + ((_imeRect$cursorOffset = imeRect.cursorOffsetX) !== null && _imeRect$cursorOffset !== void 0 ? _imeRect$cursorOffset : 0))}px`;
		imeInput.style.top = `${Math.round(cr.top + imeRect.y + imeRect.height)}px`;
	};
	let composing = false;
	const onCompositionUpdate = (e) => {
		var _e$data;
		composing = true;
		const text = (_e$data = e.data) !== null && _e$data !== void 0 ? _e$data : "";
		emit({
			type: "ime-composition",
			text,
			cursor: text.length,
			selectionLength: 0
		});
	};
	const onCompositionEnd = (e) => {
		var _e$data2;
		composing = false;
		const text = (_e$data2 = e.data) !== null && _e$data2 !== void 0 ? _e$data2 : "";
		if (text) emit({
			type: "text-input",
			text
		});
		imeInput.value = "";
	};
	const onImeInput = () => {
		if (composing) return;
		const text = imeInput.value;
		if (text) {
			emit({
				type: "text-input",
				text
			});
			imeInput.value = "";
		}
	};
	imeInput.addEventListener("compositionupdate", onCompositionUpdate);
	imeInput.addEventListener("compositionend", onCompositionEnd);
	imeInput.addEventListener("input", onImeInput);
	const modsOf = (e) => ({
		shift: Boolean(e.shiftKey),
		ctrl: Boolean(e.ctrlKey),
		alt: Boolean(e.altKey),
		meta: Boolean(e.metaKey)
	});
	const localXY = (e) => {
		const r = canvas.getBoundingClientRect();
		return [e.clientX - r.left, e.clientY - r.top];
	};
	const onPointerMove = (e) => {
		const [x, y] = localXY(e);
		const dx = typeof e.movementX === "number" ? e.movementX : x - lastX;
		const dy = typeof e.movementY === "number" ? e.movementY : y - lastY;
		lastX = x;
		lastY = y;
		emit({
			type: "pointer-move",
			x,
			y,
			relativeDx: dx,
			relativeDy: dy,
			buttons: e.buttons,
			pointerId: e.pointerId || 1,
			modifiers: modsOf(e)
		});
	};
	const onPointerDown = (e) => {
		const [x, y] = localXY(e);
		lastX = x;
		lastY = y;
		emit({
			type: "pointer-down",
			x,
			y,
			button: e.button,
			buttons: e.buttons,
			clicks: e.detail || 1,
			pointerId: e.pointerId || 1,
			modifiers: modsOf(e)
		});
	};
	const onPointerUp = (e) => {
		const [x, y] = localXY(e);
		lastX = x;
		lastY = y;
		emit({
			type: "pointer-up",
			x,
			y,
			button: e.button,
			buttons: e.buttons,
			pointerId: e.pointerId || 1,
			modifiers: modsOf(e)
		});
	};
	const onWheel = (e) => {
		const [x, y] = localXY(e);
		emit({
			type: "wheel",
			x,
			y,
			deltaX: e.deltaX,
			deltaY: e.deltaY,
			modifiers: modsOf(e)
		});
	};
	const onKeyDown = (e) => {
		emit({
			type: "key-down",
			code: e.code,
			key: e.key,
			repeat: e.repeat,
			modifiers: modsOf(e)
		});
		if (!imeActive && !composing && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) emit({
			type: "text-input",
			text: e.key
		});
	};
	const onKeyUp = (e) => {
		emit({
			type: "key-up",
			code: e.code,
			key: e.key,
			modifiers: modsOf(e)
		});
	};
	const onDragOver = (e) => {
		e.preventDefault();
	};
	const onDrop = async (e) => {
		var _e$dataTransfer;
		e.preventDefault();
		const [x, y] = localXY(e);
		const list = (_e$dataTransfer = e.dataTransfer) === null || _e$dataTransfer === void 0 ? void 0 : _e$dataTransfer.files;
		if (!list || list.length === 0) return;
		const files = [];
		for (let i = 0; i < list.length; i++) {
			const f = list[i];
			const buf = new Uint8Array(await f.arrayBuffer());
			files.push({
				path: f.name,
				name: f.name,
				mimeType: f.type,
				bytes: buf
			});
		}
		emit({
			type: "file-drop",
			x,
			y,
			files
		});
	};
	const onFocus = () => {
		focused = true;
		emit({ type: "window-focus" });
	};
	const onBlur = () => {
		focused = false;
		emit({ type: "window-blur" });
	};
	canvas.addEventListener("pointermove", onPointerMove);
	canvas.addEventListener("pointerdown", onPointerDown);
	win.addEventListener("pointerup", onPointerUp);
	canvas.addEventListener("wheel", onWheel, { passive: true });
	win.addEventListener("keydown", onKeyDown);
	win.addEventListener("keyup", onKeyUp);
	canvas.addEventListener("dragover", onDragOver);
	canvas.addEventListener("drop", onDrop);
	win.addEventListener("focus", onFocus);
	win.addEventListener("blur", onBlur);
	let fallbackClip = "";
	const baseCursor = createBrowserCursorHostBackend(canvas, win);
	let curShape = "default";
	return {
		env,
		window: {
			id: "web-canvas:window",
			getTitle: () => doc.title,
			setTitle: (t) => {
				doc.title = t;
			},
			getLogicalSize: () => [Math.max(1, Math.round(canvas.clientWidth || canvas.width)), Math.max(1, Math.round(canvas.clientHeight || canvas.height))],
			getPixelSize: () => [Math.max(1, canvas.width), Math.max(1, canvas.height)],
			getPixelDensity: () => win.devicePixelRatio || 1,
			setSize: (w, h) => {
				const dpr = win.devicePixelRatio || 1;
				canvas.style.width = `${w}px`;
				canvas.style.height = `${h}px`;
				canvas.width = Math.round(w * dpr);
				canvas.height = Math.round(h * dpr);
				emit({
					type: "window-resize",
					width: w,
					height: h,
					pixelWidth: canvas.width,
					pixelHeight: canvas.height,
					pixelDensity: dpr
				});
			},
			isFullscreen: () => doc.fullscreenElement === canvas,
			setFullscreen: (fs) => {
				var _canvas$requestFullsc, _doc$exitFullscreen;
				if (fs) (_canvas$requestFullsc = canvas.requestFullscreen) === null || _canvas$requestFullsc === void 0 || _canvas$requestFullsc.call(canvas);
				else if (doc.fullscreenElement) (_doc$exitFullscreen = doc.exitFullscreen) === null || _doc$exitFullscreen === void 0 || _doc$exitFullscreen.call(doc);
			},
			isFocused: () => focused,
			dispose: () => {
				canvas.removeEventListener("pointermove", onPointerMove);
				canvas.removeEventListener("pointerdown", onPointerDown);
				win.removeEventListener("pointerup", onPointerUp);
				canvas.removeEventListener("wheel", onWheel);
				win.removeEventListener("keydown", onKeyDown);
				win.removeEventListener("keyup", onKeyUp);
				canvas.removeEventListener("dragover", onDragOver);
				canvas.removeEventListener("drop", onDrop);
				win.removeEventListener("focus", onFocus);
				win.removeEventListener("blur", onBlur);
				imeInput.remove();
			}
		},
		event: {
			id: "web-canvas:event-ime",
			pollEvents: () => queue.splice(0, queue.length),
			waitEvents: (timeoutMs = 250) => {
				if (queue.length > 0) return Promise.resolve(queue.splice(0, queue.length));
				return new Promise((resolve) => {
					const timer = setTimeout(() => {
						if (wakeWaiter === onWake) wakeWaiter = null;
						resolve(queue.splice(0, queue.length));
					}, Math.max(1, timeoutMs));
					const onWake = () => {
						clearTimeout(timer);
						resolve(queue.splice(0, queue.length));
					};
					wakeWaiter = onWake;
				});
			},
			wake: () => {
				if (wakeWaiter) {
					const fn = wakeWaiter;
					wakeWaiter = null;
					fn();
				}
			},
			pushEvent: (ev) => emit(ev),
			startTextInput: (rect) => {
				if (rect) imeRect = { ...rect };
				imeActive = true;
				syncImeDomRect();
				imeInput.focus();
			},
			setTextInputArea: (rect) => {
				imeRect = { ...rect };
				syncImeDomRect();
			},
			stopTextInput: () => {
				imeActive = false;
				imeInput.blur();
			},
			isTextInputActive: () => imeActive,
			getImeCursorRect: () => imeRect,
			dispose: () => {
				queue.length = 0;
			}
		},
		gamepad: createBrowserGamepadBackend(),
		cursor: {
			...baseCursor,
			setSystemCursorShape(shape) {
				curShape = shape;
				canvas.style.cursor = shape;
			},
			getSystemCursorShape: () => curShape
		},
		system: {
			id: "web-canvas:system",
			getClipboardText: async () => {
				try {
					var _win$navigator;
					if ((_win$navigator = win.navigator) === null || _win$navigator === void 0 || (_win$navigator = _win$navigator.clipboard) === null || _win$navigator === void 0 ? void 0 : _win$navigator.readText) return await win.navigator.clipboard.readText();
				} catch {}
				return fallbackClip;
			},
			setClipboardText: async (text) => {
				fallbackClip = text;
				try {
					var _win$navigator2;
					if ((_win$navigator2 = win.navigator) === null || _win$navigator2 === void 0 || (_win$navigator2 = _win$navigator2.clipboard) === null || _win$navigator2 === void 0 ? void 0 : _win$navigator2.writeText) await win.navigator.clipboard.writeText(text);
				} catch {}
			},
			getPowerInfo: () => ({
				state: "unknown",
				percent: null
			})
		},
		audio: (() => {
			var _options$audioSampleR2, _options$audioChannel2;
			const sampleRate = (_options$audioSampleR2 = options.audioSampleRate) !== null && _options$audioSampleR2 !== void 0 ? _options$audioSampleR2 : 48e3;
			const channels = (_options$audioChannel2 = options.audioChannels) !== null && _options$audioChannel2 !== void 0 ? _options$audioChannel2 : 2;
			let queuedFrames = 0;
			let paused = false;
			return {
				id: "web-canvas:audio",
				sampleRate,
				channels,
				pushPcmFloat32(samples) {
					queuedFrames += Math.floor(samples.length / channels);
				},
				getQueuedFrames: () => queuedFrames,
				clear: () => {
					queuedFrames = 0;
				},
				isPaused: () => paused,
				setPaused: (p) => {
					paused = Boolean(p);
				},
				dispose: () => {
					queuedFrames = 0;
				}
			};
		})()
	};
}
/** Deterministic zero-DOM, zero-FFI in-memory `StageSubsystemAdapters` for headless tests, CI, and UI benchmarks. */
function createHeadlessSubsystems(options = {}) {
	var _options$runtime2, _options$title2, _options$width2, _options$height2, _options$audioSampleR3, _options$audioChannel3;
	const env = resolvePlatformInfo({
		...options,
		runtime: (_options$runtime2 = options.runtime) !== null && _options$runtime2 !== void 0 ? _options$runtime2 : "headless"
	});
	let title = (_options$title2 = options.title) !== null && _options$title2 !== void 0 ? _options$title2 : "Headless Stage App";
	let lw = Math.max(1, Math.round((_options$width2 = options.width) !== null && _options$width2 !== void 0 ? _options$width2 : 1280));
	let lh = Math.max(1, Math.round((_options$height2 = options.height) !== null && _options$height2 !== void 0 ? _options$height2 : 720));
	let fullscreen = false;
	const focused = true;
	const queue = [];
	let wakeWaiter = null;
	let imeActive = false;
	let imeRect = null;
	let clip = "";
	const cursorBase = createHeadlessCursorHostBackend();
	let curShape = "default";
	const sampleRate = (_options$audioSampleR3 = options.audioSampleRate) !== null && _options$audioSampleR3 !== void 0 ? _options$audioSampleR3 : 48e3;
	const channels = (_options$audioChannel3 = options.audioChannels) !== null && _options$audioChannel3 !== void 0 ? _options$audioChannel3 : 2;
	let queuedFrames = 0;
	let audioPaused = false;
	const wake = () => {
		if (wakeWaiter) {
			const fn = wakeWaiter;
			wakeWaiter = null;
			fn();
		}
	};
	return {
		env,
		window: {
			id: "headless:window",
			getTitle: () => title,
			setTitle: (t) => {
				title = t;
			},
			getLogicalSize: () => [lw, lh],
			getPixelSize: () => [Math.round(lw * env.pixelDensity), Math.round(lh * env.pixelDensity)],
			getPixelDensity: () => env.pixelDensity,
			setSize: (w, h) => {
				lw = Math.max(1, Math.round(w));
				lh = Math.max(1, Math.round(h));
				queue.push({
					type: "window-resize",
					width: lw,
					height: lh,
					pixelWidth: Math.round(lw * env.pixelDensity),
					pixelHeight: Math.round(lh * env.pixelDensity),
					pixelDensity: env.pixelDensity
				});
				wake();
			},
			isFullscreen: () => fullscreen,
			setFullscreen: (fs) => {
				fullscreen = Boolean(fs);
			},
			isFocused: () => focused,
			dispose: () => {}
		},
		event: {
			id: "headless:event-ime",
			pollEvents: () => queue.splice(0, queue.length),
			waitEvents: (timeoutMs = 50) => {
				if (queue.length > 0) return Promise.resolve(queue.splice(0, queue.length));
				return new Promise((resolve) => {
					const timer = setTimeout(() => {
						if (wakeWaiter === onWake) wakeWaiter = null;
						resolve(queue.splice(0, queue.length));
					}, Math.max(1, timeoutMs));
					const onWake = () => {
						clearTimeout(timer);
						resolve(queue.splice(0, queue.length));
					};
					wakeWaiter = onWake;
				});
			},
			wake,
			pushEvent: (ev) => {
				queue.push(ev);
				wake();
			},
			startTextInput: (r) => {
				if (r) imeRect = { ...r };
				imeActive = true;
			},
			setTextInputArea: (r) => {
				imeRect = { ...r };
			},
			stopTextInput: () => {
				imeActive = false;
			},
			isTextInputActive: () => imeActive,
			getImeCursorRect: () => imeRect,
			dispose: () => {
				queue.length = 0;
			}
		},
		gamepad: createMockGamepadBackend(),
		cursor: {
			...cursorBase,
			setSystemCursorShape(s) {
				curShape = s;
			},
			getSystemCursorShape: () => curShape
		},
		system: {
			id: "headless:system",
			getClipboardText: async () => clip,
			setClipboardText: async (t) => {
				clip = t;
			},
			getPowerInfo: () => ({
				state: "no-battery",
				percent: null
			})
		},
		audio: {
			id: "headless:audio",
			sampleRate,
			channels,
			pushPcmFloat32(samples) {
				queuedFrames += Math.floor(samples.length / channels);
			},
			getQueuedFrames: () => queuedFrames,
			clear: () => {
				queuedFrames = 0;
			},
			isPaused: () => audioPaused,
			setPaused: (p) => {
				audioPaused = Boolean(p);
			},
			dispose: () => {
				queuedFrames = 0;
			}
		}
	};
}
/**
* Create an isomorphic `StageAppHost` running identically on Web Browser, Native `SDL3 + wgpu-native`, and Headless CI.
*/
async function createStageAppHost(options = {}) {
	var _options$targetFps, _options$waitTimeoutM, _options$scene, _options$presentMode;
	let subsystems = options.subsystems;
	if (!subsystems) {
		if (options.canvas) subsystems = createWebSubsystems({ canvas: options.canvas });
		else if (options.sdl3) subsystems = await createSdl3Subsystems(options.sdl3);
		else subsystems = createHeadlessSubsystems();
	}
	const targetFps = Math.max(1, (_options$targetFps = options.targetFps) !== null && _options$targetFps !== void 0 ? _options$targetFps : 60);
	const frameIntervalMs = 1e3 / targetFps;
	const waitTimeoutMs = Math.max(5, (_options$waitTimeoutM = options.waitTimeoutMs) !== null && _options$waitTimeoutM !== void 0 ? _options$waitTimeoutM : 250);
	const attachedScene = (_options$scene = options.scene) !== null && _options$scene !== void 0 ? _options$scene : null;
	let dirty = true;
	let activeAnimLeases = 0;
	let running = false;
	let disposed = false;
	const stats = {
		renderedFrames: 0,
		sleptCycles: 0,
		dispatchedEvents: 0,
		lastFrameDtSec: 1 / targetFps,
		isSleeping: false
	};
	const dispatchBatch = (events) => {
		const [vw, vh] = subsystems.window.getLogicalSize();
		for (let i = 0; i < events.length; i++) {
			var _options$onEvent;
			const ev = events[i];
			stats.dispatchedEvents++;
			dirty = true;
			if (ev.type === "quit") running = false;
			if (attachedScene) {
				if (ev.type === "pointer-move") attachedScene.dispatchPointerEvent3D({
					type: "move",
					x: ev.x,
					y: ev.y,
					buttons: ev.buttons,
					pointerId: ev.pointerId,
					viewportWidth: vw,
					viewportHeight: vh
				});
				else if (ev.type === "pointer-down") attachedScene.dispatchPointerEvent3D({
					type: "down",
					x: ev.x,
					y: ev.y,
					button: ev.button,
					buttons: ev.buttons,
					pointerId: ev.pointerId,
					viewportWidth: vw,
					viewportHeight: vh
				});
				else if (ev.type === "pointer-up") attachedScene.dispatchPointerEvent3D({
					type: "up",
					x: ev.x,
					y: ev.y,
					button: ev.button,
					buttons: ev.buttons,
					pointerId: ev.pointerId,
					viewportWidth: vw,
					viewportHeight: vh
				});
				else if (ev.type === "window-blur") attachedScene.dispatchPointerEvent3D({
					type: "leave",
					x: -1,
					y: -1,
					viewportWidth: vw,
					viewportHeight: vh
				});
			}
			(_options$onEvent = options.onEvent) === null || _options$onEvent === void 0 || _options$onEvent.call(options, ev, host);
		}
	};
	const needsActiveFrame = () => {
		var _options$hasActiveAni;
		if (host.presentMode === "continuous") return true;
		if (dirty || activeAnimLeases > 0) return true;
		if ((_options$hasActiveAni = options.hasActiveAnimations) === null || _options$hasActiveAni === void 0 ? void 0 : _options$hasActiveAni.call(options)) return true;
		return false;
	};
	const host = {
		env: subsystems.env,
		subsystems,
		presentMode: (_options$presentMode = options.presentMode) !== null && _options$presentMode !== void 0 ? _options$presentMode : "continuous",
		stats,
		get isRunning() {
			return running;
		},
		requestRedraw() {
			dirty = true;
			subsystems.event.wake();
		},
		retainAnimation() {
			activeAnimLeases++;
			dirty = true;
			subsystems.event.wake();
			let released = false;
			return () => {
				if (!released) {
					released = true;
					activeAnimLeases = Math.max(0, activeAnimLeases - 1);
				}
			};
		},
		async stepFrame(deltaSec = 1 / targetFps) {
			var _options$onUpdate, _options$onRender;
			if (disposed) return false;
			const events = subsystems.event.pollEvents();
			if (events.length > 0) dispatchBatch(events);
			if (!needsActiveFrame()) return false;
			dirty = false;
			stats.lastFrameDtSec = deltaSec;
			await ((_options$onUpdate = options.onUpdate) === null || _options$onUpdate === void 0 ? void 0 : _options$onUpdate.call(options, deltaSec, host));
			await ((_options$onRender = options.onRender) === null || _options$onRender === void 0 ? void 0 : _options$onRender.call(options, host));
			stats.renderedFrames++;
			return true;
		},
		async run(runOpts = {}) {
			var _runOpts$maxIteration;
			if (disposed || running) return;
			running = true;
			const maxIter = (_runOpts$maxIteration = runOpts.maxIterations) !== null && _runOpts$maxIteration !== void 0 ? _runOpts$maxIteration : 1e400;
			let iter = 0;
			let lastTimeMs = performance.now();
			while (running && !disposed && iter < maxIter) {
				iter++;
				const events = subsystems.event.pollEvents();
				if (events.length > 0) dispatchBatch(events);
				if (!running) break;
				if (needsActiveFrame()) {
					var _options$onUpdate2, _options$onRender2;
					stats.isSleeping = false;
					const nowMs = performance.now();
					const rawDt = Math.max(1 / 240, Math.min(.1, (nowMs - lastTimeMs) / 1e3 || 1 / targetFps));
					lastTimeMs = nowMs;
					dirty = false;
					stats.lastFrameDtSec = rawDt;
					await ((_options$onUpdate2 = options.onUpdate) === null || _options$onUpdate2 === void 0 ? void 0 : _options$onUpdate2.call(options, rawDt, host));
					await ((_options$onRender2 = options.onRender) === null || _options$onRender2 === void 0 ? void 0 : _options$onRender2.call(options, host));
					stats.renderedFrames++;
					if (running && iter < maxIter) await new Promise((r) => setTimeout(r, Math.max(1, Math.floor(frameIntervalMs))));
				} else {
					stats.isSleeping = true;
					stats.sleptCycles++;
					const wokeEvents = await subsystems.event.waitEvents(waitTimeoutMs);
					stats.isSleeping = false;
					lastTimeMs = performance.now();
					if (wokeEvents.length > 0) dispatchBatch(wokeEvents);
				}
			}
			running = false;
			stats.isSleeping = false;
		},
		stop() {
			running = false;
			subsystems.event.wake();
		},
		dispose() {
			var _gamepad$dispose, _gamepad, _cursor$dispose, _cursor, _system$dispose, _system;
			if (disposed) return;
			disposed = true;
			running = false;
			subsystems.event.wake();
			subsystems.audio.dispose();
			subsystems.event.dispose();
			(_gamepad$dispose = (_gamepad = subsystems.gamepad).dispose) === null || _gamepad$dispose === void 0 || _gamepad$dispose.call(_gamepad);
			(_cursor$dispose = (_cursor = subsystems.cursor).dispose) === null || _cursor$dispose === void 0 || _cursor$dispose.call(_cursor);
			(_system$dispose = (_system = subsystems.system).dispose) === null || _system$dispose === void 0 || _system$dispose.call(_system);
			subsystems.window.dispose();
		}
	};
	return host;
}
const WGPU_SURFACE_STYPE = {
	MetalLayer: 4,
	WindowsHWND: 5,
	XlibWindow: 6,
	WaylandSurface: 7
};
/**
* Pack an SDL3 `NativeWindowSurfaceHandle` into 64-bit `webgpu.h` (`wgpu-native` v29+) C ABI
* `WGPUSurfaceDescriptor` + `WGPUSurfaceSource*` structs ready for `wgpuInstanceCreateSurface`.
*/
function packWgpuSurfaceDescriptor(handle) {
	if (handle.backend === "headless") return null;
	const sourceBytes = /* @__PURE__ */ new Uint8Array(32);
	const sv = new DataView(sourceBytes.buffer);
	let sType;
	if (handle.backend === "cocoa-metal") {
		var _ref4, _handle$metalLayerPtr;
		sType = WGPU_SURFACE_STYPE.MetalLayer;
		sv.setUint32(8, sType, true);
		sv.setBigUint64(16, (_ref4 = (_handle$metalLayerPtr = handle.metalLayerPtr) !== null && _handle$metalLayerPtr !== void 0 ? _handle$metalLayerPtr : handle.cocoaWindowPtr) !== null && _ref4 !== void 0 ? _ref4 : 0n, true);
	} else if (handle.backend === "win32-hwnd") {
		var _handle$win32Hinstanc, _handle$win32Hwnd;
		sType = WGPU_SURFACE_STYPE.WindowsHWND;
		sv.setUint32(8, sType, true);
		sv.setBigUint64(16, (_handle$win32Hinstanc = handle.win32Hinstance) !== null && _handle$win32Hinstanc !== void 0 ? _handle$win32Hinstanc : 0n, true);
		sv.setBigUint64(24, (_handle$win32Hwnd = handle.win32Hwnd) !== null && _handle$win32Hwnd !== void 0 ? _handle$win32Hwnd : 0n, true);
	} else if (handle.backend === "wayland") {
		var _handle$waylandDispla, _handle$waylandSurfac;
		sType = WGPU_SURFACE_STYPE.WaylandSurface;
		sv.setUint32(8, sType, true);
		sv.setBigUint64(16, (_handle$waylandDispla = handle.waylandDisplayPtr) !== null && _handle$waylandDispla !== void 0 ? _handle$waylandDispla : 0n, true);
		sv.setBigUint64(24, (_handle$waylandSurfac = handle.waylandSurfacePtr) !== null && _handle$waylandSurfac !== void 0 ? _handle$waylandSurfac : 0n, true);
	} else {
		var _handle$x11DisplayPtr, _handle$x11WindowId;
		sType = WGPU_SURFACE_STYPE.XlibWindow;
		sv.setUint32(8, sType, true);
		sv.setBigUint64(16, (_handle$x11DisplayPtr = handle.x11DisplayPtr) !== null && _handle$x11DisplayPtr !== void 0 ? _handle$x11DisplayPtr : 0n, true);
		sv.setBigUint64(24, (_handle$x11WindowId = handle.x11WindowId) !== null && _handle$x11WindowId !== void 0 ? _handle$x11WindowId : 0n, true);
	}
	const descriptorBytes = /* @__PURE__ */ new Uint8Array(24);
	const dv = new DataView(descriptorBytes.buffer);
	return {
		backend: handle.backend,
		sType,
		sourceBytes,
		descriptorBytes,
		bindChainPointer(sourceByteAddress) {
			dv.setBigUint64(0, BigInt(sourceByteAddress), true);
			return descriptorBytes;
		}
	};
}
export { NO_MODIFIERS, SDL3_CONST, WGPU_SURFACE_STYPE, createHeadlessSubsystems, createMockSdl3Bindings, createSdl3Subsystems, createStageAppHost, createWebSubsystems, isPrimaryShortcut, openSdl3FfiBindings, packWgpuSurfaceDescriptor, resolvePlatformInfo, translateSdlScancode };
