// src/flex.ts
/** Normalize uniform, [v, h], or [top, right, bottom, left] padding into `[top, right, bottom, left]`. */
function resolvePadding(padding) {
	if (padding == null) return [
		0,
		0,
		0,
		0
	];
	if (typeof padding === "number") {
		const p = Number.isFinite(padding) ? padding : 0;
		return [
			p,
			p,
			p,
			p
		];
	}
	if (padding.length === 2) {
		const v = Number.isFinite(padding[0]) ? padding[0] : 0;
		const h = Number.isFinite(padding[1]) ? padding[1] : 0;
		return [
			v,
			h,
			v,
			h
		];
	}
	return [
		Number.isFinite(padding[0]) ? padding[0] : 0,
		Number.isFinite(padding[1]) ? padding[1] : 0,
		Number.isFinite(padding[2]) ? padding[2] : 0,
		Number.isFinite(padding[3]) ? padding[3] : 0
	];
}
function clampSize(val, minVal, maxVal) {
	let out = Number.isFinite(val) ? Math.max(0, val) : 0;
	if (minVal !== void 0 && Number.isFinite(minVal)) out = Math.max(Math.max(0, minVal), out);
	if (maxVal !== void 0 && Number.isFinite(maxVal)) out = Math.min(Math.max(0, maxVal), out);
	return out;
}
/**
* Solve a single-axis flex container (`row` or `col`) with optional grow/shrink, min/max clamping,
* cross-axis alignment/stretch, and main-axis justification.
*/
function computeFlexLayout(container, items) {
	var _container$dir, _container$gap, _container$align, _container$justify;
	const isRow = ((_container$dir = container.dir) !== null && _container$dir !== void 0 ? _container$dir : "row") === "row";
	const gap = Math.max(0, Number.isFinite(container.gap) ? (_container$gap = container.gap) !== null && _container$gap !== void 0 ? _container$gap : 0 : 0);
	const [padT, padR, padB, padL] = resolvePadding(container.padding);
	const align = (_container$align = container.align) !== null && _container$align !== void 0 ? _container$align : "start";
	const justify = (_container$justify = container.justify) !== null && _container$justify !== void 0 ? _container$justify : "start";
	const snap = container.round !== false ? Math.round : (v) => v;
	const fixedW = container.w != null && Number.isFinite(container.w) ? Math.max(0, container.w) : null;
	const fixedH = container.h != null && Number.isFinite(container.h) ? Math.max(0, container.h) : null;
	const fixedMain = isRow ? fixedW : fixedH;
	const fixedCross = isRow ? fixedH : fixedW;
	const padMainStart = isRow ? padL : padT;
	const padMainEnd = isRow ? padR : padB;
	const padCrossStart = isRow ? padT : padL;
	const padCrossEnd = isRow ? padB : padR;
	const rects = new Array(items.length);
	const activeIdx = [];
	for (let i = 0; i < items.length; i++) if (items[i].visible === false) rects[i] = {
		x: 0,
		y: 0,
		w: 0,
		h: 0,
		visible: false
	};
	else activeIdx.push(i);
	const count = activeIdx.length;
	if (count === 0) return {
		w: snap(fixedW !== null && fixedW !== void 0 ? fixedW : padL + padR),
		h: snap(fixedH !== null && fixedH !== void 0 ? fixedH : padT + padB),
		contentW: 0,
		contentH: 0,
		rects
	};
	const innerMain = fixedMain != null ? Math.max(0, fixedMain - padMainStart - padMainEnd) : null;
	const innerCross = fixedCross != null ? Math.max(0, fixedCross - padCrossStart - padCrossEnd) : null;
	const gapTotal = gap * (count - 1);
	const mainSizes = new Float64Array(count);
	const minMains = new Float64Array(count);
	const maxMains = new Float64Array(count);
	const weights = new Float64Array(count);
	const frozen = new Uint8Array(count);
	let baseMainSum = 0;
	let naturalCrossMax = 0;
	for (let k = 0; k < count; k++) {
		var _it$minW, _it$minH, _it$maxW, _it$maxH;
		const it = items[activeIdx[k]];
		const minM = isRow ? (_it$minW = it.minW) !== null && _it$minW !== void 0 ? _it$minW : 0 : (_it$minH = it.minH) !== null && _it$minH !== void 0 ? _it$minH : 0;
		const maxM = isRow ? (_it$maxW = it.maxW) !== null && _it$maxW !== void 0 ? _it$maxW : 1e400 : (_it$maxH = it.maxH) !== null && _it$maxH !== void 0 ? _it$maxH : 1e400;
		const base = clampSize(it.basis != null && Number.isFinite(it.basis) ? it.basis : isRow ? it.w : it.h, minM, maxM);
		mainSizes[k] = base;
		minMains[k] = Math.max(0, minM);
		maxMains[k] = maxM;
		baseMainSum += base;
		const clampedCross = clampSize(isRow ? it.h : it.w, isRow ? it.minH : it.minW, isRow ? it.maxH : it.maxW);
		if (clampedCross > naturalCrossMax) naturalCrossMax = clampedCross;
	}
	if (innerMain != null) {
		const initialFree = innerMain - (baseMainSum + gapTotal);
		if (initialFree > 1e-6) {
			let unfrozen = 0;
			for (let k = 0; k < count; k++) {
				var _items$activeIdx$k$gr;
				const g = (_items$activeIdx$k$gr = items[activeIdx[k]].grow) !== null && _items$activeIdx$k$gr !== void 0 ? _items$activeIdx$k$gr : 0;
				if (g > 0 && mainSizes[k] < maxMains[k]) {
					weights[k] = g;
					unfrozen++;
				} else frozen[k] = 1;
			}
			let remaining = initialFree;
			for (let pass = 0; pass < count && unfrozen > 0 && remaining > 1e-6; pass++) {
				let weightSum = 0;
				for (let k = 0; k < count; k++) if (!frozen[k]) weightSum += weights[k];
				if (weightSum <= 0) break;
				let clampedAny = false;
				let consumed = 0;
				for (let k = 0; k < count; k++) {
					if (frozen[k]) continue;
					const share = remaining * weights[k] / weightSum;
					if (mainSizes[k] + share >= maxMains[k]) {
						consumed += maxMains[k] - mainSizes[k];
						mainSizes[k] = maxMains[k];
						frozen[k] = 1;
						unfrozen--;
						clampedAny = true;
					}
				}
				if (clampedAny) remaining = Math.max(0, remaining - consumed);
				else {
					for (let k = 0; k < count; k++) if (!frozen[k]) mainSizes[k] += remaining * weights[k] / weightSum;
					remaining = 0;
					break;
				}
			}
		} else if (initialFree < -1e-6) {
			let unfrozen = 0;
			for (let k = 0; k < count; k++) {
				var _items$activeIdx$k$sh;
				const s = (_items$activeIdx$k$sh = items[activeIdx[k]].shrink) !== null && _items$activeIdx$k$sh !== void 0 ? _items$activeIdx$k$sh : 0;
				if (s > 0 && mainSizes[k] > minMains[k]) {
					weights[k] = s * Math.max(1, mainSizes[k]);
					unfrozen++;
				} else frozen[k] = 1;
			}
			let deficit = -initialFree;
			for (let pass = 0; pass < count && unfrozen > 0 && deficit > 1e-6; pass++) {
				let weightSum = 0;
				for (let k = 0; k < count; k++) if (!frozen[k]) weightSum += weights[k];
				if (weightSum <= 0) break;
				let clampedAny = false;
				let reclaimed = 0;
				for (let k = 0; k < count; k++) {
					if (frozen[k]) continue;
					const cut = deficit * weights[k] / weightSum;
					if (mainSizes[k] - cut <= minMains[k]) {
						reclaimed += mainSizes[k] - minMains[k];
						mainSizes[k] = minMains[k];
						frozen[k] = 1;
						unfrozen--;
						clampedAny = true;
					}
				}
				if (clampedAny) deficit = Math.max(0, deficit - reclaimed);
				else {
					for (let k = 0; k < count; k++) if (!frozen[k]) mainSizes[k] = Math.max(minMains[k], mainSizes[k] - deficit * weights[k] / weightSum);
					deficit = 0;
					break;
				}
			}
		}
	}
	let usedMain = gapTotal;
	for (let k = 0; k < count; k++) usedMain += mainSizes[k];
	const resolvedInnerMain = innerMain !== null && innerMain !== void 0 ? innerMain : usedMain;
	const resolvedInnerCross = innerCross !== null && innerCross !== void 0 ? innerCross : naturalCrossMax;
	const surplusMain = Math.max(0, resolvedInnerMain - usedMain);
	let mainCursor = padMainStart;
	let stepGap = gap;
	if (surplusMain > 0) {
		if (justify === "center") mainCursor += surplusMain * .5;
		else if (justify === "end") mainCursor += surplusMain;
		else if (justify === "between" && count > 1) stepGap = gap + surplusMain / (count - 1);
		else if (justify === "around") {
			const slot = surplusMain / count;
			mainCursor += slot * .5;
			stepGap = gap + slot;
		} else if (justify === "evenly") {
			const slot = surplusMain / (count + 1);
			mainCursor += slot;
			stepGap = gap + slot;
		}
	}
	for (let k = 0; k < count; k++) {
		var _it$alignSelf;
		const idx = activeIdx[k];
		const it = items[idx];
		const itemAlign = (_it$alignSelf = it.alignSelf) !== null && _it$alignSelf !== void 0 ? _it$alignSelf : align;
		const minC = isRow ? it.minH : it.minW;
		const maxC = isRow ? it.maxH : it.maxW;
		const rawC = isRow ? it.h : it.w;
		const crossSize = itemAlign === "stretch" ? clampSize(resolvedInnerCross, minC, maxC) : clampSize(rawC, minC, maxC);
		let crossPos = padCrossStart;
		if (itemAlign === "center") crossPos += (resolvedInnerCross - crossSize) * .5;
		else if (itemAlign === "end") crossPos += resolvedInnerCross - crossSize;
		const mPos = mainCursor;
		const mSize = mainSizes[k];
		mainCursor += mSize + stepGap;
		const mStart = snap(mPos);
		const mLen = Math.max(0, snap(mPos + mSize) - mStart);
		const cStart = snap(crossPos);
		const cLen = Math.max(0, snap(crossPos + crossSize) - cStart);
		if (isRow) rects[idx] = {
			x: mStart,
			y: cStart,
			w: mLen,
			h: cLen,
			visible: true
		};
		else rects[idx] = {
			x: cStart,
			y: mStart,
			w: cLen,
			h: mLen,
			visible: true
		};
	}
	const contentW = isRow ? usedMain : naturalCrossMax;
	const contentH = isRow ? naturalCrossMax : usedMain;
	const outW = fixedW !== null && fixedW !== void 0 ? fixedW : contentW + padL + padR;
	const outH = fixedH !== null && fixedH !== void 0 ? fixedH : contentH + padT + padB;
	return {
		w: snap(outW),
		h: snap(outH),
		contentW: snap(contentW),
		contentH: snap(contentH),
		rects
	};
}
/**
* Solve a multi-line wrapping flow (`columns` omitted) or fixed-column grid (`columns >= 1`)
* with crisp integer pixel snapping and `(row, col)` coordinates for 2D keyboard navigation.
*/
function computeWrapLayout(container, items) {
	var _container$gap2, _container$colGap, _container$rowGap, _container$align2, _container$justify2, _container$cellAlign;
	const baseGap = Math.max(0, Number.isFinite(container.gap) ? (_container$gap2 = container.gap) !== null && _container$gap2 !== void 0 ? _container$gap2 : 0 : 0);
	const colGap = Math.max(0, Number.isFinite(container.colGap) ? (_container$colGap = container.colGap) !== null && _container$colGap !== void 0 ? _container$colGap : baseGap : baseGap);
	const rowGap = Math.max(0, Number.isFinite(container.rowGap) ? (_container$rowGap = container.rowGap) !== null && _container$rowGap !== void 0 ? _container$rowGap : baseGap : baseGap);
	const [padT, padR, padB, padL] = resolvePadding(container.padding);
	const align = (_container$align2 = container.align) !== null && _container$align2 !== void 0 ? _container$align2 : "start";
	const justify = (_container$justify2 = container.justify) !== null && _container$justify2 !== void 0 ? _container$justify2 : "start";
	const cellAlign = (_container$cellAlign = container.cellAlign) !== null && _container$cellAlign !== void 0 ? _container$cellAlign : "stretch";
	const snap = container.round !== false ? Math.round : (v) => v;
	const fixedW = container.w != null && Number.isFinite(container.w) ? Math.max(0, container.w) : null;
	const fixedH = container.h != null && Number.isFinite(container.h) ? Math.max(0, container.h) : null;
	const cols = container.columns != null && Number.isFinite(container.columns) && container.columns >= 1 ? Math.floor(container.columns) : null;
	const cellW = container.cellW != null && Number.isFinite(container.cellW) ? Math.max(0, container.cellW) : null;
	const cellH = container.cellH != null && Number.isFinite(container.cellH) ? Math.max(0, container.cellH) : null;
	const innerW = fixedW != null ? Math.max(0, fixedW - padL - padR) : null;
	const rects = new Array(items.length);
	const activeIdx = [];
	for (let i = 0; i < items.length; i++) if (items[i].visible === false) rects[i] = {
		x: 0,
		y: 0,
		w: 0,
		h: 0,
		row: -1,
		col: -1,
		visible: false
	};
	else activeIdx.push(i);
	if (activeIdx.length === 0) return {
		w: snap(fixedW !== null && fixedW !== void 0 ? fixedW : padL + padR),
		h: snap(fixedH !== null && fixedH !== void 0 ? fixedH : padT + padB),
		contentW: 0,
		contentH: 0,
		rows: 0,
		colsPerRow: [],
		rects
	};
	const rows = [];
	let rowWidths = [];
	let rowHeights = [];
	if (cols !== null) {
		let unitW = cellW;
		if (unitW == null) {
			if (innerW != null) unitW = Math.max(0, (innerW - colGap * (cols - 1)) / cols);
			else {
				let maxUnit = 0;
				for (const idx of activeIdx) {
					var _it$colSpan;
					const it = items[idx];
					const span = it.fullRow ? cols : Math.max(1, Math.min(cols, Math.floor((_it$colSpan = it.colSpan) !== null && _it$colSpan !== void 0 ? _it$colSpan : 1)));
					const candidate = (Math.max(0, Number.isFinite(it.w) ? it.w : 0) - colGap * (span - 1)) / span;
					if (candidate > maxUnit) maxUnit = candidate;
				}
				unitW = maxUnit;
			}
		}
		let curRow = [];
		let colCursor = 0;
		const flushGridRow = () => {
			if (curRow.length === 0) return;
			let maxH = cellH !== null && cellH !== void 0 ? cellH : 0;
			let usedW = 0;
			for (let k = 0; k < curRow.length; k++) {
				usedW += curRow[k].slotW + (k > 0 ? colGap : 0);
				if (curRow[k].h > maxH) maxH = curRow[k].h;
			}
			rows.push(curRow);
			rowWidths.push(usedW);
			rowHeights.push(maxH);
			curRow = [];
			colCursor = 0;
		};
		for (const idx of activeIdx) {
			var _it$colSpan2;
			const it = items[idx];
			const span = it.fullRow ? cols : Math.max(1, Math.min(cols, Math.floor((_it$colSpan2 = it.colSpan) !== null && _it$colSpan2 !== void 0 ? _it$colSpan2 : 1)));
			if (curRow.length > 0 && (it.fullRow || colCursor + span > cols)) flushGridRow();
			const slotW = Math.max(0, unitW * span + colGap * (span - 1));
			const natW = Math.max(0, Number.isFinite(it.w) ? it.w : 0);
			const w = cellAlign === "stretch" || cellW != null ? slotW : Math.min(slotW, natW);
			const h = cellH !== null && cellH !== void 0 ? cellH : Math.max(0, Number.isFinite(it.h) ? it.h : 0);
			curRow.push({
				idx,
				col: colCursor,
				w,
				h,
				slotW
			});
			colCursor += span;
			if (it.fullRow || colCursor >= cols) flushGridRow();
		}
		flushGridRow();
	} else {
		let curRow = [];
		let curW = 0;
		let curH = 0;
		const flushFlowRow = () => {
			if (curRow.length === 0) return;
			rows.push(curRow);
			rowWidths.push(curW);
			rowHeights.push(curH);
			curRow = [];
			curW = 0;
			curH = 0;
		};
		for (const idx of activeIdx) {
			const it = items[idx];
			const itemW = it.fullRow && innerW != null ? innerW : cellW !== null && cellW !== void 0 ? cellW : Math.max(0, Number.isFinite(it.w) ? it.w : 0);
			const itemH = cellH !== null && cellH !== void 0 ? cellH : Math.max(0, Number.isFinite(it.h) ? it.h : 0);
			const nextW = curRow.length === 0 ? itemW : curW + colGap + itemW;
			if (curRow.length > 0 && (it.fullRow || innerW != null && nextW > innerW + 1e-6)) flushFlowRow();
			curRow.push({
				idx,
				col: curRow.length,
				w: itemW,
				h: itemH,
				slotW: itemW
			});
			curW = curRow.length === 1 ? itemW : curW + colGap + itemW;
			if (itemH > curH) curH = itemH;
			if (it.fullRow) flushFlowRow();
		}
		flushFlowRow();
	}
	let contentW = 0;
	let contentH = 0;
	for (let r = 0; r < rows.length; r++) {
		if (rowWidths[r] > contentW) contentW = rowWidths[r];
		contentH += rowHeights[r] + (r > 0 ? rowGap : 0);
	}
	const resolvedInnerW = innerW !== null && innerW !== void 0 ? innerW : contentW;
	const colsPerRow = new Array(rows.length);
	let yCursor = padT;
	for (let r = 0; r < rows.length; r++) {
		const rowEntries = rows[r];
		const rowW = rowWidths[r];
		const rowH = rowHeights[r];
		colsPerRow[r] = rowEntries.length;
		const surplus = Math.max(0, resolvedInnerW - rowW);
		let xCursor = padL;
		let stepGap = colGap;
		if (surplus > 0) {
			if (justify === "center") xCursor += surplus * .5;
			else if (justify === "end") xCursor += surplus;
			else if (justify === "between" && rowEntries.length > 1) stepGap = colGap + surplus / (rowEntries.length - 1);
		}
		for (let k = 0; k < rowEntries.length; k++) {
			const entry = rowEntries[k];
			const itemH = align === "stretch" ? rowH : entry.h;
			let itemY = yCursor;
			if (align === "center") itemY += (rowH - itemH) * .5;
			else if (align === "end") itemY += rowH - itemH;
			let itemX = xCursor;
			if (entry.slotW > entry.w) {
				if (cellAlign === "center") itemX += (entry.slotW - entry.w) * .5;
				else if (cellAlign === "end") itemX += entry.slotW - entry.w;
			}
			const x0 = snap(itemX);
			const y0 = snap(itemY);
			const w0 = Math.max(0, snap(itemX + entry.w) - x0);
			const h0 = Math.max(0, snap(itemY + itemH) - y0);
			rects[entry.idx] = {
				x: x0,
				y: y0,
				w: w0,
				h: h0,
				row: r,
				col: k,
				visible: true
			};
			xCursor += entry.slotW + stepGap;
		}
		yCursor += rowH + rowGap;
	}
	const outW = fixedW !== null && fixedW !== void 0 ? fixedW : contentW + padL + padR;
	const outH = fixedH !== null && fixedH !== void 0 ? fixedH : contentH + padT + padB;
	return {
		w: snap(outW),
		h: snap(outH),
		contentW: snap(contentW),
		contentH: snap(contentH),
		rows: rows.length,
		colsPerRow,
		rects
	};
}
function mixFlexRgb(rgbA, rgbB, t) {
	const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
	const inv = 1 - k;
	const r = Math.round((rgbA >>> 16 & 255) * inv + (rgbB >>> 16 & 255) * k) & 255;
	const g = Math.round((rgbA >>> 8 & 255) * inv + (rgbB >>> 8 & 255) * k) & 255;
	const b = Math.round((rgbA & 255) * inv + (rgbB & 255) * k) & 255;
	return r << 16 | g << 8 | b;
}
/**
* Solve an arbitrarily nested declarative `FlexNodeSpec` tree (2-pass bottom-up intrinsic sizing +
* top-down stretch/grow propagation) and flatten it into absolute `(x, y, w, h)` screen rectangles.
*/
function flattenFlexTree(root, originX = 0, originY = 0) {
	const intrinsicSizes = /* @__PURE__ */ new Map();
	const measure = (node) => {
		if (node.visible === false) {
			const zero = {
				w: 0,
				h: 0
			};
			intrinsicSizes.set(node, zero);
			return zero;
		}
		const children = node.children;
		let natW = node.w != null && Number.isFinite(node.w) ? Math.max(0, node.w) : 0;
		let natH = node.h != null && Number.isFinite(node.h) ? Math.max(0, node.h) : 0;
		if (children && children.length > 0) {
			const childItems = new Array(children.length);
			for (let i = 0; i < children.length; i++) {
				const ch = children[i];
				const m = measure(ch);
				childItems[i] = {
					w: m.w,
					h: m.h,
					basis: ch.basis,
					grow: ch.grow,
					shrink: ch.shrink,
					minW: ch.minW,
					maxW: ch.maxW,
					minH: ch.minH,
					maxH: ch.maxH,
					alignSelf: ch.alignSelf,
					visible: ch.visible
				};
			}
			const solved = computeFlexLayout({
				dir: node.dir,
				w: node.w,
				h: node.h,
				gap: node.gap,
				padding: node.padding,
				align: node.align,
				justify: node.justify,
				round: node.round
			}, childItems);
			natW = solved.w;
			natH = solved.h;
		} else if (node.w == null || node.h == null) {
			const [padT, padR, padB, padL] = resolvePadding(node.padding);
			let contentW = 0;
			let contentH = 0;
			if (node.icon) {
				var _node$icon$w, _node$icon$h;
				contentW = Math.max(contentW, (_node$icon$w = node.icon.w) !== null && _node$icon$w !== void 0 ? _node$icon$w : 24);
				contentH = Math.max(contentH, (_node$icon$h = node.icon.h) !== null && _node$icon$h !== void 0 ? _node$icon$h : 24);
			}
			if (node.text != null) {
				const str = typeof node.text === "string" ? node.text : node.text.content;
				contentW = Math.max(contentW, str.length * 8);
				contentH = Math.max(contentH, 16);
			}
			if (node.w == null) natW = contentW + padL + padR;
			if (node.h == null) natH = contentH + padT + padB;
		}
		const res = {
			w: clampSize(natW, node.minW, node.maxW),
			h: clampSize(natH, node.minH, node.maxH)
		};
		intrinsicSizes.set(node, res);
		return res;
	};
	const rootMeas = measure(root);
	const nodes = [];
	const byId = /* @__PURE__ */ new Map();
	const emitAndLayout = (node, x, y, w, h, depth) => {
		var _node$id, _ref, _node$trackId;
		if (node.visible === false) return;
		const flat = {
			id: (_node$id = node.id) !== null && _node$id !== void 0 ? _node$id : null,
			trackId: (_ref = (_node$trackId = node.trackId) !== null && _node$trackId !== void 0 ? _node$trackId : node.id) !== null && _ref !== void 0 ? _ref : null,
			x,
			y,
			w,
			h,
			depth,
			visible: true,
			spec: node
		};
		nodes.push(flat);
		if (flat.id) byId.set(flat.id, flat);
		const children = node.children;
		if (!children || children.length === 0) return;
		const childItems = new Array(children.length);
		for (let i = 0; i < children.length; i++) {
			var _intrinsicSizes$get;
			const ch = children[i];
			const m = (_intrinsicSizes$get = intrinsicSizes.get(ch)) !== null && _intrinsicSizes$get !== void 0 ? _intrinsicSizes$get : {
				w: 0,
				h: 0
			};
			childItems[i] = {
				w: m.w,
				h: m.h,
				basis: ch.basis,
				grow: ch.grow,
				shrink: ch.shrink,
				minW: ch.minW,
				maxW: ch.maxW,
				minH: ch.minH,
				maxH: ch.maxH,
				alignSelf: ch.alignSelf,
				visible: ch.visible
			};
		}
		const solved = computeFlexLayout({
			dir: node.dir,
			w,
			h,
			gap: node.gap,
			padding: node.padding,
			align: node.align,
			justify: node.justify,
			round: node.round
		}, childItems);
		for (let i = 0; i < children.length; i++) {
			const ch = children[i];
			const r = solved.rects[i];
			if (!r || !r.visible) continue;
			emitAndLayout(ch, x + r.x, y + r.y, r.w, r.h, depth + 1);
		}
	};
	emitAndLayout(root, originX, originY, rootMeas.w, rootMeas.h, 0);
	return {
		width: rootMeas.w,
		height: rootMeas.h,
		nodes,
		byId
	};
}
/**
* Flatten a nested `FlexNodeSpec` tree into a single GPU-instanced `ShapeBatch` for all panel
* backgrounds/borders + pooled `TextObject`s / `ImageObject`s + `trackId` hit regions!
*/
function mountFlexUi(scene, initialRoot, options = {}) {
	var _options$x, _options$y, _options$scrollFactor, _options$depth, _options$clickTrigger;
	let rootSpec = initialRoot;
	let origX = (_options$x = options.x) !== null && _options$x !== void 0 ? _options$x : 0;
	let origY = (_options$y = options.y) !== null && _options$y !== void 0 ? _options$y : 0;
	const container = scene.add.container(0, 0);
	const sf = (_options$scrollFactor = options.scrollFactor) !== null && _options$scrollFactor !== void 0 ? _options$scrollFactor : 0;
	container.setScrollFactor(sf, sf);
	container.setDepth((_options$depth = options.depth) !== null && _options$depth !== void 0 ? _options$depth : 6e5);
	if (options.trackId) container.trackId = options.trackId;
	const shapeBatch = scene.make.shapeBatch(32);
	shapeBatch.setOrigin(0, 0);
	shapeBatch.zIndex = 0;
	container.add(shapeBatch);
	let cap = 32;
	let pX = new Float32Array(cap);
	let pY = new Float32Array(cap);
	let pW = new Float32Array(cap);
	let pH = new Float32Array(cap);
	let pR = new Float32Array(cap);
	let pFc = new Uint32Array(cap);
	let pFa = new Float32Array(cap);
	let pBc = new Uint32Array(cap);
	let pBa = new Float32Array(cap);
	let pBw = new Float32Array(cap);
	const textPool = [];
	const iconPool = [];
	const trackPool = [];
	let currentTree = {
		width: 0,
		height: 0,
		nodes: [],
		byId: /* @__PURE__ */ new Map()
	};
	const ensurePanelCap = (needed) => {
		if (needed <= cap) return;
		while (cap < needed) cap *= 2;
		pX = new Float32Array(cap);
		pY = new Float32Array(cap);
		pW = new Float32Array(cap);
		pH = new Float32Array(cap);
		pR = new Float32Array(cap);
		pFc = new Uint32Array(cap);
		pFa = new Float32Array(cap);
		pBc = new Uint32Array(cap);
		pBa = new Float32Array(cap);
		pBw = new Float32Array(cap);
		shapeBatch.maxCount = cap;
	};
	let pointerX = 0;
	let pointerY = 0;
	let pointerInside = false;
	let pointerDown = false;
	let pointerSource = "mouse";
	let pressCaptureKey = null;
	let hoveredKey = null;
	let pressedKey = null;
	const nodeStates = /* @__PURE__ */ new Map();
	const isInteractiveNode = (sp) => sp.role === "button" || typeof sp.onClick === "function" || sp.states !== void 0 || sp.disabled !== void 0;
	const keyOfNode = (n, idx) => {
		var _ref2, _n$id;
		return (_ref2 = (_n$id = n.id) !== null && _n$id !== void 0 ? _n$id : n.trackId) !== null && _ref2 !== void 0 ? _ref2 : `__flex_${idx}`;
	};
	const isAllowedBySurface = (surfaceId) => {
		if (options.canInteract && !options.canInteract()) return false;
		const scSurf = scene === null || scene === void 0 ? void 0 : scene.surfaces;
		if (scSurf && typeof scSurf.isBlocked === "function") {
			if (surfaceId) return !scSurf.isBlocked(surfaceId);
			if (sf !== 0 && typeof scSurf.isWorldBlocked === "function") return !scSurf.isWorldBlocked();
		}
		return true;
	};
	const resolveStateForNode = (n, idx, hitNode) => {
		const sp = n.spec;
		if (!isInteractiveNode(sp)) return null;
		if (sp.disabled) return "disabled";
		if (!isAllowedBySurface(sp.surface)) return "normal";
		const key = keyOfNode(n, idx);
		const isHit = hitNode === n;
		if (pointerDown && pressCaptureKey !== null) {
			if (pressCaptureKey === key && isHit) return "pressed";
			return "normal";
		}
		if (isHit && pointerSource !== "touch") return "hover";
		return "normal";
	};
	const hitTestInteractive = (x, y) => {
		if (!container.visible) return null;
		const nodes = currentTree.nodes;
		for (let i = nodes.length - 1; i >= 0; i--) {
			const n = nodes[i];
			if (!n.visible || n.w <= 0 || n.h <= 0) continue;
			if (!isInteractiveNode(n.spec)) continue;
			if (!isAllowedBySurface(n.spec.surface)) continue;
			if (x >= n.x && x <= n.x + n.w && y >= n.y && y <= n.y + n.h) return n;
		}
		return null;
	};
	const applyTree = (tree) => {
		currentTree = tree;
		const nodes = tree.nodes;
		let panelCount = 0;
		for (let i = 0; i < nodes.length; i++) if (nodes[i].spec.panel) panelCount++;
		ensurePanelCap(Math.max(1, panelCount));
		const hitNode = pointerInside ? hitTestInteractive(pointerX, pointerY) : null;
		let nextHoveredId = null;
		let nextPressedId = null;
		let pi = 0;
		let ti = 0;
		let ii = 0;
		let ki = 0;
		for (let i = 0; i < nodes.length; i++) {
			var _sp$states, _sp$states2, _sp$states3, _ov$offsetX, _ov$offsetY, _sp$role, _sp$cursor, _sp$cursor2;
			const n = nodes[i];
			const sp = n.spec;
			const key = keyOfNode(n, i);
			const state = resolveStateForNode(n, i, hitNode);
			if (state !== null) {
				var _nodeStates$get, _n$id2;
				const prev = (_nodeStates$get = nodeStates.get(key)) !== null && _nodeStates$get !== void 0 ? _nodeStates$get : "normal";
				if (prev !== state) {
					var _sp$onStateChange;
					nodeStates.set(key, state);
					(_sp$onStateChange = sp.onStateChange) === null || _sp$onStateChange === void 0 || _sp$onStateChange.call(sp, state, prev, n);
				} else if (!nodeStates.has(key)) nodeStates.set(key, state);
				const pubId = (_n$id2 = n.id) !== null && _n$id2 !== void 0 ? _n$id2 : n.trackId;
				if (state === "pressed") {
					nextPressedId = pubId;
					if (pointerSource !== "touch") nextHoveredId = pubId;
				} else if (state === "hover") nextHoveredId = pubId;
			}
			const auto = sp.autoStyle !== false && isInteractiveNode(sp);
			const ov = state === "hover" ? (_sp$states = sp.states) === null || _sp$states === void 0 ? void 0 : _sp$states.hover : state === "pressed" ? (_sp$states2 = sp.states) === null || _sp$states2 === void 0 ? void 0 : _sp$states2.pressed : state === "disabled" ? (_sp$states3 = sp.states) === null || _sp$states3 === void 0 ? void 0 : _sp$states3.disabled : void 0;
			const dx = (_ov$offsetX = ov === null || ov === void 0 ? void 0 : ov.offsetX) !== null && _ov$offsetX !== void 0 ? _ov$offsetX : 0;
			const dy = (_ov$offsetY = ov === null || ov === void 0 ? void 0 : ov.offsetY) !== null && _ov$offsetY !== void 0 ? _ov$offsetY : state === "pressed" && auto ? 1.5 : 0;
			if (sp.panel && n.w > 0 && n.h > 0) {
				var _pnl$fillColor, _pnl$fillAlpha, _pnl$borderColor, _pnl$borderWidth, _pnl$borderAlpha, _ov$fillColor, _ov$fillAlpha, _ov$borderWidth, _ov$borderColor, _ov$borderAlpha, _ref3, _ov$radius;
				const pnl = sp.panel;
				const baseFill = (_pnl$fillColor = pnl.fillColor) !== null && _pnl$fillColor !== void 0 ? _pnl$fillColor : 1976635;
				const baseFillA = (_pnl$fillAlpha = pnl.fillAlpha) !== null && _pnl$fillAlpha !== void 0 ? _pnl$fillAlpha : 1;
				const baseBorderC = (_pnl$borderColor = pnl.borderColor) !== null && _pnl$borderColor !== void 0 ? _pnl$borderColor : 0xffffff;
				const baseBorderW = (_pnl$borderWidth = pnl.borderWidth) !== null && _pnl$borderWidth !== void 0 ? _pnl$borderWidth : 0;
				const baseBorderA = (_pnl$borderAlpha = pnl.borderAlpha) !== null && _pnl$borderAlpha !== void 0 ? _pnl$borderAlpha : baseBorderW ? 1 : 0;
				let effFill = (_ov$fillColor = ov === null || ov === void 0 ? void 0 : ov.fillColor) !== null && _ov$fillColor !== void 0 ? _ov$fillColor : baseFill;
				let effFillA = (_ov$fillAlpha = ov === null || ov === void 0 ? void 0 : ov.fillAlpha) !== null && _ov$fillAlpha !== void 0 ? _ov$fillAlpha : baseFillA;
				if ((ov === null || ov === void 0 ? void 0 : ov.fillColor) === void 0 && auto) {
					if (state === "hover") effFill = mixFlexRgb(baseFill, 0xffffff, .16);
					else if (state === "pressed") effFill = mixFlexRgb(baseFill, 0, .14);
				}
				if ((ov === null || ov === void 0 ? void 0 : ov.fillAlpha) === void 0 && auto && state === "disabled") effFillA = baseFillA * .58;
				const effBorderW = (_ov$borderWidth = ov === null || ov === void 0 ? void 0 : ov.borderWidth) !== null && _ov$borderWidth !== void 0 ? _ov$borderWidth : baseBorderW;
				const effBorderC = (_ov$borderColor = ov === null || ov === void 0 ? void 0 : ov.borderColor) !== null && _ov$borderColor !== void 0 ? _ov$borderColor : baseBorderC;
				const effBorderA = (_ov$borderAlpha = ov === null || ov === void 0 ? void 0 : ov.borderAlpha) !== null && _ov$borderAlpha !== void 0 ? _ov$borderAlpha : state === "disabled" && auto ? baseBorderA * .58 : (ov === null || ov === void 0 ? void 0 : ov.borderWidth) !== void 0 && pnl.borderAlpha === void 0 ? effBorderW > 0 ? 1 : 0 : baseBorderA;
				pX[pi] = n.x + dx;
				pY[pi] = n.y + dy;
				pW[pi] = n.w;
				pH[pi] = n.h;
				pR[pi] = (_ref3 = (_ov$radius = ov === null || ov === void 0 ? void 0 : ov.radius) !== null && _ov$radius !== void 0 ? _ov$radius : pnl.radius) !== null && _ref3 !== void 0 ? _ref3 : 0;
				pFc[pi] = effFill;
				pFa[pi] = effFillA;
				pBc[pi] = effBorderC;
				pBa[pi] = effBorderA;
				pBw[pi] = effBorderW;
				pi++;
			}
			if (sp.icon && n.w > 0 && n.h > 0) {
				var _ic$w, _ic$h, _ic$alpha, _ov$iconAlpha, _ov$iconTint;
				const ic = sp.icon;
				let img = iconPool[ii];
				if (!img) {
					img = scene.make.image(0, 0, ic.texture, ic.frame);
					img.zIndex = 1;
					container.add(img);
					iconPool.push(img);
				} else img.setTexture(ic.texture, ic.frame);
				const iw = (_ic$w = ic.w) !== null && _ic$w !== void 0 ? _ic$w : n.w;
				const ih = (_ic$h = ic.h) !== null && _ic$h !== void 0 ? _ic$h : n.h;
				img.visible = true;
				const baseIconA = (_ic$alpha = ic.alpha) !== null && _ic$alpha !== void 0 ? _ic$alpha : 1;
				img.alpha = (_ov$iconAlpha = ov === null || ov === void 0 ? void 0 : ov.iconAlpha) !== null && _ov$iconAlpha !== void 0 ? _ov$iconAlpha : state === "disabled" && auto ? baseIconA * .58 : baseIconA;
				img.setOrigin(.5, .5);
				img.setDisplaySize(iw, ih);
				const effTint = (_ov$iconTint = ov === null || ov === void 0 ? void 0 : ov.iconTint) !== null && _ov$iconTint !== void 0 ? _ov$iconTint : ic.tint;
				if (effTint !== void 0) img.setTint(effTint);
				img.x = n.x + n.w * .5 + dx;
				img.y = n.y + n.h * .5 + dy;
				img.trackId = null;
				ii++;
			}
			if (sp.text != null && n.w > 0 && n.h > 0) {
				var _tSpec$style, _tSpec$align, _tSpec$vAlign, _tSpec$offsetX, _tSpec$offsetY;
				const tSpec = typeof sp.text === "string" ? { content: sp.text } : sp.text;
				const mergedStyle = (ov === null || ov === void 0 ? void 0 : ov.textColor) !== void 0 ? {
					...(_tSpec$style = tSpec.style) !== null && _tSpec$style !== void 0 ? _tSpec$style : {},
					color: ov.textColor
				} : tSpec.style;
				let txt = textPool[ti];
				if (!txt) {
					txt = scene.make.text(0, 0, tSpec.content, mergedStyle);
					txt.zIndex = 2;
					container.add(txt);
					textPool.push(txt);
				} else {
					if (mergedStyle && typeof txt.setStyle === "function") txt.setStyle(mergedStyle);
					txt.setText(tSpec.content);
				}
				txt.visible = true;
				txt.alpha = state === "disabled" && auto ? .58 : 1;
				const hAlign = (_tSpec$align = tSpec.align) !== null && _tSpec$align !== void 0 ? _tSpec$align : "center";
				const vAlign = (_tSpec$vAlign = tSpec.vAlign) !== null && _tSpec$vAlign !== void 0 ? _tSpec$vAlign : "center";
				const ox = hAlign === "left" ? 0 : hAlign === "right" ? 1 : .5;
				const oy = vAlign === "top" ? 0 : vAlign === "bottom" ? 1 : .5;
				txt.setOrigin(ox, oy);
				const [padT, padR, padB, padL] = resolvePadding(sp.padding);
				const baseX = hAlign === "left" ? n.x + padL : hAlign === "right" ? n.x + n.w - padR : n.x + n.w * .5;
				const baseY = vAlign === "top" ? n.y + padT : vAlign === "bottom" ? n.y + n.h - padB : n.y + n.h * .5;
				txt.x = Math.round(baseX + ((_tSpec$offsetX = tSpec.offsetX) !== null && _tSpec$offsetX !== void 0 ? _tSpec$offsetX : 0) + dx);
				txt.y = Math.round(baseY + ((_tSpec$offsetY = tSpec.offsetY) !== null && _tSpec$offsetY !== void 0 ? _tSpec$offsetY : 0) + dy);
				txt.trackId = null;
				ti++;
			}
			const isBtn = isInteractiveNode(sp);
			const resolvedRole = (_sp$role = sp.role) !== null && _sp$role !== void 0 ? _sp$role : isBtn ? "button" : null;
			const resolvedCursor = sp.disabled ? (_sp$cursor = sp.cursor) !== null && _sp$cursor !== void 0 ? _sp$cursor : "not-allowed" : (_sp$cursor2 = sp.cursor) !== null && _sp$cursor2 !== void 0 ? _sp$cursor2 : isBtn ? "pointer" : null;
			if ((n.trackId || resolvedRole || sp.alt || sp.tooltip != null || resolvedCursor != null) && typeof scene.make.rectangle === "function" && n.w > 0 && n.h > 0) {
				var _sp$alt, _sp$surface;
				let hit = trackPool[ki];
				if (!hit) {
					hit = scene.make.rectangle(n.x, n.y, n.w, n.h, 0, 0);
					hit.setOrigin(0, 0);
					container.add(hit);
					trackPool.push(hit);
				}
				hit.visible = true;
				hit.x = n.x;
				hit.y = n.y;
				hit.width = n.w;
				hit.height = n.h;
				hit.trackId = n.trackId;
				hit.role = resolvedRole;
				hit.alt = (_sp$alt = sp.alt) !== null && _sp$alt !== void 0 ? _sp$alt : null;
				hit.surface = (_sp$surface = sp.surface) !== null && _sp$surface !== void 0 ? _sp$surface : null;
				hit.cursor = resolvedCursor;
				hit.interactionState = state;
				hit.button = isBtn ? {
					disabled: Boolean(sp.disabled),
					focusRing: sp.focusRing !== false
				} : null;
				if (typeof hit.setTooltip === "function") {
					var _sp$tooltip;
					hit.setTooltip((_sp$tooltip = sp.tooltip) !== null && _sp$tooltip !== void 0 ? _sp$tooltip : null);
				} else {
					var _sp$tooltip2;
					hit.tooltip = (_sp$tooltip2 = sp.tooltip) !== null && _sp$tooltip2 !== void 0 ? _sp$tooltip2 : null;
				}
				ki++;
			}
		}
		hoveredKey = nextHoveredId;
		pressedKey = nextPressedId;
		for (let j = ti; j < textPool.length; j++) textPool[j].visible = false;
		for (let j = ii; j < iconPool.length; j++) iconPool[j].visible = false;
		for (let j = ki; j < trackPool.length; j++) {
			trackPool[j].visible = false;
			trackPool[j].trackId = null;
			trackPool[j].role = null;
			trackPool[j].alt = null;
			trackPool[j].surface = null;
			trackPool[j].tooltip = null;
			trackPool[j].cursor = null;
			trackPool[j].interactionState = null;
			trackPool[j].button = null;
		}
		shapeBatch.setColumns({
			count: pi,
			x: pX,
			y: pY,
			width: pW,
			height: pH,
			radius: pR,
			fillColor: pFc,
			fillAlpha: pFa,
			borderColor: pBc,
			borderAlpha: pBa,
			borderWidth: pBw
		});
		const curLayer = scene === null || scene === void 0 ? void 0 : scene._cursorLayer;
		if (curLayer && typeof curLayer.sync === "function") curLayer.sync();
	};
	const hitTest = (x, y, interactiveOnly = false) => {
		if (!container.visible) return null;
		const nodes = currentTree.nodes;
		for (let i = nodes.length - 1; i >= 0; i--) {
			const n = nodes[i];
			if (!n.visible || n.w <= 0 || n.h <= 0) continue;
			if (interactiveOnly && (typeof n.spec.onClick !== "function" || n.spec.disabled)) continue;
			if (x >= n.x && x <= n.x + n.w && y >= n.y && y <= n.y + n.h) return n;
		}
		return null;
	};
	const dispatchClick = (x, y, button = 0) => {
		if (!container.visible) return false;
		if (options.canInteract && !options.canInteract()) return false;
		const hit = hitTest(x, y, true);
		if (!hit || hit.spec.disabled || typeof hit.spec.onClick !== "function") return false;
		if (!isAllowedBySurface(hit.spec.surface)) return false;
		hit.spec.onClick(hit, {
			x,
			y,
			button
		});
		return true;
	};
	const toLogical = (p) => {
		var _sc$cameras, _p$x, _p$y;
		const sc = scene;
		const cam = sc === null || sc === void 0 || (_sc$cameras = sc.cameras) === null || _sc$cameras === void 0 ? void 0 : _sc$cameras.main;
		const scale = sc === null || sc === void 0 ? void 0 : sc.scale;
		const rx = (_p$x = p === null || p === void 0 ? void 0 : p.x) !== null && _p$x !== void 0 ? _p$x : 0;
		const ry = (_p$y = p === null || p === void 0 ? void 0 : p.y) !== null && _p$y !== void 0 ? _p$y : 0;
		if (sf !== 0 && cam && typeof cam.screenToWorld === "function") {
			const wpt = cam.screenToWorld(rx, ry);
			return {
				x: wpt.x,
				y: wpt.y
			};
		}
		const dpr = typeof (cam === null || cam === void 0 ? void 0 : cam.dpr) === "number" && Number.isFinite(cam.dpr) && cam.dpr > 0 ? cam.dpr : typeof (scale === null || scale === void 0 ? void 0 : scale.logicalWidth) === "number" && scale.logicalWidth > 0 && typeof (scale === null || scale === void 0 ? void 0 : scale.width) === "number" && scale.width > 0 ? scale.width / scale.logicalWidth : typeof (sc === null || sc === void 0 ? void 0 : sc.dpr) === "number" && Number.isFinite(sc.dpr) && sc.dpr > 0 ? sc.dpr : 1;
		return {
			x: rx / dpr,
			y: ry / dpr
		};
	};
	const classifyPointerSource = (p) => {
		var _p$event, _p$event2, _p$event3, _p$event4;
		if ((p === null || p === void 0 ? void 0 : p.wasTouch) || (p === null || p === void 0 || (_p$event = p.event) === null || _p$event === void 0 ? void 0 : _p$event.pointerType) === "touch" || (p === null || p === void 0 || (_p$event2 = p.event) === null || _p$event2 === void 0 ? void 0 : _p$event2.source) === "touch") return "touch";
		if ((p === null || p === void 0 || (_p$event3 = p.event) === null || _p$event3 === void 0 ? void 0 : _p$event3.pointerType) === "gamepad" || (p === null || p === void 0 || (_p$event4 = p.event) === null || _p$event4 === void 0 ? void 0 : _p$event4.source) === "gamepad") return "gamepad";
		return "mouse";
	};
	const clickTrigger = (_options$clickTrigger = options.clickTrigger) !== null && _options$clickTrigger !== void 0 ? _options$clickTrigger : "down";
	const onPointerMove = (p) => {
		const src = classifyPointerSource(p);
		const pt = toLogical(p);
		pointerX = pt.x;
		pointerY = pt.y;
		pointerSource = src;
		pointerInside = src !== "touch" || pointerDown;
		applyTree(currentTree);
	};
	const onPointerDown = (p) => {
		var _ref4, _p$button, _p$event5;
		const src = classifyPointerSource(p);
		const pt = toLogical(p);
		const btn = (_ref4 = (_p$button = p === null || p === void 0 ? void 0 : p.button) !== null && _p$button !== void 0 ? _p$button : p === null || p === void 0 || (_p$event5 = p.event) === null || _p$event5 === void 0 ? void 0 : _p$event5.button) !== null && _ref4 !== void 0 ? _ref4 : 0;
		pointerX = pt.x;
		pointerY = pt.y;
		pointerSource = src;
		pointerInside = true;
		if (btn !== 0) return;
		pointerDown = true;
		const hit = hitTestInteractive(pt.x, pt.y);
		if (hit && !hit.spec.disabled) {
			const idx = currentTree.nodes.indexOf(hit);
			pressCaptureKey = keyOfNode(hit, idx >= 0 ? idx : 0);
		} else pressCaptureKey = null;
		applyTree(currentTree);
		if (clickTrigger === "down" && hit && !hit.spec.disabled) dispatchClick(pt.x, pt.y, btn);
	};
	const handlePointerRelease = (p, outside) => {
		var _ref5, _p$button2, _p$event6;
		const src = classifyPointerSource(p);
		const pt = toLogical(p);
		const btn = (_ref5 = (_p$button2 = p === null || p === void 0 ? void 0 : p.button) !== null && _p$button2 !== void 0 ? _p$button2 : p === null || p === void 0 || (_p$event6 = p.event) === null || _p$event6 === void 0 ? void 0 : _p$event6.button) !== null && _ref5 !== void 0 ? _ref5 : 0;
		pointerX = pt.x;
		pointerY = pt.y;
		pointerSource = src;
		const captured = pressCaptureKey;
		pointerDown = false;
		pressCaptureKey = null;
		if (src === "touch" || outside) pointerInside = false;
		const hit = outside ? null : hitTestInteractive(pt.x, pt.y);
		applyTree(currentTree);
		if (btn === 0 && clickTrigger !== "down" && captured !== null && hit && !hit.spec.disabled) {
			const idx = currentTree.nodes.indexOf(hit);
			if (keyOfNode(hit, idx >= 0 ? idx : 0) === captured && typeof hit.spec.onClick === "function") hit.spec.onClick(hit, {
				x: pt.x,
				y: pt.y,
				button: btn
			});
		}
	};
	const onPointerUp = (p) => handlePointerRelease(p, false);
	const onPointerUpOutside = (p) => handlePointerRelease(p, true);
	const onGameOut = () => {
		pointerInside = false;
		pointerDown = false;
		pressCaptureKey = null;
		applyTree(currentTree);
	};
	if (options.interactive !== false && scene.input) {
		scene.input.on("pointermove", onPointerMove);
		scene.input.on("pointerdown", onPointerDown);
		scene.input.on("pointerup", onPointerUp);
		scene.input.on("pointerupoutside", onPointerUpOutside);
		scene.input.on("gameout", onGameOut);
	}
	const relayout = (nextRoot = rootSpec, nextX = origX, nextY = origY) => {
		rootSpec = nextRoot;
		origX = nextX;
		origY = nextY;
		const tree = flattenFlexTree(rootSpec, origX, origY);
		applyTree(tree);
		return tree;
	};
	relayout(initialRoot, origX, origY);
	return {
		container,
		get tree() {
			return currentTree;
		},
		get hoveredId() {
			return hoveredKey;
		},
		get pressedId() {
			return pressedKey;
		},
		rectOf: (id) => currentTree.byId.get(id),
		stateOf: (id) => {
			if (nodeStates.has(id)) return nodeStates.get(id);
			const nodes = currentTree.nodes;
			for (let i = 0; i < nodes.length; i++) {
				const n = nodes[i];
				if (n.id === id || n.trackId === id) {
					var _nodeStates$get2;
					return (_nodeStates$get2 = nodeStates.get(keyOfNode(n, i))) !== null && _nodeStates$get2 !== void 0 ? _nodeStates$get2 : null;
				}
			}
			return null;
		},
		hitTest,
		setPointer: (x, y, source = "mouse") => {
			pointerX = x;
			pointerY = y;
			pointerSource = source;
			pointerInside = source !== "touch" || pointerDown;
			applyTree(currentTree);
		},
		clearPointer: () => {
			pointerInside = false;
			pointerDown = false;
			pressCaptureKey = null;
			applyTree(currentTree);
		},
		dispatchClick,
		relayout,
		destroy: () => {
			if (options.interactive !== false && scene.input) {
				scene.input.off("pointermove", onPointerMove);
				scene.input.off("pointerdown", onPointerDown);
				scene.input.off("pointerup", onPointerUp);
				scene.input.off("pointerupoutside", onPointerUpOutside);
				scene.input.off("gameout", onGameOut);
			}
			container.destroy(true);
		}
	};
}
export { computeFlexLayout, computeWrapLayout, flattenFlexTree, mountFlexUi, resolvePadding };
