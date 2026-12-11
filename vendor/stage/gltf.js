import { PhysicalMaterial3D, applyMorphTargets3D, colorToLinearRgb, computeVertexNormals, mat4ComposeQuaternionTRS, mat4Identity } from "./pbr3d.js";
import { Animator, Camera, DirectLight, Entity, InstancedMeshRenderer, LineRenderer, MeshRenderer, PointLight, SkinnedMeshRenderer, SpotLight, decomposeMat4TRS } from "./entity.js";
// src/gltf/meshopt.ts
const fail = (what) => {
	throw new Error(`EXT_meshopt_compression: ${what}.`);
};
const ATTR_HEADER = 160;
const ATTR_BLOCK_BYTES = 8192;
const ATTR_BLOCK_MAX = 256;
const ATTR_GROUP = 16;
const ATTR_TAIL_MIN_V0 = 32;
const ATTR_TAIL_MIN_V1 = 24;
/** Bits per delta for the four group codes: stream version 0, then version 1 with control mode 0 and 1. */
const ATTR_WIDTHS_V0 = [
	0,
	2,
	4,
	8
];
const ATTR_WIDTHS_V1 = [
	0,
	1,
	2,
	4,
	8
];
/**
* Decode an `ATTRIBUTES` stream into `count * byteStride` bytes. Reads both stream versions: version 0 (the only
* one `EXT_meshopt_compression` defines) and version 1 (`KHR_meshopt_compression`), which adds a control mode per
* byte column of each block (finer bit widths, all-zero and verbatim columns) and a channel mode per 4 bytes of
* the element (byte deltas, 16-bit deltas, or 32-bit XOR deltas with a rotation).
*/
function decodeMeshoptVertexBuffer(source, count, byteStride) {
	var _source$;
	if (byteStride <= 0 || byteStride > 256 || byteStride % 4 !== 0) fail(`ATTRIBUTES byteStride ${byteStride} is not a multiple of 4 in 4..256`);
	const end = source.length;
	const head = (_source$ = source[0]) !== null && _source$ !== void 0 ? _source$ : 0;
	if (end < 1 || (head & 240) !== ATTR_HEADER || (head & 15) > 1) fail(`ATTRIBUTES stream starts with 0x${head.toString(16)}, expected 0xa0 or 0xa1`);
	const v1 = (head & 15) === 1;
	const channelCount = byteStride >> 2;
	const tailBlock = byteStride + (v1 ? channelCount : 0);
	const tailSize = Math.max(tailBlock, v1 ? ATTR_TAIL_MIN_V1 : ATTR_TAIL_MIN_V0);
	if (end < 1 + tailSize) fail("ATTRIBUTES stream is shorter than its header and tail");
	const last = source.slice(end - tailBlock, end - tailBlock + byteStride);
	const channels = v1 ? source.subarray(end - channelCount, end) : new Uint8Array(channelCount);
	for (let c = 0; c < channelCount; c++) {
		const mode = channels[c];
		if ((mode & 15) > 2 || (mode & 15) < 2 && mode > 15) fail(`ATTRIBUTES stream has an unknown channel mode 0x${mode.toString(16)}`);
	}
	const out = new Uint8Array(count * byteStride);
	const dataEnd = end - tailSize;
	const blockMax = Math.min(ATTR_BLOCK_MAX, Math.floor(ATTR_BLOCK_BYTES / byteStride) & -16);
	const deltas = new Uint8Array(byteStride * blockMax);
	let p = 1;
	for (let first = 0; first < count; first += blockMax) {
		const n = Math.min(blockMax, count - first);
		const groups = n + ATTR_GROUP - 1 >> 4;
		const headerSize = groups + 3 >> 2;
		const control = p;
		if (v1) {
			p += channelCount;
			if (p > dataEnd) fail("ATTRIBUTES stream ends inside a block header");
		}
		for (let k = 0; k < byteStride; k++) {
			const row = k * blockMax;
			const mode = v1 ? source[control + (k >> 2)] >> (k & 3) * 2 & 3 : 0;
			if (mode === 2) {
				deltas.fill(0, row, row + n);
				continue;
			}
			if (mode === 3) {
				if (p + n > dataEnd) fail("ATTRIBUTES stream ends inside a block");
				deltas.set(source.subarray(p, p + n), row);
				p += n;
				continue;
			}
			const header = p;
			p += headerSize;
			if (p > dataEnd) fail("ATTRIBUTES stream ends inside a block header");
			for (let g = 0; g < groups; g++) {
				const code = source[header + (g >> 2)] >> (g & 3) * 2 & 3;
				const width = v1 ? ATTR_WIDTHS_V1[code + mode] : ATTR_WIDTHS_V0[code];
				const base = row + g * ATTR_GROUP;
				if (width === 0) deltas.fill(0, base, base + ATTR_GROUP);
				else if (width === 8) {
					if (p + ATTR_GROUP > dataEnd) fail("ATTRIBUTES stream ends inside a group");
					for (let i = 0; i < ATTR_GROUP; i++) deltas[base + i] = source[p + i];
					p += ATTR_GROUP;
				} else {
					const packed = ATTR_GROUP * width >> 3;
					const sentinel = (1 << width) - 1;
					let spill = p + packed;
					if (spill > dataEnd) fail("ATTRIBUTES stream ends inside a group");
					for (let i = 0; i < ATTR_GROUP; i++) {
						const bitPos = i * width;
						const shift = width === 1 ? bitPos & 7 : 8 - width - (bitPos & 7);
						const v = source[p + (bitPos >> 3)] >> shift & sentinel;
						if (v === sentinel) {
							if (spill >= dataEnd) fail("ATTRIBUTES stream ends inside a group");
							deltas[base + i] = source[spill++];
						} else deltas[base + i] = v;
					}
					p = spill;
				}
			}
		}
		const blockStart = first * byteStride;
		for (let c = 0; c < channelCount; c++) {
			const k = c * 4;
			const channel = channels[c] & 15;
			if (channel === 0) for (let b = k; b < k + 4; b++) {
				const row = b * blockMax;
				let prev = last[b];
				for (let i = 0, o = blockStart + b; i < n; i++, o += byteStride) {
					const d = deltas[row + i];
					prev = prev + (d >> 1 ^ -(d & 1)) & 255;
					out[o] = prev;
				}
			}
			else if (channel === 1) for (let b = k; b < k + 4; b += 2) {
				const lo = b * blockMax;
				const hi = lo + blockMax;
				let prev = last[b] | last[b + 1] << 8;
				for (let i = 0, o = blockStart + b; i < n; i++, o += byteStride) {
					const d = deltas[lo + i] | deltas[hi + i] << 8;
					prev = prev + (d >> 1 ^ -(d & 1)) & 65535;
					out[o] = prev & 255;
					out[o + 1] = prev >> 8;
				}
			}
			else {
				const r = channels[c] >> 4;
				const row = k * blockMax;
				let prev = last[k] | last[k + 1] << 8 | last[k + 2] << 16 | last[k + 3] << 24;
				for (let i = 0, o = blockStart + k; i < n; i++, o += byteStride) {
					const d = deltas[row + i] | deltas[row + blockMax + i] << 8 | deltas[row + 2 * blockMax + i] << 16 | deltas[row + 3 * blockMax + i] << 24;
					prev ^= d >>> r | d << (32 - r & 31);
					out[o] = prev & 255;
					out[o + 1] = prev >> 8 & 255;
					out[o + 2] = prev >> 16 & 255;
					out[o + 3] = prev >>> 24;
				}
			}
		}
		last.set(out.subarray(blockStart + (n - 1) * byteStride, blockStart + n * byteStride));
	}
	if (p !== dataEnd) fail("ATTRIBUTES stream has bytes left over after the last block");
	return out;
}
function writeIndices(count, byteStride) {
	if (byteStride === 2) return new Uint16Array(count);
	if (byteStride === 4) return new Uint32Array(count);
	return fail(`index byteStride ${byteStride} is not 2 or 4`);
}
function indexBytes(indices) {
	const bytes = new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength);
	if (new Uint8Array(new Uint16Array([1]).buffer)[0] === 1) return bytes;
	const size = indices.BYTES_PER_ELEMENT;
	for (let i = 0; i < bytes.length; i += size) for (let a = 0, b = size - 1; a < b; a++, b--) {
		const t = bytes[i + a];
		bytes[i + a] = bytes[i + b];
		bytes[i + b] = t;
	}
	return bytes;
}
/** Decode a `TRIANGLES` stream into `count` little-endian indices of `byteStride` (2 or 4) bytes. */
function decodeMeshoptIndexBuffer(source, count, byteStride) {
	if (count % 3 !== 0) fail(`TRIANGLES count ${count} is not a multiple of 3`);
	const out = writeIndices(count, byteStride);
	const end = source.length;
	const triangles = count / 3;
	if (end < 1 + triangles + 16) fail("TRIANGLES stream is shorter than its code bytes and tail");
	const head = source[0];
	if ((head & 240) !== 224 || (head & 15) > 1) fail(`TRIANGLES stream starts with 0x${head.toString(16)}, expected 0xe0 or 0xe1`);
	const historyCodes = (head & 15) >= 1 ? 13 : 15;
	const edgeA = (/* @__PURE__ */ new Uint32Array(16)).fill(0xffffffff);
	const edgeB = (/* @__PURE__ */ new Uint32Array(16)).fill(0xffffffff);
	const verts = (/* @__PURE__ */ new Uint32Array(16)).fill(0xffffffff);
	let edgeAt = 0;
	let vertAt = 0;
	let next = 0;
	let last = 0;
	let code = 1;
	let data = 1 + triangles;
	const dataEnd = end - 16;
	const table = dataEnd;
	const readDelta = () => {
		let v = 0;
		for (let shift = 0;; shift += 7) {
			if (data >= dataEnd) fail("TRIANGLES stream ends inside an index");
			const b = source[data++];
			v |= (b & 127) << shift;
			if (b < 128 || shift >= 28) break;
		}
		v >>>= 0;
		last = last + (v >>> 1 ^ -(v & 1)) >>> 0;
		return last;
	};
	const pushEdge = (a, b) => {
		edgeA[edgeAt] = a;
		edgeB[edgeAt] = b;
		edgeAt = edgeAt + 1 & 15;
	};
	const pushVert = (v) => {
		verts[vertAt] = v;
		vertAt = vertAt + 1 & 15;
	};
	for (let i = 0; i < count; i += 3) {
		const tri = source[code++];
		let a;
		let b;
		let c;
		if (tri < 240) {
			const fe = tri >> 4;
			const fec = tri & 15;
			const slot = edgeAt - 1 - fe & 15;
			a = edgeA[slot];
			b = edgeB[slot];
			if (fec === 0) {
				c = next++;
				pushVert(c);
			} else if (fec < historyCodes) c = verts[vertAt - 1 - fec & 15];
			else {
				if (fec === 15) c = readDelta();
				else c = last = last + (fec === 13 ? -1 : 1) >>> 0;
				pushVert(c);
			}
			pushEdge(c, b);
			pushEdge(a, c);
		} else {
			let aux;
			let explicitA = false;
			if (tri < 254) aux = source[table + (tri & 15)];
			else {
				if (data >= dataEnd) fail("TRIANGLES stream ends inside a triangle");
				aux = source[data++];
				if (aux === 0) next = 0;
				explicitA = tri === 255;
			}
			const feb = aux >> 4;
			const fec = aux & 15;
			const explicit = tri >= 254;
			a = explicitA ? 0 : next++;
			b = feb === 0 ? next++ : verts[vertAt - feb & 15];
			c = fec === 0 ? next++ : verts[vertAt - fec & 15];
			if (explicitA) a = readDelta();
			if (explicit && feb === 15) b = readDelta();
			if (explicit && fec === 15) c = readDelta();
			pushVert(a);
			if (feb === 0 || explicit && feb === 15) pushVert(b);
			if (fec === 0 || explicit && fec === 15) pushVert(c);
			pushEdge(b, a);
			pushEdge(c, b);
			pushEdge(a, c);
		}
		out[i] = a;
		out[i + 1] = b;
		out[i + 2] = c;
	}
	if (data !== dataEnd) fail("TRIANGLES stream has bytes left over after the last triangle");
	return indexBytes(out);
}
/** Decode an `INDICES` stream into `count` little-endian indices of `byteStride` (2 or 4) bytes. */
function decodeMeshoptIndexSequence(source, count, byteStride) {
	const out = writeIndices(count, byteStride);
	const end = source.length;
	if (end < 1 + count + 4) fail("INDICES stream is shorter than its indices and tail");
	const head = source[0];
	if ((head & 240) !== 208 || (head & 15) > 1) fail(`INDICES stream starts with 0x${head.toString(16)}, expected 0xd0 or 0xd1`);
	const dataEnd = end - 4;
	const last = [0, 0];
	let p = 1;
	for (let i = 0; i < count; i++) {
		let v = 0;
		for (let shift = 0;; shift += 7) {
			if (p >= dataEnd) fail("INDICES stream ends inside an index");
			const b = source[p++];
			v |= (b & 127) << shift;
			if (b < 128 || shift >= 28) break;
		}
		v >>>= 0;
		const which = v & 1;
		const d = v >>> 1;
		const index = last[which] + (d >>> 1 ^ -(d & 1)) >>> 0;
		last[which] = index;
		out[i] = index;
	}
	if (p !== dataEnd) fail("INDICES stream has bytes left over after the last index");
	return indexBytes(out);
}
const roundHalfAway = (v) => v >= 0 ? Math.floor(v + .5) : -Math.floor(-v + .5);
function readSigned(bytes, o, size) {
	return size === 1 ? bytes[o] << 24 >> 24 : (bytes[o] | bytes[o + 1] << 8) << 16 >> 16;
}
function writeSigned(bytes, o, size, v) {
	bytes[o] = v & 255;
	if (size === 2) bytes[o + 1] = v >> 8 & 255;
}
/** `OCTAHEDRAL`: four signed 8-bit (stride 4) or 16-bit (stride 8) components -> unit vector `xyz`, `w` kept. */
function applyMeshoptOctahedralFilter(bytes, count, byteStride) {
	if (byteStride !== 4 && byteStride !== 8) fail(`OCTAHEDRAL filter needs byteStride 4 or 8, got ${byteStride}`);
	const size = byteStride === 4 ? 1 : 2;
	const max = size === 1 ? 127 : 32767;
	for (let i = 0; i < count; i++) {
		const o = i * byteStride;
		const one = readSigned(bytes, o + 2 * size, size);
		let x = readSigned(bytes, o, size) / one;
		let y = readSigned(bytes, o + size, size) / one;
		const z = 1 - Math.abs(x) - Math.abs(y);
		const t = Math.max(-z, 0);
		x -= x >= 0 ? t : -t;
		y -= y >= 0 ? t : -t;
		const s = max / Math.hypot(x, y, z);
		writeSigned(bytes, o, size, roundHalfAway(x * s));
		writeSigned(bytes, o + size, size, roundHalfAway(y * s));
		writeSigned(bytes, o + 2 * size, size, roundHalfAway(z * s));
	}
}
/** `QUATERNION`: three smallest components + (scale | index of the largest) as signed 16-bit -> unit quaternion. */
function applyMeshoptQuaternionFilter(bytes, count, byteStride) {
	if (byteStride !== 8) fail(`QUATERNION filter needs byteStride 8, got ${byteStride}`);
	for (let i = 0; i < count; i++) {
		const o = i * 8;
		const packed = readSigned(bytes, o + 6, 2);
		const scale = Math.SQRT1_2 / (packed | 3);
		const x = readSigned(bytes, o, 2) * scale;
		const y = readSigned(bytes, o + 2, 2) * scale;
		const z = readSigned(bytes, o + 4, 2) * scale;
		const w = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z));
		const largest = packed & 3;
		writeSigned(bytes, o + (largest + 1 & 3) * 2, 2, roundHalfAway(x * 32767));
		writeSigned(bytes, o + (largest + 2 & 3) * 2, 2, roundHalfAway(y * 32767));
		writeSigned(bytes, o + (largest + 3 & 3) * 2, 2, roundHalfAway(z * 32767));
		writeSigned(bytes, o + largest * 2, 2, roundHalfAway(w * 32767));
	}
}
/** `EXPONENTIAL`: each 32-bit word is a signed 8-bit exponent over a signed 24-bit mantissa -> `float32`. */
function applyMeshoptExponentialFilter(bytes, count, byteStride) {
	if (byteStride % 4 !== 0) fail(`EXPONENTIAL filter needs a byteStride that is a multiple of 4, got ${byteStride}`);
	const f32 = /* @__PURE__ */ new Float32Array(1);
	const fBytes = new Uint8Array(f32.buffer);
	const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
	const total = count * byteStride;
	for (let o = 0; o < total; o += 4) {
		const mantissa = (bytes[o] | bytes[o + 1] << 8 | bytes[o + 2] << 16) << 8 >> 8;
		const exponent = bytes[o + 3] << 24 >> 24;
		f32[0] = mantissa * Math.pow(2, exponent);
		if (littleEndian) {
			bytes[o] = fBytes[0];
			bytes[o + 1] = fBytes[1];
			bytes[o + 2] = fBytes[2];
			bytes[o + 3] = fBytes[3];
		} else {
			bytes[o] = fBytes[3];
			bytes[o + 1] = fBytes[2];
			bytes[o + 2] = fBytes[1];
			bytes[o + 3] = fBytes[0];
		}
	}
}
/**
* `COLOR` (`KHR_meshopt_compression`): luma and two signed chroma differences plus alpha, as four 8-bit
* (stride 4) or 16-bit (stride 8) components -> unsigned normalized `rgba`. The highest set bit of the fourth
* component marks the precision the element was stored at.
*/
function applyMeshoptColorFilter(bytes, count, byteStride) {
	if (byteStride !== 4 && byteStride !== 8) fail(`COLOR filter needs byteStride 4 or 8, got ${byteStride}`);
	const size = byteStride === 4 ? 1 : 2;
	const max = size === 1 ? 255 : 65535;
	const put = (o, v) => {
		const q = v >= max ? max : v > 0 ? Math.floor(v + .5) : 0;
		bytes[o] = q & 255;
		if (size === 2) bytes[o + 1] = q >> 8;
	};
	for (let i = 0; i < count; i++) {
		const o = i * byteStride;
		const packedAlpha = size === 1 ? bytes[o + 3] : bytes[o + 6] | bytes[o + 7] << 8;
		const one = packedAlpha === 0 ? 0 : 2 ** (32 - Math.clz32(packedAlpha)) - 1;
		const y = size === 1 ? bytes[o] : bytes[o] | bytes[o + 1] << 8;
		const co = readSigned(bytes, o + size, size);
		const cg = readSigned(bytes, o + 2 * size, size);
		const alpha = packedAlpha & one >> 1;
		const s = one === 0 ? 0 : max / one;
		put(o, (y + co - cg) * s);
		put(o + size, (y + cg) * s);
		put(o + 2 * size, (y - co - cg) * s);
		put(o + 3 * size, (alpha << 1 | alpha & 1) * s);
	}
}
/**
* Decode one `EXT_meshopt_compression` or `KHR_meshopt_compression` buffer view: `count * byteStride` bytes, ready to be read as the
* uncompressed `bufferView` the glTF describes.
*/
function decodeMeshoptBuffer(source, count, byteStride, mode = "ATTRIBUTES", filter = "NONE") {
	if (!Number.isInteger(count) || count < 0) fail(`count ${count} is not a non-negative integer`);
	if (!Number.isInteger(byteStride)) fail(`byteStride ${byteStride} is not an integer`);
	if (mode === "TRIANGLES" || mode === "INDICES") {
		if (filter !== "NONE") fail(`filter ${filter} is only defined for mode ATTRIBUTES`);
		return mode === "TRIANGLES" ? decodeMeshoptIndexBuffer(source, count, byteStride) : decodeMeshoptIndexSequence(source, count, byteStride);
	}
	if (mode !== "ATTRIBUTES") fail(`unknown mode "${String(mode)}"`);
	const out = decodeMeshoptVertexBuffer(source, count, byteStride);
	if (filter === "OCTAHEDRAL") applyMeshoptOctahedralFilter(out, count, byteStride);
	else if (filter === "QUATERNION") applyMeshoptQuaternionFilter(out, count, byteStride);
	else if (filter === "EXPONENTIAL") applyMeshoptExponentialFilter(out, count, byteStride);
	else if (filter === "COLOR") applyMeshoptColorFilter(out, count, byteStride);
	else if (filter !== "NONE") fail(`unknown filter "${String(filter)}"`);
	return out;
}
// src/gltf/ktx2.ts
/**
* KTX 2.0 container reader for `KHR_texture_basisu`, written from the published container specification.
*
* Reads the header, the level index and the data format descriptor, and turns the plain 8-bit formats
* (R, RG, RGB, RGBA, BGRA; stored raw or deflate-compressed) into RGBA8 with no outside code. The block-compressed
* payloads of the extension (ETC1S and UASTC) need a transcoder, which this file does not contain: the caller supplies one.
*/
const KTX2_MAGIC = [
	171,
	75,
	84,
	88,
	32,
	50,
	48,
	187,
	13,
	10,
	26,
	10
];
function isKtx2Bytes(bytes) {
	if (bytes.length < KTX2_MAGIC.length) return false;
	for (let i = 0; i < KTX2_MAGIC.length; i++) if (bytes[i] !== KTX2_MAGIC[i]) return false;
	return true;
}
/** Channels of the plain 8-bit formats: `[bytes per pixel, r, g, b, a]` as byte offsets (`-1`: absent). */
function plainLayout(vkFormat) {
	switch (vkFormat) {
		case 9:
		case 15: return [
			1,
			0,
			-1,
			-1,
			-1
		];
		case 16:
		case 22: return [
			2,
			0,
			1,
			-1,
			-1
		];
		case 23:
		case 29: return [
			3,
			0,
			1,
			2,
			-1
		];
		case 30:
		case 36: return [
			3,
			2,
			1,
			0,
			-1
		];
		case 37:
		case 43: return [
			4,
			0,
			1,
			2,
			3
		];
		case 44:
		case 50: return [
			4,
			2,
			1,
			0,
			3
		];
		default: return null;
	}
}
/** Read the header, level index and data format descriptor of a KTX 2.0 file. Throws when it is not one. */
function parseKtx2(bytes) {
	if (!isKtx2Bytes(bytes)) throw new Error("parseKtx2: not a KTX 2.0 file (identifier mismatch).");
	if (bytes.length < 80) throw new Error("parseKtx2: file is shorter than the KTX 2.0 header.");
	const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const u32 = (o) => dv.getUint32(o, true);
	const u64 = (o) => dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 4294967296;
	const vkFormat = u32(12);
	const typeSize = u32(16);
	const width = u32(20);
	const height = u32(24);
	const depth = u32(28);
	const layerCount = u32(32);
	const faceCount = u32(36);
	const levelCount = Math.max(1, u32(40));
	const supercompressionScheme = u32(44);
	const dfdOffset = u32(48);
	const dfdLength = u32(52);
	const sgdOffset = u64(64);
	const sgdLength = u64(72);
	if (80 + levelCount * 24 > bytes.length) throw new Error("parseKtx2: level index runs past the end of the file.");
	const levels = [];
	for (let i = 0; i < levelCount; i++) {
		const o = 80 + i * 24;
		const level = {
			byteOffset: u64(o),
			byteLength: u64(o + 8),
			uncompressedByteLength: u64(o + 16)
		};
		if (level.byteOffset + level.byteLength > bytes.length) throw new Error(`parseKtx2: level ${i} runs past the end of the file.`);
		levels.push(level);
	}
	let colorModel = 0;
	let transfer = 0;
	if (dfdLength >= 16 && dfdOffset + 16 <= bytes.length) {
		colorModel = bytes[dfdOffset + 12];
		transfer = bytes[dfdOffset + 14];
	}
	if (sgdOffset + sgdLength > bytes.length) throw new Error("parseKtx2: global data runs past the end of the file.");
	const payload = colorModel === 163 || supercompressionScheme === 1 ? "etc1s" : colorModel === 166 ? "uastc" : plainLayout(vkFormat) && depth === 0 ? "rgba8" : "other";
	return {
		vkFormat,
		typeSize,
		width,
		height,
		depth,
		layerCount,
		faceCount,
		levelCount,
		supercompressionScheme,
		colorModel,
		srgb: transfer === 2,
		payload,
		levels,
		globalData: bytes.subarray(sgdOffset, sgdOffset + sgdLength)
	};
}
/**
* The full-size image of a plain 8-bit KTX 2.0 file as RGBA8 (first layer, first face), or `null` when the
* payload needs a transcoder (ETC1S, UASTC), a decompressor this runtime lacks (Zstandard), or is a format
* this reader does not expand. `inflate` unpacks a zlib stream (scheme `3`).
*/
async function decodePlainKtx2ToRgba8(bytes, info, inflate) {
	const layout = info.payload === "rgba8" ? plainLayout(info.vkFormat) : null;
	if (!layout || info.supercompressionScheme !== 0 && info.supercompressionScheme !== 3) return null;
	const level = info.levels[0];
	let src = bytes.subarray(level.byteOffset, level.byteOffset + level.byteLength);
	if (info.supercompressionScheme === 3) src = await inflate(src);
	const width = info.width;
	const height = Math.max(1, info.height);
	const [bpp, r, g, b, a] = layout;
	const pixels = width * height;
	if (src.length < pixels * bpp) throw new Error("KTX2 level 0 holds fewer bytes than width * height pixels.");
	const data = new Uint8Array(pixels * 4);
	for (let i = 0, s = 0, d = 0; i < pixels; i++, s += bpp, d += 4) {
		data[d] = src[s + r];
		data[d + 1] = g >= 0 ? src[s + g] : 0;
		data[d + 2] = b >= 0 ? src[s + b] : 0;
		data[d + 3] = a >= 0 ? src[s + a] : 255;
	}
	return {
		width,
		height,
		data
	};
}
// src/gltf.ts
/**
* @holtjs/stage/gltf — Zero-Dependency Isomorphic glTF 2.0 & Binary `.glb` Loader / Encoder
*
* Directly parses and instantiates Blender-exported `.glb` & `.gltf` 2.0 assets into the unified
* `@holtjs/stage/entity` scene graph (`Entity` + `Transform` + `MeshRenderer` + `LineRenderer` +
* `Camera` + `DirectLight` + `PointLight` + `Animator`).
*
* Supported glTF 2.0 core & Blender extensions:
* - Binary `.glb` chunks (`JSON` + `BIN`), embedded `data:` base64 URIs, and external `.bin` / image files
* - Built-in pure-TypeScript RFC-2083 PNG decoder + encoder (plus `createImageBitmap` & `@napi-rs/canvas` fallbacks)
* - Accessors (`BYTE`, `UNSIGNED_BYTE`, `SHORT`, `UNSIGNED_SHORT`, `UNSIGNED_INT`, `FLOAT`, normalized & interleaved `byteStride`, `sparse`)
* - Multi-primitive meshes (`TRIANGLES`, `TRIANGLE_STRIP`, `TRIANGLE_FAN`, `LINES`, `LINE_LOOP`, `LINE_STRIP`),
*   auto-computed smooth normals when `NORMAL` is omitted, and `COLOR_0` linear vertex colors
* - Principled BSDF materials + `KHR_materials_transmission`, `KHR_materials_ior`, `KHR_materials_volume`,
*   `KHR_materials_clearcoat`, `KHR_materials_emissive_strength`, `KHR_materials_unlit`, `KHR_texture_transform`
* - `KHR_lights_punctual` (`directional`, `point`, `spot`), `cameras`, and `STEP`/`LINEAR`/`CUBICSPLINE` TRS animations
* - `EXT_meshopt_compression` and `KHR_meshopt_compression` (all three modes, both `ATTRIBUTES` stream versions
*   and all four filters, decoded by `src/gltf/meshopt.ts`)
* - `KHR_draco_mesh_compression` through a caller-supplied decoder (`LoadGltfOptions.decodeDraco`)
* - `KHR_texture_basisu`: the KTX 2.0 container and its plain 8-bit formats are read here; ETC1S and UASTC
*   payloads go through a caller-supplied transcoder (`LoadGltfOptions.transcodeKtx2`)
*
* Contains ZERO static `node:*` imports so it bundles cleanly in Browser, Vite, Cloudflare Workers, Bun, and Node 24+.
*/
const dynamicImportGltf = (specifier) => import(
	/* @vite-ignore */
	specifier
);
const GLB_MAGIC = 0x46546c67;
const GLB_CHUNK_JSON = 0x4e4f534a;
const GLB_CHUNK_BIN = 5130562;
function decodeBase64(b64) {
	const clean = b64.replace(/\s+/g, "");
	if (typeof atob === "function") {
		const bin = atob(clean);
		const out = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
		return out;
	}
	const Buf = globalThis.Buffer;
	if (Buf) return new Uint8Array(Buf.from(clean, "base64"));
	throw new Error("decodeBase64: no base64 decoder available in current runtime.");
}
function parseDataUri(uri) {
	if (!uri.startsWith("data:")) return null;
	const comma = uri.indexOf(",");
	if (comma < 0) throw new Error("Invalid glTF data URI (missing comma).");
	const meta = uri.slice(5, comma);
	const body = uri.slice(comma + 1);
	const semi = meta.indexOf(";");
	const mimeType = semi >= 0 ? meta.slice(0, semi) : meta || "application/octet-stream";
	if (meta.includes(";base64")) return {
		mimeType,
		bytes: decodeBase64(body)
	};
	return {
		mimeType,
		bytes: new TextEncoder().encode(decodeURIComponent(body))
	};
}
let _crcTable = null;
function crc32(bytes) {
	if (!_crcTable) {
		_crcTable = /* @__PURE__ */ new Uint32Array(256);
		for (let n = 0; n < 256; n++) {
			let c = n;
			for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ c >>> 1 : c >>> 1;
			_crcTable[n] = c >>> 0;
		}
	}
	let c = 0xffffffff;
	for (let i = 0; i < bytes.length; i++) c = _crcTable[(c ^ bytes[i]) & 255] ^ c >>> 8;
	return (c ^ 0xffffffff) >>> 0;
}
function adler32(bytes) {
	let a = 1;
	let b = 0;
	const MOD = 65521;
	for (let i = 0; i < bytes.length; i++) {
		a = (a + bytes[i]) % MOD;
		b = (b + a) % MOD;
	}
	return (b << 16 | a) >>> 0;
}
/**
* Synchronous zero-dependency RGBA8 -> PNG encoder (valid RFC-2083 PNG with stored zlib blocks).
* Useful for embedding procedural textures into `.glb` binaries in Browser, Bun, and Node.js!
*/
function encodePngRgba8(width, height, rgba) {
	const w = Math.max(1, width | 0);
	const h = Math.max(1, height | 0);
	const rowBytes = w * 4;
	if (rgba.length < rowBytes * h) throw new Error(`encodePngRgba8: expected at least ${rowBytes * h} RGBA bytes, got ${rgba.length}.`);
	const rawLen = h * (1 + rowBytes);
	const raw = new Uint8Array(rawLen);
	for (let y = 0; y < h; y++) {
		const dstOff = y * (1 + rowBytes);
		raw[dstOff] = 0;
		const srcOff = y * rowBytes;
		for (let i = 0; i < rowBytes; i++) raw[dstOff + 1 + i] = rgba[srcOff + i];
	}
	const maxBlock = 65535;
	const numBlocks = Math.max(1, Math.ceil(rawLen / maxBlock));
	const zlibLen = 2 + numBlocks * 5 + rawLen + 4;
	const zlib = new Uint8Array(zlibLen);
	zlib[0] = 120;
	zlib[1] = 1;
	let zp = 2;
	let rp = 0;
	for (let bi = 0; bi < numBlocks; bi++) {
		const isFinal = bi === numBlocks - 1 ? 1 : 0;
		const chunkLen = Math.min(maxBlock, rawLen - rp);
		const nlen = ~chunkLen & 65535;
		zlib[zp++] = isFinal;
		zlib[zp++] = chunkLen & 255;
		zlib[zp++] = chunkLen >>> 8 & 255;
		zlib[zp++] = nlen & 255;
		zlib[zp++] = nlen >>> 8 & 255;
		zlib.set(raw.subarray(rp, rp + chunkLen), zp);
		zp += chunkLen;
		rp += chunkLen;
	}
	const adler = adler32(raw);
	zlib[zp++] = adler >>> 24 & 255;
	zlib[zp++] = adler >>> 16 & 255;
	zlib[zp++] = adler >>> 8 & 255;
	zlib[zp++] = adler & 255;
	const makeChunk = (type4, data) => {
		const chunk = new Uint8Array(12 + data.length);
		const dv = new DataView(chunk.buffer);
		dv.setUint32(0, data.length, false);
		for (let i = 0; i < 4; i++) chunk[4 + i] = type4.charCodeAt(i);
		chunk.set(data, 8);
		dv.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)), false);
		return chunk;
	};
	const ihdr = /* @__PURE__ */ new Uint8Array(13);
	const ihdrDv = new DataView(ihdr.buffer);
	ihdrDv.setUint32(0, w, false);
	ihdrDv.setUint32(4, h, false);
	ihdr[8] = 8;
	ihdr[9] = 6;
	ihdr[10] = 0;
	ihdr[11] = 0;
	ihdr[12] = 0;
	const sig = new Uint8Array([
		137,
		80,
		78,
		71,
		13,
		10,
		26,
		10
	]);
	const cIhdr = makeChunk("IHDR", ihdr);
	const cIdat = makeChunk("IDAT", zlib);
	const cIend = makeChunk("IEND", /* @__PURE__ */ new Uint8Array(0));
	const out = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
	let p = 0;
	out.set(sig, p);
	p += sig.length;
	out.set(cIhdr, p);
	p += cIhdr.length;
	out.set(cIdat, p);
	p += cIdat.length;
	out.set(cIend, p);
	return out;
}
async function inflateZlibBytes(compressed) {
	if (typeof DecompressionStream !== "undefined") {
		const ds = new DecompressionStream("deflate");
		const writer = ds.writable.getWriter();
		writer.write(compressed);
		writer.close();
		const ab = await new Response(ds.readable).arrayBuffer();
		return new Uint8Array(ab);
	}
	const res = (await dynamicImportGltf("node:zlib")).inflateSync(compressed);
	return new Uint8Array(res.buffer, res.byteOffset, res.byteLength);
}
function paethPredictor(a, b, c) {
	const p = a + b - c;
	const pa = Math.abs(p - a);
	const pb = Math.abs(p - b);
	const pc = Math.abs(p - c);
	if (pa <= pb && pa <= pc) return a;
	if (pb <= pc) return b;
	return c;
}
/** Pure-TypeScript RFC-2083 PNG -> `RGBA8` decoder (supports Grayscale, RGB, Indexed Palette, Gray+Alpha, RGBA, 8/16-bit). */
async function decodePngRgba8(pngBytes) {
	if (pngBytes.length < 33 || pngBytes[0] !== 137 || pngBytes[1] !== 80 || pngBytes[2] !== 78 || pngBytes[3] !== 71) throw new Error("decodePngRgba8: invalid PNG signature.");
	const dv = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
	let width = 0;
	let height = 0;
	let bitDepth = 8;
	let colorType = 6;
	let interlace = 0;
	let palette = null;
	let trns = null;
	const idatParts = [];
	let pos = 8;
	while (pos + 8 <= pngBytes.length) {
		const len = dv.getUint32(pos, false);
		const type = String.fromCharCode(pngBytes[pos + 4], pngBytes[pos + 5], pngBytes[pos + 6], pngBytes[pos + 7]);
		const dataStart = pos + 8;
		const dataEnd = dataStart + len;
		if (dataEnd > pngBytes.length) break;
		if (type === "IHDR") {
			width = dv.getUint32(dataStart, false);
			height = dv.getUint32(dataStart + 4, false);
			bitDepth = pngBytes[dataStart + 8];
			colorType = pngBytes[dataStart + 9];
			interlace = pngBytes[dataStart + 12];
		} else if (type === "PLTE") palette = pngBytes.subarray(dataStart, dataEnd);
		else if (type === "tRNS") trns = pngBytes.subarray(dataStart, dataEnd);
		else if (type === "IDAT") idatParts.push(pngBytes.subarray(dataStart, dataEnd));
		else if (type === "IEND") break;
		pos = dataEnd + 4;
	}
	if (width <= 0 || height <= 0) throw new Error("decodePngRgba8: missing IHDR dimensions.");
	if (interlace !== 0) throw new Error("decodePngRgba8: Adam7 interlaced PNG requires browser/canvas fallback.");
	if (bitDepth !== 8 && bitDepth !== 16) throw new Error(`decodePngRgba8: unsupported PNG bitDepth ${bitDepth}.`);
	let totalIdat = 0;
	for (let i = 0; i < idatParts.length; i++) totalIdat += idatParts[i].length;
	const idatCombined = new Uint8Array(totalIdat);
	let ip = 0;
	for (let i = 0; i < idatParts.length; i++) {
		idatCombined.set(idatParts[i], ip);
		ip += idatParts[i].length;
	}
	const inflated = await inflateZlibBytes(idatCombined);
	const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : 4;
	const bytesPerSample = bitDepth === 16 ? 2 : 1;
	const bpp = channels * bytesPerSample;
	const stride = width * bpp;
	const currRow = new Uint8Array(stride);
	const prevRow = new Uint8Array(stride);
	const out = new Uint8Array(width * height * 4);
	let srcOff = 0;
	for (let y = 0; y < height; y++) {
		const filter = inflated[srcOff++];
		for (let x = 0; x < stride; x++) {
			var _inflated$srcOff;
			const raw = (_inflated$srcOff = inflated[srcOff++]) !== null && _inflated$srcOff !== void 0 ? _inflated$srcOff : 0;
			const a = x >= bpp ? currRow[x - bpp] : 0;
			const b = prevRow[x];
			const c = x >= bpp ? prevRow[x - bpp] : 0;
			let recon = raw;
			if (filter === 1) recon = raw + a & 255;
			else if (filter === 2) recon = raw + b & 255;
			else if (filter === 3) recon = raw + (a + b >>> 1) & 255;
			else if (filter === 4) recon = raw + paethPredictor(a, b, c) & 255;
			currRow[x] = recon;
		}
		const rowOutBase = y * width * 4;
		for (let px = 0; px < width; px++) {
			const s = px * bpp;
			const d = rowOutBase + px * 4;
			if (colorType === 6) {
				out[d] = currRow[s];
				out[d + 1] = currRow[s + bytesPerSample];
				out[d + 2] = currRow[s + bytesPerSample * 2];
				out[d + 3] = currRow[s + bytesPerSample * 3];
			} else if (colorType === 2) {
				const r = currRow[s];
				const g = currRow[s + bytesPerSample];
				const b = currRow[s + bytesPerSample * 2];
				out[d] = r;
				out[d + 1] = g;
				out[d + 2] = b;
				out[d + 3] = trns && trns.length >= 6 && r === trns[1] && g === trns[3] && b === trns[5] ? 0 : 255;
			} else if (colorType === 0) {
				const lum = currRow[s];
				out[d] = lum;
				out[d + 1] = lum;
				out[d + 2] = lum;
				out[d + 3] = trns && trns.length >= 2 && lum === trns[1] ? 0 : 255;
			} else if (colorType === 4) {
				const lum = currRow[s];
				out[d] = lum;
				out[d + 1] = lum;
				out[d + 2] = lum;
				out[d + 3] = currRow[s + bytesPerSample];
			} else if (colorType === 3) {
				const idx = currRow[s];
				const pOff = idx * 3;
				out[d] = palette && pOff + 2 < palette.length ? palette[pOff] : 0;
				out[d + 1] = palette && pOff + 2 < palette.length ? palette[pOff + 1] : 0;
				out[d + 2] = palette && pOff + 2 < palette.length ? palette[pOff + 2] : 0;
				out[d + 3] = trns && idx < trns.length ? trns[idx] : 255;
			}
		}
		prevRow.set(currRow);
	}
	return {
		width,
		height,
		data: out
	};
}
/** Universal image-bytes (`PNG`, `JPEG`, `WebP`) -> `RGBA8` decoder across Browser, Bun, and Node.js. */
async function decodeImageBytesToRgba8(bytes, mimeType) {
	if (mimeType === "image/png" || bytes.length >= 8 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) try {
		return await decodePngRgba8(bytes);
	} catch {}
	const g = globalThis;
	if (typeof g.createImageBitmap === "function" && typeof g.OffscreenCanvas === "function") {
		var _bmp$close;
		const blob = new Blob([bytes], { type: mimeType || "image/png" });
		const bmp = await g.createImageBitmap(blob);
		const ctx = new g.OffscreenCanvas(bmp.width, bmp.height).getContext("2d");
		ctx.drawImage(bmp, 0, 0);
		const imgData = ctx.getImageData(0, 0, bmp.width, bmp.height);
		(_bmp$close = bmp.close) === null || _bmp$close === void 0 || _bmp$close.call(bmp);
		return {
			width: bmp.width,
			height: bmp.height,
			data: new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength)
		};
	}
	try {
		const napiCanvas = await dynamicImportGltf("@napi-rs/canvas");
		const img = await napiCanvas.loadImage(bytes);
		const w = Math.max(1, img.width | 0);
		const h = Math.max(1, img.height | 0);
		const ctx = napiCanvas.createCanvas(w, h).getContext("2d");
		ctx.drawImage(img, 0, 0, w, h);
		const imgData = ctx.getImageData(0, 0, w, h);
		return {
			width: w,
			height: h,
			data: new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength)
		};
	} catch (err) {
		throw new Error(`decodeImageBytesToRgba8: unable to decode ${mimeType !== null && mimeType !== void 0 ? mimeType : "image"} (${err instanceof Error ? err.message : String(err)}).`);
	}
}
function isGlbBytes(bytes) {
	if (bytes.byteLength < 12) return false;
	return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true) === GLB_MAGIC;
}
function parseGlb(bytes) {
	if (bytes.byteLength < 20) throw new Error(`parseGlb: buffer too short (${bytes.byteLength} bytes).`);
	const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const magic = dv.getUint32(0, true);
	if (magic !== GLB_MAGIC) throw new Error(`parseGlb: invalid magic 0x${magic.toString(16)} (expected 'glTF' 0x46546c67).`);
	const version = dv.getUint32(4, true);
	if (version !== 2) throw new Error(`parseGlb: unsupported glTF binary version ${version} (expected 2).`);
	let json = null;
	let binChunk = null;
	let offset = 12;
	while (offset + 8 <= bytes.byteLength) {
		const chunkLength = dv.getUint32(offset, true);
		const chunkType = dv.getUint32(offset + 4, true);
		const dataStart = offset + 8;
		const dataEnd = Math.min(bytes.byteLength, dataStart + chunkLength);
		const slice = bytes.subarray(dataStart, dataEnd);
		if (chunkType === GLB_CHUNK_JSON) {
			const jsonText = new TextDecoder().decode(slice).replace(/\0+$/g, "");
			json = JSON.parse(jsonText);
		} else if (chunkType === GLB_CHUNK_BIN && !binChunk) binChunk = slice;
		offset = dataStart + (chunkLength + 3 & -4);
	}
	if (!json) throw new Error("parseGlb: missing JSON chunk in .glb container.");
	return {
		json,
		binChunk
	};
}
/** Pack a glTF 2.0 JSON object and optional binary buffer into a spec-compliant 4-byte-aligned `.glb` file. */
function encodeGlb(json, binChunk) {
	const jsonRaw = new TextEncoder().encode(JSON.stringify(json));
	const jsonPaddedLen = jsonRaw.byteLength + 3 & -4;
	const binPaddedLen = (binChunk ? binChunk.byteLength : 0) + 3 & -4;
	const totalLen = 20 + jsonPaddedLen + (binChunk ? 8 + binPaddedLen : 0);
	const out = new Uint8Array(totalLen);
	const dv = new DataView(out.buffer);
	dv.setUint32(0, GLB_MAGIC, true);
	dv.setUint32(4, 2, true);
	dv.setUint32(8, totalLen, true);
	dv.setUint32(12, jsonPaddedLen, true);
	dv.setUint32(16, GLB_CHUNK_JSON, true);
	out.set(jsonRaw, 20);
	for (let i = jsonRaw.byteLength; i < jsonPaddedLen; i++) out[20 + i] = 32;
	if (binChunk) {
		const binHeaderOff = 20 + jsonPaddedLen;
		dv.setUint32(binHeaderOff, binPaddedLen, true);
		dv.setUint32(binHeaderOff + 4, GLB_CHUNK_BIN, true);
		out.set(binChunk, binHeaderOff + 8);
	}
	return out;
}
const TYPE_COUNTS = {
	SCALAR: 1,
	VEC2: 2,
	VEC3: 3,
	VEC4: 4,
	MAT2: 4,
	MAT3: 9,
	MAT4: 16
};
function componentByteSize(componentType) {
	switch (componentType) {
		case 5120:
		case 5121: return 1;
		case 5122:
		case 5123: return 2;
		case 5125:
		case 5126: return 4;
		default: throw new Error(`Unsupported glTF accessor componentType ${componentType}.`);
	}
}
function readComponentAsFloat(dv, byteOffset, componentType, normalized) {
	switch (componentType) {
		case 5126: return dv.getFloat32(byteOffset, true);
		case 5121: {
			const v = dv.getUint8(byteOffset);
			return normalized ? v / 255 : v;
		}
		case 5120: {
			const v = dv.getInt8(byteOffset);
			return normalized ? Math.max(-1, v / 127) : v;
		}
		case 5123: {
			const v = dv.getUint16(byteOffset, true);
			return normalized ? v / 65535 : v;
		}
		case 5122: {
			const v = dv.getInt16(byteOffset, true);
			return normalized ? Math.max(-1, v / 32767) : v;
		}
		case 5125: {
			const v = dv.getUint32(byteOffset, true);
			return normalized ? v / 0xffffffff : v;
		}
		default: return 0;
	}
}
function readAccessorFloats(gltf, buffers, accessorIndex) {
	var _gltf$accessors, _acc$count, _TYPE_COUNTS$acc$type;
	const acc = (_gltf$accessors = gltf.accessors) === null || _gltf$accessors === void 0 ? void 0 : _gltf$accessors[accessorIndex];
	if (!acc) throw new Error(`Missing glTF accessor ${accessorIndex}.`);
	const count = (_acc$count = acc.count) !== null && _acc$count !== void 0 ? _acc$count : 0;
	const numComponents = (_TYPE_COUNTS$acc$type = TYPE_COUNTS[acc.type]) !== null && _TYPE_COUNTS$acc$type !== void 0 ? _TYPE_COUNTS$acc$type : 1;
	const compType = acc.componentType;
	const compSize = componentByteSize(compType);
	const normalized = Boolean(acc.normalized);
	const out = new Float32Array(count * numComponents);
	if (acc.bufferView !== void 0) {
		var _gltf$bufferViews, _bv$buffer, _bv$buffer2, _bv$byteOffset, _acc$byteOffset;
		const bv = (_gltf$bufferViews = gltf.bufferViews) === null || _gltf$bufferViews === void 0 ? void 0 : _gltf$bufferViews[acc.bufferView];
		if (!bv) throw new Error(`Missing glTF bufferView ${acc.bufferView}.`);
		const buf = buffers[(_bv$buffer = bv.buffer) !== null && _bv$buffer !== void 0 ? _bv$buffer : 0];
		if (!buf) throw new Error(`Missing glTF buffer ${(_bv$buffer2 = bv.buffer) !== null && _bv$buffer2 !== void 0 ? _bv$buffer2 : 0}.`);
		const baseOffset = ((_bv$byteOffset = bv.byteOffset) !== null && _bv$byteOffset !== void 0 ? _bv$byteOffset : 0) + ((_acc$byteOffset = acc.byteOffset) !== null && _acc$byteOffset !== void 0 ? _acc$byteOffset : 0);
		const elemSize = numComponents * compSize;
		const stride = bv.byteStride && bv.byteStride > 0 ? bv.byteStride : elemSize;
		const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
		for (let i = 0; i < count; i++) {
			const elemOff = baseOffset + i * stride;
			const dstBase = i * numComponents;
			for (let c = 0; c < numComponents; c++) out[dstBase + c] = readComponentAsFloat(dv, elemOff + c * compSize, compType, normalized);
		}
	}
	if (acc.sparse && acc.sparse.count > 0) {
		var _gltf$bufferViews2, _gltf$bufferViews3;
		const spCount = acc.sparse.count;
		const idxInfo = acc.sparse.indices;
		const valInfo = acc.sparse.values;
		const idxBv = (_gltf$bufferViews2 = gltf.bufferViews) === null || _gltf$bufferViews2 === void 0 ? void 0 : _gltf$bufferViews2[idxInfo.bufferView];
		const valBv = (_gltf$bufferViews3 = gltf.bufferViews) === null || _gltf$bufferViews3 === void 0 ? void 0 : _gltf$bufferViews3[valInfo.bufferView];
		if (idxBv && valBv) {
			var _idxBv$buffer, _valBv$buffer, _idxBv$byteOffset, _idxInfo$byteOffset, _valBv$byteOffset, _valInfo$byteOffset;
			const idxBuf = buffers[(_idxBv$buffer = idxBv.buffer) !== null && _idxBv$buffer !== void 0 ? _idxBv$buffer : 0];
			const valBuf = buffers[(_valBv$buffer = valBv.buffer) !== null && _valBv$buffer !== void 0 ? _valBv$buffer : 0];
			const idxDv = new DataView(idxBuf.buffer, idxBuf.byteOffset, idxBuf.byteLength);
			const valDv = new DataView(valBuf.buffer, valBuf.byteOffset, valBuf.byteLength);
			const idxCompSize = componentByteSize(idxInfo.componentType);
			const idxBase = ((_idxBv$byteOffset = idxBv.byteOffset) !== null && _idxBv$byteOffset !== void 0 ? _idxBv$byteOffset : 0) + ((_idxInfo$byteOffset = idxInfo.byteOffset) !== null && _idxInfo$byteOffset !== void 0 ? _idxInfo$byteOffset : 0);
			const valBase = ((_valBv$byteOffset = valBv.byteOffset) !== null && _valBv$byteOffset !== void 0 ? _valBv$byteOffset : 0) + ((_valInfo$byteOffset = valInfo.byteOffset) !== null && _valInfo$byteOffset !== void 0 ? _valInfo$byteOffset : 0);
			const elemSize = numComponents * compSize;
			for (let s = 0; s < spCount; s++) {
				const targetIdx = Math.round(readComponentAsFloat(idxDv, idxBase + s * idxCompSize, idxInfo.componentType, false));
				if (targetIdx >= 0 && targetIdx < count) {
					const dstBase = targetIdx * numComponents;
					const srcBase = valBase + s * elemSize;
					for (let c = 0; c < numComponents; c++) out[dstBase + c] = readComponentAsFloat(valDv, srcBase + c * compSize, compType, normalized);
				}
			}
		}
	}
	return {
		data: out,
		count,
		numComponents
	};
}
function readAccessorIndices(gltf, buffers, accessorIndex) {
	const { data, count } = readAccessorFloats(gltf, buffers, accessorIndex);
	const out = new Uint32Array(count);
	for (let i = 0; i < count; i++) out[i] = data[i] >>> 0;
	return out;
}
function readBufferViewSlice(gltf, buffers, bufferViewIndex) {
	var _gltf$bufferViews4, _bv$buffer3, _bv$buffer4, _bv$byteOffset2, _bv$byteLength;
	const bv = (_gltf$bufferViews4 = gltf.bufferViews) === null || _gltf$bufferViews4 === void 0 ? void 0 : _gltf$bufferViews4[bufferViewIndex];
	if (!bv) throw new Error(`Missing glTF bufferView ${bufferViewIndex}.`);
	const buf = buffers[(_bv$buffer3 = bv.buffer) !== null && _bv$buffer3 !== void 0 ? _bv$buffer3 : 0];
	if (!buf) throw new Error(`Missing glTF buffer ${(_bv$buffer4 = bv.buffer) !== null && _bv$buffer4 !== void 0 ? _bv$buffer4 : 0}.`);
	const off = (_bv$byteOffset2 = bv.byteOffset) !== null && _bv$byteOffset2 !== void 0 ? _bv$byteOffset2 : 0;
	const len = (_bv$byteLength = bv.byteLength) !== null && _bv$byteLength !== void 0 ? _bv$byteLength : 0;
	return buf.subarray(off, off + len);
}
function mapSamplerWrap(wrap) {
	return wrap === 33071 ? "clamp-to-edge" : "repeat";
}
function mapSamplerFilter(magFilter, minFilter) {
	if (magFilter === 9728 || minFilter === 9728 || minFilter === 9984 || minFilter === 9986) return "nearest";
	return "linear";
}
function buildGltfMaterial(matDef, textures, gltfTextures) {
	var _matDef$pbrMetallicRo, _pbr$baseColorFactor, _bcf$, _bcf$2, _bcf$3, _bcf$4, _pbr$metallicFactor, _pbr$roughnessFactor, _matDef$emissiveFacto, _emf$, _emf$2, _emf$3, _matDef$extensions$KH, _matDef$extensions, _matDef$extensions2, _ext$KHR_materials_tr, _ext$KHR_materials_tr2, _ext$KHR_materials_io, _ext$KHR_materials_io2, _ext$KHR_materials_di, _volExt$thicknessFact, _attColArr$, _attColArr$2, _attColArr$3, _sheenColArr$, _sheenColArr$2, _sheenColArr$3, _specColArr$, _specColArr$2, _specColArr$3, _matDef$alphaMode, _matDef$alphaCutoff, _emf$4, _emf$5, _emf$6;
	if (!matDef) return new PhysicalMaterial3D({
		color: 0xffffff,
		roughness: .5,
		metalness: 0,
		cullMode: "back"
	});
	const pbr = (_matDef$pbrMetallicRo = matDef.pbrMetallicRoughness) !== null && _matDef$pbrMetallicRo !== void 0 ? _matDef$pbrMetallicRo : {};
	const bcf = (_pbr$baseColorFactor = pbr.baseColorFactor) !== null && _pbr$baseColorFactor !== void 0 ? _pbr$baseColorFactor : [
		1,
		1,
		1,
		1
	];
	const baseColorLinear = [
		(_bcf$ = bcf[0]) !== null && _bcf$ !== void 0 ? _bcf$ : 1,
		(_bcf$2 = bcf[1]) !== null && _bcf$2 !== void 0 ? _bcf$2 : 1,
		(_bcf$3 = bcf[2]) !== null && _bcf$3 !== void 0 ? _bcf$3 : 1
	];
	const baseAlpha = (_bcf$4 = bcf[3]) !== null && _bcf$4 !== void 0 ? _bcf$4 : 1;
	const hasPbrBlock = Boolean(matDef.pbrMetallicRoughness);
	const metalness = (_pbr$metallicFactor = pbr.metallicFactor) !== null && _pbr$metallicFactor !== void 0 ? _pbr$metallicFactor : hasPbrBlock ? 1 : 0;
	const roughness = (_pbr$roughnessFactor = pbr.roughnessFactor) !== null && _pbr$roughnessFactor !== void 0 ? _pbr$roughnessFactor : hasPbrBlock ? 1 : .5;
	let map = null;
	let uvScale = [1, 1];
	let uvOffset = [0, 0];
	const baseTexInfo = pbr.baseColorTexture;
	if (baseTexInfo && typeof baseTexInfo.index === "number") {
		var _textures$baseTexInfo, _baseTexInfo$extensio;
		const rawTex = (_textures$baseTexInfo = textures[baseTexInfo.index]) !== null && _textures$baseTexInfo !== void 0 ? _textures$baseTexInfo : null;
		if (rawTex) map = rawTex.linear ? {
			...rawTex,
			linear: false
		} : rawTex;
		const xf = (_baseTexInfo$extensio = baseTexInfo.extensions) === null || _baseTexInfo$extensio === void 0 ? void 0 : _baseTexInfo$extensio.KHR_texture_transform;
		if (xf) {
			var _xf$scale$, _xf$scale$2, _xf$offset$, _xf$offset$2;
			if (Array.isArray(xf.scale)) uvScale = [(_xf$scale$ = xf.scale[0]) !== null && _xf$scale$ !== void 0 ? _xf$scale$ : 1, (_xf$scale$2 = xf.scale[1]) !== null && _xf$scale$2 !== void 0 ? _xf$scale$2 : 1];
			if (Array.isArray(xf.offset)) uvOffset = [(_xf$offset$ = xf.offset[0]) !== null && _xf$offset$ !== void 0 ? _xf$offset$ : 0, (_xf$offset$2 = xf.offset[1]) !== null && _xf$offset$2 !== void 0 ? _xf$offset$2 : 0];
		}
	}
	let metallicRoughnessMap = null;
	const mrTexInfo = pbr.metallicRoughnessTexture;
	if (mrTexInfo && typeof mrTexInfo.index === "number") {
		var _textures$mrTexInfo$i;
		const rawMr = (_textures$mrTexInfo$i = textures[mrTexInfo.index]) !== null && _textures$mrTexInfo$i !== void 0 ? _textures$mrTexInfo$i : null;
		if (rawMr) metallicRoughnessMap = rawMr.linear ? rawMr : {
			...rawMr,
			linear: true
		};
	}
	let emissiveMap = null;
	const emTexInfo = matDef.emissiveTexture;
	if (emTexInfo && typeof emTexInfo.index === "number") {
		var _textures$emTexInfo$i;
		const rawEm = (_textures$emTexInfo$i = textures[emTexInfo.index]) !== null && _textures$emTexInfo$i !== void 0 ? _textures$emTexInfo$i : null;
		if (rawEm) emissiveMap = rawEm.linear ? {
			...rawEm,
			linear: false
		} : rawEm;
	}
	let normalMap = null;
	let normalScale = 1;
	const normTexInfo = matDef.normalTexture;
	if (normTexInfo && typeof normTexInfo.index === "number") {
		var _textures$normTexInfo;
		const rawNorm = (_textures$normTexInfo = textures[normTexInfo.index]) !== null && _textures$normTexInfo !== void 0 ? _textures$normTexInfo : null;
		if (rawNorm) normalMap = rawNorm.linear ? rawNorm : {
			...rawNorm,
			linear: true
		};
		if (typeof normTexInfo.scale === "number" && Number.isFinite(normTexInfo.scale)) normalScale = normTexInfo.scale;
	}
	let aoMap = null;
	let aoMapIntensity = 1;
	const occTexInfo = matDef.occlusionTexture;
	if (occTexInfo && typeof occTexInfo.index === "number") {
		var _textures$occTexInfo$;
		const rawOcc = (_textures$occTexInfo$ = textures[occTexInfo.index]) !== null && _textures$occTexInfo$ !== void 0 ? _textures$occTexInfo$ : null;
		if (rawOcc) aoMap = rawOcc.linear ? rawOcc : {
			...rawOcc,
			linear: true
		};
		if (typeof occTexInfo.strength === "number" && Number.isFinite(occTexInfo.strength)) aoMapIntensity = occTexInfo.strength;
	}
	const emf = (_matDef$emissiveFacto = matDef.emissiveFactor) !== null && _matDef$emissiveFacto !== void 0 ? _matDef$emissiveFacto : [
		0,
		0,
		0
	];
	const hasEmissive = ((_emf$ = emf[0]) !== null && _emf$ !== void 0 ? _emf$ : 0) > 0 || ((_emf$2 = emf[1]) !== null && _emf$2 !== void 0 ? _emf$2 : 0) > 0 || ((_emf$3 = emf[2]) !== null && _emf$3 !== void 0 ? _emf$3 : 0) > 0 || Boolean(emissiveMap);
	const emStrength = (_matDef$extensions$KH = (_matDef$extensions = matDef.extensions) === null || _matDef$extensions === void 0 || (_matDef$extensions = _matDef$extensions.KHR_materials_emissive_strength) === null || _matDef$extensions === void 0 ? void 0 : _matDef$extensions.emissiveStrength) !== null && _matDef$extensions$KH !== void 0 ? _matDef$extensions$KH : 1;
	const ext = (_matDef$extensions2 = matDef.extensions) !== null && _matDef$extensions2 !== void 0 ? _matDef$extensions2 : {};
	const transmission = (_ext$KHR_materials_tr = (_ext$KHR_materials_tr2 = ext.KHR_materials_transmission) === null || _ext$KHR_materials_tr2 === void 0 ? void 0 : _ext$KHR_materials_tr2.transmissionFactor) !== null && _ext$KHR_materials_tr !== void 0 ? _ext$KHR_materials_tr : 0;
	const ior = (_ext$KHR_materials_io = (_ext$KHR_materials_io2 = ext.KHR_materials_ior) === null || _ext$KHR_materials_io2 === void 0 ? void 0 : _ext$KHR_materials_io2.ior) !== null && _ext$KHR_materials_io !== void 0 ? _ext$KHR_materials_io : 1.5;
	const dispersion = typeof ((_ext$KHR_materials_di = ext.KHR_materials_dispersion) === null || _ext$KHR_materials_di === void 0 ? void 0 : _ext$KHR_materials_di.dispersion) === "number" && Number.isFinite(ext.KHR_materials_dispersion.dispersion) ? Math.max(0, Math.min(5, ext.KHR_materials_dispersion.dispersion)) : 0;
	const volExt = ext.KHR_materials_volume;
	const thickness = (_volExt$thicknessFact = volExt === null || volExt === void 0 ? void 0 : volExt.thicknessFactor) !== null && _volExt$thicknessFact !== void 0 ? _volExt$thicknessFact : .65;
	const attenuationDistance = (volExt === null || volExt === void 0 ? void 0 : volExt.attenuationDistance) !== void 0 && Number.isFinite(volExt.attenuationDistance) ? volExt.attenuationDistance : 3.5;
	const attColArr = volExt === null || volExt === void 0 ? void 0 : volExt.attenuationColor;
	const attenuationColor = attColArr ? [
		(_attColArr$ = attColArr[0]) !== null && _attColArr$ !== void 0 ? _attColArr$ : 1,
		(_attColArr$2 = attColArr[1]) !== null && _attColArr$2 !== void 0 ? _attColArr$2 : 1,
		(_attColArr$3 = attColArr[2]) !== null && _attColArr$3 !== void 0 ? _attColArr$3 : 1
	] : baseColorLinear;
	const ccExt = ext.KHR_materials_clearcoat;
	const clearcoat = ccExt === null || ccExt === void 0 ? void 0 : ccExt.clearcoatFactor;
	const clearcoatRoughness = ccExt === null || ccExt === void 0 ? void 0 : ccExt.clearcoatRoughnessFactor;
	const anisoExt = ext.KHR_materials_anisotropy;
	const anisotropy = typeof (anisoExt === null || anisoExt === void 0 ? void 0 : anisoExt.anisotropyStrength) === "number" && Number.isFinite(anisoExt.anisotropyStrength) ? anisoExt.anisotropyStrength : 0;
	const anisotropyRotation = typeof (anisoExt === null || anisoExt === void 0 ? void 0 : anisoExt.anisotropyRotation) === "number" && Number.isFinite(anisoExt.anisotropyRotation) ? anisoExt.anisotropyRotation : 0;
	const sheenExt = ext.KHR_materials_sheen;
	const sheen = sheenExt ? 1 : 0;
	const sheenRoughness = typeof (sheenExt === null || sheenExt === void 0 ? void 0 : sheenExt.sheenRoughnessFactor) === "number" && Number.isFinite(sheenExt.sheenRoughnessFactor) ? sheenExt.sheenRoughnessFactor : .5;
	const sheenColArr = sheenExt === null || sheenExt === void 0 ? void 0 : sheenExt.sheenColorFactor;
	const sheenColor = sheenColArr ? [
		(_sheenColArr$ = sheenColArr[0]) !== null && _sheenColArr$ !== void 0 ? _sheenColArr$ : 0,
		(_sheenColArr$2 = sheenColArr[1]) !== null && _sheenColArr$2 !== void 0 ? _sheenColArr$2 : 0,
		(_sheenColArr$3 = sheenColArr[2]) !== null && _sheenColArr$3 !== void 0 ? _sheenColArr$3 : 0
	] : [
		0,
		0,
		0
	];
	const iriExt = ext.KHR_materials_iridescence;
	const iridescence = typeof (iriExt === null || iriExt === void 0 ? void 0 : iriExt.iridescenceFactor) === "number" && Number.isFinite(iriExt.iridescenceFactor) ? iriExt.iridescenceFactor : 0;
	const iridescenceIor = typeof (iriExt === null || iriExt === void 0 ? void 0 : iriExt.iridescenceIor) === "number" && Number.isFinite(iriExt.iridescenceIor) ? iriExt.iridescenceIor : 1.3;
	const iriMin = typeof (iriExt === null || iriExt === void 0 ? void 0 : iriExt.iridescenceThicknessMinimum) === "number" && Number.isFinite(iriExt.iridescenceThicknessMinimum) ? iriExt.iridescenceThicknessMinimum : 100;
	const iriMax = typeof (iriExt === null || iriExt === void 0 ? void 0 : iriExt.iridescenceThicknessMaximum) === "number" && Number.isFinite(iriExt.iridescenceThicknessMaximum) ? iriExt.iridescenceThicknessMaximum : 400;
	const specExt = ext.KHR_materials_specular;
	const specularIntensity = typeof (specExt === null || specExt === void 0 ? void 0 : specExt.specularFactor) === "number" && Number.isFinite(specExt.specularFactor) ? Math.max(0, Math.min(1, specExt.specularFactor)) : 1;
	const specColArr = specExt === null || specExt === void 0 ? void 0 : specExt.specularColorFactor;
	const specularColor = specColArr ? [
		(_specColArr$ = specColArr[0]) !== null && _specColArr$ !== void 0 ? _specColArr$ : 1,
		(_specColArr$2 = specColArr[1]) !== null && _specColArr$2 !== void 0 ? _specColArr$2 : 1,
		(_specColArr$3 = specColArr[2]) !== null && _specColArr$3 !== void 0 ? _specColArr$3 : 1
	] : [
		1,
		1,
		1
	];
	const unlit = Boolean(ext.KHR_materials_unlit);
	const rawAlphaMode = String((_matDef$alphaMode = matDef.alphaMode) !== null && _matDef$alphaMode !== void 0 ? _matDef$alphaMode : "OPAQUE").toUpperCase();
	const alphaMode = rawAlphaMode === "MASK" ? "MASK" : rawAlphaMode === "BLEND" ? "BLEND" : "OPAQUE";
	const alphaCutoff = (_matDef$alphaCutoff = matDef.alphaCutoff) !== null && _matDef$alphaCutoff !== void 0 ? _matDef$alphaCutoff : .5;
	const doubleSided = Boolean(matDef.doubleSided);
	return new PhysicalMaterial3D({
		color: baseColorLinear,
		opacity: baseAlpha,
		map,
		metallicRoughnessMap,
		emissiveMap,
		normalMap,
		normalScale,
		aoMap,
		aoMapIntensity,
		emissive: [
			(_emf$4 = emf[0]) !== null && _emf$4 !== void 0 ? _emf$4 : 0,
			(_emf$5 = emf[1]) !== null && _emf$5 !== void 0 ? _emf$5 : 0,
			(_emf$6 = emf[2]) !== null && _emf$6 !== void 0 ? _emf$6 : 0
		],
		emissiveIntensity: hasEmissive ? emStrength : 0,
		roughness,
		metalness,
		transmission,
		ior,
		thickness,
		dispersion,
		attenuationColor,
		attenuationDistance,
		clearcoat,
		clearcoatRoughness,
		anisotropy,
		anisotropyRotation,
		sheen: sheen > 0 && (sheenColor[0] > 0 || sheenColor[1] > 0 || sheenColor[2] > 0) ? sheen : 0,
		sheenRoughness,
		sheenColor,
		iridescence,
		iridescenceIor,
		iridescenceThicknessRange: [iriMin, iriMax],
		specularIntensity,
		specularColor,
		unlit,
		alphaMode,
		alphaCutoff,
		uvScale,
		uvOffset,
		cullMode: doubleSided ? "none" : transmission > 0 ? "back" : "back"
	});
}
function triangulateStripOrFan(rawIndices, mode) {
	if (rawIndices.length < 3) return /* @__PURE__ */ new Uint32Array(0);
	const triCount = rawIndices.length - 2;
	const out = new Uint32Array(triCount * 3);
	let p = 0;
	if (mode === 5) for (let i = 0; i < triCount; i++) if ((i & 1) === 0) {
		out[p++] = rawIndices[i];
		out[p++] = rawIndices[i + 1];
		out[p++] = rawIndices[i + 2];
	} else {
		out[p++] = rawIndices[i + 1];
		out[p++] = rawIndices[i];
		out[p++] = rawIndices[i + 2];
	}
	else {
		const root = rawIndices[0];
		for (let i = 0; i < triCount; i++) {
			out[p++] = root;
			out[p++] = rawIndices[i + 1];
			out[p++] = rawIndices[i + 2];
		}
	}
	return out;
}
function bakeLinearVertexColorMap(colors, colorComponents, vertexCount) {
	var _colors$, _colors$2, _colors$3, _colors$4;
	const c0r = (_colors$ = colors[0]) !== null && _colors$ !== void 0 ? _colors$ : 1;
	const c0g = (_colors$2 = colors[1]) !== null && _colors$2 !== void 0 ? _colors$2 : 1;
	const c0b = (_colors$3 = colors[2]) !== null && _colors$3 !== void 0 ? _colors$3 : 1;
	const c0a = colorComponents >= 4 ? (_colors$4 = colors[3]) !== null && _colors$4 !== void 0 ? _colors$4 : 1 : 1;
	let allSame = true;
	for (let i = 1; i < vertexCount; i++) {
		const b = i * colorComponents;
		const ca = colorComponents >= 4 ? colors[b + 3] : 1;
		if (Math.abs(colors[b] - c0r) > .001 || Math.abs(colors[b + 1] - c0g) > .001 || Math.abs(colors[b + 2] - c0b) > .001 || Math.abs(ca - c0a) > .001) {
			allSame = false;
			break;
		}
	}
	const uvs = new Float32Array(vertexCount * 2);
	if (allSame) return {
		tex: {
			width: 1,
			height: 1,
			data: new Uint8Array([
				255,
				255,
				255,
				255
			]),
			linear: true
		},
		uvs,
		uniformColor: [
			c0r,
			c0g,
			c0b
		],
		uniformAlpha: c0a
	};
	const paletteMap = /* @__PURE__ */ new Map();
	const paletteRgba = [];
	const vertSwatch = new Uint16Array(vertexCount);
	let isDiscretePalette = true;
	for (let i = 0; i < vertexCount; i++) {
		var _colors$src, _colors, _colors2, _colors3;
		const src = i * colorComponents;
		const r8 = Math.max(0, Math.min(255, Math.round(((_colors$src = colors[src]) !== null && _colors$src !== void 0 ? _colors$src : 1) * 255)));
		const g8 = Math.max(0, Math.min(255, Math.round(((_colors = colors[src + 1]) !== null && _colors !== void 0 ? _colors : 1) * 255)));
		const b8 = Math.max(0, Math.min(255, Math.round(((_colors2 = colors[src + 2]) !== null && _colors2 !== void 0 ? _colors2 : 1) * 255)));
		const a8 = Math.max(0, Math.min(255, Math.round((colorComponents >= 4 ? (_colors3 = colors[src + 3]) !== null && _colors3 !== void 0 ? _colors3 : 1 : 1) * 255)));
		const key = (r8 << 24 | g8 << 16 | b8 << 8 | a8) >>> 0;
		let idx = paletteMap.get(key);
		if (idx === void 0) {
			if (paletteMap.size >= 256) {
				isDiscretePalette = false;
				break;
			}
			idx = paletteMap.size;
			paletteMap.set(key, idx);
			paletteRgba.push(r8, g8, b8, a8);
		}
		vertSwatch[i] = idx;
	}
	if (isDiscretePalette && paletteMap.size > 0) {
		const gridCols = Math.max(1, Math.ceil(Math.sqrt(paletteMap.size)));
		const gridRows = Math.max(1, Math.ceil(paletteMap.size / gridCols));
		const cell = 4;
		const texW = gridCols * cell;
		const texH = gridRows * cell;
		const rgba = new Uint8Array(texW * texH * 4);
		for (let s = 0; s < paletteMap.size; s++) {
			const gx = s % gridCols;
			const gy = s / gridCols | 0;
			const r8 = paletteRgba[s * 4];
			const g8 = paletteRgba[s * 4 + 1];
			const b8 = paletteRgba[s * 4 + 2];
			const a8 = paletteRgba[s * 4 + 3];
			for (let dy = 0; dy < cell; dy++) for (let dx = 0; dx < cell; dx++) {
				const dst = ((gy * cell + dy) * texW + (gx * cell + dx)) * 4;
				rgba[dst] = r8;
				rgba[dst + 1] = g8;
				rgba[dst + 2] = b8;
				rgba[dst + 3] = a8;
			}
		}
		for (let i = 0; i < vertexCount; i++) {
			const s = vertSwatch[i];
			const gx = s % gridCols;
			const gy = s / gridCols | 0;
			uvs[i * 2] = (gx * cell + 2) / texW;
			uvs[i * 2 + 1] = (gy * cell + 2) / texH;
		}
		return {
			tex: {
				width: texW,
				height: texH,
				data: rgba,
				linear: true,
				filter: "nearest",
				addressModeU: "clamp-to-edge",
				addressModeV: "clamp-to-edge"
			},
			uvs,
			uniformColor: null,
			uniformAlpha: 1
		};
	}
	const texW = Math.max(1, Math.min(1024, Math.ceil(Math.sqrt(vertexCount))));
	const texH = Math.max(1, Math.ceil(vertexCount / texW));
	const rgba = new Uint8Array(texW * texH * 4);
	for (let i = 0; i < vertexCount; i++) {
		const ix = i % texW;
		const iy = i / texW | 0;
		const src = i * colorComponents;
		const dst = (iy * texW + ix) * 4;
		rgba[dst + 0] = Math.max(0, Math.min(255, Math.round(colors[src] * 255)));
		rgba[dst + 1] = Math.max(0, Math.min(255, Math.round(colors[src + 1] * 255)));
		rgba[dst + 2] = Math.max(0, Math.min(255, Math.round(colors[src + 2] * 255)));
		const a = colorComponents >= 4 ? colors[src + 3] : 1;
		rgba[dst + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
		uvs[i * 2] = (ix + .5) / texW;
		uvs[i * 2 + 1] = (iy + .5) / texH;
	}
	return {
		tex: {
			width: texW,
			height: texH,
			data: rgba,
			linear: true,
			filter: "nearest",
			addressModeU: "clamp-to-edge",
			addressModeV: "clamp-to-edge"
		},
		uvs,
		uniformColor: null,
		uniformAlpha: 1
	};
}
function buildPrimitiveAsset(gltf, buffers, prim, materials, meshDef) {
	var _prim$attributes, _prim$mode;
	const attrs = (_prim$attributes = prim.attributes) !== null && _prim$attributes !== void 0 ? _prim$attributes : {};
	if (attrs.POSITION === void 0) return null;
	const posAcc = readAccessorFloats(gltf, buffers, attrs.POSITION);
	const vCount = posAcc.count;
	if (vCount === 0) return null;
	const mode = (_prim$mode = prim.mode) !== null && _prim$mode !== void 0 ? _prim$mode : 4;
	const normAcc = attrs.NORMAL !== void 0 ? readAccessorFloats(gltf, buffers, attrs.NORMAL) : null;
	const uvAcc = attrs.TEXCOORD_0 !== void 0 ? readAccessorFloats(gltf, buffers, attrs.TEXCOORD_0) : null;
	const colAcc = attrs.COLOR_0 !== void 0 ? readAccessorFloats(gltf, buffers, attrs.COLOR_0) : null;
	let rawIndices;
	if (prim.indices !== void 0) rawIndices = readAccessorIndices(gltf, buffers, prim.indices);
	else {
		rawIndices = new Uint32Array(vCount);
		for (let i = 0; i < vCount; i++) rawIndices[i] = i;
	}
	const baseMat = typeof prim.material === "number" && materials[prim.material] ? materials[prim.material] : new PhysicalMaterial3D({
		color: 0xffffff,
		roughness: .5,
		metalness: 0,
		cullMode: "back"
	});
	if (mode === 1 || mode === 2 || mode === 3) {
		const pairs = [];
		if (mode === 1) for (let i = 0; i + 1 < rawIndices.length; i += 2) pairs.push(rawIndices[i], rawIndices[i + 1]);
		else if (mode === 3) for (let i = 0; i + 1 < rawIndices.length; i++) pairs.push(rawIndices[i], rawIndices[i + 1]);
		else if (rawIndices.length >= 2) for (let i = 0; i < rawIndices.length; i++) pairs.push(rawIndices[i], rawIndices[(i + 1) % rawIndices.length]);
		const lineVerts = new Float32Array(pairs.length * 7);
		const matCol = typeof baseMat.color === "number" ? [
			Math.pow((baseMat.color >>> 16 & 255) / 255, 2.2),
			Math.pow((baseMat.color >>> 8 & 255) / 255, 2.2),
			Math.pow((baseMat.color & 255) / 255, 2.2)
		] : [
			baseMat.color[0],
			baseMat.color[1],
			baseMat.color[2]
		];
		for (let i = 0; i < pairs.length; i++) {
			const vi = pairs[i];
			const o = i * 7;
			lineVerts[o + 0] = posAcc.data[vi * 3];
			lineVerts[o + 1] = posAcc.data[vi * 3 + 1];
			lineVerts[o + 2] = posAcc.data[vi * 3 + 2];
			if (colAcc) {
				const cs = colAcc.numComponents;
				lineVerts[o + 3] = colAcc.data[vi * cs] * matCol[0];
				lineVerts[o + 4] = colAcc.data[vi * cs + 1] * matCol[1];
				lineVerts[o + 5] = colAcc.data[vi * cs + 2] * matCol[2];
				lineVerts[o + 6] = cs >= 4 ? colAcc.data[vi * cs + 3] : 1;
			} else {
				lineVerts[o + 3] = matCol[0];
				lineVerts[o + 4] = matCol[1];
				lineVerts[o + 5] = matCol[2];
				lineVerts[o + 6] = 1;
			}
		}
		return {
			kind: "lines",
			geometry: {
				vertices: lineVerts,
				version: 1
			},
			opacity: baseMat.opacity
		};
	}
	const indices = mode === 5 || mode === 6 ? triangulateStripOrFan(rawIndices, mode) : rawIndices;
	let mat = baseMat;
	let uvSource = uvAcc ? uvAcc.data : null;
	if (colAcc && !mat.map) {
		const baked = bakeLinearVertexColorMap(colAcc.data, colAcc.numComponents, vCount);
		const mCol = typeof mat.color === "number" ? [
			Math.pow((mat.color >>> 16 & 255) / 255, 2.2),
			Math.pow((mat.color >>> 8 & 255) / 255, 2.2),
			Math.pow((mat.color & 255) / 255, 2.2)
		] : [
			mat.color[0],
			mat.color[1],
			mat.color[2]
		];
		mat = new PhysicalMaterial3D({
			color: baked.uniformColor ? [
				mCol[0] * baked.uniformColor[0],
				mCol[1] * baked.uniformColor[1],
				mCol[2] * baked.uniformColor[2]
			] : mCol,
			opacity: mat.opacity * baked.uniformAlpha,
			map: baked.uniformColor ? null : baked.tex,
			metallicRoughnessMap: mat.metallicRoughnessMap,
			emissiveMap: mat.emissiveMap,
			normalMap: mat.normalMap,
			normalScale: mat.normalScale,
			aoMap: mat.aoMap,
			aoMapIntensity: mat.aoMapIntensity,
			emissive: mat.emissive,
			emissiveIntensity: mat.emissiveIntensity,
			roughness: mat.roughness,
			metalness: mat.metalness,
			transmission: mat.transmission,
			ior: mat.ior,
			thickness: mat.thickness,
			attenuationColor: mat.attenuationColor,
			attenuationDistance: mat.attenuationDistance,
			clearcoat: mat.clearcoat,
			clearcoatRoughness: mat.clearcoatRoughness,
			anisotropy: mat.anisotropy,
			anisotropyRotation: mat.anisotropyRotation,
			sheen: mat.sheen,
			sheenRoughness: mat.sheenRoughness,
			sheenColor: mat.sheenColor,
			iridescence: mat.iridescence,
			iridescenceIor: mat.iridescenceIor,
			iridescenceThicknessRange: mat.iridescenceThicknessRange,
			subsurface: mat.subsurface,
			subsurfaceColor: mat.subsurfaceColor,
			subsurfacePower: mat.subsurfacePower,
			specularIntensity: mat.specularIntensity,
			specularColor: mat.specularColor,
			envMapIntensity: mat.envMapIntensity,
			alphaMode: mat.alphaMode,
			alphaCutoff: mat.alphaCutoff,
			unlit: mat.unlit,
			receiveShadow: mat.receiveShadow,
			cullMode: mat.cullMode
		});
		if (!baked.uniformColor) uvSource = baked.uvs;
	}
	const vertices = new Float32Array(vCount * 8);
	for (let i = 0; i < vCount; i++) {
		const o = i * 8;
		vertices[o + 0] = posAcc.data[i * 3];
		vertices[o + 1] = posAcc.data[i * 3 + 1];
		vertices[o + 2] = posAcc.data[i * 3 + 2];
		if (normAcc) {
			const rnx = normAcc.data[i * 3];
			const rny = normAcc.data[i * 3 + 1];
			const rnz = normAcc.data[i * 3 + 2];
			const nl = Math.hypot(rnx, rny, rnz);
			if (nl > 1e-8) {
				vertices[o + 3] = rnx / nl;
				vertices[o + 4] = rny / nl;
				vertices[o + 5] = rnz / nl;
			} else {
				vertices[o + 3] = 0;
				vertices[o + 4] = 1;
				vertices[o + 5] = 0;
			}
		}
		if (uvSource) {
			vertices[o + 6] = uvSource[i * 2];
			vertices[o + 7] = uvSource[i * 2 + 1];
		}
	}
	let morphTargets;
	let morphTargetNames;
	let defaultMorphWeights;
	const targetDefs = Array.isArray(prim.targets) ? prim.targets : void 0;
	if (targetDefs && targetDefs.length > 0) {
		var _meshDef$extras, _prim$extras;
		const rawNames = Array.isArray(meshDef === null || meshDef === void 0 || (_meshDef$extras = meshDef.extras) === null || _meshDef$extras === void 0 ? void 0 : _meshDef$extras.targetNames) ? meshDef.extras.targetNames : Array.isArray((_prim$extras = prim.extras) === null || _prim$extras === void 0 ? void 0 : _prim$extras.targetNames) ? prim.extras.targetNames : void 0;
		morphTargets = [];
		morphTargetNames = [];
		for (let ti = 0; ti < targetDefs.length; ti++) {
			var _targetDefs$ti;
			const tDef = (_targetDefs$ti = targetDefs[ti]) !== null && _targetDefs$ti !== void 0 ? _targetDefs$ti : {};
			const tName = typeof (rawNames === null || rawNames === void 0 ? void 0 : rawNames[ti]) === "string" && rawNames[ti].length > 0 ? rawNames[ti] : `Target_${ti}`;
			const pDelta = tDef.POSITION !== void 0 ? readAccessorFloats(gltf, buffers, tDef.POSITION).data : new Float32Array(vCount * 3);
			const nDelta = tDef.NORMAL !== void 0 ? readAccessorFloats(gltf, buffers, tDef.NORMAL).data : null;
			morphTargets.push({
				name: tName,
				positionDeltas: pDelta.length === vCount * 3 ? pDelta : pDelta.subarray(0, vCount * 3),
				normalDeltas: nDelta && nDelta.length >= vCount * 3 ? nDelta.subarray(0, vCount * 3) : null
			});
			morphTargetNames.push(tName);
		}
		if (Array.isArray(meshDef === null || meshDef === void 0 ? void 0 : meshDef.weights)) defaultMorphWeights = meshDef.weights.slice(0, targetDefs.length).map((w) => typeof w === "number" ? w : 0);
		else defaultMorphWeights = new Array(targetDefs.length).fill(0);
	}
	const geometry = {
		vertices,
		indices,
		version: 1,
		morphTargets,
		morphTargetNames
	};
	if (!normAcc) computeVertexNormals(geometry);
	let joints = null;
	let weights = null;
	if (attrs.JOINTS_0 !== void 0 && attrs.WEIGHTS_0 !== void 0) {
		const jAcc = readAccessorFloats(gltf, buffers, attrs.JOINTS_0);
		const wAcc = readAccessorFloats(gltf, buffers, attrs.WEIGHTS_0);
		if (jAcc.count >= vCount && wAcc.count >= vCount) {
			joints = new Uint16Array(vCount * 4);
			weights = new Float32Array(vCount * 4);
			const jc = Math.min(4, jAcc.numComponents);
			const wc = Math.min(4, wAcc.numComponents);
			for (let i = 0; i < vCount; i++) {
				const dBase = i * 4;
				const jsBase = i * jAcc.numComponents;
				const wsBase = i * wAcc.numComponents;
				let wSum = 0;
				for (let k = 0; k < 4; k++) {
					joints[dBase + k] = k < jc ? Math.max(0, Math.round(jAcc.data[jsBase + k])) : 0;
					const wVal = k < wc ? Math.max(0, wAcc.data[wsBase + k]) : 0;
					weights[dBase + k] = wVal;
					wSum += wVal;
				}
				if (wSum > 1e-6) {
					const inv = 1 / wSum;
					weights[dBase] *= inv;
					weights[dBase + 1] *= inv;
					weights[dBase + 2] *= inv;
					weights[dBase + 3] *= inv;
				} else weights[dBase] = 1;
			}
		}
	}
	return {
		kind: "mesh",
		geometry,
		material: mat,
		joints,
		weights,
		defaultMorphWeights,
		morphTargetNames
	};
}
function computeUniqueNodeNames(nodes) {
	const names = nodes.map((n, idx) => {
		return typeof (n === null || n === void 0 ? void 0 : n.name) === "string" && n.name.trim().length > 0 ? n.name.trim().replace(/\//g, "_") : `Node_${idx}`;
	});
	const parentOf = new Int32Array(nodes.length).fill(-1);
	for (let i = 0; i < nodes.length; i++) {
		var _nodes$i;
		const kids = (_nodes$i = nodes[i]) === null || _nodes$i === void 0 ? void 0 : _nodes$i.children;
		if (Array.isArray(kids)) for (let k = 0; k < kids.length; k++) parentOf[kids[k]] = i;
	}
	const groups = /* @__PURE__ */ new Map();
	for (let i = 0; i < nodes.length; i++) {
		const p = parentOf[i];
		let arr = groups.get(p);
		if (!arr) {
			arr = [];
			groups.set(p, arr);
		}
		arr.push(i);
	}
	for (const indices of groups.values()) {
		const seen = /* @__PURE__ */ new Map();
		for (const ni of indices) {
			var _seen$get;
			const base = names[ni];
			const count = (_seen$get = seen.get(base)) !== null && _seen$get !== void 0 ? _seen$get : 0;
			seen.set(base, count + 1);
			if (count > 0) names[ni] = `${base}_${count}`;
		}
	}
	return names;
}
function buildAnimationClips(gltf, buffers, nodeNames) {
	var _gltf$animations, _gltf$nodes;
	const animDefs = (_gltf$animations = gltf.animations) !== null && _gltf$animations !== void 0 ? _gltf$animations : [];
	if (animDefs.length === 0) return [];
	const nodes = (_gltf$nodes = gltf.nodes) !== null && _gltf$nodes !== void 0 ? _gltf$nodes : [];
	const parentOf = new Int32Array(nodes.length).fill(-1);
	for (let i = 0; i < nodes.length; i++) {
		var _nodes$i2;
		const kids = (_nodes$i2 = nodes[i]) === null || _nodes$i2 === void 0 ? void 0 : _nodes$i2.children;
		if (Array.isArray(kids)) for (let k = 0; k < kids.length; k++) parentOf[kids[k]] = i;
	}
	const nodeRelPath = (nodeIdx) => {
		const segs = [];
		let cur = nodeIdx;
		let guard = 0;
		while (cur >= 0 && cur < nodeNames.length && guard++ < 512) {
			segs.push(nodeNames[cur]);
			cur = parentOf[cur];
		}
		segs.reverse();
		return segs.join("/");
	};
	const clips = [];
	for (let ai = 0; ai < animDefs.length; ai++) {
		var _anim$samplers, _anim$channels;
		const anim = animDefs[ai];
		const samplers = (_anim$samplers = anim.samplers) !== null && _anim$samplers !== void 0 ? _anim$samplers : [];
		const chDefs = (_anim$channels = anim.channels) !== null && _anim$channels !== void 0 ? _anim$channels : [];
		const channels = [];
		let maxTime = 0;
		for (let ci = 0; ci < chDefs.length; ci++) {
			var _samp$interpolation;
			const ch = chDefs[ci];
			const target = ch.target;
			if (!target || typeof target.node !== "number") continue;
			const prop = target.path;
			if (prop !== "translation" && prop !== "rotation" && prop !== "scale" && prop !== "weights") continue;
			const samp = samplers[ch.sampler];
			if (!samp || typeof samp.input !== "number" || typeof samp.output !== "number") continue;
			const times = readAccessorFloats(gltf, buffers, samp.input).data;
			const values = readAccessorFloats(gltf, buffers, samp.output).data;
			if (times.length > 0 && times[times.length - 1] > maxTime) maxTime = times[times.length - 1];
			const rawInterp = String((_samp$interpolation = samp.interpolation) !== null && _samp$interpolation !== void 0 ? _samp$interpolation : "LINEAR").toUpperCase();
			const interpolation = rawInterp === "STEP" ? "STEP" : rawInterp === "CUBICSPLINE" ? "CUBICSPLINE" : "LINEAR";
			let morphTargetCount;
			if (prop === "weights") {
				var _gltf$meshes, _mDef$primitives, _ref;
				const tNode = nodes[target.node];
				const mDef = typeof (tNode === null || tNode === void 0 ? void 0 : tNode.mesh) === "number" ? (_gltf$meshes = gltf.meshes) === null || _gltf$meshes === void 0 ? void 0 : _gltf$meshes[tNode.mesh] : void 0;
				const primTargetsLen = mDef === null || mDef === void 0 || (_mDef$primitives = mDef.primitives) === null || _mDef$primitives === void 0 || (_mDef$primitives = _mDef$primitives[0]) === null || _mDef$primitives === void 0 || (_mDef$primitives = _mDef$primitives.targets) === null || _mDef$primitives === void 0 ? void 0 : _mDef$primitives.length;
				const weightsLen = Array.isArray(mDef === null || mDef === void 0 ? void 0 : mDef.weights) ? mDef.weights.length : void 0;
				const perKeyFactor = interpolation === "CUBICSPLINE" ? 3 : 1;
				const inferred = times.length > 0 ? Math.max(1, Math.round(values.length / (times.length * perKeyFactor))) : 1;
				morphTargetCount = (_ref = primTargetsLen !== null && primTargetsLen !== void 0 ? primTargetsLen : weightsLen) !== null && _ref !== void 0 ? _ref : inferred;
			}
			channels.push({
				targetPath: nodeRelPath(target.node),
				path: prop,
				interpolation,
				times,
				values,
				morphTargetCount
			});
		}
		clips.push({
			name: typeof anim.name === "string" && anim.name.length > 0 ? anim.name : `Animation_${ai}`,
			duration: maxTime,
			channels
		});
	}
	return clips;
}
/** `extensionsRequired` entries the loader reads in full, with no help from the caller. */
const SUPPORTED_REQUIRED_EXTENSIONS = /* @__PURE__ */ new Set([
	"KHR_mesh_quantization",
	"EXT_mesh_gpu_instancing",
	"EXT_meshopt_compression",
	"KHR_meshopt_compression",
	"KHR_materials_unlit",
	"KHR_materials_transmission",
	"KHR_materials_ior",
	"KHR_materials_volume",
	"KHR_materials_dispersion",
	"KHR_materials_clearcoat",
	"KHR_materials_anisotropy",
	"KHR_materials_sheen",
	"KHR_materials_iridescence",
	"KHR_materials_specular",
	"KHR_materials_emissive_strength",
	"KHR_texture_transform",
	"KHR_lights_punctual",
	"EXT_texture_webp",
	"KHR_texture_basisu"
]);
const DRACO_HELP = "loadGltfFromBytes: this model stores its geometry with the glTF extension \"KHR_draco_mesh_compression\", and this loader contains no decoder for it. Pass { decodeDraco } (a function that turns the compressed stream of one primitive into typed arrays, see GltfDracoDecodeRequest), or re-export the model without that extension (uncompressed, or with \"KHR_meshopt_compression\" / \"EXT_meshopt_compression\", which are read here).";
const TYPED_ARRAY_COMPONENT_TYPES = [
	[Float32Array, 5126],
	[Int8Array, 5120],
	[Uint8Array, 5121],
	[Int16Array, 5122],
	[Uint16Array, 5123],
	[Uint32Array, 5125]
];
/** Little-endian bytes of a typed array, as a glTF buffer holds them. */
function typedArrayToGltfBytes(arr) {
	const size = arr.BYTES_PER_ELEMENT;
	const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
	if (size === 1 || new Uint8Array(new Uint16Array([1]).buffer)[0] === 1) return bytes;
	const out = bytes.slice();
	for (let i = 0; i < out.length; i += size) out.subarray(i, i + size).reverse();
	return out;
}
/** The `KHR_meshopt_compression` or `EXT_meshopt_compression` object of a buffer view or buffer, with its name. */
function meshoptExtension(def) {
	const exts = def === null || def === void 0 ? void 0 : def.extensions;
	if (exts === null || exts === void 0 ? void 0 : exts.KHR_meshopt_compression) return {
		name: "KHR_meshopt_compression",
		ext: exts.KHR_meshopt_compression
	};
	if (exts === null || exts === void 0 ? void 0 : exts.EXT_meshopt_compression) return {
		name: "EXT_meshopt_compression",
		ext: exts.EXT_meshopt_compression
	};
}
/**
* Decode every `EXT_meshopt_compression` / `KHR_meshopt_compression` buffer view into a buffer of its own and
* return a copy of the glTF whose buffer views point at the decoded bytes; from there on the model reads as an
* uncompressed one.
*/
function decodeMeshoptBufferViews(gltf, buffers) {
	const bvDefs = gltf.bufferViews;
	if (!Array.isArray(bvDefs) || !bvDefs.some(meshoptExtension)) return gltf;
	const bufferViews = bvDefs.map((bv, index) => {
		var _ext$buffer, _ext$byteOffset, _ext$byteLength;
		const found = meshoptExtension(bv);
		if (!found) return bv;
		const { name, ext } = found;
		const src = buffers[(_ext$buffer = ext.buffer) !== null && _ext$buffer !== void 0 ? _ext$buffer : 0];
		const off = (_ext$byteOffset = ext.byteOffset) !== null && _ext$byteOffset !== void 0 ? _ext$byteOffset : 0;
		const len = (_ext$byteLength = ext.byteLength) !== null && _ext$byteLength !== void 0 ? _ext$byteLength : 0;
		if (!src || off + len > src.length) {
			var _ext$buffer2;
			throw new Error(`glTF bufferView[${index}]: the ${name} data lies outside buffer ${(_ext$buffer2 = ext.buffer) !== null && _ext$buffer2 !== void 0 ? _ext$buffer2 : 0}.`);
		}
		let decoded;
		try {
			var _ext$mode, _ext$filter;
			decoded = decodeMeshoptBuffer(src.subarray(off, off + len), ext.count, ext.byteStride, (_ext$mode = ext.mode) !== null && _ext$mode !== void 0 ? _ext$mode : "ATTRIBUTES", (_ext$filter = ext.filter) !== null && _ext$filter !== void 0 ? _ext$filter : "NONE");
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			throw new Error(`glTF bufferView[${index}]: ${message.replace(/^EXT_meshopt_compression/, name)}`);
		}
		buffers.push(decoded);
		return {
			...bv,
			buffer: buffers.length - 1,
			byteOffset: 0,
			byteLength: decoded.length
		};
	});
	return {
		...gltf,
		bufferViews
	};
}
/**
* Run the caller's decoder over every `KHR_draco_mesh_compression` primitive and return a copy of the glTF whose
* primitives read the decoded arrays through ordinary accessors. Without a decoder, a primitive that also carries
* uncompressed data keeps it; one that does not makes the load fail (or is dropped when `lenient`).
*/
async function decodeDracoPrimitives(gltf, buffers, options, lenient) {
	var _gltf$accessors2, _gltf$bufferViews5;
	const meshDefs = gltf.meshes;
	const isDraco = (p) => {
		var _p$extensions;
		return Boolean(p === null || p === void 0 || (_p$extensions = p.extensions) === null || _p$extensions === void 0 ? void 0 : _p$extensions.KHR_draco_mesh_compression);
	};
	if (!Array.isArray(meshDefs) || !meshDefs.some((m) => Array.isArray(m === null || m === void 0 ? void 0 : m.primitives) && m.primitives.some(isDraco))) return gltf;
	const accessors = ((_gltf$accessors2 = gltf.accessors) !== null && _gltf$accessors2 !== void 0 ? _gltf$accessors2 : []).slice();
	const bufferViews = ((_gltf$bufferViews5 = gltf.bufferViews) !== null && _gltf$bufferViews5 !== void 0 ? _gltf$bufferViews5 : []).slice();
	const addAccessor = (base, arr, numComponents, what) => {
		const entry = TYPED_ARRAY_COMPONENT_TYPES.find(([ctor]) => arr instanceof ctor);
		if (!entry) throw new Error(`decodeDraco returned ${what} as something other than a supported typed array.`);
		const count = arr.length / numComponents;
		if (!Number.isInteger(count) || typeof (base === null || base === void 0 ? void 0 : base.count) === "number" && base.count !== count) throw new Error(`decodeDraco returned ${arr.length} values for ${what}; the glTF declares ${base === null || base === void 0 ? void 0 : base.count} elements of ${numComponents}.`);
		buffers.push(typedArrayToGltfBytes(arr));
		bufferViews.push({
			buffer: buffers.length - 1,
			byteOffset: 0,
			byteLength: arr.byteLength
		});
		const { sparse: _sparse, ...rest } = base !== null && base !== void 0 ? base : {};
		accessors.push({
			...rest,
			bufferView: bufferViews.length - 1,
			byteOffset: 0,
			componentType: entry[1],
			normalized: entry[1] === 5126 ? false : Boolean(base === null || base === void 0 ? void 0 : base.normalized),
			count
		});
		return accessors.length - 1;
	};
	const meshes = [];
	for (let mi = 0; mi < meshDefs.length; mi++) {
		const mDef = meshDefs[mi];
		if (!Array.isArray(mDef === null || mDef === void 0 ? void 0 : mDef.primitives) || !mDef.primitives.some(isDraco)) {
			meshes.push(mDef);
			continue;
		}
		const primitives = [];
		for (let pi = 0; pi < mDef.primitives.length; pi++) {
			var _prim$extensions, _ext$attributes, _gltf$accessors5, _idxAcc$count;
			const prim = mDef.primitives[pi];
			const ext = prim === null || prim === void 0 || (_prim$extensions = prim.extensions) === null || _prim$extensions === void 0 ? void 0 : _prim$extensions.KHR_draco_mesh_compression;
			if (!ext) {
				primitives.push(prim);
				continue;
			}
			if (!options.decodeDraco) {
				var _gltf$accessors3, _prim$attributes2;
				const posAcc = (_gltf$accessors3 = gltf.accessors) === null || _gltf$accessors3 === void 0 ? void 0 : _gltf$accessors3[(_prim$attributes2 = prim.attributes) === null || _prim$attributes2 === void 0 ? void 0 : _prim$attributes2.POSITION];
				if (posAcc && posAcc.bufferView !== void 0) primitives.push(prim);
				else if (!lenient) throw new Error(DRACO_HELP);
				continue;
			}
			const attrIds = { ...(_ext$attributes = ext.attributes) !== null && _ext$attributes !== void 0 ? _ext$attributes : {} };
			const accInfo = {};
			for (const name of Object.keys(attrIds)) {
				var _gltf$accessors4, _prim$attributes3, _acc$count2;
				const acc = (_gltf$accessors4 = gltf.accessors) === null || _gltf$accessors4 === void 0 ? void 0 : _gltf$accessors4[(_prim$attributes3 = prim.attributes) === null || _prim$attributes3 === void 0 ? void 0 : _prim$attributes3[name]];
				if (!acc) throw new Error(`glTF mesh[${mi}].primitive[${pi}]: compressed attribute ${name} has no accessor.`);
				accInfo[name] = {
					type: acc.type,
					componentType: acc.componentType,
					normalized: Boolean(acc.normalized),
					count: (_acc$count2 = acc.count) !== null && _acc$count2 !== void 0 ? _acc$count2 : 0
				};
			}
			const idxAcc = prim.indices !== void 0 ? (_gltf$accessors5 = gltf.accessors) === null || _gltf$accessors5 === void 0 ? void 0 : _gltf$accessors5[prim.indices] : void 0;
			const where = `mesh[${mi}].primitive[${pi}]`;
			const result = await options.decodeDraco({
				data: readBufferViewSlice(gltf, buffers, ext.bufferView),
				attributes: attrIds,
				accessors: accInfo,
				indexCount: idxAcc ? (_idxAcc$count = idxAcc.count) !== null && _idxAcc$count !== void 0 ? _idxAcc$count : 0 : null,
				meshIndex: mi,
				primitiveIndex: pi
			});
			const attributes = { ...prim.attributes };
			for (const name of Object.keys(attrIds)) {
				var _result$attributes, _TYPE_COUNTS$acc$type2;
				const arr = result === null || result === void 0 || (_result$attributes = result.attributes) === null || _result$attributes === void 0 ? void 0 : _result$attributes[name];
				if (!arr) throw new Error(`decodeDraco returned no data for ${name} of ${where}.`);
				const acc = gltf.accessors[prim.attributes[name]];
				attributes[name] = addAccessor(acc, arr, (_TYPE_COUNTS$acc$type2 = TYPE_COUNTS[acc.type]) !== null && _TYPE_COUNTS$acc$type2 !== void 0 ? _TYPE_COUNTS$acc$type2 : 1, `${name} of ${where}`);
			}
			const patched = {
				...prim,
				attributes
			};
			if (result.indices) patched.indices = addAccessor(idxAcc !== null && idxAcc !== void 0 ? idxAcc : { type: "SCALAR" }, result.indices, 1, `the indices of ${where}`);
			else if (idxAcc) throw new Error(`decodeDraco returned no indices for ${where}; the glTF declares ${idxAcc.count}.`);
			primitives.push(patched);
		}
		meshes.push({
			...mDef,
			primitives
		});
	}
	return {
		...gltf,
		accessors,
		bufferViews,
		meshes
	};
}
/** Expand one KTX 2.0 image to RGBA8: plain formats here, ETC1S and UASTC through the caller's transcoder. */
async function decodeKtx2Image(bytes, imageIndex, options) {
	const info = parseKtx2(bytes);
	const plain = await decodePlainKtx2ToRgba8(bytes, info, inflateZlibBytes);
	if (plain) return plain;
	const what = info.payload === "etc1s" || info.payload === "uastc" ? `${info.payload === "etc1s" ? "an ETC1S" : "a UASTC"} payload` : info.supercompressionScheme === 2 && info.payload === "rgba8" ? "Zstandard-compressed pixels" : `pixel format ${info.vkFormat}`;
	if ((info.payload === "etc1s" || info.payload === "uastc") && options.transcodeKtx2) {
		const out = await options.transcodeKtx2({
			data: bytes,
			info,
			imageIndex
		});
		if (!out || !(out.data instanceof Uint8Array) || out.data.length !== out.width * out.height * 4) throw new Error(`transcodeKtx2 must return { width, height, data } with width * height * 4 RGBA8 bytes (image[${imageIndex}]).`);
		return out;
	}
	throw new Error(`loadGltfFromBytes: image[${imageIndex}] is a KTX 2.0 texture ("KHR_texture_basisu") with ${what}, which this loader does not expand. Pass { transcodeKtx2 } (a function that returns the image as RGBA8, see GltfKtx2TranscodeRequest; it is called for ETC1S and UASTC payloads), re-export the model with PNG, JPEG or WebP textures, or pass { decodeTextures: false } to load it without textures.`);
}
/**
* Parse a `.glb` binary or UTF-8 `.gltf` JSON byte buffer into a reusable `GltfAsset`
* (ready to be instantiated one or many times into `Entity` hierarchies via `instantiateGltf`).
*/
async function loadGltfFromBytes(bytes, options = {}) {
	var _gltf$buffers, _gltf$bufferViews6, _options$decodeTextur, _gltf$images, _gltf$textures, _gltf$samplers, _gltf$materials, _gltf$meshes2, _gltf$skins, _gltf$nodes2;
	let gltf;
	let binChunk = null;
	if (isGlbBytes(bytes)) {
		const parsed = parseGlb(bytes);
		gltf = parsed.json;
		binChunk = parsed.binChunk;
	} else gltf = JSON.parse(new TextDecoder().decode(bytes));
	const sourceJson = gltf;
	const lenient = options.ignoreUnsupportedRequiredExtensions === true;
	if (!lenient && Array.isArray(gltf.extensionsRequired)) for (const reqExt of gltf.extensionsRequired) {
		if (typeof reqExt !== "string" || SUPPORTED_REQUIRED_EXTENSIONS.has(reqExt)) continue;
		if (reqExt === "KHR_draco_mesh_compression") {
			if (!options.decodeDraco) throw new Error(DRACO_HELP);
			continue;
		}
		throw new Error(`loadGltfFromBytes: this model requires the glTF extension "${reqExt}", which this loader does not read. Re-export the model without "${reqExt}", or pass { ignoreUnsupportedRequiredExtensions: true } to load the parts that can be read (the result will differ from the model as authored).`);
	}
	const bufDefs = (_gltf$buffers = gltf.buffers) !== null && _gltf$buffers !== void 0 ? _gltf$buffers : [];
	const buffers = [];
	const plainlyRead = /* @__PURE__ */ new Set();
	for (const bv of (_gltf$bufferViews6 = gltf.bufferViews) !== null && _gltf$bufferViews6 !== void 0 ? _gltf$bufferViews6 : []) {
		var _bv$buffer5;
		if (!meshoptExtension(bv)) plainlyRead.add((_bv$buffer5 = bv === null || bv === void 0 ? void 0 : bv.buffer) !== null && _bv$buffer5 !== void 0 ? _bv$buffer5 : 0);
	}
	for (let i = 0; i < bufDefs.length; i++) {
		var _meshoptExtension;
		const bDef = bufDefs[i];
		if (((_meshoptExtension = meshoptExtension(bDef)) === null || _meshoptExtension === void 0 ? void 0 : _meshoptExtension.ext.fallback) === true && !plainlyRead.has(i)) buffers.push(/* @__PURE__ */ new Uint8Array(0));
		else if (!bDef.uri) {
			if (i === 0 && binChunk) buffers.push(binChunk);
			else throw new Error(`glTF buffer[${i}] has no URI and no binary GLB chunk.`);
		} else {
			const inline = parseDataUri(bDef.uri);
			if (inline) buffers.push(inline.bytes);
			else if (options.resolveExternalUri) buffers.push(await options.resolveExternalUri(bDef.uri));
			else throw new Error(`glTF buffer[${i}] references external URI "${bDef.uri}" without options.resolveExternalUri.`);
		}
	}
	gltf = decodeMeshoptBufferViews(gltf, buffers);
	gltf = await decodeDracoPrimitives(gltf, buffers, options, lenient);
	const decodeTextures = (_options$decodeTextur = options.decodeTextures) !== null && _options$decodeTextur !== void 0 ? _options$decodeTextur : true;
	const imgDefs = (_gltf$images = gltf.images) !== null && _gltf$images !== void 0 ? _gltf$images : [];
	const decodedImages = [];
	const texDefs = (_gltf$textures = gltf.textures) !== null && _gltf$textures !== void 0 ? _gltf$textures : [];
	const samplerDefs = (_gltf$samplers = gltf.samplers) !== null && _gltf$samplers !== void 0 ? _gltf$samplers : [];
	const textureImage = (tDef) => {
		var _ref2, _tDef$source, _tDef$extensions, _tDef$extensions2;
		return (_ref2 = (_tDef$source = tDef === null || tDef === void 0 ? void 0 : tDef.source) !== null && _tDef$source !== void 0 ? _tDef$source : tDef === null || tDef === void 0 || (_tDef$extensions = tDef.extensions) === null || _tDef$extensions === void 0 || (_tDef$extensions = _tDef$extensions.KHR_texture_basisu) === null || _tDef$extensions === void 0 ? void 0 : _tDef$extensions.source) !== null && _ref2 !== void 0 ? _ref2 : tDef === null || tDef === void 0 || (_tDef$extensions2 = tDef.extensions) === null || _tDef$extensions2 === void 0 || (_tDef$extensions2 = _tDef$extensions2.EXT_texture_webp) === null || _tDef$extensions2 === void 0 ? void 0 : _tDef$extensions2.source;
	};
	const usedImages = /* @__PURE__ */ new Set();
	for (const tDef of texDefs) {
		const srcIdx = textureImage(tDef);
		if (typeof srcIdx === "number") usedImages.add(srcIdx);
	}
	if (decodeTextures) for (let i = 0; i < imgDefs.length; i++) {
		const imgDef = imgDefs[i];
		let imgBytes = null;
		let mimeType = imgDef.mimeType;
		if (!usedImages.has(i)) {
			decodedImages.push(null);
			continue;
		}
		if (typeof imgDef.bufferView === "number") imgBytes = readBufferViewSlice(gltf, buffers, imgDef.bufferView);
		else if (typeof imgDef.uri === "string") {
			const inline = parseDataUri(imgDef.uri);
			if (inline) {
				var _mimeType;
				imgBytes = inline.bytes;
				mimeType = (_mimeType = mimeType) !== null && _mimeType !== void 0 ? _mimeType : inline.mimeType;
			} else if (options.resolveExternalUri) imgBytes = await options.resolveExternalUri(imgDef.uri);
		}
		if (imgBytes && (mimeType === "image/ktx2" || isKtx2Bytes(imgBytes))) try {
			decodedImages.push(await decodeKtx2Image(imgBytes, i, options));
		} catch (err) {
			if (!lenient) throw err;
			decodedImages.push(null);
		}
		else if (imgBytes) decodedImages.push(await decodeImageBytesToRgba8(imgBytes, mimeType));
		else decodedImages.push(null);
	}
	const textures = [];
	for (let i = 0; i < texDefs.length; i++) {
		var _decodedImages$srcIdx;
		const tDef = texDefs[i];
		const srcIdx = textureImage(tDef);
		const img = typeof srcIdx === "number" ? (_decodedImages$srcIdx = decodedImages[srcIdx]) !== null && _decodedImages$srcIdx !== void 0 ? _decodedImages$srcIdx : null : null;
		if (!img) {
			textures.push(null);
			continue;
		}
		const samp = typeof tDef.sampler === "number" ? samplerDefs[tDef.sampler] : void 0;
		textures.push({
			width: img.width,
			height: img.height,
			data: img.data,
			addressModeU: mapSamplerWrap(samp === null || samp === void 0 ? void 0 : samp.wrapS),
			addressModeV: mapSamplerWrap(samp === null || samp === void 0 ? void 0 : samp.wrapT),
			filter: mapSamplerFilter(samp === null || samp === void 0 ? void 0 : samp.magFilter, samp === null || samp === void 0 ? void 0 : samp.minFilter),
			linear: false
		});
	}
	const materials = ((_gltf$materials = gltf.materials) !== null && _gltf$materials !== void 0 ? _gltf$materials : []).map((m) => buildGltfMaterial(m, textures, texDefs));
	const meshDefs = (_gltf$meshes2 = gltf.meshes) !== null && _gltf$meshes2 !== void 0 ? _gltf$meshes2 : [];
	const meshes = [];
	for (let mi = 0; mi < meshDefs.length; mi++) {
		var _mDef$primitives2;
		const mDef = meshDefs[mi];
		const primDefs = (_mDef$primitives2 = mDef === null || mDef === void 0 ? void 0 : mDef.primitives) !== null && _mDef$primitives2 !== void 0 ? _mDef$primitives2 : [];
		const builtPrims = [];
		for (let pi = 0; pi < primDefs.length; pi++) {
			const built = buildPrimitiveAsset(gltf, buffers, primDefs[pi], materials, mDef);
			if (built) builtPrims.push(built);
		}
		meshes.push(builtPrims);
	}
	const skinDefs = (_gltf$skins = gltf.skins) !== null && _gltf$skins !== void 0 ? _gltf$skins : [];
	const skins = [];
	for (let si = 0; si < skinDefs.length; si++) {
		var _skinDefs$si;
		const sDef = (_skinDefs$si = skinDefs[si]) !== null && _skinDefs$si !== void 0 ? _skinDefs$si : {};
		const jointNodeIndices = Array.isArray(sDef.joints) ? sDef.joints.filter((idx) => typeof idx === "number") : [];
		let ibm;
		if (typeof sDef.inverseBindMatrices === "number") ibm = readAccessorFloats(gltf, buffers, sDef.inverseBindMatrices).data;
		else {
			ibm = new Float32Array(jointNodeIndices.length * 16);
			const id16 = mat4Identity();
			for (let j = 0; j < jointNodeIndices.length; j++) ibm.set(id16, j * 16);
		}
		skins.push({
			name: typeof sDef.name === "string" ? sDef.name : `Skin_${si}`,
			jointNodeIndices,
			inverseBindMatrices: ibm,
			skeletonNodeIndex: typeof sDef.skeleton === "number" ? sDef.skeleton : null
		});
	}
	const rawNodeDefs = (_gltf$nodes2 = gltf.nodes) !== null && _gltf$nodes2 !== void 0 ? _gltf$nodes2 : [];
	const nodeInstancing = new Array(rawNodeDefs.length).fill(null);
	for (let ni = 0; ni < rawNodeDefs.length; ni++) {
		var _rawNodeDefs$ni;
		const instExt = (_rawNodeDefs$ni = rawNodeDefs[ni]) === null || _rawNodeDefs$ni === void 0 || (_rawNodeDefs$ni = _rawNodeDefs$ni.extensions) === null || _rawNodeDefs$ni === void 0 ? void 0 : _rawNodeDefs$ni.EXT_mesh_gpu_instancing;
		const attrs = instExt === null || instExt === void 0 ? void 0 : instExt.attributes;
		if (!attrs || typeof attrs !== "object") continue;
		const tAcc = typeof attrs.TRANSLATION === "number" ? readAccessorFloats(gltf, buffers, attrs.TRANSLATION) : null;
		const rAcc = typeof attrs.ROTATION === "number" ? readAccessorFloats(gltf, buffers, attrs.ROTATION) : null;
		const sAcc = typeof attrs.SCALE === "number" ? readAccessorFloats(gltf, buffers, attrs.SCALE) : null;
		const colAccIdx = typeof attrs._COLOR_0 === "number" ? attrs._COLOR_0 : typeof attrs.COLOR_0 === "number" ? attrs.COLOR_0 : null;
		const cAcc = colAccIdx !== null ? readAccessorFloats(gltf, buffers, colAccIdx) : null;
		const idAcc = typeof attrs._ID === "number" ? readAccessorIndices(gltf, buffers, attrs._ID) : null;
		const counts = [];
		if (tAcc) counts.push(tAcc.count);
		if (rAcc) counts.push(rAcc.count);
		if (sAcc) counts.push(sAcc.count);
		if (cAcc) counts.push(cAcc.count);
		if (idAcc) counts.push(idAcc.length);
		if (counts.length === 0) continue;
		const count = Math.min(...counts);
		if (count <= 0) continue;
		let rotations = null;
		if (rAcc) {
			rotations = new Float32Array(count * 4);
			const rc = Math.min(4, rAcc.numComponents);
			for (let i = 0; i < count; i++) {
				const sb = i * rAcc.numComponents;
				const db = i * 4;
				const qx = rc > 0 ? rAcc.data[sb] : 0;
				const qy = rc > 1 ? rAcc.data[sb + 1] : 0;
				const qz = rc > 2 ? rAcc.data[sb + 2] : 0;
				const qw = rc > 3 ? rAcc.data[sb + 3] : 1;
				const ql = Math.hypot(qx, qy, qz, qw);
				if (ql > 1e-8) {
					rotations[db] = qx / ql;
					rotations[db + 1] = qy / ql;
					rotations[db + 2] = qz / ql;
					rotations[db + 3] = qw / ql;
				} else rotations[db + 3] = 1;
			}
		}
		let translations = null;
		if (tAcc) {
			if (tAcc.numComponents === 3 && tAcc.count === count) translations = tAcc.data;
			else {
				translations = new Float32Array(count * 3);
				const tc = Math.min(3, tAcc.numComponents);
				for (let i = 0; i < count; i++) for (let k = 0; k < tc; k++) translations[i * 3 + k] = tAcc.data[i * tAcc.numComponents + k];
			}
		}
		let scales = null;
		if (sAcc) {
			if (sAcc.numComponents === 3 && sAcc.count === count) scales = sAcc.data;
			else {
				scales = new Float32Array(count * 3);
				scales.fill(1);
				const sc = Math.min(3, sAcc.numComponents);
				for (let i = 0; i < count; i++) for (let k = 0; k < sc; k++) scales[i * 3 + k] = sAcc.data[i * sAcc.numComponents + k];
			}
		}
		let colors = null;
		if (cAcc) {
			colors = new Float32Array(count * 4);
			const cc = cAcc.numComponents;
			for (let i = 0; i < count; i++) {
				const sb = i * cc;
				const db = i * 4;
				colors[db] = cc > 0 ? cAcc.data[sb] : 1;
				colors[db + 1] = cc > 1 ? cAcc.data[sb + 1] : 1;
				colors[db + 2] = cc > 2 ? cAcc.data[sb + 2] : 1;
				colors[db + 3] = cc >= 4 ? cAcc.data[sb + 3] : 1;
			}
		}
		nodeInstancing[ni] = {
			count,
			translations,
			rotations,
			scales,
			colors,
			ids: idAcc ? idAcc.length === count ? idAcc : idAcc.subarray(0, count) : null
		};
	}
	const nodeNames = computeUniqueNodeNames(rawNodeDefs);
	return {
		json: sourceJson,
		textures,
		materials,
		meshes,
		animations: buildAnimationClips(gltf, buffers, nodeNames),
		skins,
		nodeInstancing
	};
}
/** Load a `.glb` or `.gltf` file from the local filesystem (Bun & Node.js). */
async function loadGltfFile(filePath, options = {}) {
	var _options$resolveExter;
	const [fsPromises, pathMod] = await Promise.all([dynamicImportGltf("node:fs/promises"), dynamicImportGltf("node:path")]);
	const rawBuf = await fsPromises.readFile(filePath);
	const bytes = new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength);
	const baseDir = pathMod.dirname(filePath);
	return loadGltfFromBytes(bytes, {
		...options,
		resolveExternalUri: (_options$resolveExter = options.resolveExternalUri) !== null && _options$resolveExter !== void 0 ? _options$resolveExter : (async (uri) => {
			const resolved = pathMod.resolve(baseDir, decodeURIComponent(uri));
			const b = await fsPromises.readFile(resolved);
			return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
		})
	});
}
/** Fetch and parse a `.glb` or `.gltf` asset over HTTP(S) (Browsers, Workers, Bun, and Node.js). */
async function loadGltfUrl(url, options = {}) {
	var _options$resolveExter2;
	const res = await fetch(url);
	if (!res.ok) throw new Error(`loadGltfUrl: HTTP ${res.status} fetching "${url}".`);
	return loadGltfFromBytes(new Uint8Array(await res.arrayBuffer()), {
		...options,
		resolveExternalUri: (_options$resolveExter2 = options.resolveExternalUri) !== null && _options$resolveExter2 !== void 0 ? _options$resolveExter2 : (async (uri) => {
			const subUrl = new URL(uri, url).toString();
			const subRes = await fetch(subUrl);
			if (!subRes.ok) throw new Error(`loadGltfUrl: HTTP ${subRes.status} fetching "${subUrl}".`);
			return new Uint8Array(await subRes.arrayBuffer());
		})
	});
}
/**
* Instantiate a parsed `GltfAsset` into a live `Entity` hierarchy with `Transform`,
* `MeshRenderer`, `LineRenderer`, `Camera`, `DirectLight` / `PointLight` (`KHR_lights_punctual`),
* and `Animator` components!
*/
function instantiateGltf(asset, options = {}) {
	var _gltf$nodes3, _gltf$extensions$KHR_, _gltf$extensions, _gltf$cameras, _asset$skins, _options$rootName, _gltf$scenes, _ref3, _options$sceneIndex;
	const gltf = asset.json;
	const nodeDefs = (_gltf$nodes3 = gltf.nodes) !== null && _gltf$nodes3 !== void 0 ? _gltf$nodes3 : [];
	const nodeNames = computeUniqueNodeNames(nodeDefs);
	const entitiesByNode = new Array(nodeDefs.length);
	const cameras = [];
	const punctualLights = (_gltf$extensions$KHR_ = (_gltf$extensions = gltf.extensions) === null || _gltf$extensions === void 0 || (_gltf$extensions = _gltf$extensions.KHR_lights_punctual) === null || _gltf$extensions === void 0 ? void 0 : _gltf$extensions.lights) !== null && _gltf$extensions$KHR_ !== void 0 ? _gltf$extensions$KHR_ : [];
	const camDefs = (_gltf$cameras = gltf.cameras) !== null && _gltf$cameras !== void 0 ? _gltf$cameras : [];
	const posTmp = [
		0,
		0,
		0
	];
	const quatTmp = [
		0,
		0,
		0,
		1
	];
	const scaleTmp = [
		1,
		1,
		1
	];
	const instancedRenderers = [];
	for (let ni = 0; ni < nodeDefs.length; ni++) {
		var _nodeDefs$ni, _nDef$extensions;
		const nDef = (_nodeDefs$ni = nodeDefs[ni]) !== null && _nodeDefs$ni !== void 0 ? _nodeDefs$ni : {};
		const ent = new Entity(nodeNames[ni]);
		entitiesByNode[ni] = ent;
		if (Array.isArray(nDef.matrix) && nDef.matrix.length === 16) {
			decomposeMat4TRS(nDef.matrix, posTmp, quatTmp, scaleTmp);
			ent.transform.setPosition(posTmp[0], posTmp[1], posTmp[2]);
			ent.transform.setRotationQuaternion(quatTmp[0], quatTmp[1], quatTmp[2], quatTmp[3]);
			ent.transform.setScale(scaleTmp[0], scaleTmp[1], scaleTmp[2]);
		} else {
			if (Array.isArray(nDef.translation)) {
				var _nDef$translation$, _nDef$translation$2, _nDef$translation$3;
				ent.transform.setPosition((_nDef$translation$ = nDef.translation[0]) !== null && _nDef$translation$ !== void 0 ? _nDef$translation$ : 0, (_nDef$translation$2 = nDef.translation[1]) !== null && _nDef$translation$2 !== void 0 ? _nDef$translation$2 : 0, (_nDef$translation$3 = nDef.translation[2]) !== null && _nDef$translation$3 !== void 0 ? _nDef$translation$3 : 0);
			}
			if (Array.isArray(nDef.rotation)) {
				var _nDef$rotation$, _nDef$rotation$2, _nDef$rotation$3, _nDef$rotation$4;
				ent.transform.setRotationQuaternion((_nDef$rotation$ = nDef.rotation[0]) !== null && _nDef$rotation$ !== void 0 ? _nDef$rotation$ : 0, (_nDef$rotation$2 = nDef.rotation[1]) !== null && _nDef$rotation$2 !== void 0 ? _nDef$rotation$2 : 0, (_nDef$rotation$3 = nDef.rotation[2]) !== null && _nDef$rotation$3 !== void 0 ? _nDef$rotation$3 : 0, (_nDef$rotation$4 = nDef.rotation[3]) !== null && _nDef$rotation$4 !== void 0 ? _nDef$rotation$4 : 1);
			}
			if (Array.isArray(nDef.scale)) {
				var _nDef$scale$, _nDef$scale$2, _nDef$scale$3;
				ent.transform.setScale((_nDef$scale$ = nDef.scale[0]) !== null && _nDef$scale$ !== void 0 ? _nDef$scale$ : 1, (_nDef$scale$2 = nDef.scale[1]) !== null && _nDef$scale$2 !== void 0 ? _nDef$scale$2 : 1, (_nDef$scale$3 = nDef.scale[2]) !== null && _nDef$scale$3 !== void 0 ? _nDef$scale$3 : 1);
			}
		}
		if (typeof nDef.mesh === "number" && typeof nDef.skin !== "number" && asset.meshes[nDef.mesh]) {
			var _asset$nodeInstancing, _asset$nodeInstancing2;
			const prims = asset.meshes[nDef.mesh];
			const nodeMorphWeights = Array.isArray(nDef.weights) ? nDef.weights.map((w) => typeof w === "number" ? w : 0) : null;
			const inst = (_asset$nodeInstancing = (_asset$nodeInstancing2 = asset.nodeInstancing) === null || _asset$nodeInstancing2 === void 0 ? void 0 : _asset$nodeInstancing2[ni]) !== null && _asset$nodeInstancing !== void 0 ? _asset$nodeInstancing : null;
			if (inst && inst.count > 0) for (let pi = 0; pi < prims.length; pi++) {
				const p = prims[pi];
				if (p.kind === "mesh") {
					let geom = p.geometry;
					const morphW = nodeMorphWeights !== null && nodeMorphWeights !== void 0 ? nodeMorphWeights : p.defaultMorphWeights;
					if (geom.morphTargets && geom.morphTargets.length > 0 && morphW && morphW.some((w) => Math.abs(w) > 1e-5)) geom = applyMorphTargets3D(geom, new Float32Array(morphW));
					const imr = ent.addComponent(InstancedMeshRenderer);
					imr.configure(geom, p.material, inst.count, inst.count);
					const mats = imr.instanceMatrices;
					const tr = inst.translations;
					const rot = inst.rotations;
					const sc = inst.scales;
					for (let i = 0; i < inst.count; i++) {
						if (tr) {
							posTmp[0] = tr[i * 3];
							posTmp[1] = tr[i * 3 + 1];
							posTmp[2] = tr[i * 3 + 2];
						} else {
							posTmp[0] = 0;
							posTmp[1] = 0;
							posTmp[2] = 0;
						}
						if (rot) {
							quatTmp[0] = rot[i * 4];
							quatTmp[1] = rot[i * 4 + 1];
							quatTmp[2] = rot[i * 4 + 2];
							quatTmp[3] = rot[i * 4 + 3];
						} else {
							quatTmp[0] = 0;
							quatTmp[1] = 0;
							quatTmp[2] = 0;
							quatTmp[3] = 1;
						}
						if (sc) {
							scaleTmp[0] = sc[i * 3];
							scaleTmp[1] = sc[i * 3 + 1];
							scaleTmp[2] = sc[i * 3 + 2];
						} else {
							scaleTmp[0] = 1;
							scaleTmp[1] = 1;
							scaleTmp[2] = 1;
						}
						mat4ComposeQuaternionTRS(mats.subarray(i * 16, i * 16 + 16), posTmp, quatTmp, scaleTmp);
					}
					if (inst.colors) imr.instanceColors.set(inst.colors.subarray(0, inst.count * 4));
					imr.count = inst.count;
					instancedRenderers.push(imr);
				} else {
					const lr = ent.addComponent(LineRenderer);
					lr.geometry = p.geometry;
					lr.opacity = p.opacity;
				}
			}
			else for (let pi = 0; pi < prims.length; pi++) {
				const p = prims[pi];
				if (p.kind === "mesh") {
					const mr = ent.addComponent(MeshRenderer);
					mr.geometry = p.geometry;
					mr.material = p.material;
					if (p.morphTargetNames) mr.morphTargetNames = p.morphTargetNames.slice();
					if (nodeMorphWeights) mr.morphWeights = nodeMorphWeights.slice();
					else if (p.defaultMorphWeights) mr.morphWeights = p.defaultMorphWeights.slice();
				} else {
					const lr = ent.addComponent(LineRenderer);
					lr.geometry = p.geometry;
					lr.opacity = p.opacity;
				}
			}
		}
		if (typeof nDef.camera === "number" && camDefs[nDef.camera]) {
			const cDef = camDefs[nDef.camera];
			const camComp = ent.addComponent(Camera);
			if (cDef.type === "perspective" && cDef.perspective) {
				var _cDef$perspective$yfo, _cDef$perspective$zne, _cDef$perspective$zfa;
				camComp.fovDeg = ((_cDef$perspective$yfo = cDef.perspective.yfov) !== null && _cDef$perspective$yfo !== void 0 ? _cDef$perspective$yfo : 35 * Math.PI / 180) * 180 / Math.PI;
				camComp.near = (_cDef$perspective$zne = cDef.perspective.znear) !== null && _cDef$perspective$zne !== void 0 ? _cDef$perspective$zne : .1;
				camComp.far = (_cDef$perspective$zfa = cDef.perspective.zfar) !== null && _cDef$perspective$zfa !== void 0 ? _cDef$perspective$zfa : 120;
			}
			cameras.push(camComp);
		}
		const lightIdx = (_nDef$extensions = nDef.extensions) === null || _nDef$extensions === void 0 || (_nDef$extensions = _nDef$extensions.KHR_lights_punctual) === null || _nDef$extensions === void 0 ? void 0 : _nDef$extensions.light;
		if (typeof lightIdx === "number" && punctualLights[lightIdx]) {
			var _lDef$color, _lColArr$, _lColArr$2, _lColArr$3, _lDef$intensity;
			const lDef = punctualLights[lightIdx];
			const lColArr = (_lDef$color = lDef.color) !== null && _lDef$color !== void 0 ? _lDef$color : [
				1,
				1,
				1
			];
			const lCol = [
				(_lColArr$ = lColArr[0]) !== null && _lColArr$ !== void 0 ? _lColArr$ : 1,
				(_lColArr$2 = lColArr[1]) !== null && _lColArr$2 !== void 0 ? _lColArr$2 : 1,
				(_lColArr$3 = lColArr[2]) !== null && _lColArr$3 !== void 0 ? _lColArr$3 : 1
			];
			const rawIntensity = (_lDef$intensity = lDef.intensity) !== null && _lDef$intensity !== void 0 ? _lDef$intensity : 1;
			if (lDef.type === "directional") {
				const dl = ent.addComponent(DirectLight);
				dl.color = lCol;
				dl.intensity = rawIntensity > 25 ? Math.min(8, Math.log10(rawIntensity) * 1.4) : rawIntensity;
			} else if (lDef.type === "spot") {
				var _lDef$spot;
				const sl = ent.addComponent(SpotLight);
				sl.color = lCol;
				sl.intensity = rawIntensity > 80 ? Math.min(24, Math.sqrt(rawIntensity) * .6) : rawIntensity;
				if (typeof lDef.range === "number" && lDef.range > 0) sl.range = lDef.range;
				const spotDef = (_lDef$spot = lDef.spot) !== null && _lDef$spot !== void 0 ? _lDef$spot : {};
				sl.innerConeAngle = typeof spotDef.innerConeAngle === "number" ? spotDef.innerConeAngle : 0;
				sl.outerConeAngle = typeof spotDef.outerConeAngle === "number" ? spotDef.outerConeAngle : Math.PI * .25;
			} else {
				const pl = ent.addComponent(PointLight);
				pl.color = lCol;
				pl.intensity = rawIntensity > 80 ? Math.min(20, Math.sqrt(rawIntensity) * .5) : rawIntensity;
				if (typeof lDef.range === "number" && lDef.range > 0) pl.range = lDef.range;
			}
		}
	}
	for (let ni = 0; ni < nodeDefs.length; ni++) {
		var _nodeDefs$ni2;
		const kids = (_nodeDefs$ni2 = nodeDefs[ni]) === null || _nodeDefs$ni2 === void 0 ? void 0 : _nodeDefs$ni2.children;
		if (Array.isArray(kids)) for (let k = 0; k < kids.length; k++) {
			const childEnt = entitiesByNode[kids[k]];
			if (childEnt) entitiesByNode[ni].addChild(childEnt);
		}
	}
	const skins = ((_asset$skins = asset.skins) !== null && _asset$skins !== void 0 ? _asset$skins : []).map((s) => ({
		name: s.name,
		joints: s.jointNodeIndices.map((jIdx) => entitiesByNode[jIdx]).filter((e) => Boolean(e)),
		inverseBindMatrices: s.inverseBindMatrices,
		skeletonRoot: s.skeletonNodeIndex != null && entitiesByNode[s.skeletonNodeIndex] ? entitiesByNode[s.skeletonNodeIndex] : null
	}));
	const skinnedRenderers = [];
	for (let ni = 0; ni < nodeDefs.length; ni++) {
		var _nodeDefs$ni3;
		const nDef = (_nodeDefs$ni3 = nodeDefs[ni]) !== null && _nodeDefs$ni3 !== void 0 ? _nodeDefs$ni3 : {};
		if (typeof nDef.mesh !== "number" || typeof nDef.skin !== "number") continue;
		const ent = entitiesByNode[ni];
		const skin = skins[nDef.skin];
		const prims = asset.meshes[nDef.mesh];
		if (!ent || !primCheck(prims)) continue;
		const nodeMorphWeights = Array.isArray(nDef.weights) ? nDef.weights.map((w) => typeof w === "number" ? w : 0) : null;
		for (let pi = 0; pi < prims.length; pi++) {
			const p = prims[pi];
			if (p.kind === "mesh") {
				if (skin && p.joints && p.weights) {
					const smr = ent.addComponent(SkinnedMeshRenderer);
					smr.bindGeometry = p.geometry;
					smr.jointIndices = p.joints;
					smr.jointWeights = p.weights;
					smr.skin = skin;
					smr.material = p.material;
					if (p.morphTargetNames) smr.morphTargetNames = p.morphTargetNames.slice();
					if (nodeMorphWeights) smr.morphWeights = nodeMorphWeights.slice();
					else if (p.defaultMorphWeights) smr.morphWeights = p.defaultMorphWeights.slice();
					skinnedRenderers.push(smr);
				} else {
					const mr = ent.addComponent(MeshRenderer);
					mr.geometry = p.geometry;
					mr.material = p.material;
					if (p.morphTargetNames) mr.morphTargetNames = p.morphTargetNames.slice();
					if (nodeMorphWeights) mr.morphWeights = nodeMorphWeights.slice();
					else if (p.defaultMorphWeights) mr.morphWeights = p.defaultMorphWeights.slice();
				}
			} else {
				const lr = ent.addComponent(LineRenderer);
				lr.geometry = p.geometry;
				lr.opacity = p.opacity;
			}
		}
	}
	function primCheck(p) {
		return Array.isArray(p) && p.length > 0;
	}
	const root = new Entity((_options$rootName = options.rootName) !== null && _options$rootName !== void 0 ? _options$rootName : "GltfScene");
	const sDef = ((_gltf$scenes = gltf.scenes) !== null && _gltf$scenes !== void 0 ? _gltf$scenes : [])[(_ref3 = (_options$sceneIndex = options.sceneIndex) !== null && _options$sceneIndex !== void 0 ? _options$sceneIndex : gltf.scene) !== null && _ref3 !== void 0 ? _ref3 : 0];
	if (sDef && Array.isArray(sDef.nodes)) for (let i = 0; i < sDef.nodes.length; i++) {
		const e = entitiesByNode[sDef.nodes[i]];
		if (e) root.addChild(e);
	}
	else for (let i = 0; i < entitiesByNode.length; i++) if (!entitiesByNode[i].parent) root.addChild(entitiesByNode[i]);
	let animator = null;
	if (asset.animations.length > 0) {
		animator = root.addComponent(Animator);
		animator.clips = asset.animations.slice();
		if (options.autoPlayAnimation !== false) animator.play(asset.animations[0].name, true);
	}
	if (options.scene) options.scene.addRootEntity(root);
	return {
		root,
		entitiesByNode,
		animator,
		cameras,
		skins,
		skinnedRenderers,
		instancedRenderers,
		asset
	};
}
/** One-step convenience helper: load `.glb`/`.gltf` bytes and instantiate directly into `scene`. */
async function loadGltfIntoScene(scene, source, options = {}) {
	let asset;
	if (typeof source === "string") {
		if (/^https?:\/\//i.test(source) || source.startsWith("blob:") || source.startsWith("data:")) asset = await loadGltfUrl(source, options);
		else asset = await loadGltfFile(source, options);
	} else asset = await loadGltfFromBytes(source, options);
	return instantiateGltf(asset, {
		...options,
		scene
	});
}
/**
* Encode one or more `Geometry3D` meshes (including `morphTargets` BlendShapes and optional `KHR_mesh_quantization`
* 16-bit vertex compression) into a self-contained binary `.glb` buffer.
*/
function encodeMeshToGlb(items, options = {}) {
	const quantize = Boolean(options.quantize16Bit);
	const chunks = [];
	let byteLength = 0;
	const pushAligned = (bytes) => {
		const padBefore = 4 - (byteLength & 3) & 3;
		if (padBefore > 0) {
			chunks.push(new Uint8Array(padBefore));
			byteLength += padBefore;
		}
		const off = byteLength;
		chunks.push(bytes);
		byteLength += bytes.byteLength;
		return {
			byteOffset: off,
			byteLength: bytes.byteLength
		};
	};
	const bufferViews = [];
	const accessors = [];
	const materials = [];
	const meshes = [];
	const nodes = [];
	const rootNodeIndices = [];
	const extensionsUsedSet = /* @__PURE__ */ new Set();
	if (quantize) extensionsUsedSet.add("KHR_mesh_quantization");
	for (let mi = 0; mi < items.length; mi++) {
		var _item$metallicFactor, _item$roughnessFactor, _item$name, _item$name2;
		const item = items[mi];
		const geom = item.geometry;
		const verts = geom.vertices;
		const vCount = verts.length / 8 | 0;
		const inds = geom.indices;
		const matIdx = materials.length;
		const pm = item.material;
		const matExts = {};
		let baseColFac = item.baseColorFactor ? Array.from(item.baseColorFactor) : [
			1,
			1,
			1,
			1
		];
		let metFac = (_item$metallicFactor = item.metallicFactor) !== null && _item$metallicFactor !== void 0 ? _item$metallicFactor : 0;
		let rghFac = (_item$roughnessFactor = item.roughnessFactor) !== null && _item$roughnessFactor !== void 0 ? _item$roughnessFactor : .5;
		if (pm) {
			const cLin = colorToLinearRgb(pm.color);
			baseColFac = [
				cLin[0],
				cLin[1],
				cLin[2],
				pm.opacity
			];
			metFac = pm.metalness;
			rghFac = pm.roughness;
			if (pm.clearcoat > 1e-4) {
				matExts.KHR_materials_clearcoat = {
					clearcoatFactor: pm.clearcoat,
					clearcoatRoughnessFactor: pm.clearcoatRoughness
				};
				extensionsUsedSet.add("KHR_materials_clearcoat");
			}
			if (Math.abs(pm.anisotropy) > 1e-4) {
				matExts.KHR_materials_anisotropy = {
					anisotropyStrength: pm.anisotropy,
					anisotropyRotation: pm.anisotropyRotation
				};
				extensionsUsedSet.add("KHR_materials_anisotropy");
			}
			if (pm.sheen > 1e-4) {
				const sLin = colorToLinearRgb(pm.sheenColor);
				matExts.KHR_materials_sheen = {
					sheenColorFactor: [
						sLin[0] * pm.sheen,
						sLin[1] * pm.sheen,
						sLin[2] * pm.sheen
					],
					sheenRoughnessFactor: pm.sheenRoughness
				};
				extensionsUsedSet.add("KHR_materials_sheen");
			}
			if (pm.iridescence > 1e-4) {
				matExts.KHR_materials_iridescence = {
					iridescenceFactor: pm.iridescence,
					iridescenceIor: pm.iridescenceIor,
					iridescenceThicknessMinimum: pm.iridescenceThicknessRange[0],
					iridescenceThicknessMaximum: pm.iridescenceThicknessRange[1]
				};
				extensionsUsedSet.add("KHR_materials_iridescence");
			}
			const spLin = colorToLinearRgb(pm.specularColor);
			if (Math.abs(pm.specularIntensity - 1) > .001 || Math.abs(spLin[0] - 1) > .001 || Math.abs(spLin[1] - 1) > .001 || Math.abs(spLin[2] - 1) > .001) {
				matExts.KHR_materials_specular = {
					specularFactor: pm.specularIntensity,
					specularColorFactor: [
						spLin[0],
						spLin[1],
						spLin[2]
					]
				};
				extensionsUsedSet.add("KHR_materials_specular");
			}
			if (pm.transmission > 1e-4) {
				matExts.KHR_materials_transmission = { transmissionFactor: pm.transmission };
				matExts.KHR_materials_ior = { ior: pm.ior };
				const aLin = colorToLinearRgb(pm.attenuationColor);
				matExts.KHR_materials_volume = {
					thicknessFactor: pm.thickness,
					attenuationDistance: pm.attenuationDistance,
					attenuationColor: [
						aLin[0],
						aLin[1],
						aLin[2]
					]
				};
				extensionsUsedSet.add("KHR_materials_transmission");
				extensionsUsedSet.add("KHR_materials_ior");
				extensionsUsedSet.add("KHR_materials_volume");
				if (pm.dispersion > 1e-4) {
					matExts.KHR_materials_dispersion = { dispersion: pm.dispersion };
					extensionsUsedSet.add("KHR_materials_dispersion");
				}
			}
			if (pm.unlit) {
				matExts.KHR_materials_unlit = {};
				extensionsUsedSet.add("KHR_materials_unlit");
			}
		}
		materials.push({
			name: `${(_item$name = item.name) !== null && _item$name !== void 0 ? _item$name : `Mesh_${mi}`}_Mat`,
			pbrMetallicRoughness: {
				baseColorFactor: baseColFac,
				metallicFactor: metFac,
				roughnessFactor: rghFac
			},
			...pm && pm.alphaMode !== "OPAQUE" ? {
				alphaMode: pm.alphaMode,
				...pm.alphaMode === "MASK" ? { alphaCutoff: pm.alphaCutoff } : {}
			} : {},
			...pm && pm.cullMode === "none" ? { doubleSided: true } : {},
			...Object.keys(matExts).length > 0 ? { extensions: matExts } : {}
		});
		let minX = 1e400, minY = 1e400, minZ = 1e400;
		let maxX = -1e400, maxY = -1e400, maxZ = -1e400;
		let minU = 1e400, minV = 1e400, maxU = -1e400, maxV = -1e400;
		for (let i = 0; i < vCount; i++) {
			const o = i * 8;
			const px = verts[o], py = verts[o + 1], pz = verts[o + 2];
			const u = verts[o + 6], v = verts[o + 7];
			if (px < minX) minX = px;
			if (px > maxX) maxX = px;
			if (py < minY) minY = py;
			if (py > maxY) maxY = py;
			if (pz < minZ) minZ = pz;
			if (pz > maxZ) maxZ = pz;
			if (u < minU) minU = u;
			if (u > maxU) maxU = u;
			if (v < minV) minV = v;
			if (v > maxV) maxV = v;
		}
		if (vCount === 0) {
			minX = minY = minZ = minU = minV = 0;
			maxX = maxY = maxZ = maxU = maxV = 0;
		}
		const canQuantizeUv = minU >= -1e-4 && maxU <= 1.0001 && minV >= -1e-4 && maxV <= 1.0001;
		const cx = .5 * (minX + maxX);
		const cy = .5 * (minY + maxY);
		const cz = .5 * (minZ + maxZ);
		const hMax = Math.max(1e-5, .5 * (maxX - minX), .5 * (maxY - minY), .5 * (maxZ - minZ));
		let posAccIdx;
		let normAccIdx;
		let uvAccIdx;
		if (quantize) {
			const posBytes = new Uint8Array(vCount * 8);
			const posDv = new DataView(posBytes.buffer);
			let qMinX = 1, qMinY = 1, qMinZ = 1;
			let qMaxX = -1, qMaxY = -1, qMaxZ = -1;
			for (let i = 0; i < vCount; i++) {
				const o = i * 8;
				const qx = Math.max(-32767, Math.min(32767, Math.round((verts[o] - cx) / hMax * 32767)));
				const qy = Math.max(-32767, Math.min(32767, Math.round((verts[o + 1] - cy) / hMax * 32767)));
				const qz = Math.max(-32767, Math.min(32767, Math.round((verts[o + 2] - cz) / hMax * 32767)));
				posDv.setInt16(i * 8 + 0, qx, true);
				posDv.setInt16(i * 8 + 2, qy, true);
				posDv.setInt16(i * 8 + 4, qz, true);
				const fx = qx / 32767, fy = qy / 32767, fz = qz / 32767;
				if (fx < qMinX) qMinX = fx;
				if (fx > qMaxX) qMaxX = fx;
				if (fy < qMinY) qMinY = fy;
				if (fy > qMaxY) qMaxY = fy;
				if (fz < qMinZ) qMinZ = fz;
				if (fz > qMaxZ) qMaxZ = fz;
			}
			const posSlice = pushAligned(posBytes);
			const posBv = bufferViews.length;
			bufferViews.push({
				buffer: 0,
				byteOffset: posSlice.byteOffset,
				byteLength: posSlice.byteLength,
				byteStride: 8,
				target: 34962
			});
			posAccIdx = accessors.length;
			accessors.push({
				bufferView: posBv,
				componentType: 5122,
				normalized: true,
				count: vCount,
				type: "VEC3",
				min: vCount > 0 ? [
					qMinX,
					qMinY,
					qMinZ
				] : [
					0,
					0,
					0
				],
				max: vCount > 0 ? [
					qMaxX,
					qMaxY,
					qMaxZ
				] : [
					0,
					0,
					0
				]
			});
			const normBytes = new Uint8Array(vCount * 4);
			const normDv = new DataView(normBytes.buffer);
			for (let i = 0; i < vCount; i++) {
				const o = i * 8;
				normDv.setInt8(i * 4 + 0, Math.max(-127, Math.min(127, Math.round(verts[o + 3] * 127))));
				normDv.setInt8(i * 4 + 1, Math.max(-127, Math.min(127, Math.round(verts[o + 4] * 127))));
				normDv.setInt8(i * 4 + 2, Math.max(-127, Math.min(127, Math.round(verts[o + 5] * 127))));
			}
			const normSlice = pushAligned(normBytes);
			const normBv = bufferViews.length;
			bufferViews.push({
				buffer: 0,
				byteOffset: normSlice.byteOffset,
				byteLength: normSlice.byteLength,
				byteStride: 4,
				target: 34962
			});
			normAccIdx = accessors.length;
			accessors.push({
				bufferView: normBv,
				componentType: 5120,
				normalized: true,
				count: vCount,
				type: "VEC3"
			});
			if (canQuantizeUv) {
				const uvBytes = new Uint8Array(vCount * 4);
				const uvDv = new DataView(uvBytes.buffer);
				for (let i = 0; i < vCount; i++) {
					const o = i * 8;
					uvDv.setUint16(i * 4 + 0, Math.max(0, Math.min(65535, Math.round(verts[o + 6] * 65535))), true);
					uvDv.setUint16(i * 4 + 2, Math.max(0, Math.min(65535, Math.round(verts[o + 7] * 65535))), true);
				}
				const uvSlice = pushAligned(uvBytes);
				const uvBv = bufferViews.length;
				bufferViews.push({
					buffer: 0,
					byteOffset: uvSlice.byteOffset,
					byteLength: uvSlice.byteLength,
					target: 34962
				});
				uvAccIdx = accessors.length;
				accessors.push({
					bufferView: uvBv,
					componentType: 5123,
					normalized: true,
					count: vCount,
					type: "VEC2"
				});
			} else {
				const uvF32 = new Float32Array(vCount * 2);
				for (let i = 0; i < vCount; i++) {
					uvF32[i * 2] = verts[i * 8 + 6];
					uvF32[i * 2 + 1] = verts[i * 8 + 7];
				}
				const uvSlice = pushAligned(new Uint8Array(uvF32.buffer));
				const uvBv = bufferViews.length;
				bufferViews.push({
					buffer: 0,
					byteOffset: uvSlice.byteOffset,
					byteLength: uvSlice.byteLength,
					target: 34962
				});
				uvAccIdx = accessors.length;
				accessors.push({
					bufferView: uvBv,
					componentType: 5126,
					count: vCount,
					type: "VEC2"
				});
			}
		} else {
			const posF32 = new Float32Array(vCount * 3);
			const normF32 = new Float32Array(vCount * 3);
			const uvF32 = new Float32Array(vCount * 2);
			for (let i = 0; i < vCount; i++) {
				const o = i * 8;
				posF32[i * 3] = verts[o];
				posF32[i * 3 + 1] = verts[o + 1];
				posF32[i * 3 + 2] = verts[o + 2];
				normF32[i * 3] = verts[o + 3];
				normF32[i * 3 + 1] = verts[o + 4];
				normF32[i * 3 + 2] = verts[o + 5];
				uvF32[i * 2] = verts[o + 6];
				uvF32[i * 2 + 1] = verts[o + 7];
			}
			const posSlice = pushAligned(new Uint8Array(posF32.buffer));
			const posBv = bufferViews.length;
			bufferViews.push({
				buffer: 0,
				byteOffset: posSlice.byteOffset,
				byteLength: posSlice.byteLength,
				target: 34962
			});
			posAccIdx = accessors.length;
			accessors.push({
				bufferView: posBv,
				componentType: 5126,
				count: vCount,
				type: "VEC3",
				min: [
					minX,
					minY,
					minZ
				],
				max: [
					maxX,
					maxY,
					maxZ
				]
			});
			const normSlice = pushAligned(new Uint8Array(normF32.buffer));
			const normBv = bufferViews.length;
			bufferViews.push({
				buffer: 0,
				byteOffset: normSlice.byteOffset,
				byteLength: normSlice.byteLength,
				target: 34962
			});
			normAccIdx = accessors.length;
			accessors.push({
				bufferView: normBv,
				componentType: 5126,
				count: vCount,
				type: "VEC3"
			});
			const uvSlice = pushAligned(new Uint8Array(uvF32.buffer));
			const uvBv = bufferViews.length;
			bufferViews.push({
				buffer: 0,
				byteOffset: uvSlice.byteOffset,
				byteLength: uvSlice.byteLength,
				target: 34962
			});
			uvAccIdx = accessors.length;
			accessors.push({
				bufferView: uvBv,
				componentType: 5126,
				count: vCount,
				type: "VEC2"
			});
		}
		let idxAccIdx;
		if (vCount <= 65535) {
			const idx16 = new Uint16Array(inds.length);
			for (let i = 0; i < inds.length; i++) idx16[i] = inds[i];
			const idxSlice = pushAligned(new Uint8Array(idx16.buffer));
			const idxBv = bufferViews.length;
			bufferViews.push({
				buffer: 0,
				byteOffset: idxSlice.byteOffset,
				byteLength: idxSlice.byteLength,
				target: 34963
			});
			idxAccIdx = accessors.length;
			accessors.push({
				bufferView: idxBv,
				componentType: 5123,
				count: inds.length,
				type: "SCALAR"
			});
		} else {
			const idx32 = new Uint32Array(inds);
			const idxSlice = pushAligned(new Uint8Array(idx32.buffer));
			const idxBv = bufferViews.length;
			bufferViews.push({
				buffer: 0,
				byteOffset: idxSlice.byteOffset,
				byteLength: idxSlice.byteLength,
				target: 34963
			});
			idxAccIdx = accessors.length;
			accessors.push({
				bufferView: idxBv,
				componentType: 5125,
				count: inds.length,
				type: "SCALAR"
			});
		}
		const targetsJson = [];
		const targetNames = [];
		if (geom.morphTargets && geom.morphTargets.length > 0) {
			const invScale = quantize ? 1 / hMax : 1;
			for (let ti = 0; ti < geom.morphTargets.length; ti++) {
				var _ref4, _mt$name, _geom$morphTargetName;
				const mt = geom.morphTargets[ti];
				targetNames.push((_ref4 = (_mt$name = mt.name) !== null && _mt$name !== void 0 ? _mt$name : (_geom$morphTargetName = geom.morphTargetNames) === null || _geom$morphTargetName === void 0 ? void 0 : _geom$morphTargetName[ti]) !== null && _ref4 !== void 0 ? _ref4 : `Target_${ti}`);
				const pDeltas = new Float32Array(vCount * 3);
				let dMinX = 1e400, dMinY = 1e400, dMinZ = 1e400;
				let dMaxX = -1e400, dMaxY = -1e400, dMaxZ = -1e400;
				for (let i = 0; i < vCount * 3; i += 3) {
					var _mt$positionDeltas$i, _mt$positionDeltas, _mt$positionDeltas2;
					const dx = ((_mt$positionDeltas$i = mt.positionDeltas[i]) !== null && _mt$positionDeltas$i !== void 0 ? _mt$positionDeltas$i : 0) * invScale;
					const dy = ((_mt$positionDeltas = mt.positionDeltas[i + 1]) !== null && _mt$positionDeltas !== void 0 ? _mt$positionDeltas : 0) * invScale;
					const dz = ((_mt$positionDeltas2 = mt.positionDeltas[i + 2]) !== null && _mt$positionDeltas2 !== void 0 ? _mt$positionDeltas2 : 0) * invScale;
					pDeltas[i] = dx;
					pDeltas[i + 1] = dy;
					pDeltas[i + 2] = dz;
					if (dx < dMinX) dMinX = dx;
					if (dx > dMaxX) dMaxX = dx;
					if (dy < dMinY) dMinY = dy;
					if (dy > dMaxY) dMaxY = dy;
					if (dz < dMinZ) dMinZ = dz;
					if (dz > dMaxZ) dMaxZ = dz;
				}
				const pdSlice = pushAligned(new Uint8Array(pDeltas.buffer));
				const pdBv = bufferViews.length;
				bufferViews.push({
					buffer: 0,
					byteOffset: pdSlice.byteOffset,
					byteLength: pdSlice.byteLength,
					target: 34962
				});
				const pdAcc = accessors.length;
				accessors.push({
					bufferView: pdBv,
					componentType: 5126,
					count: vCount,
					type: "VEC3",
					min: vCount > 0 ? [
						dMinX,
						dMinY,
						dMinZ
					] : [
						0,
						0,
						0
					],
					max: vCount > 0 ? [
						dMaxX,
						dMaxY,
						dMaxZ
					] : [
						0,
						0,
						0
					]
				});
				const tEntry = { POSITION: pdAcc };
				if (mt.normalDeltas && mt.normalDeltas.length >= vCount * 3) {
					const nDeltas = new Float32Array(mt.normalDeltas.subarray(0, vCount * 3));
					const ndSlice = pushAligned(new Uint8Array(nDeltas.buffer));
					const ndBv = bufferViews.length;
					bufferViews.push({
						buffer: 0,
						byteOffset: ndSlice.byteOffset,
						byteLength: ndSlice.byteLength,
						target: 34962
					});
					const ndAcc = accessors.length;
					accessors.push({
						bufferView: ndBv,
						componentType: 5126,
						count: vCount,
						type: "VEC3"
					});
					tEntry.NORMAL = ndAcc;
				}
				targetsJson.push(tEntry);
			}
		}
		const meshIdx = meshes.length;
		const meshObj = {
			name: (_item$name2 = item.name) !== null && _item$name2 !== void 0 ? _item$name2 : `Mesh_${mi}`,
			primitives: [{
				attributes: {
					POSITION: posAccIdx,
					NORMAL: normAccIdx,
					TEXCOORD_0: uvAccIdx
				},
				indices: idxAccIdx,
				material: matIdx,
				...targetsJson.length > 0 ? { targets: targetsJson } : {}
			}]
		};
		if (targetsJson.length > 0) {
			meshObj.extras = { targetNames };
			meshObj.weights = item.morphWeights ? item.morphWeights.slice(0, targetsJson.length) : new Array(targetsJson.length).fill(0);
		}
		meshes.push(meshObj);
		const instSpec = item.instances;
		let instCount = 0;
		if (instSpec) {
			if (typeof instSpec.count === "number") instCount = Math.max(0, instSpec.count | 0);
			else if (instSpec.matrices) instCount = Math.floor(instSpec.matrices.length / 16);
			else if (instSpec.translations) instCount = Math.floor(instSpec.translations.length / 3);
			else if (instSpec.rotations) instCount = Math.floor(instSpec.rotations.length / 4);
			else if (instSpec.scales) instCount = Math.floor(instSpec.scales.length / 3);
			else if (instSpec.colors) instCount = Math.floor(instSpec.colors.length / 4);
		}
		if (instSpec && instCount > 0) {
			var _item$name3;
			const trF32 = new Float32Array(instCount * 3);
			const rotF32 = new Float32Array(instCount * 4);
			const scF32 = new Float32Array(instCount * 3);
			const decP = [
				0,
				0,
				0
			];
			const decQ = [
				0,
				0,
				0,
				1
			];
			const decS = [
				1,
				1,
				1
			];
			const mat16Tmp = /* @__PURE__ */ new Float32Array(16);
			let tMinX = 1e400, tMinY = 1e400, tMinZ = 1e400;
			let tMaxX = -1e400, tMaxY = -1e400, tMaxZ = -1e400;
			let hasNonZeroTranslation = false;
			let hasNonIdentityRotation = false;
			let hasNonUnitScale = false;
			for (let i = 0; i < instCount; i++) {
				let tx = 0, ty = 0, tz = 0;
				let qx = 0, qy = 0, qz = 0, qw = 1;
				let sx = 1, sy = 1, sz = 1;
				if (instSpec.matrices && i * 16 + 16 <= instSpec.matrices.length) {
					for (let k = 0; k < 16; k++) mat16Tmp[k] = instSpec.matrices[i * 16 + k];
					decomposeMat4TRS(mat16Tmp, decP, decQ, decS);
					tx = decP[0];
					ty = decP[1];
					tz = decP[2];
					qx = decQ[0];
					qy = decQ[1];
					qz = decQ[2];
					qw = decQ[3];
					sx = decS[0];
					sy = decS[1];
					sz = decS[2];
				}
				if (instSpec.translations && i * 3 + 3 <= instSpec.translations.length) {
					tx = instSpec.translations[i * 3];
					ty = instSpec.translations[i * 3 + 1];
					tz = instSpec.translations[i * 3 + 2];
				}
				if (instSpec.rotations && i * 4 + 4 <= instSpec.rotations.length) {
					qx = instSpec.rotations[i * 4];
					qy = instSpec.rotations[i * 4 + 1];
					qz = instSpec.rotations[i * 4 + 2];
					qw = instSpec.rotations[i * 4 + 3];
				}
				if (instSpec.scales && i * 3 + 3 <= instSpec.scales.length) {
					sx = instSpec.scales[i * 3];
					sy = instSpec.scales[i * 3 + 1];
					sz = instSpec.scales[i * 3 + 2];
				}
				const ql = Math.hypot(qx, qy, qz, qw);
				if (ql > 1e-8) {
					qx /= ql;
					qy /= ql;
					qz /= ql;
					qw /= ql;
				} else {
					qx = 0;
					qy = 0;
					qz = 0;
					qw = 1;
				}
				if (quantize) {
					const scx = sx * cx;
					const scy = sy * cy;
					const scz = sz * cz;
					const tx2 = 2 * (qy * scz - qz * scy);
					const ty2 = 2 * (qz * scx - qx * scz);
					const tz2 = 2 * (qx * scy - qy * scx);
					tx += scx + qw * tx2 + (qy * tz2 - qz * ty2);
					ty += scy + qw * ty2 + (qz * tx2 - qx * tz2);
					tz += scz + qw * tz2 + (qx * ty2 - qy * tx2);
					sx *= hMax;
					sy *= hMax;
					sz *= hMax;
				}
				trF32[i * 3] = tx;
				trF32[i * 3 + 1] = ty;
				trF32[i * 3 + 2] = tz;
				rotF32[i * 4] = qx;
				rotF32[i * 4 + 1] = qy;
				rotF32[i * 4 + 2] = qz;
				rotF32[i * 4 + 3] = qw;
				scF32[i * 3] = sx;
				scF32[i * 3 + 1] = sy;
				scF32[i * 3 + 2] = sz;
				if (tx < tMinX) tMinX = tx;
				if (tx > tMaxX) tMaxX = tx;
				if (ty < tMinY) tMinY = ty;
				if (ty > tMaxY) tMaxY = ty;
				if (tz < tMinZ) tMinZ = tz;
				if (tz > tMaxZ) tMaxZ = tz;
				if (Math.abs(tx) > 1e-6 || Math.abs(ty) > 1e-6 || Math.abs(tz) > 1e-6) hasNonZeroTranslation = true;
				if (Math.abs(qx) > 1e-5 || Math.abs(qy) > 1e-5 || Math.abs(qz) > 1e-5 || Math.abs(Math.abs(qw) - 1) > 1e-5) hasNonIdentityRotation = true;
				if (Math.abs(sx - 1) > 1e-5 || Math.abs(sy - 1) > 1e-5 || Math.abs(sz - 1) > 1e-5) hasNonUnitScale = true;
			}
			const instAttrMap = {};
			if (hasNonZeroTranslation || !hasNonIdentityRotation && !hasNonUnitScale) {
				const trSlice = pushAligned(new Uint8Array(trF32.buffer));
				const trBv = bufferViews.length;
				bufferViews.push({
					buffer: 0,
					byteOffset: trSlice.byteOffset,
					byteLength: trSlice.byteLength
				});
				const trAcc = accessors.length;
				accessors.push({
					bufferView: trBv,
					componentType: 5126,
					count: instCount,
					type: "VEC3",
					min: [
						tMinX,
						tMinY,
						tMinZ
					],
					max: [
						tMaxX,
						tMaxY,
						tMaxZ
					]
				});
				instAttrMap.TRANSLATION = trAcc;
			}
			if (hasNonIdentityRotation) {
				var _instSpec$quantizeRot;
				if ((_instSpec$quantizeRot = instSpec.quantizeRotation16Bit) !== null && _instSpec$quantizeRot !== void 0 ? _instSpec$quantizeRot : quantize) {
					const rotBytes = new Uint8Array(instCount * 8);
					const rotDv = new DataView(rotBytes.buffer);
					for (let i = 0; i < instCount * 4; i++) rotDv.setInt16(i * 2, Math.max(-32767, Math.min(32767, Math.round(rotF32[i] * 32767))), true);
					const rSlice = pushAligned(rotBytes);
					const rBv = bufferViews.length;
					bufferViews.push({
						buffer: 0,
						byteOffset: rSlice.byteOffset,
						byteLength: rSlice.byteLength
					});
					const rAcc = accessors.length;
					accessors.push({
						bufferView: rBv,
						componentType: 5122,
						normalized: true,
						count: instCount,
						type: "VEC4"
					});
					instAttrMap.ROTATION = rAcc;
				} else {
					const rSlice = pushAligned(new Uint8Array(rotF32.buffer));
					const rBv = bufferViews.length;
					bufferViews.push({
						buffer: 0,
						byteOffset: rSlice.byteOffset,
						byteLength: rSlice.byteLength
					});
					const rAcc = accessors.length;
					accessors.push({
						bufferView: rBv,
						componentType: 5126,
						count: instCount,
						type: "VEC4"
					});
					instAttrMap.ROTATION = rAcc;
				}
			}
			if (hasNonUnitScale) {
				const sSlice = pushAligned(new Uint8Array(scF32.buffer));
				const sBv = bufferViews.length;
				bufferViews.push({
					buffer: 0,
					byteOffset: sSlice.byteOffset,
					byteLength: sSlice.byteLength
				});
				const sAcc = accessors.length;
				accessors.push({
					bufferView: sBv,
					componentType: 5126,
					count: instCount,
					type: "VEC3"
				});
				instAttrMap.SCALE = sAcc;
			}
			if (instSpec.colors && instSpec.colors.length >= instCount * 3) {
				const cStride = instSpec.colors.length >= instCount * 4 ? 4 : 3;
				const colF32 = new Float32Array(instCount * 4);
				let hasNonWhite = false;
				for (let i = 0; i < instCount; i++) {
					const r = instSpec.colors[i * cStride];
					const g = instSpec.colors[i * cStride + 1];
					const b = instSpec.colors[i * cStride + 2];
					const a = cStride === 4 ? instSpec.colors[i * 4 + 3] : 1;
					colF32[i * 4] = r;
					colF32[i * 4 + 1] = g;
					colF32[i * 4 + 2] = b;
					colF32[i * 4 + 3] = a;
					if (Math.abs(r - 1) > 1e-4 || Math.abs(g - 1) > 1e-4 || Math.abs(b - 1) > 1e-4 || Math.abs(a - 1) > 1e-4) hasNonWhite = true;
				}
				if (hasNonWhite) {
					const cSlice = pushAligned(new Uint8Array(colF32.buffer));
					const cBv = bufferViews.length;
					bufferViews.push({
						buffer: 0,
						byteOffset: cSlice.byteOffset,
						byteLength: cSlice.byteLength
					});
					const cAcc = accessors.length;
					accessors.push({
						bufferView: cBv,
						componentType: 5126,
						count: instCount,
						type: "VEC4"
					});
					instAttrMap._COLOR_0 = cAcc;
				}
			}
			extensionsUsedSet.add("EXT_mesh_gpu_instancing");
			const nodeIdx = nodes.length;
			nodes.push({
				name: (_item$name3 = item.name) !== null && _item$name3 !== void 0 ? _item$name3 : `Node_${mi}`,
				mesh: meshIdx,
				...item.translation ? { translation: Array.from(item.translation) } : {},
				...item.rotation ? { rotation: Array.from(item.rotation) } : {},
				...item.scale ? { scale: Array.from(item.scale) } : {},
				extensions: { EXT_mesh_gpu_instancing: { attributes: instAttrMap } }
			});
			rootNodeIndices.push(nodeIdx);
		} else if (quantize) {
			if (item.translation || item.rotation || item.scale) {
				var _item$name4, _item$name5;
				const qChildIdx = nodes.length;
				nodes.push({
					name: `${(_item$name4 = item.name) !== null && _item$name4 !== void 0 ? _item$name4 : `Mesh_${mi}`}_Quantized`,
					mesh: meshIdx,
					translation: [
						cx,
						cy,
						cz
					],
					scale: [
						hMax,
						hMax,
						hMax
					]
				});
				const parentIdx = nodes.length;
				nodes.push({
					name: (_item$name5 = item.name) !== null && _item$name5 !== void 0 ? _item$name5 : `Node_${mi}`,
					children: [qChildIdx],
					...item.translation ? { translation: Array.from(item.translation) } : {},
					...item.rotation ? { rotation: Array.from(item.rotation) } : {},
					...item.scale ? { scale: Array.from(item.scale) } : {}
				});
				rootNodeIndices.push(parentIdx);
			} else {
				var _item$name6;
				const nodeIdx = nodes.length;
				nodes.push({
					name: (_item$name6 = item.name) !== null && _item$name6 !== void 0 ? _item$name6 : `Node_${mi}`,
					mesh: meshIdx,
					translation: [
						cx,
						cy,
						cz
					],
					scale: [
						hMax,
						hMax,
						hMax
					]
				});
				rootNodeIndices.push(nodeIdx);
			}
		} else {
			var _item$name7;
			const nodeIdx = nodes.length;
			nodes.push({
				name: (_item$name7 = item.name) !== null && _item$name7 !== void 0 ? _item$name7 : `Node_${mi}`,
				mesh: meshIdx,
				...item.translation ? { translation: Array.from(item.translation) } : {},
				...item.rotation ? { rotation: Array.from(item.rotation) } : {},
				...item.scale ? { scale: Array.from(item.scale) } : {}
			});
			rootNodeIndices.push(nodeIdx);
		}
	}
	const binChunk = new Uint8Array(byteLength);
	let cursor = 0;
	for (let i = 0; i < chunks.length; i++) {
		binChunk.set(chunks[i], cursor);
		cursor += chunks[i].byteLength;
	}
	return encodeGlb({
		asset: {
			version: "2.0",
			generator: "@holtjs/stage/gltf"
		},
		...extensionsUsedSet.size > 0 ? { extensionsUsed: Array.from(extensionsUsedSet) } : {},
		...quantize ? { extensionsRequired: ["KHR_mesh_quantization"] } : {},
		scene: 0,
		scenes: [{ nodes: rootNodeIndices }],
		nodes,
		meshes,
		materials,
		accessors,
		bufferViews,
		buffers: [{ byteLength }]
	}, binChunk);
}
/**
* Normalize an imported glTF / Auto-Rig 3D character hierarchy in-place:
* - Measures exact world-space vertex AABB across all `MeshRenderer` & `SkinnedMeshRenderer` descendants,
* - Scales uniformly to `targetHeight`, centers `XZ`, and grounds `minY = groundY` (`0`),
* - Optionally calibrates PBR materials to a warm stylized `'cozy-chibi'` or `'matte-clay'` finish!
*/
function normalizeCharacterEntity3D(root, options = {}) {
	var _options$groundY, _options$stylizedPres;
	if (root.scene) root.scene.updateWorldMatrices();
	let minX = 1e400, minY = 1e400, minZ = 1e400;
	let maxX = -1e400, maxY = -1e400, maxZ = -1e400;
	const visitedMats = /* @__PURE__ */ new Set();
	const measureGeom = (verts, wm) => {
		const n = verts.length / 8 | 0;
		for (let i = 0; i < n; i++) {
			const o = i * 8;
			const lx = verts[o], ly = verts[o + 1], lz = verts[o + 2];
			const wx = wm[0] * lx + wm[4] * ly + wm[8] * lz + wm[12];
			const wy = wm[1] * lx + wm[5] * ly + wm[9] * lz + wm[13];
			const wz = wm[2] * lx + wm[6] * ly + wm[10] * lz + wm[14];
			if (wx < minX) minX = wx;
			if (wy < minY) minY = wy;
			if (wz < minZ) minZ = wz;
			if (wx > maxX) maxX = wx;
			if (wy > maxY) maxY = wy;
			if (wz > maxZ) maxZ = wz;
		}
	};
	const walk = (ent) => {
		const mrs = ent.getComponents(MeshRenderer);
		for (let i = 0; i < mrs.length; i++) {
			const mr = mrs[i];
			const g = mr.getEffectiveGeometry();
			if (g && g.vertices.length >= 8) measureGeom(g.vertices, ent.transform.worldMatrix);
			if (mr.material && !mr.material.isShaderMaterial3D) visitedMats.add(mr.material);
		}
		const smrs = ent.getComponents(SkinnedMeshRenderer);
		for (let i = 0; i < smrs.length; i++) {
			const smr = smrs[i];
			const g = smr.updateSkinning();
			if (g && g.vertices.length >= 8) measureGeom(g.vertices, ent.transform.worldMatrix);
			if (smr.material && !smr.material.isShaderMaterial3D) visitedMats.add(smr.material);
		}
		for (let i = 0; i < ent.children.length; i++) walk(ent.children[i]);
	};
	walk(root);
	if (!Number.isFinite(minX)) {
		const wp = root.transform.getWorldPosition();
		minX = maxX = wp[0];
		minY = maxY = wp[1];
		minZ = maxZ = wp[2];
	}
	const origMin = [
		minX,
		minY,
		minZ
	];
	const origMax = [
		maxX,
		maxY,
		maxZ
	];
	const origSize = [
		maxX - minX,
		maxY - minY,
		maxZ - minZ
	];
	const rootPos = root.transform.getWorldPosition();
	const curScale = root.transform.scale;
	let scaleMul = 1;
	if (typeof options.targetHeight === "number" && options.targetHeight > 1e-4 && origSize[1] > 1e-5) {
		scaleMul = options.targetHeight / origSize[1];
		root.transform.setScale(curScale[0] * scaleMul, curScale[1] * scaleMul, curScale[2] * scaleMul);
	}
	const scaledMinX = rootPos[0] + (minX - rootPos[0]) * scaleMul;
	const scaledMaxX = rootPos[0] + (maxX - rootPos[0]) * scaleMul;
	const scaledMinY = rootPos[1] + (minY - rootPos[1]) * scaleMul;
	const scaledMaxY = rootPos[1] + (maxY - rootPos[1]) * scaleMul;
	const scaledMinZ = rootPos[2] + (minZ - rootPos[2]) * scaleMul;
	const scaledMaxZ = rootPos[2] + (maxZ - rootPos[2]) * scaleMul;
	const centerXZ = options.centerXZ !== false;
	const groundToY = options.groundToY !== false;
	const groundY = (_options$groundY = options.groundY) !== null && _options$groundY !== void 0 ? _options$groundY : 0;
	const dx = centerXZ ? rootPos[0] - (scaledMinX + scaledMaxX) * .5 : 0;
	const dy = groundToY ? groundY - scaledMinY : 0;
	const dz = centerXZ ? rootPos[2] - (scaledMinZ + scaledMaxZ) * .5 : 0;
	const locP = root.transform.position;
	root.transform.setPosition(locP[0] + dx, locP[1] + dy, locP[2] + dz);
	if (root.scene) root.scene.updateWorldMatrices();
	let calibratedMaterials = 0;
	const preset = (_options$stylizedPres = options.stylizedPreset) !== null && _options$stylizedPres !== void 0 ? _options$stylizedPres : "none";
	if (preset === "cozy-chibi" || preset === "matte-clay") visitedMats.forEach((pm) => {
		pm.metalness = Math.min(pm.metalness, preset === "cozy-chibi" ? .1 : .05);
		pm.roughness = Math.max(preset === "cozy-chibi" ? .58 : .68, Math.min(.92, pm.roughness));
		pm.specularIntensity = Math.min(pm.specularIntensity, preset === "cozy-chibi" ? .42 : .3);
		if (preset === "cozy-chibi" && pm.subsurface <= 1e-4 && pm.transmission <= 1e-4) {
			pm.subsurface = .22;
			pm.subsurfaceColor = 0xff8c6b;
			pm.subsurfacePower = 2.5;
			pm.sheen = Math.max(pm.sheen, .18);
			pm.sheenRoughness = .65;
		}
		calibratedMaterials++;
	});
	return {
		originalMin: origMin,
		originalMax: origMax,
		originalSize: origSize,
		appliedScale: scaleMul,
		appliedOffset: [
			dx,
			dy,
			dz
		],
		normalizedMin: [
			scaledMinX + dx,
			scaledMinY + dy,
			scaledMinZ + dz
		],
		normalizedMax: [
			scaledMaxX + dx,
			scaledMaxY + dy,
			scaledMaxZ + dz
		],
		calibratedMaterials
	};
}
export { applyMeshoptColorFilter, applyMeshoptExponentialFilter, applyMeshoptOctahedralFilter, applyMeshoptQuaternionFilter, decodeImageBytesToRgba8, decodeMeshoptBuffer, decodeMeshoptIndexBuffer, decodeMeshoptIndexSequence, decodeMeshoptVertexBuffer, decodePngRgba8, encodeGlb, encodeMeshToGlb, encodePngRgba8, instantiateGltf, isGlbBytes, isKtx2Bytes, loadGltfFile, loadGltfFromBytes, loadGltfIntoScene, loadGltfUrl, normalizeCharacterEntity3D, parseGlb, parseKtx2 };
