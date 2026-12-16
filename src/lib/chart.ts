import type { SatTempRow, SuperheatedBlock } from './interpolation';

/**
 * Educational property-chart model built ONLY from the shipped table rows.
 *   'hs' - Mollier chart: x = s, y = h (used for steam)
 *   'ph' - pressure-enthalpy chart: x = h, y = P (log scale; used for refrigerants)
 *   'ts' - temperature-entropy diagram: x = s, y = T (all fluids)
 * The chart shows where a looked-up state sits; values are read from the tables, never from the chart.
 */
export type ChartKind = 'hs' | 'ph' | 'ts';
export type ChartView = 'full' | 'region';

export interface Pt {
	x: number;
	y: number;
}

export interface Curve {
	kind: 'dome' | 'isobar' | 'isotherm' | 'quality' | 'isentrope';
	label?: string;
	points: Pt[];
}

export interface Bounds {
	xmin: number;
	xmax: number;
	ymin: number;
	ymax: number;
}

export interface ChartModel {
	kind: ChartKind;
	xLabel: string;
	yLabel: string;
	yLog: boolean;
	curves: Curve[];
	full: Bounds;
	region: Bounds | null;
}

export interface StatePoint {
	label: string;
	P_MPa: number;
	h_kJkg: number;
	s_kJkgK: number;
	/** Temperature in °C; needed only for the T-s diagram. */
	T_C?: number;
}

export function statePointXY(kind: ChartKind, p: StatePoint): Pt {
	if (kind === 'ts') return { x: p.s_kJkgK, y: p.T_C ?? NaN };
	return kind === 'hs' ? { x: p.s_kJkgK, y: p.h_kJkg } : { x: p.h_kJkg, y: p.P_MPa };
}

/**
 * Line of constant entropy on a P-h chart, traced only through the shipped rows:
 * in the two-phase region as a quality mixture of the saturated rows (h = hf + x*hfg with x = (s-sf)/(sg-sf)),
 * in the vapour region by linear interpolation of h along each superheated pressure column.
 */
export function isentropePoints(
	s: number,
	satTemp: readonly SatTempRow[],
	superheated: readonly SuperheatedBlock[],
	hCap = Infinity
): Pt[] {
	const pts: Pt[] = [];
	for (const r of satTemp) {
		if (s >= r.sf_kJkgK && s <= r.sg_kJkgK && r.sg_kJkgK > r.sf_kJkgK) {
			const x = (s - r.sf_kJkgK) / (r.sg_kJkgK - r.sf_kJkgK);
			pts.push({ x: r.hf_kJkg + x * (r.hg_kJkg - r.hf_kJkg), y: r.P_sat_MPa });
		}
	}
	for (const b of superheated) {
		for (let i = 0; i + 1 < b.rows.length; i++) {
			const a = b.rows[i];
			const c = b.rows[i + 1];
			if (c.s_kJkgK !== a.s_kJkgK && (a.s_kJkgK - s) * (c.s_kJkgK - s) <= 0) {
				const f = (s - a.s_kJkgK) / (c.s_kJkgK - a.s_kJkgK);
				pts.push({ x: a.h_kJkg + f * (c.h_kJkg - a.h_kJkg), y: b.P_MPa });
				break;
			}
		}
	}
	pts.sort((p, q) => p.y - q.y);
	return pts.filter((p) => p.x <= hCap);
}

function pickEvenly<T>(items: T[], count: number): T[] {
	if (items.length <= count) return items;
	const out: T[] = [];
	for (let i = 0; i < count; i++) out.push(items[Math.round((i * (items.length - 1)) / (count - 1))]);
	return Array.from(new Set(out));
}

