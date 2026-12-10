// \0rolldown/runtime.js
var __defProp = Object.defineProperty;
var __exportAll = (all, flags) => {
	let target = Object.setPrototypeOf({}, null);
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!(flags & 1)) __defProp(target, Symbol.toStringTag, { value: "Module" });
	return flags & 2 ? target : Object.preventExtensions(target);
};
// src/webgpu-headless.ts
var webgpu_headless_exports = /* @__PURE__ */ __exportAll({ requestHeadlessWebGpu: () => requestHeadlessWebGpu });
const dynamicImport = (specifier) => import(
	/* @vite-ignore */
	specifier
);
function isBunRuntime() {
	const g = globalThis;
	return Boolean(g.Bun && typeof g.Bun.version === "string");
}
function getProcessLike() {
	var _g$process;
	return (_g$process = globalThis.process) !== null && _g$process !== void 0 ? _g$process : null;
}
async function tryLoadExternalModule(specifier, explicit) {
	if (explicit) return explicit;
	try {
		var _mod$default;
		const mod = await dynamicImport(specifier);
		return (_mod$default = mod === null || mod === void 0 ? void 0 : mod.default) !== null && _mod$default !== void 0 ? _mod$default : mod;
	} catch {}
	const proc = getProcessLike();
	if (!proc || typeof proc.cwd !== "function") return null;
	try {
		const [modNs, pathNs, urlNs] = await Promise.all([
			dynamicImport("node:module"),
			dynamicImport("node:path"),
			dynamicImport("node:url")
		]);
		const req = modNs.createRequire(pathNs.join(proc.cwd(), "__stage_host_resolve__.cjs"));
		try {
			return req(specifier);
		} catch {
			var _esm$default;
			const resolved = req.resolve(specifier);
			const esm = await dynamicImport(urlNs.pathToFileURL(resolved).href);
			return (_esm$default = esm === null || esm === void 0 ? void 0 : esm.default) !== null && _esm$default !== void 0 ? _esm$default : esm;
		}
	} catch {
		return null;
	}
}
async function resolveWgpuLibPath(explicitPath) {
	var _ref, _ref2, _proc$env, _proc$env2;
	const proc = getProcessLike();
	const envPath = (_ref = (_ref2 = explicitPath !== null && explicitPath !== void 0 ? explicitPath : proc === null || proc === void 0 || (_proc$env = proc.env) === null || _proc$env === void 0 ? void 0 : _proc$env.STAGE_WGPU_LIB) !== null && _ref2 !== void 0 ? _ref2 : proc === null || proc === void 0 || (_proc$env2 = proc.env) === null || _proc$env2 === void 0 ? void 0 : _proc$env2.WGPU_NATIVE_LIB) !== null && _ref !== void 0 ? _ref : null;
	if (envPath) return String(envPath);
	if (!proc) return null;
	try {
		var _proc$platform;
		const [fsNs, pathNs, osNs] = await Promise.all([
			dynamicImport("node:fs"),
			dynamicImport("node:path"),
			dynamicImport("node:os")
		]);
		const plat = (_proc$platform = proc.platform) !== null && _proc$platform !== void 0 ? _proc$platform : "linux";
		const libNames = plat === "darwin" ? ["libwgpu_native.dylib"] : plat === "win32" ? ["wgpu_native.dll", "libwgpu_native.dll"] : ["libwgpu_native.so"];
		const cwd = typeof proc.cwd === "function" ? proc.cwd() : ".";
		const home = typeof osNs.homedir === "function" ? osNs.homedir() : "";
		const searchDirs = [
			cwd,
			pathNs.join(cwd, "lib"),
			pathNs.join(cwd, "native"),
			...home ? [
				pathNs.join(home, ".cache", "holt-stage", "wgpu", "lib"),
				pathNs.join(home, ".cache", "holt-stage", "wgpu"),
				pathNs.join(home, ".local", "lib")
			] : [],
			"/usr/local/lib",
			"/usr/lib",
			"/opt/homebrew/lib"
		];
		for (const dir of searchDirs) for (const name of libNames) {
			const candidate = pathNs.join(dir, name);
			if (fsNs.existsSync(candidate)) return candidate;
		}
	} catch {}
	return null;
}
/**
* On headless Linux servers without system `/usr/share/vulkan/icd.d/*.json`, automatically wire
* Playwright / Chromium's bundled SwiftShader Vulkan ICD (`vk_swiftshader_icd.json`) into `VK_ICD_FILENAMES`
* when the caller has not explicitly configured `VK_ICD_FILENAMES` or `VK_DRIVER_FILES`.
*/
async function ensureHeadlessVulkanIcd() {
	const proc = getProcessLike();
	if (!(proc === null || proc === void 0 ? void 0 : proc.env) || proc.platform !== "linux") return;
	if (proc.env.VK_ICD_FILENAMES || proc.env.VK_DRIVER_FILES) return;
	try {
		const [fsNs, pathNs, osNs] = await Promise.all([
			dynamicImport("node:fs"),
			dynamicImport("node:path"),
			dynamicImport("node:os")
		]);
		for (const dir of [
			"/usr/share/vulkan/icd.d",
			"/etc/vulkan/icd.d",
			"/usr/local/share/vulkan/icd.d"
		]) {
			if (!fsNs.existsSync(dir)) continue;
			if (fsNs.readdirSync(dir).some((f) => f.endsWith(".json"))) return;
		}
		const home = typeof osNs.homedir === "function" ? osNs.homedir() : "";
		const pwRoots = [proc.env.PLAYWRIGHT_BROWSERS_PATH, home ? pathNs.join(home, ".cache", "ms-playwright") : ""].filter(Boolean);
		for (const root of pwRoots) {
			if (!fsNs.existsSync(root)) continue;
			const entries = fsNs.readdirSync(root).sort().reverse();
			for (const entry of entries) {
				if (!entry.startsWith("chromium")) continue;
				for (const sub of [
					"chrome-linux64",
					"chrome-linux",
					"chrome-headless-shell-linux64",
					"chrome-headless-shell-linux"
				]) {
					const icd = pathNs.join(root, entry, sub, "vk_swiftshader_icd.json");
					if (fsNs.existsSync(icd)) {
						proc.env.VK_ICD_FILENAMES = icd;
						if (isBunRuntime()) try {
							const ffi = await dynamicImport("bun:ffi");
							const enc = new TextEncoder();
							const libc = ffi.dlopen("libc.so.6", { setenv: {
								args: [
									ffi.FFIType.ptr,
									ffi.FFIType.ptr,
									ffi.FFIType.i32
								],
								returns: ffi.FFIType.i32
							} });
							const kBuf = enc.encode("VK_ICD_FILENAMES\0");
							const vBuf = enc.encode(`${icd}\0`);
							libc.symbols.setenv(ffi.ptr(kBuf), ffi.ptr(vBuf), 0);
						} catch {}
						return;
					}
				}
			}
		}
	} catch {}
}
const WGPUSType_ShaderSourceWGSL = 2;
const WGPUCallbackMode_AllowSpontaneous = 3;
const WGPUPowerPreference_LowPower = 1;
const WGPUPowerPreference_HighPerformance = 2;
const WGPUTextureDimension_2D = 2;
const WGPUTextureFormat_RGBA8Unorm = 22;
const WGPUTextureFormat_BGRA8Unorm = 27;
const WGPUTextureFormat_RGBA16Float = 40;
const WGPUTextureFormat_Depth24Plus = 46;
const WGPUTextureFormat_Depth32Float = 48;
const WGPUTextureViewDimension_2D = 2;
const WGPUTextureAspect_All = 1;
const WGPUOptionalBool_False = 0;
const WGPUOptionalBool_True = 1;
const WGPUCompareFunction_Less = 2;
const WGPUCompareFunction_LessEqual = 4;
const WGPUCompareFunction_Always = 8;
const WGPUFilterMode_Nearest = 1;
const WGPUFilterMode_Linear = 2;
const WGPUAddressMode_ClampToEdge = 1;
const WGPUAddressMode_Repeat = 2;
const WGPUBufferBindingType_Uniform = 2;
const WGPUBufferBindingType_Storage = 3;
const WGPUBufferBindingType_ReadOnlyStorage = 4;
const WGPUSamplerBindingType_Filtering = 2;
const WGPUSamplerBindingType_NonFiltering = 3;
const WGPUSamplerBindingType_Comparison = 4;
const WGPUTextureSampleType_Float = 2;
const WGPUVertexStepMode_Vertex = 1;
const WGPUVertexStepMode_Instance = 2;
const WGPUVertexFormat_Float32 = 28;
const WGPUVertexFormat_Float32x2 = 29;
const WGPUVertexFormat_Float32x3 = 30;
const WGPUVertexFormat_Float32x4 = 31;
const WGPUVertexFormat_Uint32 = 32;
const WGPUVertexFormat_Sint32 = 36;
const WGPUPrimitiveTopology_PointList = 1;
const WGPUPrimitiveTopology_LineList = 2;
const WGPUPrimitiveTopology_LineStrip = 3;
const WGPUPrimitiveTopology_TriangleList = 4;
const WGPUIndexFormat_Uint16 = 1;
const WGPUIndexFormat_Uint32 = 2;
const WGPUFrontFace_CCW = 1;
const WGPUFrontFace_CW = 2;
const WGPUCullMode_None = 1;
const WGPUCullMode_Front = 2;
const WGPUCullMode_Back = 3;
const WGPUColorWriteMask_All = 15n;
const WGPULoadOp_Load = 1;
const WGPULoadOp_Clear = 2;
const WGPUStoreOp_Store = 1;
const WGPUMapMode_Read = 1n;
const WGPU_DEPTH_SLICE_UNDEFINED = 0xffffffff;
function mapBlendFactor(f) {
	switch (f) {
		case "zero": return 1;
		case "one": return 2;
		case "src": return 3;
		case "one-minus-src": return 4;
		case "src-alpha": return 5;
		case "one-minus-src-alpha": return 6;
		case "dst": return 7;
		case "one-minus-dst": return 8;
		case "dst-alpha": return 9;
		case "one-minus-dst-alpha": return 10;
		default: return 2;
	}
}
function mapBlendOp(op) {
	switch (op) {
		case "subtract": return 2;
		case "reverse-subtract": return 3;
		case "min": return 4;
		case "max": return 5;
		default: return 1;
	}
}
function mapVertexFormat(fmt) {
	switch (fmt) {
		case "float32": return WGPUVertexFormat_Float32;
		case "float32x2": return WGPUVertexFormat_Float32x2;
		case "float32x3": return WGPUVertexFormat_Float32x3;
		case "float32x4": return WGPUVertexFormat_Float32x4;
		case "uint32": return WGPUVertexFormat_Uint32;
		case "sint32": return WGPUVertexFormat_Sint32;
		default: return WGPUVertexFormat_Float32x4;
	}
}
function mapTextureFormat(fmt) {
	switch (fmt) {
		case "bgra8unorm": return WGPUTextureFormat_BGRA8Unorm;
		case "rgba16float": return WGPUTextureFormat_RGBA16Float;
		case "depth24plus": return WGPUTextureFormat_Depth24Plus;
		case "depth32float": return WGPUTextureFormat_Depth32Float;
		default: return WGPUTextureFormat_RGBA8Unorm;
	}
}
function mapCompareFunction(fn) {
	switch (fn) {
		case "less": return WGPUCompareFunction_Less;
		case "less-equal": return WGPUCompareFunction_LessEqual;
		case "always": return WGPUCompareFunction_Always;
		default: return WGPUCompareFunction_Less;
	}
}
function mapPrimitiveTopology(topo) {
	switch (topo) {
		case "point-list": return WGPUPrimitiveTopology_PointList;
		case "line-list": return WGPUPrimitiveTopology_LineList;
		case "line-strip": return WGPUPrimitiveTopology_LineStrip;
		default: return WGPUPrimitiveTopology_TriangleList;
	}
}
function mapCullMode(cull) {
	switch (cull) {
		case "front": return WGPUCullMode_Front;
		case "back": return WGPUCullMode_Back;
		default: return WGPUCullMode_None;
	}
}
const BUN_TINYCC_BRIDGE_SRC = `
#include <stdint.h>
#include <stddef.h>
typedef struct { const char* data; size_t length; } WGPUStringView;
typedef struct { const void* next; uint32_t featureLevel; uint32_t powerPreference; uint32_t forceFallback; uint32_t backendType; void* surface; } WGPURequestAdapterOptions;
typedef void (*AdapterCb)(uint32_t status, void* adapter, WGPUStringView msg, void* u1, void* u2);
typedef struct { const void* next; uint32_t mode; AdapterCb callback; void* u1; void* u2; } WGPURequestAdapterCallbackInfo;
typedef void (*DeviceCb)(uint32_t status, void* device, WGPUStringView msg, void* u1, void* u2);
typedef struct { const void* next; uint32_t mode; DeviceCb callback; void* u1; void* u2; } WGPURequestDeviceCallbackInfo;
typedef void (*MapCb)(uint32_t status, WGPUStringView msg, void* u1, void* u2);
typedef struct { const void* next; uint32_t mode; MapCb callback; void* u1; void* u2; } WGPUBufferMapCallbackInfo;

typedef uint64_t (*ReqAdapterFn)(void*, const WGPURequestAdapterOptions*, WGPURequestAdapterCallbackInfo);
typedef uint64_t (*ReqDeviceFn)(void*, const void*, WGPURequestDeviceCallbackInfo);
typedef uint64_t (*MapAsyncFn)(void*, uint64_t, size_t, size_t, WGPUBufferMapCallbackInfo);
typedef uint32_t (*PollFn)(void*, uint32_t, const void*);
typedef const void* (*GetConstRangeFn)(void*, size_t, size_t);
typedef void (*UnmapFn)(void*);

static void on_adapter(uint32_t s, void* a, WGPUStringView m, void* u1, void* u2) { (void)m; (void)u2; if (s == 1) *(void**)u1 = a; }
static void on_device(uint32_t s, void* d, WGPUStringView m, void* u1, void* u2) { (void)m; (void)u2; if (s == 1) *(void**)u1 = d; }
static void on_map(uint32_t s, WGPUStringView m, void* u1, void* u2) { (void)m; (void)u2; *(uint32_t*)u1 = s; }

uint64_t holt_req_adapter(uint64_t fn, uint64_t inst, uint32_t powerPref) {
  void* adapter = NULL;
  WGPURequestAdapterOptions opts = { NULL, 0, powerPref, 0, 0, NULL };
  WGPURequestAdapterCallbackInfo cb = { NULL, 3, on_adapter, &adapter, NULL };
  ((ReqAdapterFn)(uintptr_t)fn)((void*)(uintptr_t)inst, &opts, cb);
  return (uint64_t)(uintptr_t)adapter;
}
uint64_t holt_req_device(uint64_t fn, uint64_t adapter) {
  void* dev = NULL;
  WGPURequestDeviceCallbackInfo cb = { NULL, 3, on_device, &dev, NULL };
  ((ReqDeviceFn)(uintptr_t)fn)((void*)(uintptr_t)adapter, NULL, cb);
  return (uint64_t)(uintptr_t)dev;
}
uint32_t holt_read_buffer_sync(
  uint64_t mapFn,
  uint64_t pollFn,
  uint64_t rangeFn,
  uint64_t unmapFn,
  uint64_t dev,
  uint64_t buf,
  uint64_t dst,
  uint64_t size
) {
  uint32_t status = 0;
  WGPUBufferMapCallbackInfo cb = { NULL, 3, on_map, &status, NULL };
  ((MapAsyncFn)(uintptr_t)mapFn)((void*)(uintptr_t)buf, 1, 0, (size_t)size, cb);
  ((PollFn)(uintptr_t)pollFn)((void*)(uintptr_t)dev, 1, NULL);
  if (status != 1) return 0;
  const uint8_t* src = (const uint8_t*)((GetConstRangeFn)(uintptr_t)rangeFn)((void*)(uintptr_t)buf, 0, (size_t)size);
  if (!src) {
    ((UnmapFn)(uintptr_t)unmapFn)((void*)(uintptr_t)buf);
    return 0;
  }
  uint8_t* out = (uint8_t*)(uintptr_t)dst;
  size_t n = (size_t)size;
  size_t i = 0;
  for (; i + 8 <= n; i += 8) *(uint64_t*)(out + i) = *(const uint64_t*)(src + i);
  for (; i < n; i++) out[i] = src[i];
  ((UnmapFn)(uintptr_t)unmapFn)((void*)(uintptr_t)buf);
  return 1;
}
`;
let cachedBunHelperSymbols = null;
async function getBunStructBridge(bunFfi) {
	var _proc$pid;
	if (cachedBunHelperSymbols) return cachedBunHelperSymbols;
	const [fsNs, osNs, pathNs] = await Promise.all([
		dynamicImport("node:fs"),
		dynamicImport("node:os"),
		dynamicImport("node:path")
	]);
	const proc = getProcessLike();
	const cPath = pathNs.join(osNs.tmpdir(), `holt-stage-wgpu-cc-${(_proc$pid = proc === null || proc === void 0 ? void 0 : proc.pid) !== null && _proc$pid !== void 0 ? _proc$pid : 0}.c`);
	fsNs.writeFileSync(cPath, BUN_TINYCC_BRIDGE_SRC);
	try {
		cachedBunHelperSymbols = bunFfi.cc({
			source: cPath,
			symbols: {
				holt_req_adapter: {
					args: [
						"u64",
						"u64",
						"u32"
					],
					returns: "u64"
				},
				holt_req_device: {
					args: ["u64", "u64"],
					returns: "u64"
				},
				holt_read_buffer_sync: {
					args: [
						"u64",
						"u64",
						"u64",
						"u64",
						"u64",
						"u64",
						"u64",
						"u64"
					],
					returns: "u32"
				}
			}
		}).symbols;
		return cachedBunHelperSymbols;
	} finally {
		try {
			fsNs.rmSync(cPath, { force: true });
		} catch {}
	}
}
async function openBunFfiDriver(libPath) {
	const bunFfi = await dynamicImport("bun:ffi");
	const { dlopen, ptr } = bunFfi;
	const s = dlopen(libPath, {
		wgpuCreateInstance: {
			args: ["u64"],
			returns: "u64"
		},
		wgpuInstanceRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuInstanceRequestAdapter: {
			args: [
				"u64",
				"u64",
				"u64"
			],
			returns: "u64"
		},
		wgpuAdapterRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuAdapterRequestDevice: {
			args: [
				"u64",
				"u64",
				"u64"
			],
			returns: "u64"
		},
		wgpuDeviceGetQueue: {
			args: ["u64"],
			returns: "u64"
		},
		wgpuDevicePoll: {
			args: [
				"u64",
				"u32",
				"u64"
			],
			returns: "u32"
		},
		wgpuDeviceDestroy: {
			args: ["u64"],
			returns: "void"
		},
		wgpuDeviceRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuQueueRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuDeviceCreateBuffer: {
			args: ["u64", "u64"],
			returns: "u64"
		},
		wgpuBufferMapAsync: {
			args: [
				"u64",
				"u64",
				"u64",
				"u64",
				"u64"
			],
			returns: "u64"
		},
		wgpuBufferGetConstMappedRange: {
			args: [
				"u64",
				"u64",
				"u64"
			],
			returns: "u64"
		},
		wgpuBufferUnmap: {
			args: ["u64"],
			returns: "void"
		},
		wgpuBufferDestroy: {
			args: ["u64"],
			returns: "void"
		},
		wgpuBufferRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuDeviceCreateTexture: {
			args: ["u64", "u64"],
			returns: "u64"
		},
		wgpuTextureCreateView: {
			args: ["u64", "u64"],
			returns: "u64"
		},
		wgpuTextureDestroy: {
			args: ["u64"],
			returns: "void"
		},
		wgpuTextureRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuTextureViewRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuDeviceCreateSampler: {
			args: ["u64", "u64"],
			returns: "u64"
		},
		wgpuSamplerRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuDeviceCreateShaderModule: {
			args: ["u64", "u64"],
			returns: "u64"
		},
		wgpuShaderModuleRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuDeviceCreateBindGroupLayout: {
			args: ["u64", "u64"],
			returns: "u64"
		},
		wgpuBindGroupLayoutRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuDeviceCreatePipelineLayout: {
			args: ["u64", "u64"],
			returns: "u64"
		},
		wgpuPipelineLayoutRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuDeviceCreateRenderPipeline: {
			args: ["u64", "u64"],
			returns: "u64"
		},
		wgpuRenderPipelineRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuDeviceCreateComputePipeline: {
			args: ["u64", "u64"],
			returns: "u64"
		},
		wgpuComputePipelineRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuDeviceCreateBindGroup: {
			args: ["u64", "u64"],
			returns: "u64"
		},
		wgpuBindGroupRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuDeviceCreateCommandEncoder: {
			args: ["u64", "u64"],
			returns: "u64"
		},
		wgpuCommandEncoderBeginRenderPass: {
			args: ["u64", "u64"],
			returns: "u64"
		},
		wgpuCommandEncoderBeginComputePass: {
			args: ["u64", "u64"],
			returns: "u64"
		},
		wgpuCommandEncoderCopyBufferToBuffer: {
			args: [
				"u64",
				"u64",
				"u64",
				"u64",
				"u64",
				"u64"
			],
			returns: "void"
		},
		wgpuCommandEncoderCopyTextureToBuffer: {
			args: [
				"u64",
				"u64",
				"u64",
				"u64"
			],
			returns: "void"
		},
		wgpuCommandEncoderFinish: {
			args: ["u64", "u64"],
			returns: "u64"
		},
		wgpuCommandEncoderRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuCommandBufferRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuRenderPassEncoderSetPipeline: {
			args: ["u64", "u64"],
			returns: "void"
		},
		wgpuRenderPassEncoderSetBindGroup: {
			args: [
				"u64",
				"u32",
				"u64",
				"u64",
				"u64"
			],
			returns: "void"
		},
		wgpuRenderPassEncoderSetVertexBuffer: {
			args: [
				"u64",
				"u32",
				"u64",
				"u64",
				"u64"
			],
			returns: "void"
		},
		wgpuRenderPassEncoderSetIndexBuffer: {
			args: [
				"u64",
				"u64",
				"u32",
				"u64",
				"u64"
			],
			returns: "void"
		},
		wgpuRenderPassEncoderSetScissorRect: {
			args: [
				"u64",
				"u32",
				"u32",
				"u32",
				"u32"
			],
			returns: "void"
		},
		wgpuRenderPassEncoderDrawIndexed: {
			args: [
				"u64",
				"u32",
				"u32",
				"u32",
				"i32",
				"u32"
			],
			returns: "void"
		},
		wgpuRenderPassEncoderDrawIndexedIndirect: {
			args: [
				"u64",
				"u64",
				"u64"
			],
			returns: "void"
		},
		wgpuRenderPassEncoderEnd: {
			args: ["u64"],
			returns: "void"
		},
		wgpuRenderPassEncoderRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuComputePassEncoderSetPipeline: {
			args: ["u64", "u64"],
			returns: "void"
		},
		wgpuComputePassEncoderSetBindGroup: {
			args: [
				"u64",
				"u32",
				"u64",
				"u64",
				"u64"
			],
			returns: "void"
		},
		wgpuComputePassEncoderDispatchWorkgroups: {
			args: [
				"u64",
				"u32",
				"u32",
				"u32"
			],
			returns: "void"
		},
		wgpuComputePassEncoderEnd: {
			args: ["u64"],
			returns: "void"
		},
		wgpuComputePassEncoderRelease: {
			args: ["u64"],
			returns: "void"
		},
		wgpuQueueWriteBuffer: {
			args: [
				"u64",
				"u64",
				"u64",
				"u64",
				"u64"
			],
			returns: "void"
		},
		wgpuQueueWriteTexture: {
			args: [
				"u64",
				"u64",
				"u64",
				"u64",
				"u64",
				"u64"
			],
			returns: "void"
		},
		wgpuQueueSubmit: {
			args: [
				"u64",
				"u64",
				"u64"
			],
			returns: "void"
		}
	}).symbols;
	const helper = await getBunStructBridge(bunFfi);
	const reqAdapterFnPtr = BigInt(s.wgpuInstanceRequestAdapter.ptr);
	const reqDeviceFnPtr = BigInt(s.wgpuAdapterRequestDevice.ptr);
	const mapAsyncFnPtr = BigInt(s.wgpuBufferMapAsync.ptr);
	const pollFnPtr = BigInt(s.wgpuDevicePoll.ptr);
	const rangeFnPtr = BigInt(s.wgpuBufferGetConstMappedRange.ptr);
	const unmapFnPtr = BigInt(s.wgpuBufferUnmap.ptr);
	const submitScratch = /* @__PURE__ */ new BigUint64Array(1);
	const submitScratchU8 = new Uint8Array(submitScratch.buffer);
	const nonEmptyDummy = /* @__PURE__ */ new Uint8Array(4);
	const addrOf = (buf) => {
		if (buf.byteLength === 0) return BigInt(ptr(nonEmptyDummy));
		return BigInt(ptr(buf));
	};
	return {
		backend: "wgpu-bun-ffi",
		addrOf,
		createInstance: () => BigInt(s.wgpuCreateInstance(0n)),
		instanceRelease: (inst) => s.wgpuInstanceRelease(inst),
		requestAdapter: (inst, powerPref) => BigInt(helper.holt_req_adapter(reqAdapterFnPtr, inst, powerPref)),
		adapterRelease: (a) => s.wgpuAdapterRelease(a),
		requestDevice: (a) => BigInt(helper.holt_req_device(reqDeviceFnPtr, a)),
		deviceGetQueue: (d) => BigInt(s.wgpuDeviceGetQueue(d)),
		devicePoll: (d, wait) => Number(s.wgpuDevicePoll(d, wait, 0n)),
		deviceDestroy: (d) => s.wgpuDeviceDestroy(d),
		deviceRelease: (d) => s.wgpuDeviceRelease(d),
		queueRelease: (q) => s.wgpuQueueRelease(q),
		deviceCreateBuffer: (d, p) => BigInt(s.wgpuDeviceCreateBuffer(d, p)),
		bufferDestroy: (b) => s.wgpuBufferDestroy(b),
		bufferRelease: (b) => s.wgpuBufferRelease(b),
		readBufferSync: (dev, buf, dst, byteLength) => Number(helper.holt_read_buffer_sync(mapAsyncFnPtr, pollFnPtr, rangeFnPtr, unmapFnPtr, dev, buf, addrOf(dst), BigInt(byteLength))) === 1,
		deviceCreateTexture: (d, p) => BigInt(s.wgpuDeviceCreateTexture(d, p)),
		textureCreateView: (t, p) => BigInt(s.wgpuTextureCreateView(t, p)),
		textureDestroy: (t) => s.wgpuTextureDestroy(t),
		textureRelease: (t) => s.wgpuTextureRelease(t),
		textureViewRelease: (v) => s.wgpuTextureViewRelease(v),
		deviceCreateSampler: (d, p) => BigInt(s.wgpuDeviceCreateSampler(d, p)),
		samplerRelease: (sp) => s.wgpuSamplerRelease(sp),
		deviceCreateShaderModule: (d, p) => BigInt(s.wgpuDeviceCreateShaderModule(d, p)),
		shaderModuleRelease: (m) => s.wgpuShaderModuleRelease(m),
		deviceCreateBindGroupLayout: (d, p) => BigInt(s.wgpuDeviceCreateBindGroupLayout(d, p)),
		bindGroupLayoutRelease: (bgl) => s.wgpuBindGroupLayoutRelease(bgl),
		deviceCreatePipelineLayout: (d, p) => BigInt(s.wgpuDeviceCreatePipelineLayout(d, p)),
		pipelineLayoutRelease: (pl) => s.wgpuPipelineLayoutRelease(pl),
		deviceCreateRenderPipeline: (d, p) => BigInt(s.wgpuDeviceCreateRenderPipeline(d, p)),
		renderPipelineRelease: (rp) => s.wgpuRenderPipelineRelease(rp),
		deviceCreateComputePipeline: (d, p) => BigInt(s.wgpuDeviceCreateComputePipeline(d, p)),
		computePipelineRelease: (cp) => s.wgpuComputePipelineRelease(cp),
		deviceCreateBindGroup: (d, p) => BigInt(s.wgpuDeviceCreateBindGroup(d, p)),
		bindGroupRelease: (bg) => s.wgpuBindGroupRelease(bg),
		deviceCreateCommandEncoder: (d, p) => BigInt(s.wgpuDeviceCreateCommandEncoder(d, p)),
		commandEncoderBeginRenderPass: (e, p) => BigInt(s.wgpuCommandEncoderBeginRenderPass(e, p)),
		commandEncoderBeginComputePass: (e, p) => BigInt(s.wgpuCommandEncoderBeginComputePass(e, p)),
		commandEncoderCopyBufferToBuffer: (e, src, srcOff, dst, dstOff, sz) => s.wgpuCommandEncoderCopyBufferToBuffer(e, src, srcOff, dst, dstOff, sz),
		commandEncoderCopyTextureToBuffer: (e, src, dst, sz) => s.wgpuCommandEncoderCopyTextureToBuffer(e, src, dst, sz),
		commandEncoderFinish: (e, p) => BigInt(s.wgpuCommandEncoderFinish(e, p)),
		commandEncoderRelease: (e) => s.wgpuCommandEncoderRelease(e),
		commandBufferRelease: (cb) => s.wgpuCommandBufferRelease(cb),
		renderPassSetPipeline: (p, rp) => s.wgpuRenderPassEncoderSetPipeline(p, rp),
		renderPassSetBindGroup: (p, idx, bg) => s.wgpuRenderPassEncoderSetBindGroup(p, idx, bg, 0n, 0n),
		renderPassSetVertexBuffer: (p, slot, buf, off, sz) => s.wgpuRenderPassEncoderSetVertexBuffer(p, slot, buf, off, sz),
		renderPassSetIndexBuffer: (p, buf, fmt, off, sz) => s.wgpuRenderPassEncoderSetIndexBuffer(p, buf, fmt, off, sz),
		renderPassSetScissorRect: (p, x, y, w, h) => s.wgpuRenderPassEncoderSetScissorRect(p, x, y, w, h),
		renderPassDrawIndexed: (p, ic, instC, fi, bv, fInst) => s.wgpuRenderPassEncoderDrawIndexed(p, ic, instC, fi, bv, fInst),
		renderPassDrawIndexedIndirect: (p, buf, off) => s.wgpuRenderPassEncoderDrawIndexedIndirect(p, buf, off),
		renderPassEnd: (p) => s.wgpuRenderPassEncoderEnd(p),
		renderPassRelease: (p) => s.wgpuRenderPassEncoderRelease(p),
		computePassSetPipeline: (p, cp) => s.wgpuComputePassEncoderSetPipeline(p, cp),
		computePassSetBindGroup: (p, idx, bg) => s.wgpuComputePassEncoderSetBindGroup(p, idx, bg, 0n, 0n),
		computePassDispatchWorkgroups: (p, x, y, z) => s.wgpuComputePassEncoderDispatchWorkgroups(p, x >>> 0, y >>> 0, z >>> 0),
		computePassEnd: (p) => s.wgpuComputePassEncoderEnd(p),
		computePassRelease: (p) => s.wgpuComputePassEncoderRelease(p),
		queueWriteBuffer: (q, b, off, dp, sz) => s.wgpuQueueWriteBuffer(q, b, off, dp, sz),
		queueWriteTexture: (q, dst, dp, dsz, lay, sz) => s.wgpuQueueWriteTexture(q, dst, dp, dsz, lay, sz),
		queueSubmitOne: (q, cmdBuf) => {
			submitScratch[0] = cmdBuf;
			s.wgpuQueueSubmit(q, 1n, addrOf(submitScratchU8));
		}
	};
}
const koffiTypesMemo = /* @__PURE__ */ new WeakMap();
function getKoffiTypes(koffi) {
	const existing = koffiTypesMemo.get(koffi);
	if (existing) return existing;
	koffi.struct("HoltWgpuStringView", {
		data: "uint64_t",
		length: "size_t"
	});
	const ExactAdapterCb = koffi.proto("void HoltWgpuAdapterCb(uint32_t status, uint64_t adapter, HoltWgpuStringView msg, uint64_t u1, uint64_t u2)");
	const AdapterCbInfo = koffi.struct("HoltWgpuAdapterCbInfo", {
		nextInChain: "uint64_t",
		mode: "uint32_t",
		_pad: "uint32_t",
		callback: koffi.pointer(ExactAdapterCb),
		userdata1: "uint64_t",
		userdata2: "uint64_t"
	});
	const ExactDeviceCb = koffi.proto("void HoltWgpuDeviceCb(uint32_t status, uint64_t device, HoltWgpuStringView msg, uint64_t u1, uint64_t u2)");
	const DeviceCbInfo = koffi.struct("HoltWgpuDeviceCbInfo", {
		nextInChain: "uint64_t",
		mode: "uint32_t",
		_pad: "uint32_t",
		callback: koffi.pointer(ExactDeviceCb),
		userdata1: "uint64_t",
		userdata2: "uint64_t"
	});
	const ExactMapCb = koffi.proto("void HoltWgpuMapCb(uint32_t status, HoltWgpuStringView msg, uint64_t u1, uint64_t u2)");
	const MapCbInfo = koffi.struct("HoltWgpuMapCbInfo", {
		nextInChain: "uint64_t",
		mode: "uint32_t",
		_pad: "uint32_t",
		callback: koffi.pointer(ExactMapCb),
		userdata1: "uint64_t",
		userdata2: "uint64_t"
	});
	const proc = getProcessLike();
	let cRuntime;
	try {
		cRuntime = koffi.load((proc === null || proc === void 0 ? void 0 : proc.platform) === "win32" ? "ucrtbase.dll" : null);
	} catch {
		cRuntime = koffi.load((proc === null || proc === void 0 ? void 0 : proc.platform) === "win32" ? "msvcrt.dll" : "libc.so.6");
	}
	const memcpyAddr = cRuntime.func("uint64_t memcpy(void *dst, const void *src, size_t n)");
	const memcpyFromPtr = cRuntime.func("uint64_t memcpy(void *dst, uint64_t src, size_t n)");
	const nonEmptyDummy = /* @__PURE__ */ new Uint8Array(4);
	const addrOf = (buf) => {
		const target = buf.byteLength === 0 ? nonEmptyDummy : buf;
		return BigInt(memcpyAddr(target, target, 0));
	};
	const copyFromPtr = (dst, srcPtr, byteLen) => {
		if (byteLen > 0 && srcPtr !== 0n) memcpyFromPtr(dst, srcPtr, byteLen);
	};
	const entry = {
		AdapterCb: ExactAdapterCb,
		AdapterCbInfo,
		DeviceCb: ExactDeviceCb,
		DeviceCbInfo,
		MapCb: ExactMapCb,
		MapCbInfo,
		addrOf,
		copyFromPtr
	};
	koffiTypesMemo.set(koffi, entry);
	return entry;
}
async function openKoffiDriver(libPath, explicitKoffi) {
	const koffi = await tryLoadExternalModule("koffi", explicitKoffi);
	if (!koffi || typeof koffi.load !== "function") return null;
	const types = getKoffiTypes(koffi);
	const lib = koffi.load(libPath);
	const fCreateInstance = lib.func("uint64_t wgpuCreateInstance(uint64_t desc)");
	const fInstanceRelease = lib.func("void wgpuInstanceRelease(uint64_t inst)");
	const fReqAdapter = lib.func("uint64_t wgpuInstanceRequestAdapter(uint64_t inst, uint64_t opts, HoltWgpuAdapterCbInfo cb)");
	const fAdapterRelease = lib.func("void wgpuAdapterRelease(uint64_t adapter)");
	const fReqDevice = lib.func("uint64_t wgpuAdapterRequestDevice(uint64_t adapter, uint64_t desc, HoltWgpuDeviceCbInfo cb)");
	const fDeviceGetQueue = lib.func("uint64_t wgpuDeviceGetQueue(uint64_t dev)");
	const fDevicePoll = lib.func("uint32_t wgpuDevicePoll(uint64_t dev, uint32_t wait, uint64_t idx)");
	const fDeviceDestroy = lib.func("void wgpuDeviceDestroy(uint64_t dev)");
	const fDeviceRelease = lib.func("void wgpuDeviceRelease(uint64_t dev)");
	const fQueueRelease = lib.func("void wgpuQueueRelease(uint64_t q)");
	const fCreateBuffer = lib.func("uint64_t wgpuDeviceCreateBuffer(uint64_t dev, uint64_t desc)");
	const fBufferMapAsync = lib.func("uint64_t wgpuBufferMapAsync(uint64_t buf, uint64_t mode, size_t off, size_t sz, HoltWgpuMapCbInfo cb)");
	const fBufferGetConstMappedRange = lib.func("uint64_t wgpuBufferGetConstMappedRange(uint64_t buf, size_t off, size_t sz)");
	const fBufferUnmap = lib.func("void wgpuBufferUnmap(uint64_t buf)");
	const fBufferDestroy = lib.func("void wgpuBufferDestroy(uint64_t buf)");
	const fBufferRelease = lib.func("void wgpuBufferRelease(uint64_t buf)");
	const fCreateTexture = lib.func("uint64_t wgpuDeviceCreateTexture(uint64_t dev, uint64_t desc)");
	const fTextureCreateView = lib.func("uint64_t wgpuTextureCreateView(uint64_t tex, uint64_t desc)");
	const fTextureDestroy = lib.func("void wgpuTextureDestroy(uint64_t tex)");
	const fTextureRelease = lib.func("void wgpuTextureRelease(uint64_t tex)");
	const fTextureViewRelease = lib.func("void wgpuTextureViewRelease(uint64_t view)");
	const fCreateSampler = lib.func("uint64_t wgpuDeviceCreateSampler(uint64_t dev, uint64_t desc)");
	const fSamplerRelease = lib.func("void wgpuSamplerRelease(uint64_t samp)");
	const fCreateShaderModule = lib.func("uint64_t wgpuDeviceCreateShaderModule(uint64_t dev, uint64_t desc)");
	const fShaderModuleRelease = lib.func("void wgpuShaderModuleRelease(uint64_t mod)");
	const fCreateBgl = lib.func("uint64_t wgpuDeviceCreateBindGroupLayout(uint64_t dev, uint64_t desc)");
	const fBglRelease = lib.func("void wgpuBindGroupLayoutRelease(uint64_t bgl)");
	const fCreatePl = lib.func("uint64_t wgpuDeviceCreatePipelineLayout(uint64_t dev, uint64_t desc)");
	const fPlRelease = lib.func("void wgpuPipelineLayoutRelease(uint64_t pl)");
	const fCreateRp = lib.func("uint64_t wgpuDeviceCreateRenderPipeline(uint64_t dev, uint64_t desc)");
	const fRpRelease = lib.func("void wgpuRenderPipelineRelease(uint64_t rp)");
	const fCreateCp = lib.func("uint64_t wgpuDeviceCreateComputePipeline(uint64_t dev, uint64_t desc)");
	const fCpRelease = lib.func("void wgpuComputePipelineRelease(uint64_t cp)");
	const fCreateBg = lib.func("uint64_t wgpuDeviceCreateBindGroup(uint64_t dev, uint64_t desc)");
	const fBgRelease = lib.func("void wgpuBindGroupRelease(uint64_t bg)");
	const fCreateCe = lib.func("uint64_t wgpuDeviceCreateCommandEncoder(uint64_t dev, uint64_t desc)");
	const fBeginRp = lib.func("uint64_t wgpuCommandEncoderBeginRenderPass(uint64_t enc, uint64_t desc)");
	const fBeginCp = lib.func("uint64_t wgpuCommandEncoderBeginComputePass(uint64_t enc, uint64_t desc)");
	const fCopyBufToBuf = lib.func("void wgpuCommandEncoderCopyBufferToBuffer(uint64_t enc, uint64_t src, uint64_t srcOff, uint64_t dst, uint64_t dstOff, uint64_t sz)");
	const fCopyTexToBuf = lib.func("void wgpuCommandEncoderCopyTextureToBuffer(uint64_t enc, uint64_t src, uint64_t dst, uint64_t sz)");
	const fCeFinish = lib.func("uint64_t wgpuCommandEncoderFinish(uint64_t enc, uint64_t desc)");
	const fCeRelease = lib.func("void wgpuCommandEncoderRelease(uint64_t enc)");
	const fCbRelease = lib.func("void wgpuCommandBufferRelease(uint64_t cb)");
	const fRpSetPipeline = lib.func("void wgpuRenderPassEncoderSetPipeline(uint64_t pass, uint64_t rp)");
	const fRpSetBg = lib.func("void wgpuRenderPassEncoderSetBindGroup(uint64_t pass, uint32_t idx, uint64_t bg, size_t dynCnt, uint64_t dynOff)");
	const fRpSetVbo = lib.func("void wgpuRenderPassEncoderSetVertexBuffer(uint64_t pass, uint32_t slot, uint64_t buf, uint64_t off, uint64_t sz)");
	const fRpSetIbo = lib.func("void wgpuRenderPassEncoderSetIndexBuffer(uint64_t pass, uint64_t buf, uint32_t fmt, uint64_t off, uint64_t sz)");
	const fRpSetScissor = lib.func("void wgpuRenderPassEncoderSetScissorRect(uint64_t pass, uint32_t x, uint32_t y, uint32_t w, uint32_t h)");
	const fRpDrawIndexed = lib.func("void wgpuRenderPassEncoderDrawIndexed(uint64_t pass, uint32_t ic, uint32_t instC, uint32_t fi, int32_t bv, uint32_t fInst)");
	const fRpDrawIndexedIndirect = lib.func("void wgpuRenderPassEncoderDrawIndexedIndirect(uint64_t pass, uint64_t buf, uint64_t off)");
	const fRpEnd = lib.func("void wgpuRenderPassEncoderEnd(uint64_t pass)");
	const fRpEncoderRelease = lib.func("void wgpuRenderPassEncoderRelease(uint64_t pass)");
	const fCpSetPipeline = lib.func("void wgpuComputePassEncoderSetPipeline(uint64_t pass, uint64_t cp)");
	const fCpSetBg = lib.func("void wgpuComputePassEncoderSetBindGroup(uint64_t pass, uint32_t idx, uint64_t bg, size_t dynCnt, uint64_t dynOff)");
	const fCpDispatch = lib.func("void wgpuComputePassEncoderDispatchWorkgroups(uint64_t pass, uint32_t x, uint32_t y, uint32_t z)");
	const fCpEnd = lib.func("void wgpuComputePassEncoderEnd(uint64_t pass)");
	const fCpEncoderRelease = lib.func("void wgpuComputePassEncoderRelease(uint64_t pass)");
	const fQueueWriteBuffer = lib.func("void wgpuQueueWriteBuffer(uint64_t q, uint64_t buf, uint64_t off, uint64_t data, size_t sz)");
	const fQueueWriteTexture = lib.func("void wgpuQueueWriteTexture(uint64_t q, uint64_t dst, uint64_t data, size_t dsz, uint64_t lay, uint64_t sz)");
	const fQueueSubmit = lib.func("void wgpuQueueSubmit(uint64_t q, size_t cnt, uint64_t cmds)");
	const submitScratch = /* @__PURE__ */ new BigUint64Array(1);
	const submitScratchU8 = new Uint8Array(submitScratch.buffer);
	const addrOf = types.addrOf;
	return {
		backend: "wgpu-node-koffi",
		addrOf,
		createInstance: () => BigInt(fCreateInstance(0n)),
		instanceRelease: (inst) => fInstanceRelease(inst),
		requestAdapter: (inst, powerPref) => {
			const optsBuf = /* @__PURE__ */ new Uint8Array(32);
			new DataView(optsBuf.buffer).setUint32(12, powerPref, true);
			let got = 0n;
			const cbPtr = koffi.register((status, adapter) => {
				if (status === 1) got = BigInt(adapter);
			}, koffi.pointer(types.AdapterCb));
			try {
				fReqAdapter(inst, addrOf(optsBuf), {
					nextInChain: 0n,
					mode: WGPUCallbackMode_AllowSpontaneous,
					_pad: 0,
					callback: cbPtr,
					userdata1: 0n,
					userdata2: 0n
				});
			} finally {
				koffi.unregister(cbPtr);
			}
			return got;
		},
		adapterRelease: (a) => fAdapterRelease(a),
		requestDevice: (a) => {
			let got = 0n;
			const cbPtr = koffi.register((status, device) => {
				if (status === 1) got = BigInt(device);
			}, koffi.pointer(types.DeviceCb));
			try {
				fReqDevice(a, 0n, {
					nextInChain: 0n,
					mode: WGPUCallbackMode_AllowSpontaneous,
					_pad: 0,
					callback: cbPtr,
					userdata1: 0n,
					userdata2: 0n
				});
			} finally {
				koffi.unregister(cbPtr);
			}
			return got;
		},
		deviceGetQueue: (d) => BigInt(fDeviceGetQueue(d)),
		devicePoll: (d, wait) => Number(fDevicePoll(d, wait, 0n)),
		deviceDestroy: (d) => fDeviceDestroy(d),
		deviceRelease: (d) => fDeviceRelease(d),
		queueRelease: (q) => fQueueRelease(q),
		deviceCreateBuffer: (d, p) => BigInt(fCreateBuffer(d, p)),
		bufferDestroy: (b) => fBufferDestroy(b),
		bufferRelease: (b) => fBufferRelease(b),
		readBufferSync: (dev, buf, dst, byteLength) => {
			let mapStatus = 0;
			const cbPtr = koffi.register((status) => {
				mapStatus = status;
			}, koffi.pointer(types.MapCb));
			try {
				fBufferMapAsync(buf, WGPUMapMode_Read, 0, byteLength, {
					nextInChain: 0n,
					mode: WGPUCallbackMode_AllowSpontaneous,
					_pad: 0,
					callback: cbPtr,
					userdata1: 0n,
					userdata2: 0n
				});
				fDevicePoll(dev, 1, 0n);
			} finally {
				koffi.unregister(cbPtr);
			}
			if (mapStatus !== 1) return false;
			try {
				const srcPtr = BigInt(fBufferGetConstMappedRange(buf, 0, byteLength));
				if (!srcPtr) return false;
				types.copyFromPtr(dst, srcPtr, byteLength);
				return true;
			} finally {
				fBufferUnmap(buf);
			}
		},
		deviceCreateTexture: (d, p) => BigInt(fCreateTexture(d, p)),
		textureCreateView: (t, p) => BigInt(fTextureCreateView(t, p)),
		textureDestroy: (t) => fTextureDestroy(t),
		textureRelease: (t) => fTextureRelease(t),
		textureViewRelease: (v) => fTextureViewRelease(v),
		deviceCreateSampler: (d, p) => BigInt(fCreateSampler(d, p)),
		samplerRelease: (sp) => fSamplerRelease(sp),
		deviceCreateShaderModule: (d, p) => BigInt(fCreateShaderModule(d, p)),
		shaderModuleRelease: (m) => fShaderModuleRelease(m),
		deviceCreateBindGroupLayout: (d, p) => BigInt(fCreateBgl(d, p)),
		bindGroupLayoutRelease: (bgl) => fBglRelease(bgl),
		deviceCreatePipelineLayout: (d, p) => BigInt(fCreatePl(d, p)),
		pipelineLayoutRelease: (pl) => fPlRelease(pl),
		deviceCreateRenderPipeline: (d, p) => BigInt(fCreateRp(d, p)),
		renderPipelineRelease: (rp) => fRpRelease(rp),
		deviceCreateComputePipeline: (d, p) => BigInt(fCreateCp(d, p)),
		computePipelineRelease: (cp) => fCpRelease(cp),
		deviceCreateBindGroup: (d, p) => BigInt(fCreateBg(d, p)),
		bindGroupRelease: (bg) => fBgRelease(bg),
		deviceCreateCommandEncoder: (d, p) => BigInt(fCreateCe(d, p)),
		commandEncoderBeginRenderPass: (e, p) => BigInt(fBeginRp(e, p)),
		commandEncoderBeginComputePass: (e, p) => BigInt(fBeginCp(e, p)),
		commandEncoderCopyBufferToBuffer: (e, src, srcOff, dst, dstOff, sz) => fCopyBufToBuf(e, src, srcOff, dst, dstOff, sz),
		commandEncoderCopyTextureToBuffer: (e, src, dst, sz) => fCopyTexToBuf(e, src, dst, sz),
		commandEncoderFinish: (e, p) => BigInt(fCeFinish(e, p)),
		commandEncoderRelease: (e) => fCeRelease(e),
		commandBufferRelease: (cb) => fCbRelease(cb),
		renderPassSetPipeline: (p, rp) => fRpSetPipeline(p, rp),
		renderPassSetBindGroup: (p, idx, bg) => fRpSetBg(p, idx, bg, 0n, 0n),
		renderPassSetVertexBuffer: (p, slot, buf, off, sz) => fRpSetVbo(p, slot, buf, off, sz),
		renderPassSetIndexBuffer: (p, buf, fmt, off, sz) => fRpSetIbo(p, buf, fmt, off, sz),
		renderPassSetScissorRect: (p, x, y, w, h) => fRpSetScissor(p, x, y, w, h),
		renderPassDrawIndexed: (p, ic, instC, fi, bv, fInst) => fRpDrawIndexed(p, ic, instC, fi, bv, fInst),
		renderPassDrawIndexedIndirect: (p, buf, off) => fRpDrawIndexedIndirect(p, buf, off),
		renderPassEnd: (p) => fRpEnd(p),
		renderPassRelease: (p) => fRpEncoderRelease(p),
		computePassSetPipeline: (p, cp) => fCpSetPipeline(p, cp),
		computePassSetBindGroup: (p, idx, bg) => fCpSetBg(p, idx, bg, 0n, 0n),
		computePassDispatchWorkgroups: (p, x, y, z) => fCpDispatch(p, x >>> 0, y >>> 0, z >>> 0),
		computePassEnd: (p) => fCpEnd(p),
		computePassRelease: (p) => fCpEncoderRelease(p),
		queueWriteBuffer: (q, b, off, dp, sz) => fQueueWriteBuffer(q, b, off, dp, sz),
		queueWriteTexture: (q, dst, dp, dsz, lay, sz) => fQueueWriteTexture(q, dst, dp, dsz, lay, sz),
		queueSubmitOne: (q, cmdBuf) => {
			submitScratch[0] = cmdBuf;
			fQueueSubmit(q, 1n, addrOf(submitScratchU8));
		}
	};
}
function asUint8View(data, dataOffset, size) {
	if (ArrayBuffer.isView(data)) {
		var _BYTES_PER_ELEMENT;
		const base = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
		const bpe = (_BYTES_PER_ELEMENT = data.BYTES_PER_ELEMENT) !== null && _BYTES_PER_ELEMENT !== void 0 ? _BYTES_PER_ELEMENT : 1;
		const byteOff = (dataOffset !== null && dataOffset !== void 0 ? dataOffset : 0) * bpe;
		const byteLen = size !== void 0 ? size * bpe : base.byteLength - byteOff;
		return base.subarray(byteOff, byteOff + byteLen);
	}
	const full = new Uint8Array(data);
	const byteOff = dataOffset !== null && dataOffset !== void 0 ? dataOffset : 0;
	const byteLen = size !== null && size !== void 0 ? size : full.byteLength - byteOff;
	return full.subarray(byteOff, byteOff + byteLen);
}
function createWgpuDeviceWrapper(drv, instance, adapter, devPtr, queuePtr) {
	const utf8 = new TextEncoder();
	let destroyed = false;
	const trackedResources = [];
	let padScratch = /* @__PURE__ */ new Uint8Array(256);
	const destroyAll = () => {
		if (destroyed) return;
		destroyed = true;
		for (let i = trackedResources.length - 1; i >= 0; i--) try {
			trackedResources[i]();
		} catch {}
		trackedResources.length = 0;
		try {
			drv.queueRelease(queuePtr);
		} catch {}
		try {
			drv.deviceDestroy(devPtr);
		} catch {}
		try {
			drv.deviceRelease(devPtr);
		} catch {}
		try {
			drv.adapterRelease(adapter);
		} catch {}
		try {
			drv.instanceRelease(instance);
		} catch {}
	};
	return {
		device: {
			queue: {
				writeBuffer(buffer, bufferOffset, data, dataOffset, size) {
					const view = asUint8View(data, dataOffset, size);
					if (view.byteLength === 0) return;
					if ((view.byteLength & 3) === 0) {
						drv.queueWriteBuffer(queuePtr, buffer._ptr, BigInt(bufferOffset), drv.addrOf(view), BigInt(view.byteLength));
						return;
					}
					const aligned = view.byteLength + 3 & -4;
					if (padScratch.byteLength < aligned) padScratch = new Uint8Array(aligned);
					padScratch.fill(0, view.byteLength, aligned);
					padScratch.set(view, 0);
					drv.queueWriteBuffer(queuePtr, buffer._ptr, BigInt(bufferOffset), drv.addrOf(padScratch), BigInt(aligned));
				},
				writeTexture(destination, data, dataLayout, size) {
					var _size$, _size$width, _size$2, _size$height, _size$3, _size$depthOrArrayLay, _destination$mipLevel, _destination$origin$, _destination$origin, _destination$origin$2, _destination$origin2, _destination$origin$3, _destination$origin3, _dataLayout$offset, _dataLayout$rowsPerIm;
					const view = asUint8View(data);
					const w = Array.isArray(size) ? (_size$ = size[0]) !== null && _size$ !== void 0 ? _size$ : 1 : (_size$width = size.width) !== null && _size$width !== void 0 ? _size$width : 1;
					const h = Array.isArray(size) ? (_size$2 = size[1]) !== null && _size$2 !== void 0 ? _size$2 : 1 : (_size$height = size.height) !== null && _size$height !== void 0 ? _size$height : 1;
					const d = Array.isArray(size) ? (_size$3 = size[2]) !== null && _size$3 !== void 0 ? _size$3 : 1 : (_size$depthOrArrayLay = size.depthOrArrayLayers) !== null && _size$depthOrArrayLay !== void 0 ? _size$depthOrArrayLay : 1;
					const dstBuf = /* @__PURE__ */ new Uint8Array(32);
					const dstDv = new DataView(dstBuf.buffer);
					dstDv.setBigUint64(0, destination.texture._ptr, true);
					dstDv.setUint32(8, (_destination$mipLevel = destination.mipLevel) !== null && _destination$mipLevel !== void 0 ? _destination$mipLevel : 0, true);
					dstDv.setUint32(12, (_destination$origin$ = (_destination$origin = destination.origin) === null || _destination$origin === void 0 ? void 0 : _destination$origin[0]) !== null && _destination$origin$ !== void 0 ? _destination$origin$ : 0, true);
					dstDv.setUint32(16, (_destination$origin$2 = (_destination$origin2 = destination.origin) === null || _destination$origin2 === void 0 ? void 0 : _destination$origin2[1]) !== null && _destination$origin$2 !== void 0 ? _destination$origin$2 : 0, true);
					dstDv.setUint32(20, (_destination$origin$3 = (_destination$origin3 = destination.origin) === null || _destination$origin3 === void 0 ? void 0 : _destination$origin3[2]) !== null && _destination$origin$3 !== void 0 ? _destination$origin$3 : 0, true);
					dstDv.setUint32(24, WGPUTextureAspect_All, true);
					const layBuf = /* @__PURE__ */ new Uint8Array(16);
					const layDv = new DataView(layBuf.buffer);
					layDv.setBigUint64(0, BigInt((_dataLayout$offset = dataLayout.offset) !== null && _dataLayout$offset !== void 0 ? _dataLayout$offset : 0), true);
					layDv.setUint32(8, dataLayout.bytesPerRow, true);
					layDv.setUint32(12, (_dataLayout$rowsPerIm = dataLayout.rowsPerImage) !== null && _dataLayout$rowsPerIm !== void 0 ? _dataLayout$rowsPerIm : h, true);
					const extBuf = /* @__PURE__ */ new Uint8Array(12);
					const extDv = new DataView(extBuf.buffer);
					extDv.setUint32(0, w, true);
					extDv.setUint32(4, h, true);
					extDv.setUint32(8, d, true);
					drv.queueWriteTexture(queuePtr, drv.addrOf(dstBuf), drv.addrOf(view), BigInt(view.byteLength), drv.addrOf(layBuf), drv.addrOf(extBuf));
				},
				submit(commandBuffers) {
					for (let i = 0; i < commandBuffers.length; i++) {
						const cb = commandBuffers[i];
						if (!(cb === null || cb === void 0 ? void 0 : cb._ptr)) continue;
						drv.queueSubmitOne(queuePtr, cb._ptr);
						drv.commandBufferRelease(cb._ptr);
						cb._ptr = 0n;
					}
					drv.devicePoll(devPtr, 0);
				}
			},
			createShaderModule(descriptor) {
				const codeBytes = utf8.encode(descriptor.code);
				const wgslBuf = /* @__PURE__ */ new Uint8Array(32);
				const wgslDv = new DataView(wgslBuf.buffer);
				wgslDv.setUint32(8, WGPUSType_ShaderSourceWGSL, true);
				wgslDv.setBigUint64(16, drv.addrOf(codeBytes), true);
				wgslDv.setBigUint64(24, BigInt(codeBytes.byteLength), true);
				const modBuf = /* @__PURE__ */ new Uint8Array(24);
				new DataView(modBuf.buffer).setBigUint64(0, drv.addrOf(wgslBuf), true);
				const handle = drv.deviceCreateShaderModule(devPtr, drv.addrOf(modBuf));
				if (!handle) throw new Error("wgpu-native: failed to compile WGSL shader module");
				let released = false;
				const release = () => {
					if (!released) {
						released = true;
						drv.shaderModuleRelease(handle);
					}
				};
				trackedResources.push(release);
				return {
					_kind: "shader",
					_ptr: handle,
					destroy: release
				};
			},
			createBuffer(descriptor) {
				const byteSize = Math.max(4, Math.ceil(descriptor.size)) + 3 & -4;
				const descBuf = /* @__PURE__ */ new Uint8Array(48);
				const dv = new DataView(descBuf.buffer);
				dv.setBigUint64(24, BigInt(descriptor.usage), true);
				dv.setBigUint64(32, BigInt(byteSize), true);
				dv.setUint32(40, descriptor.mappedAtCreation ? 1 : 0, true);
				const handle = drv.deviceCreateBuffer(devPtr, drv.addrOf(descBuf));
				if (!handle) throw new Error("wgpu-native: failed to allocate GPUBuffer");
				let released = false;
				const release = () => {
					if (!released) {
						released = true;
						drv.bufferDestroy(handle);
						drv.bufferRelease(handle);
					}
				};
				trackedResources.push(release);
				return {
					_kind: "buffer",
					_ptr: handle,
					_byteSize: byteSize,
					destroy: release
				};
			},
			createTexture(descriptor) {
				var _sz$, _sz$width, _sz$2, _sz$height, _sz$3, _sz$depthOrArrayLayer, _descriptor$mipLevelC, _descriptor$sampleCou;
				const sz = descriptor.size;
				const w = Array.isArray(sz) ? (_sz$ = sz[0]) !== null && _sz$ !== void 0 ? _sz$ : 1 : (_sz$width = sz === null || sz === void 0 ? void 0 : sz.width) !== null && _sz$width !== void 0 ? _sz$width : 1;
				const h = Array.isArray(sz) ? (_sz$2 = sz[1]) !== null && _sz$2 !== void 0 ? _sz$2 : 1 : (_sz$height = sz === null || sz === void 0 ? void 0 : sz.height) !== null && _sz$height !== void 0 ? _sz$height : 1;
				const d = Array.isArray(sz) ? (_sz$3 = sz[2]) !== null && _sz$3 !== void 0 ? _sz$3 : 1 : (_sz$depthOrArrayLayer = sz === null || sz === void 0 ? void 0 : sz.depthOrArrayLayers) !== null && _sz$depthOrArrayLayer !== void 0 ? _sz$depthOrArrayLayer : 1;
				const descBuf = /* @__PURE__ */ new Uint8Array(80);
				const dv = new DataView(descBuf.buffer);
				dv.setBigUint64(24, BigInt(descriptor.usage), true);
				dv.setUint32(32, WGPUTextureDimension_2D, true);
				dv.setUint32(36, w, true);
				dv.setUint32(40, h, true);
				dv.setUint32(44, d, true);
				dv.setUint32(48, mapTextureFormat(descriptor.format), true);
				dv.setUint32(52, (_descriptor$mipLevelC = descriptor.mipLevelCount) !== null && _descriptor$mipLevelC !== void 0 ? _descriptor$mipLevelC : 1, true);
				dv.setUint32(56, (_descriptor$sampleCou = descriptor.sampleCount) !== null && _descriptor$sampleCou !== void 0 ? _descriptor$sampleCou : 1, true);
				const handle = drv.deviceCreateTexture(devPtr, drv.addrOf(descBuf));
				if (!handle) throw new Error("wgpu-native: failed to allocate GPUTexture");
				const views = [];
				let released = false;
				const release = () => {
					if (!released) {
						released = true;
						for (let i = 0; i < views.length; i++) drv.textureViewRelease(views[i]);
						views.length = 0;
						drv.textureDestroy(handle);
						drv.textureRelease(handle);
					}
				};
				trackedResources.push(release);
				return {
					_kind: "texture",
					_ptr: handle,
					width: w,
					height: h,
					createView: () => {
						const v = drv.textureCreateView(handle, 0n);
						if (!v) throw new Error("wgpu-native: failed to create GPUTextureView");
						views.push(v);
						return {
							_kind: "view",
							_ptr: v
						};
					},
					destroy: release
				};
			},
			createSampler(descriptor) {
				const descBuf = /* @__PURE__ */ new Uint8Array(64);
				const dv = new DataView(descBuf.buffer);
				const addrU = (descriptor === null || descriptor === void 0 ? void 0 : descriptor.addressModeU) === "repeat" ? WGPUAddressMode_Repeat : WGPUAddressMode_ClampToEdge;
				const addrV = (descriptor === null || descriptor === void 0 ? void 0 : descriptor.addressModeV) === "repeat" ? WGPUAddressMode_Repeat : WGPUAddressMode_ClampToEdge;
				const mag = (descriptor === null || descriptor === void 0 ? void 0 : descriptor.magFilter) === "linear" ? WGPUFilterMode_Linear : WGPUFilterMode_Nearest;
				const min = (descriptor === null || descriptor === void 0 ? void 0 : descriptor.minFilter) === "linear" ? WGPUFilterMode_Linear : WGPUFilterMode_Nearest;
				const mip = (descriptor === null || descriptor === void 0 ? void 0 : descriptor.mipmapFilter) === "linear" ? WGPUFilterMode_Linear : WGPUFilterMode_Nearest;
				dv.setUint32(24, addrU, true);
				dv.setUint32(28, addrV, true);
				dv.setUint32(32, WGPUAddressMode_ClampToEdge, true);
				dv.setUint32(36, mag, true);
				dv.setUint32(40, min, true);
				dv.setUint32(44, mip, true);
				dv.setFloat32(48, 0, true);
				dv.setFloat32(52, 32, true);
				dv.setUint16(60, 1, true);
				const handle = drv.deviceCreateSampler(devPtr, drv.addrOf(descBuf));
				if (!handle) throw new Error("wgpu-native: failed to create GPUSampler");
				let released = false;
				const release = () => {
					if (!released) {
						released = true;
						drv.samplerRelease(handle);
					}
				};
				trackedResources.push(release);
				return {
					_kind: "sampler",
					_ptr: handle,
					destroy: release
				};
			},
			createBindGroupLayout(descriptor) {
				var _descriptor$entries;
				const entries = (_descriptor$entries = descriptor.entries) !== null && _descriptor$entries !== void 0 ? _descriptor$entries : [];
				const entriesBuf = new Uint8Array(Math.max(1, entries.length) * 120);
				const edv = new DataView(entriesBuf.buffer);
				for (let i = 0; i < entries.length; i++) {
					const e = entries[i];
					const base = i * 120;
					edv.setUint32(base + 8, e.binding, true);
					edv.setBigUint64(base + 16, BigInt(e.visibility), true);
					if (e.buffer) {
						const bType = e.buffer.type === "storage" ? WGPUBufferBindingType_Storage : e.buffer.type === "read-only-storage" ? WGPUBufferBindingType_ReadOnlyStorage : WGPUBufferBindingType_Uniform;
						edv.setUint32(base + 40, bType, true);
					}
					if (e.sampler) {
						const sType = e.sampler.type === "non-filtering" ? WGPUSamplerBindingType_NonFiltering : e.sampler.type === "comparison" ? WGPUSamplerBindingType_Comparison : WGPUSamplerBindingType_Filtering;
						edv.setUint32(base + 64, sType, true);
					}
					if (e.texture) {
						edv.setUint32(base + 80, WGPUTextureSampleType_Float, true);
						edv.setUint32(base + 84, WGPUTextureViewDimension_2D, true);
					}
				}
				const bglBuf = /* @__PURE__ */ new Uint8Array(40);
				const bdv = new DataView(bglBuf.buffer);
				bdv.setBigUint64(24, BigInt(entries.length), true);
				bdv.setBigUint64(32, entries.length > 0 ? drv.addrOf(entriesBuf) : 0n, true);
				const handle = drv.deviceCreateBindGroupLayout(devPtr, drv.addrOf(bglBuf));
				if (!handle) throw new Error("wgpu-native: failed to create GPUBindGroupLayout");
				let released = false;
				const release = () => {
					if (!released) {
						released = true;
						drv.bindGroupLayoutRelease(handle);
					}
				};
				trackedResources.push(release);
				return {
					_kind: "bgl",
					_ptr: handle,
					destroy: release
				};
			},
			createPipelineLayout(descriptor) {
				var _descriptor$bindGroup;
				const bgls = (_descriptor$bindGroup = descriptor.bindGroupLayouts) !== null && _descriptor$bindGroup !== void 0 ? _descriptor$bindGroup : [];
				const arr = new BigUint64Array(Math.max(1, bgls.length));
				for (let i = 0; i < bgls.length; i++) arr[i] = bgls[i]._ptr;
				const arrU8 = new Uint8Array(arr.buffer);
				const plBuf = /* @__PURE__ */ new Uint8Array(48);
				const dv = new DataView(plBuf.buffer);
				dv.setBigUint64(24, BigInt(bgls.length), true);
				dv.setBigUint64(32, bgls.length > 0 ? drv.addrOf(arrU8) : 0n, true);
				const handle = drv.deviceCreatePipelineLayout(devPtr, drv.addrOf(plBuf));
				if (!handle) throw new Error("wgpu-native: failed to create GPUPipelineLayout");
				let released = false;
				const release = () => {
					if (!released) {
						released = true;
						drv.pipelineLayoutRelease(handle);
					}
				};
				trackedResources.push(release);
				return {
					_kind: "pl",
					_ptr: handle,
					destroy: release
				};
			},
			createRenderPipeline(descriptor) {
				var _descriptor$vertex$en, _descriptor$fragment$, _descriptor$vertex$bu, _descriptor$fragment$2, _descriptor$primitive, _descriptor$multisamp, _descriptor$multisamp2, _descriptor$layout$_p, _descriptor$layout;
				const keepAlive = [];
				const vsEntry = utf8.encode((_descriptor$vertex$en = descriptor.vertex.entryPoint) !== null && _descriptor$vertex$en !== void 0 ? _descriptor$vertex$en : "main");
				const fsEntry = utf8.encode((_descriptor$fragment$ = descriptor.fragment.entryPoint) !== null && _descriptor$fragment$ !== void 0 ? _descriptor$fragment$ : "main");
				keepAlive.push(vsEntry, fsEntry);
				const vboSpecs = (_descriptor$vertex$bu = descriptor.vertex.buffers) !== null && _descriptor$vertex$bu !== void 0 ? _descriptor$vertex$bu : [];
				const vboLayoutsBuf = new Uint8Array(Math.max(1, vboSpecs.length) * 40);
				const vboDv = new DataView(vboLayoutsBuf.buffer);
				keepAlive.push(vboLayoutsBuf);
				for (let i = 0; i < vboSpecs.length; i++) {
					var _vb$attributes;
					const vb = vboSpecs[i];
					const attrs = (_vb$attributes = vb.attributes) !== null && _vb$attributes !== void 0 ? _vb$attributes : [];
					const attrBuf = new Uint8Array(Math.max(1, attrs.length) * 32);
					const attrDv = new DataView(attrBuf.buffer);
					keepAlive.push(attrBuf);
					for (let a = 0; a < attrs.length; a++) {
						const at = attrs[a];
						const ab = a * 32;
						attrDv.setUint32(ab + 8, mapVertexFormat(at.format), true);
						attrDv.setBigUint64(ab + 16, BigInt(at.offset), true);
						attrDv.setUint32(ab + 24, at.shaderLocation, true);
					}
					const lb = i * 40;
					vboDv.setUint32(lb + 8, vb.stepMode === "instance" ? WGPUVertexStepMode_Instance : WGPUVertexStepMode_Vertex, true);
					vboDv.setBigUint64(lb + 16, BigInt(vb.arrayStride), true);
					vboDv.setBigUint64(lb + 24, BigInt(attrs.length), true);
					vboDv.setBigUint64(lb + 32, attrs.length > 0 ? drv.addrOf(attrBuf) : 0n, true);
				}
				const targets = (_descriptor$fragment$2 = descriptor.fragment.targets) !== null && _descriptor$fragment$2 !== void 0 ? _descriptor$fragment$2 : [];
				const targetsBuf = new Uint8Array(Math.max(1, targets.length) * 32);
				const tDv = new DataView(targetsBuf.buffer);
				keepAlive.push(targetsBuf);
				for (let i = 0; i < targets.length; i++) {
					const t = targets[i];
					const tb = i * 32;
					let blendPtr = 0n;
					if (t.blend) {
						var _t$blend$color, _t$blend$color2, _t$blend$color3, _t$blend$alpha, _t$blend$alpha2, _t$blend$alpha3;
						const blendBuf = /* @__PURE__ */ new Uint8Array(24);
						const bDv = new DataView(blendBuf.buffer);
						keepAlive.push(blendBuf);
						bDv.setUint32(0, mapBlendOp((_t$blend$color = t.blend.color) === null || _t$blend$color === void 0 ? void 0 : _t$blend$color.operation), true);
						bDv.setUint32(4, mapBlendFactor((_t$blend$color2 = t.blend.color) === null || _t$blend$color2 === void 0 ? void 0 : _t$blend$color2.srcFactor), true);
						bDv.setUint32(8, mapBlendFactor((_t$blend$color3 = t.blend.color) === null || _t$blend$color3 === void 0 ? void 0 : _t$blend$color3.dstFactor), true);
						bDv.setUint32(12, mapBlendOp((_t$blend$alpha = t.blend.alpha) === null || _t$blend$alpha === void 0 ? void 0 : _t$blend$alpha.operation), true);
						bDv.setUint32(16, mapBlendFactor((_t$blend$alpha2 = t.blend.alpha) === null || _t$blend$alpha2 === void 0 ? void 0 : _t$blend$alpha2.srcFactor), true);
						bDv.setUint32(20, mapBlendFactor((_t$blend$alpha3 = t.blend.alpha) === null || _t$blend$alpha3 === void 0 ? void 0 : _t$blend$alpha3.dstFactor), true);
						blendPtr = drv.addrOf(blendBuf);
					}
					tDv.setUint32(tb + 8, mapTextureFormat(t.format), true);
					tDv.setBigUint64(tb + 16, blendPtr, true);
					tDv.setBigUint64(tb + 24, WGPUColorWriteMask_All, true);
				}
				const fragBuf = /* @__PURE__ */ new Uint8Array(64);
				const fDv = new DataView(fragBuf.buffer);
				keepAlive.push(fragBuf);
				fDv.setBigUint64(8, descriptor.fragment.module._ptr, true);
				fDv.setBigUint64(16, drv.addrOf(fsEntry), true);
				fDv.setBigUint64(24, BigInt(fsEntry.byteLength), true);
				fDv.setBigUint64(48, BigInt(targets.length), true);
				fDv.setBigUint64(56, targets.length > 0 ? drv.addrOf(targetsBuf) : 0n, true);
				let dsPtr = 0n;
				if (descriptor.depthStencil) {
					var _ds$format, _ds$depthBias, _ds$depthBiasSlopeSca, _ds$depthBiasClamp;
					const ds = descriptor.depthStencil;
					const dsBuf = /* @__PURE__ */ new Uint8Array(72);
					const dsDv = new DataView(dsBuf.buffer);
					keepAlive.push(dsBuf);
					dsDv.setUint32(8, mapTextureFormat((_ds$format = ds.format) !== null && _ds$format !== void 0 ? _ds$format : "depth24plus"), true);
					dsDv.setUint32(12, ds.depthWriteEnabled ? WGPUOptionalBool_True : WGPUOptionalBool_False, true);
					dsDv.setUint32(16, mapCompareFunction(ds.depthCompare), true);
					dsDv.setUint32(20, WGPUCompareFunction_Always, true);
					dsDv.setUint32(36, WGPUCompareFunction_Always, true);
					dsDv.setUint32(52, 0xffffffff, true);
					dsDv.setUint32(56, 0xffffffff, true);
					dsDv.setInt32(60, (_ds$depthBias = ds.depthBias) !== null && _ds$depthBias !== void 0 ? _ds$depthBias : 0, true);
					dsDv.setFloat32(64, (_ds$depthBiasSlopeSca = ds.depthBiasSlopeScale) !== null && _ds$depthBiasSlopeSca !== void 0 ? _ds$depthBiasSlopeSca : 0, true);
					dsDv.setFloat32(68, (_ds$depthBiasClamp = ds.depthBiasClamp) !== null && _ds$depthBiasClamp !== void 0 ? _ds$depthBiasClamp : 0, true);
					dsPtr = drv.addrOf(dsBuf);
				}
				const prim = (_descriptor$primitive = descriptor.primitive) !== null && _descriptor$primitive !== void 0 ? _descriptor$primitive : {};
				const msCount = Math.max(1, (_descriptor$multisamp = (_descriptor$multisamp2 = descriptor.multisample) === null || _descriptor$multisamp2 === void 0 ? void 0 : _descriptor$multisamp2.count) !== null && _descriptor$multisamp !== void 0 ? _descriptor$multisamp : 1);
				const rpBuf = /* @__PURE__ */ new Uint8Array(168);
				const rDv = new DataView(rpBuf.buffer);
				rDv.setBigUint64(24, (_descriptor$layout$_p = (_descriptor$layout = descriptor.layout) === null || _descriptor$layout === void 0 ? void 0 : _descriptor$layout._ptr) !== null && _descriptor$layout$_p !== void 0 ? _descriptor$layout$_p : 0n, true);
				rDv.setBigUint64(40, descriptor.vertex.module._ptr, true);
				rDv.setBigUint64(48, drv.addrOf(vsEntry), true);
				rDv.setBigUint64(56, BigInt(vsEntry.byteLength), true);
				rDv.setBigUint64(80, BigInt(vboSpecs.length), true);
				rDv.setBigUint64(88, vboSpecs.length > 0 ? drv.addrOf(vboLayoutsBuf) : 0n, true);
				rDv.setUint32(104, mapPrimitiveTopology(prim.topology), true);
				rDv.setUint32(112, prim.frontFace === "cw" ? WGPUFrontFace_CW : WGPUFrontFace_CCW, true);
				rDv.setUint32(116, mapCullMode(prim.cullMode), true);
				rDv.setBigUint64(128, dsPtr, true);
				rDv.setUint32(144, msCount, true);
				rDv.setUint32(148, 0xffffffff, true);
				rDv.setBigUint64(160, drv.addrOf(fragBuf), true);
				const handle = drv.deviceCreateRenderPipeline(devPtr, drv.addrOf(rpBuf));
				keepAlive.length;
				if (!handle) throw new Error("wgpu-native: failed to create GPURenderPipeline");
				let released = false;
				const release = () => {
					if (!released) {
						released = true;
						drv.renderPipelineRelease(handle);
					}
				};
				trackedResources.push(release);
				return {
					_kind: "pipeline",
					_ptr: handle,
					destroy: release
				};
			},
			createComputePipeline(descriptor) {
				var _descriptor$compute$e, _descriptor$compute, _descriptor$layout$_p2, _descriptor$layout2;
				const csEntry = utf8.encode((_descriptor$compute$e = (_descriptor$compute = descriptor.compute) === null || _descriptor$compute === void 0 ? void 0 : _descriptor$compute.entryPoint) !== null && _descriptor$compute$e !== void 0 ? _descriptor$compute$e : "csMain");
				const cpBuf = /* @__PURE__ */ new Uint8Array(80);
				const cDv = new DataView(cpBuf.buffer);
				cDv.setBigUint64(24, (_descriptor$layout$_p2 = (_descriptor$layout2 = descriptor.layout) === null || _descriptor$layout2 === void 0 ? void 0 : _descriptor$layout2._ptr) !== null && _descriptor$layout$_p2 !== void 0 ? _descriptor$layout$_p2 : 0n, true);
				cDv.setBigUint64(40, descriptor.compute.module._ptr, true);
				cDv.setBigUint64(48, drv.addrOf(csEntry), true);
				cDv.setBigUint64(56, BigInt(csEntry.byteLength), true);
				const handle = drv.deviceCreateComputePipeline(devPtr, drv.addrOf(cpBuf));
				csEntry.byteLength;
				if (!handle) throw new Error("wgpu-native: failed to create GPUComputePipeline");
				let released = false;
				const release = () => {
					if (!released) {
						released = true;
						drv.computePipelineRelease(handle);
					}
				};
				trackedResources.push(release);
				return {
					_kind: "compute_pipeline",
					_ptr: handle,
					destroy: release
				};
			},
			createBindGroup(descriptor) {
				var _descriptor$entries2;
				const entries = (_descriptor$entries2 = descriptor.entries) !== null && _descriptor$entries2 !== void 0 ? _descriptor$entries2 : [];
				const entriesBuf = new Uint8Array(Math.max(1, entries.length) * 56);
				const edv = new DataView(entriesBuf.buffer);
				for (let i = 0; i < entries.length; i++) {
					const e = entries[i];
					const base = i * 56;
					edv.setUint32(base + 8, e.binding, true);
					const res = e.resource;
					if (res === null || res === void 0 ? void 0 : res.buffer) {
						var _res$offset, _res$size;
						edv.setBigUint64(base + 16, res.buffer._ptr, true);
						edv.setBigUint64(base + 24, BigInt((_res$offset = res.offset) !== null && _res$offset !== void 0 ? _res$offset : 0), true);
						edv.setBigUint64(base + 32, BigInt((_res$size = res.size) !== null && _res$size !== void 0 ? _res$size : res.buffer._byteSize), true);
					} else if ((res === null || res === void 0 ? void 0 : res._kind) === "sampler") edv.setBigUint64(base + 40, res._ptr, true);
					else if ((res === null || res === void 0 ? void 0 : res._kind) === "view") edv.setBigUint64(base + 48, res._ptr, true);
				}
				const bgBuf = /* @__PURE__ */ new Uint8Array(48);
				const dv = new DataView(bgBuf.buffer);
				dv.setBigUint64(24, descriptor.layout._ptr, true);
				dv.setBigUint64(32, BigInt(entries.length), true);
				dv.setBigUint64(40, entries.length > 0 ? drv.addrOf(entriesBuf) : 0n, true);
				const handle = drv.deviceCreateBindGroup(devPtr, drv.addrOf(bgBuf));
				if (!handle) throw new Error("wgpu-native: failed to create GPUBindGroup");
				let released = false;
				const release = () => {
					if (!released) {
						released = true;
						drv.bindGroupRelease(handle);
					}
				};
				trackedResources.push(release);
				return {
					_kind: "bindgroup",
					_ptr: handle,
					destroy: release
				};
			},
			createCommandEncoder() {
				let encPtr = drv.deviceCreateCommandEncoder(devPtr, 0n);
				if (!encPtr) throw new Error("wgpu-native: failed to create GPUCommandEncoder");
				return {
					beginRenderPass(desc) {
						var _ca$resolveTarget$_pt, _ca$resolveTarget, _ca$clearValue$r, _ca$clearValue, _ca$clearValue$g, _ca$clearValue2, _ca$clearValue$b, _ca$clearValue3, _ca$clearValue$a, _ca$clearValue4;
						const ca = desc.colorAttachments[0];
						const attBuf = /* @__PURE__ */ new Uint8Array(72);
						const adv = new DataView(attBuf.buffer);
						adv.setBigUint64(8, ca.view._ptr, true);
						adv.setUint32(16, WGPU_DEPTH_SLICE_UNDEFINED, true);
						adv.setBigUint64(24, (_ca$resolveTarget$_pt = (_ca$resolveTarget = ca.resolveTarget) === null || _ca$resolveTarget === void 0 ? void 0 : _ca$resolveTarget._ptr) !== null && _ca$resolveTarget$_pt !== void 0 ? _ca$resolveTarget$_pt : 0n, true);
						adv.setUint32(32, ca.loadOp === "load" ? WGPULoadOp_Load : WGPULoadOp_Clear, true);
						adv.setUint32(36, WGPUStoreOp_Store, true);
						adv.setFloat64(40, (_ca$clearValue$r = (_ca$clearValue = ca.clearValue) === null || _ca$clearValue === void 0 ? void 0 : _ca$clearValue.r) !== null && _ca$clearValue$r !== void 0 ? _ca$clearValue$r : 0, true);
						adv.setFloat64(48, (_ca$clearValue$g = (_ca$clearValue2 = ca.clearValue) === null || _ca$clearValue2 === void 0 ? void 0 : _ca$clearValue2.g) !== null && _ca$clearValue$g !== void 0 ? _ca$clearValue$g : 0, true);
						adv.setFloat64(56, (_ca$clearValue$b = (_ca$clearValue3 = ca.clearValue) === null || _ca$clearValue3 === void 0 ? void 0 : _ca$clearValue3.b) !== null && _ca$clearValue$b !== void 0 ? _ca$clearValue$b : 0, true);
						adv.setFloat64(64, (_ca$clearValue$a = (_ca$clearValue4 = ca.clearValue) === null || _ca$clearValue4 === void 0 ? void 0 : _ca$clearValue4.a) !== null && _ca$clearValue$a !== void 0 ? _ca$clearValue$a : 1, true);
						let dsAttBuf = null;
						if (desc.depthStencilAttachment) {
							var _dsa$depthClearValue;
							const dsa = desc.depthStencilAttachment;
							dsAttBuf = /* @__PURE__ */ new Uint8Array(48);
							const ddv = new DataView(dsAttBuf.buffer);
							ddv.setBigUint64(8, dsa.view._ptr, true);
							ddv.setUint32(16, dsa.depthLoadOp === "load" ? WGPULoadOp_Load : WGPULoadOp_Clear, true);
							ddv.setUint32(20, WGPUStoreOp_Store, true);
							ddv.setFloat32(24, (_dsa$depthClearValue = dsa.depthClearValue) !== null && _dsa$depthClearValue !== void 0 ? _dsa$depthClearValue : 1, true);
						}
						const rpDescBuf = /* @__PURE__ */ new Uint8Array(64);
						const rdv = new DataView(rpDescBuf.buffer);
						rdv.setBigUint64(24, 1n, true);
						rdv.setBigUint64(32, drv.addrOf(attBuf), true);
						if (dsAttBuf) rdv.setBigUint64(40, drv.addrOf(dsAttBuf), true);
						let passPtr = drv.commandEncoderBeginRenderPass(encPtr, drv.addrOf(rpDescBuf));
						if (!passPtr) throw new Error("wgpu-native: failed to begin render pass");
						return {
							setPipeline(pipeline) {
								drv.renderPassSetPipeline(passPtr, pipeline._ptr);
							},
							setBindGroup(index, bg) {
								drv.renderPassSetBindGroup(passPtr, index, bg._ptr);
							},
							setVertexBuffer(slot, buf, offset = 0, size) {
								drv.renderPassSetVertexBuffer(passPtr, slot, buf._ptr, BigInt(offset), BigInt(size !== null && size !== void 0 ? size : buf._byteSize - offset));
							},
							setIndexBuffer(buf, format, offset = 0, size) {
								drv.renderPassSetIndexBuffer(passPtr, buf._ptr, format === "uint32" ? WGPUIndexFormat_Uint32 : WGPUIndexFormat_Uint16, BigInt(offset), BigInt(size !== null && size !== void 0 ? size : buf._byteSize - offset));
							},
							setScissorRect(x, y, w, h) {
								drv.renderPassSetScissorRect(passPtr, x >>> 0, y >>> 0, w >>> 0, h >>> 0);
							},
							drawIndexed(indexCount, instanceCount = 1, firstIndex = 0, baseVertex = 0, firstInstance = 0) {
								drv.renderPassDrawIndexed(passPtr, indexCount, instanceCount, firstIndex, baseVertex, firstInstance);
							},
							drawIndexedIndirect(indirectBuffer, indirectOffset = 0) {
								drv.renderPassDrawIndexedIndirect(passPtr, indirectBuffer._ptr, BigInt(indirectOffset));
							},
							end() {
								if (!passPtr) return;
								drv.renderPassEnd(passPtr);
								drv.renderPassRelease(passPtr);
								passPtr = 0n;
							}
						};
					},
					beginComputePass() {
						let passPtr = drv.commandEncoderBeginComputePass(encPtr, 0n);
						if (!passPtr) throw new Error("wgpu-native: failed to begin compute pass");
						return {
							setPipeline(pipeline) {
								drv.computePassSetPipeline(passPtr, pipeline._ptr);
							},
							setBindGroup(index, bg) {
								drv.computePassSetBindGroup(passPtr, index, bg._ptr);
							},
							dispatchWorkgroups(x, y = 1, z = 1) {
								drv.computePassDispatchWorkgroups(passPtr, x, y, z);
							},
							end() {
								if (!passPtr) return;
								drv.computePassEnd(passPtr);
								drv.computePassRelease(passPtr);
								passPtr = 0n;
							}
						};
					},
					copyBufferToBuffer(src, srcOffset, dst, dstOffset, size) {
						drv.commandEncoderCopyBufferToBuffer(encPtr, src._ptr, BigInt(srcOffset), dst._ptr, BigInt(dstOffset), BigInt(size));
					},
					copyTextureToBuffer(src, dst, copySize) {
						var _copySize$, _copySize$width, _copySize$2, _copySize$height, _copySize$3, _copySize$depthOrArra, _src$mipLevel, _src$origin$, _src$origin, _src$origin$2, _src$origin2, _src$origin$3, _src$origin3, _dst$offset, _dst$rowsPerImage;
						const w = Array.isArray(copySize) ? (_copySize$ = copySize[0]) !== null && _copySize$ !== void 0 ? _copySize$ : 1 : (_copySize$width = copySize.width) !== null && _copySize$width !== void 0 ? _copySize$width : 1;
						const h = Array.isArray(copySize) ? (_copySize$2 = copySize[1]) !== null && _copySize$2 !== void 0 ? _copySize$2 : 1 : (_copySize$height = copySize.height) !== null && _copySize$height !== void 0 ? _copySize$height : 1;
						const d = Array.isArray(copySize) ? (_copySize$3 = copySize[2]) !== null && _copySize$3 !== void 0 ? _copySize$3 : 1 : (_copySize$depthOrArra = copySize.depthOrArrayLayers) !== null && _copySize$depthOrArra !== void 0 ? _copySize$depthOrArra : 1;
						const srcBuf = /* @__PURE__ */ new Uint8Array(32);
						const sdv = new DataView(srcBuf.buffer);
						sdv.setBigUint64(0, src.texture._ptr, true);
						sdv.setUint32(8, (_src$mipLevel = src.mipLevel) !== null && _src$mipLevel !== void 0 ? _src$mipLevel : 0, true);
						sdv.setUint32(12, (_src$origin$ = (_src$origin = src.origin) === null || _src$origin === void 0 ? void 0 : _src$origin[0]) !== null && _src$origin$ !== void 0 ? _src$origin$ : 0, true);
						sdv.setUint32(16, (_src$origin$2 = (_src$origin2 = src.origin) === null || _src$origin2 === void 0 ? void 0 : _src$origin2[1]) !== null && _src$origin$2 !== void 0 ? _src$origin$2 : 0, true);
						sdv.setUint32(20, (_src$origin$3 = (_src$origin3 = src.origin) === null || _src$origin3 === void 0 ? void 0 : _src$origin3[2]) !== null && _src$origin$3 !== void 0 ? _src$origin$3 : 0, true);
						sdv.setUint32(24, WGPUTextureAspect_All, true);
						const dstBuf = /* @__PURE__ */ new Uint8Array(24);
						const ddv = new DataView(dstBuf.buffer);
						ddv.setBigUint64(0, BigInt((_dst$offset = dst.offset) !== null && _dst$offset !== void 0 ? _dst$offset : 0), true);
						ddv.setUint32(8, dst.bytesPerRow, true);
						ddv.setUint32(12, (_dst$rowsPerImage = dst.rowsPerImage) !== null && _dst$rowsPerImage !== void 0 ? _dst$rowsPerImage : h, true);
						ddv.setBigUint64(16, dst.buffer._ptr, true);
						const extBuf = /* @__PURE__ */ new Uint8Array(12);
						const edv = new DataView(extBuf.buffer);
						edv.setUint32(0, w, true);
						edv.setUint32(4, h, true);
						edv.setUint32(8, d, true);
						drv.commandEncoderCopyTextureToBuffer(encPtr, drv.addrOf(srcBuf), drv.addrOf(dstBuf), drv.addrOf(extBuf));
					},
					finish() {
						if (!encPtr) throw new Error("wgpu-native: command encoder already finished");
						const cmdBuf = drv.commandEncoderFinish(encPtr, 0n);
						drv.commandEncoderRelease(encPtr);
						encPtr = 0n;
						return {
							_kind: "cmdbuf",
							_ptr: cmdBuf
						};
					}
				};
			},
			_readBufferSync(buffer, dst, byteLength) {
				return drv.readBufferSync(devPtr, buffer._ptr, dst, byteLength);
			},
			destroy: destroyAll
		},
		destroy: destroyAll
	};
}
/**
* Open a synchronous native Headless WebGPU `GPUDevice` via `wgpu-native` (`libwgpu_native.so`/`.dylib`/`.dll`)
* using Bun's built-in `bun:ffi` or Node.js's prebuilt `koffi` C FFI.
* Returns `null` cleanly if `libwgpu_native` or the FFI driver is unavailable.
*/
async function openWgpuNativeFfi(options = {}) {
	var _options$runtime;
	const libPath = await resolveWgpuLibPath(options.libPath);
	if (!libPath) return null;
	await ensureHeadlessVulkanIcd();
	const wantRuntime = (_options$runtime = options.runtime) !== null && _options$runtime !== void 0 ? _options$runtime : "auto";
	const useBun = wantRuntime === "bun" || wantRuntime === "auto" && isBunRuntime();
	let drv = null;
	try {
		drv = useBun ? await openBunFfiDriver(libPath) : await openKoffiDriver(libPath, options.koffiModule);
	} catch {
		return null;
	}
	if (!drv) return null;
	const instance = drv.createInstance();
	if (!instance) return null;
	const powerPref = options.powerPreference === "low-power" ? WGPUPowerPreference_LowPower : WGPUPowerPreference_HighPerformance;
	const adapter = drv.requestAdapter(instance, powerPref);
	if (!adapter) {
		drv.instanceRelease(instance);
		return null;
	}
	const devPtr = drv.requestDevice(adapter);
	if (!devPtr) {
		drv.adapterRelease(adapter);
		drv.instanceRelease(instance);
		return null;
	}
	const queuePtr = drv.deviceGetQueue(devPtr);
	const { device, destroy } = createWgpuDeviceWrapper(drv, instance, adapter, devPtr, queuePtr);
	return {
		backend: drv.backend,
		device,
		format: "rgba8unorm",
		supportsSyncReadback: true,
		destroy
	};
}
/**
* Open a native Headless WebGPU `GPUDevice` via Google Dawn's prebuilt N-API `'webgpu'` package
* (works identically in both Node.js and Bun!).
* Returns `null` cleanly if `'webgpu'` is not installed or no Vulkan/Metal/D3D12 adapter is available.
*/
async function openDawnWebGpu(options = {}) {
	const dawn = await tryLoadExternalModule("webgpu", options.dawnModule);
	if (!dawn || typeof dawn.create !== "function") return null;
	try {
		var _options$dawnFlags, _options$powerPrefere;
		const gpu = dawn.create([...(_options$dawnFlags = options.dawnFlags) !== null && _options$dawnFlags !== void 0 ? _options$dawnFlags : []]);
		const adapter = await gpu.requestAdapter({ powerPreference: (_options$powerPrefere = options.powerPreference) !== null && _options$powerPrefere !== void 0 ? _options$powerPrefere : "high-performance" });
		if (!adapter) return null;
		const device = await adapter.requestDevice();
		device.__holtDawnOwner = [gpu, adapter];
		return {
			backend: "dawn",
			device,
			format: "rgba8unorm",
			supportsSyncReadback: false,
			destroy: () => {
				try {
					var _device$destroy;
					(_device$destroy = device.destroy) === null || _device$destroy === void 0 || _device$destroy.call(device);
				} catch {}
				device.__holtDawnOwner = null;
			}
		};
	} catch {
		return null;
	}
}
/**
* Acquire an isomorphic Headless WebGPU device across Bun (`bun:ffi` + `wgpu-native` or Dawn `webgpu`),
* Node.js (`koffi` + `wgpu-native` or Dawn `webgpu`), and Deno / Browser (`navigator.gpu`).
* Never throws when native drivers are absent — returns `null` so callers can cleanly fall back to Canvas2D.
*/
async function requestHeadlessWebGpu(options = {}) {
	var _options$backend, _navigator;
	const backend = (_options$backend = options.backend) !== null && _options$backend !== void 0 ? _options$backend : "auto";
	const isBrowserDom = typeof window !== "undefined" && typeof document !== "undefined" && typeof navigator !== "undefined" && Boolean((_navigator = navigator) === null || _navigator === void 0 ? void 0 : _navigator.gpu);
	const tryBrowserNavigatorGpu = async () => {
		const nav = typeof navigator !== "undefined" ? navigator : null;
		if (!(nav === null || nav === void 0 ? void 0 : nav.gpu) || typeof nav.gpu.requestAdapter !== "function") return null;
		try {
			let adapter = null;
			try {
				var _options$powerPrefere2;
				adapter = await nav.gpu.requestAdapter({ powerPreference: (_options$powerPrefere2 = options.powerPreference) !== null && _options$powerPrefere2 !== void 0 ? _options$powerPrefere2 : "high-performance" });
			} catch {
				adapter = null;
			}
			if (!adapter) adapter = await nav.gpu.requestAdapter();
			if (!adapter) return null;
			const device = await adapter.requestDevice();
			return {
				backend: "navigator",
				device,
				format: "rgba8unorm",
				supportsSyncReadback: false,
				destroy: () => {
					try {
						var _device$destroy2;
						(_device$destroy2 = device.destroy) === null || _device$destroy2 === void 0 || _device$destroy2.call(device);
					} catch {}
				}
			};
		} catch {
			return null;
		}
	};
	if (backend === "navigator" || backend === "auto" && isBrowserDom) {
		const navHandle = await tryBrowserNavigatorGpu();
		if (navHandle || backend === "navigator") return navHandle;
	}
	if (backend === "ffi" || backend === "auto") {
		const ffiHandle = await openWgpuNativeFfi(options);
		if (ffiHandle) return ffiHandle;
		if (backend === "ffi") return null;
	}
	if (backend === "dawn" || backend === "auto") {
		const dawnHandle = await openDawnWebGpu(options);
		if (dawnHandle) return dawnHandle;
		if (backend === "dawn") return null;
	}
	if (backend === "auto" && !isBrowserDom) {
		const navHandle = await tryBrowserNavigatorGpu();
		if (navHandle) return navHandle;
	}
	return null;
}
export { webgpu_headless_exports as i, openWgpuNativeFfi as n, requestHeadlessWebGpu as r, openDawnWebGpu as t };