/** Select ~count pressures spread evenly in log P. */
function pickBlocksLog(blocks: SuperheatedBlock[], count: number): SuperheatedBlock[] {
	if (blocks.length <= count) return blocks;
	const lo = Math.log(blocks[0].P_MPa);
	const hi = Math.log(blocks[blocks.length - 1].P_MPa);
	const chosen = new Set<SuperheatedBlock>();
	for (let i = 0; i < count; i++) {
		const target = lo + ((hi - lo) * i) / (count - 1);
		let best = blocks[0];
		for (const b of blocks) if (Math.abs(Math.log(b.P_MPa) - target) < Math.abs(Math.log(best.P_MPa) - target)) best = b;
		chosen.add(best);
	}
	return [...chosen].sort((a, b) => a.P_MPa - b.P_MPa);
}

function extent(points: Pt[]): Bounds {
	let xmin = Infinity;
	let xmax = -Infinity;
	let ymin = Infinity;
	let ymax = -Infinity;
	for (const p of points) {
		xmin = Math.min(xmin, p.x);
		xmax = Math.max(xmax, p.x);
		ymin = Math.min(ymin, p.y);
		ymax = Math.max(ymax, p.y);
	}
	return { xmin, xmax, ymin, ymax };
}

export function buildChartModel(
	kind: ChartKind,
	satTemp: readonly SatTempRow[],
	superheated: readonly SuperheatedBlock[]
): ChartModel {
	const liquid = satTemp.map((r) =>
		kind === 'hs' ? { x: r.sf_kJkgK, y: r.hf_kJkg } : kind === 'ts' ? { x: r.sf_kJkgK, y: r.T_C } : { x: r.hf_kJkg, y: r.P_sat_MPa }
	);
	const vapor = satTemp.map((r) =>
		kind === 'hs' ? { x: r.sg_kJkgK, y: r.hg_kJkg } : kind === 'ts' ? { x: r.sg_kJkgK, y: r.T_C } : { x: r.hg_kJkg, y: r.P_sat_MPa }
	);
	const dome: Curve = { kind: 'dome', points: [...liquid, ...vapor.slice().reverse()] };
	const hgMax = Math.max(...satTemp.map((r) => r.hg_kJkg));
	const hCap = hgMax * 1.3;

	const curves: Curve[] = [dome];

	if (kind === 'hs' || kind === 'ts') {
		for (const b of pickBlocksLog([...superheated], 9)) {
			const pts = b.rows.filter((r) => r.h_kJkg <= hCap).map((r) => ({ x: r.s_kJkgK, y: kind === 'hs' ? r.h_kJkg : r.T_C }));
			if (pts.length >= 2) curves.push({ kind: 'isobar', label: `${b.P_MPa} MPa`, points: pts });
		}
	} else {
		// Isotherms: use the grid temperatures that appear in most pressure blocks.
		const counts = new Map<number, number>();
		for (const b of superheated) for (const r of b.rows) counts.set(r.T_C, (counts.get(r.T_C) ?? 0) + 1);
		const common = [...counts.entries()]
			.filter(([, c]) => c >= Math.max(4, superheated.length * 0.5))
			.map(([t]) => t)
			.sort((a, b) => a - b);
		for (const T of pickEvenly(common, 8)) {
			const pts: Pt[] = [];
			for (const b of superheated) {
				const row = b.rows.find((r) => r.T_C === T);
				if (row && row.h_kJkg <= hCap) pts.push({ x: row.h_kJkg, y: b.P_MPa });
			}
			if (pts.length >= 2) curves.push({ kind: 'isotherm', label: `${T}°C`, points: pts });
		}
	}

	const all = curves.flatMap((c) => c.points);
	const full = extent(all);

	// Constant-quality lines inside the dome: x-fraction mixture of the saturated liquid and vapor table rows.
	for (const q of [0.2, 0.4, 0.6, 0.8]) {
		const pts = satTemp.map((r) =>
			kind === 'hs'
				? { x: r.sf_kJkgK + q * (r.sg_kJkgK - r.sf_kJkgK), y: r.hf_kJkg + q * (r.hg_kJkg - r.hf_kJkg) }
				: kind === 'ts'
					? { x: r.sf_kJkgK + q * (r.sg_kJkgK - r.sf_kJkgK), y: r.T_C }
					: { x: r.hf_kJkg + q * (r.hg_kJkg - r.hf_kJkg), y: r.P_sat_MPa }
		);
		curves.push({ kind: 'quality', label: `x=${q}`, points: pts });
	}

	// Constant-entropy lines (P-h chart only; on h-s and T-s charts they are simply vertical grid lines).
	if (kind === 'ph') {
		const sAll = superheated
			.flatMap((b) => b.rows.filter((r) => r.h_kJkg <= hCap).map((r) => r.s_kJkgK))
			.sort((a, b) => a - b);
		if (sAll.length > 10) {
			const q = (f: number) => sAll[Math.floor(f * (sAll.length - 1))];
			const wanted = new Set<number>();
			for (const f of [0.1, 0.25, 0.4, 0.55, 0.7, 0.85]) wanted.add(Math.round(q(f) * 100) / 100);
			for (const sv of [...wanted].sort((a, b) => a - b)) {
				const pts = isentropePoints(sv, satTemp, superheated, hCap);
				if (pts.length >= 3) curves.push({ kind: 'isentrope', label: `s=${sv.toFixed(2)}`, points: pts });
			}
		}
	}
	let region: Bounds | null = null;
	if (kind === 'hs') {
		const sgMin = Math.min(...satTemp.map((r) => r.sg_kJkgK));
		// Superheated region: the part of the Mollier chart used for turbine/boiler problems.
		if (sgMin > 2 && hgMax > 2000) {
			region = { xmin: Math.floor(sgMin * 0.9), xmax: full.xmax, ymin: Math.round(hgMax * 0.6), ymax: full.ymax };
		}
	}
	return {
		kind,
		xLabel: kind === 'hs' || kind === 'ts' ? 's  (kJ/kg·K)' : 'h  (kJ/kg)',
		yLabel: kind === 'hs' ? 'h  (kJ/kg)' : kind === 'ts' ? 'T  (°C)' : 'P  (MPa, log scale)',
		yLog: kind === 'ph',
		curves,
		full,
		region,
	};
}

/** Does a state lie inside the region view? (used to choose the default view) */
export function insideBounds(b: Bounds, p: Pt): boolean {
	return p.x >= b.xmin && p.x <= b.xmax && p.y >= b.ymin && p.y <= b.ymax;
}

export function niceTicks(min: number, max: number, target = 6): number[] {
	const span = max - min;
	if (!(span > 0)) return [min];
	const raw = span / target;
	const mag = Math.pow(10, Math.floor(Math.log10(raw)));
	const norm = raw / mag;
	const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
	const out: number[] = [];
	for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
	return out;
}

export function logTicks(min: number, max: number): number[] {
	const out: number[] = [];
	for (let e = Math.floor(Math.log10(min)); e <= Math.ceil(Math.log10(max)); e++) {
		for (const m of [1, 2, 5]) {
			const v = m * Math.pow(10, e);
			if (v >= min * 0.9999 && v <= max * 1.0001) out.push(v);
		}
	}
	return out;
}

function fmtTick(v: number): string {
	if (v !== 0 && Math.abs(v) < 0.01) return v.toExponential(0);
	return String(parseFloat(v.toPrecision(6)));
}

export interface RenderOptions {
	bounds: Bounds;
	points: StatePoint[];
	width?: number;
	height?: number;
	/** Use `bounds` exactly (no padding, no widening to fit the states): for a zoomed or panned view. */
	exact?: boolean;
}

export interface ChartGeometry {
	toData: (px: number, py: number) => Pt;
	svg: string;
	/** The data bounds actually drawn (after padding / widening). */
	bounds: Bounds;
}

const M = { left: 64, right: 20, top: 16, bottom: 48 };

export function renderChart(model: ChartModel, opts: RenderOptions): ChartGeometry {
	const W = opts.width ?? 760;
	const H = opts.height ?? 460;
	const pw = W - M.left - M.right;
	const ph = H - M.top - M.bottom;

	// Expand bounds so every plotted state is visible, with a little padding.
	const statePts = opts.points.map((p) => statePointXY(model.kind, p));
	let { xmin, xmax, ymin, ymax } = opts.bounds;
	if (!opts.exact) {
		for (const p of statePts) {
			if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
			xmin = Math.min(xmin, p.x);
			xmax = Math.max(xmax, p.x);
			ymin = Math.min(ymin, p.y);
			ymax = Math.max(ymax, p.y);
		}
		const padX = (xmax - xmin) * 0.03;
		xmin -= padX;
		xmax += padX;
		if (model.yLog) {
			ymin = ymin / 1.15;
			ymax = ymax * 1.15;
		} else {
			const padY = (ymax - ymin) * 0.03;
			ymin -= padY;
			ymax += padY;
		}
	}

	const fx = (x: number) => M.left + ((x - xmin) / (xmax - xmin)) * pw;
	const fy = model.yLog
		? (y: number) => M.top + ph - ((Math.log(y) - Math.log(ymin)) / (Math.log(ymax) - Math.log(ymin))) * ph
		: (y: number) => M.top + ph - ((y - ymin) / (ymax - ymin)) * ph;
	const toData = (px: number, py: number): Pt => {
		const x = xmin + ((px - M.left) / pw) * (xmax - xmin);
		const t = (M.top + ph - py) / ph;
		const y = model.yLog ? Math.exp(Math.log(ymin) + t * (Math.log(ymax) - Math.log(ymin))) : ymin + t * (ymax - ymin);
		return { x, y };
	};

	const xt = niceTicks(xmin, xmax);
	let yt = model.yLog ? logTicks(ymin, ymax) : niceTicks(ymin, ymax);
	if (model.yLog && yt.length < 3) yt = niceTicks(ymin, ymax); // zoomed in far enough that 1-2-5 ticks run out

	const parts: string[] = [];
	parts.push(`<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" class="w-full h-auto" aria-label="Property chart with the looked-up state marked">`);
	parts.push(`<defs><clipPath id="chart-clip"><rect x="${M.left}" y="${M.top}" width="${pw}" height="${ph}"/></clipPath></defs>`);
	parts.push(`<rect x="${M.left}" y="${M.top}" width="${pw}" height="${ph}" fill="var(--color-surface-alt)" stroke="var(--color-border)"/>`);

	for (const v of xt) {
		const x = fx(v);
		parts.push(`<line x1="${x}" y1="${M.top}" x2="${x}" y2="${M.top + ph}" stroke="var(--color-border)" stroke-width="1"/>`);
		parts.push(`<text x="${x}" y="${M.top + ph + 16}" text-anchor="middle" font-size="11" fill="var(--color-text-muted)" font-family="monospace">${fmtTick(v)}</text>`);
	}
	for (const v of yt) {
		const y = fy(v);
		parts.push(`<line x1="${M.left}" y1="${y}" x2="${M.left + pw}" y2="${y}" stroke="var(--color-border)" stroke-width="1"/>`);
		parts.push(`<text x="${M.left - 6}" y="${y + 4}" text-anchor="end" font-size="11" fill="var(--color-text-muted)" font-family="monospace">${fmtTick(v)}</text>`);
	}
	parts.push(`<text x="${M.left + pw / 2}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--color-text)">${model.xLabel}</text>`);
	parts.push(`<text transform="translate(14 ${M.top + ph / 2}) rotate(-90)" text-anchor="middle" font-size="12" fill="var(--color-text)">${model.yLabel}</text>`);

	parts.push('<g clip-path="url(#chart-clip)">');
	const labels: string[] = [];
	const placed: Pt[] = [];
	for (const c of model.curves) {
		const d = c.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${fx(p.x).toFixed(1)} ${fy(p.y).toFixed(1)}`).join(' ');
		if (c.kind === 'dome') {
			parts.push(`<path d="${d}" fill="${model.kind === 'hs' ? 'none' : 'var(--color-primary)'}" fill-opacity="0.08" stroke="var(--color-primary)" stroke-width="2.2"/>`);
		} else if (c.kind === 'quality') {
			parts.push(`<path d="${d}" fill="none" stroke="var(--color-primary)" stroke-width="1" stroke-opacity="0.55" stroke-dasharray="4 3"/>`);
			// label near the middle of the line, inside the dome
			const mid = c.points[Math.min(6, c.points.length - 1)];
			if (mid.x >= xmin && mid.x <= xmax && mid.y >= ymin && mid.y <= ymax) {
				labels.push(`<text x="${fx(mid.x) + 3}" y="${fy(mid.y) - 3}" font-size="10" fill="var(--color-primary)" font-family="monospace">${c.label}</text>`);
			}
		} else if (c.kind === 'isentrope') {
			parts.push(`<path d="${d}" fill="none" stroke="var(--color-accent)" stroke-width="1.2" stroke-opacity="0.55" stroke-dasharray="1 3" stroke-linecap="round"/>`);
			// label somewhere along the line, trying the middle first so neighbouring labels spread out
			const n = c.points.length;
			for (const f of [0.55, 0.45, 0.65, 0.35, 0.75, 0.25, 0.85, 0.15, 0.95, 0.05]) {
				const p = c.points[Math.min(n - 1, Math.round(f * (n - 1)))];
				const lx = fx(p.x) + 3;
				const ly = fy(p.y) - 3;
				if (p.x < xmin || p.x > xmax || p.y < ymin || p.y > ymax || lx > M.left + pw - 40 || ly < M.top + 12) continue;
				if (placed.some((q) => Math.abs(q.x - lx) < 40 && Math.abs(q.y - ly) < 11)) continue;
				placed.push({ x: lx, y: ly });
				labels.push(`<text x="${lx}" y="${ly}" font-size="10" fill="var(--color-accent)" font-family="monospace">${c.label}</text>`);
				break;
			}
		} else {
			parts.push(`<path d="${d}" fill="none" stroke="var(--color-text-muted)" stroke-width="1" stroke-opacity="0.8"/>`);
			// label at the last point that is inside the plot
			for (let i = c.points.length - 1; i >= 0; i--) {
				const p = c.points[i];
				if (p.x >= xmin && p.x <= xmax && p.y >= ymin && p.y <= ymax) {
					const lx = Math.min(fx(p.x) + 3, M.left + pw - 40);
					const ly = fy(p.y) - 3;
					// skip a label that would sit on top of one already placed
					if (!placed.some((q) => Math.abs(q.x - lx) < 48 && Math.abs(q.y - ly) < 12)) {
						placed.push({ x: lx, y: ly });
						labels.push(`<text x="${lx}" y="${ly}" font-size="10" fill="var(--color-text-muted)" font-family="monospace">${c.label}</text>`);
					}
					break;
				}
			}
		}
	}
	parts.push(...labels);

	if (opts.points.length === 2 && statePts.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))) {
		const [a, b] = statePts;
		parts.push(`<line x1="${fx(a.x)}" y1="${fy(a.y)}" x2="${fx(b.x)}" y2="${fy(b.y)}" stroke="var(--color-accent)" stroke-width="1.6" stroke-dasharray="5 4"/>`);
	}
	opts.points.forEach((p, i) => {
		const xy = statePts[i];
		if (!Number.isFinite(xy.x) || !Number.isFinite(xy.y)) return;
		const cx = fx(xy.x);
		const cy = fy(xy.y);
		parts.push(`<circle cx="${cx}" cy="${cy}" r="6" fill="var(--color-accent)" stroke="var(--color-surface)" stroke-width="2"/>`);
		const right = cx < M.left + pw * 0.75;
		parts.push(`<text x="${right ? cx + 10 : cx - 10}" y="${cy - 8}" text-anchor="${right ? 'start' : 'end'}" font-size="12" font-weight="600" fill="var(--color-accent)">${p.label}</text>`);
	});
	parts.push('</g></svg>');

	return { toData, svg: parts.join(''), bounds: { xmin, xmax, ymin, ymax } };
}
