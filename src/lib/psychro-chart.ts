import { niceTicks, type Bounds, type Pt } from './chart';
import { satAt, wAtRH, wFromWetBulb, CP_AIR, T_MAX, T_MIN, type PsySatRow } from './psychrometrics';

/**
 * Psychrometric chart: x = dry-bulb temperature (°C), y = humidity ratio W (kg vapour / kg dry air).
 * Every curve is generated from the same 1 °C saturated-water rows and ideal-gas relations the lookup uses.
 */
export interface PsyCurve {
	kind: 'sat' | 'rh' | 'enthalpy' | 'wetbulb';
	label?: string;
	points: Pt[];
}

export interface PsyChartModel {
	curves: PsyCurve[];
	standard: Bounds;
	full: Bounds;
}

export interface PsyMarker {
	label: string;
	T_C: number;
	W: number;
}

const TS = (() => {
	const a: number[] = [T_MIN];
	for (let t = 1; t <= T_MAX; t++) a.push(t);
	return a;
})();

export function buildPsychroModel(table: readonly PsySatRow[], P_kPa: number): PsyChartModel {
	const wSat = (T: number) => wAtRH(table, T, 1, P_kPa);
	const curves: PsyCurve[] = [];
	curves.push({ kind: 'sat', points: TS.map((T) => ({ x: T, y: wSat(T) })) });
	for (let rh = 10; rh <= 90; rh += 10) {
		curves.push({ kind: 'rh', label: `${rh}%`, points: TS.map((T) => ({ x: T, y: wAtRH(table, T, rh / 100, P_kPa) })) });
	}
	// Constant enthalpy: W = (h - cp T) / hg(T), from the saturation curve down to W = 0.
	for (let h = 10; h <= 130; h += 10) {
		const pts: Pt[] = [];
		for (let T = T_MIN; T <= T_MAX + 1e-9; T += 0.5) {
			const W = (h - CP_AIR * T) / satAt(table, T).hg;
			if (W >= 0 && W <= wSat(T) + 1e-12) pts.push({ x: T, y: W });
		}
		if (pts.length >= 2) curves.push({ kind: 'enthalpy', label: `h=${h}`, points: pts });
	}
	// Constant wet-bulb: from the saturation point (T = Twb) towards drier air.
	for (let Twb = 0; Twb <= 30; Twb += 5) {
		const t0 = Math.max(Twb, T_MIN);
		const pts: Pt[] = [];
		for (let T = t0; T <= T_MAX + 1e-9; T += 0.5) {
			const W = wFromWetBulb(table, T, t0, P_kPa);
			if (W < 0) break;
			pts.push({ x: T, y: W });
		}
		if (pts.length >= 2) curves.push({ kind: 'wetbulb', label: `${Twb}°`, points: pts });
	}
	return {
		curves,
		standard: { xmin: 0, xmax: 50, ymin: 0, ymax: 0.03 },
		full: { xmin: 0, xmax: T_MAX, ymin: 0, ymax: Math.ceil(wSat(T_MAX) * 100) / 100 },
	};
}

const M = { left: 64, right: 20, top: 16, bottom: 48 };

export interface PsyRenderOptions {
	bounds: Bounds;
	markers: PsyMarker[];
	/** Pairs of marker indices to join with a line (process paths). */
	joins?: [number, number][];
	width?: number;
	height?: number;
}

export interface PsyGeometry {
	svg: string;
	toData: (px: number, py: number) => Pt;
	bounds: Bounds;
}

export function renderPsychroChart(model: PsyChartModel, opts: PsyRenderOptions): PsyGeometry {
	const W = opts.width ?? 760;
	const H = opts.height ?? 460;
	const pw = W - M.left - M.right;
	const ph = H - M.top - M.bottom;
	const { xmin, xmax, ymin, ymax } = opts.bounds;
	const fx = (x: number) => M.left + ((x - xmin) / (xmax - xmin)) * pw;
	const fy = (y: number) => M.top + ph - ((y - ymin) / (ymax - ymin)) * ph;
	const toData = (px: number, py: number): Pt => ({
		x: xmin + ((px - M.left) / pw) * (xmax - xmin),
		y: ymin + ((M.top + ph - py) / ph) * (ymax - ymin),
	});
	const fmt = (v: number) => String(parseFloat(v.toPrecision(6)));
	const xt = niceTicks(xmin, xmax);
	const yt = niceTicks(ymin, ymax);
	const p: string[] = [];
	p.push(`<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" class="w-full h-auto" aria-label="Psychrometric chart with the looked-up state marked">`);
	p.push(`<defs><clipPath id="psy-clip"><rect x="${M.left}" y="${M.top}" width="${pw}" height="${ph}"/></clipPath></defs>`);
	p.push(`<rect x="${M.left}" y="${M.top}" width="${pw}" height="${ph}" fill="var(--color-surface-alt)" stroke="var(--color-border)"/>`);
	for (const v of xt) {
		p.push(`<line x1="${fx(v)}" y1="${M.top}" x2="${fx(v)}" y2="${M.top + ph}" stroke="var(--color-border)"/>`);
		p.push(`<text x="${fx(v)}" y="${M.top + ph + 16}" text-anchor="middle" font-size="11" fill="var(--color-text-muted)" font-family="monospace">${fmt(v)}</text>`);
	}
	for (const v of yt) {
		p.push(`<line x1="${M.left}" y1="${fy(v)}" x2="${M.left + pw}" y2="${fy(v)}" stroke="var(--color-border)"/>`);
		p.push(`<text x="${M.left - 6}" y="${fy(v) + 4}" text-anchor="end" font-size="11" fill="var(--color-text-muted)" font-family="monospace">${fmt(v)}</text>`);
	}
	p.push(`<text x="${M.left + pw / 2}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--color-text)">dry-bulb temperature T  (°C)</text>`);
	p.push(`<text transform="translate(14 ${M.top + ph / 2}) rotate(-90)" text-anchor="middle" font-size="12" fill="var(--color-text)">humidity ratio W  (kg/kg dry air)</text>`);
	p.push('<g clip-path="url(#psy-clip)">');
	const labels: string[] = [];
	const placed: Pt[] = [];
	const inside = (q: Pt) => q.x >= xmin && q.x <= xmax && q.y >= ymin && q.y <= ymax;
	const tryLabel = (q: Pt, text: string, color: string, dx = 3, dy = -3) => {
		const lx = fx(q.x) + dx;
		const ly = fy(q.y) + dy;
		if (!inside(q) || lx > M.left + pw - 34 || ly < M.top + 10 || ly > M.top + ph - 2) return false;
		if (placed.some((o) => Math.abs(o.x - lx) < 34 && Math.abs(o.y - ly) < 10)) return false;
		placed.push({ x: lx, y: ly });
		labels.push(`<text x="${lx}" y="${ly}" font-size="10" fill="${color}" font-family="monospace">${text}</text>`);
		return true;
	};
	for (const c of model.curves) {
		const d = c.points.map((q, i) => `${i === 0 ? 'M' : 'L'}${fx(q.x).toFixed(1)} ${fy(q.y).toFixed(1)}`).join(' ');
		if (c.kind === 'sat') {
			p.push(`<path d="${d}" fill="none" stroke="var(--color-primary)" stroke-width="2.2"/>`);
		} else if (c.kind === 'rh') {
			p.push(`<path d="${d}" fill="none" stroke="var(--color-primary)" stroke-width="1" stroke-opacity="0.55"/>`);
			for (let i = c.points.length - 1; i >= 0; i -= 1) {
				const q = c.points[i];
				if (inside(q) && tryLabel(q, c.label!, 'var(--color-primary)', -26, -3)) break;
			}
		} else if (c.kind === 'enthalpy') {
			p.push(`<path d="${d}" fill="none" stroke="var(--color-text-muted)" stroke-width="1" stroke-opacity="0.7" stroke-dasharray="2 3"/>`);
			// label where the line meets the saturation curve
			for (let i = 0; i < c.points.length; i++) {
				const q = c.points[i];
				if (inside(q) && tryLabel(q, c.label!, 'var(--color-text-muted)', 3, -4)) break;
			}
		} else {
			p.push(`<path d="${d}" fill="none" stroke="var(--color-accent)" stroke-width="1" stroke-opacity="0.5" stroke-dasharray="6 3"/>`);
			// label near the dry end of the line (W about 0.003), where the lines are well separated from the h labels
			for (let i = c.points.length - 1; i >= 0; i--) {
				const q = c.points[i];
				if (q.y >= 0.003 && inside(q) && tryLabel(q, c.label!, 'var(--color-accent)', 4, 10)) break;
			}
		}
	}
	p.push(...labels);
	const mk = opts.markers;
	for (const [a, b] of opts.joins ?? []) {
		if (!mk[a] || !mk[b]) continue;
		p.push(`<line x1="${fx(mk[a].T_C)}" y1="${fy(mk[a].W)}" x2="${fx(mk[b].T_C)}" y2="${fy(mk[b].W)}" stroke="var(--color-accent)" stroke-width="1.8" stroke-dasharray="5 4"/>`);
	}
	for (const m of mk) {
		const cx = fx(m.T_C);
		const cy = fy(m.W);
		p.push(`<circle cx="${cx}" cy="${cy}" r="6" fill="var(--color-accent)" stroke="var(--color-surface)" stroke-width="2"/>`);
		const right = cx < M.left + pw * 0.75;
		p.push(`<text x="${right ? cx + 10 : cx - 10}" y="${cy - 8}" text-anchor="${right ? 'start' : 'end'}" font-size="12" font-weight="600" fill="var(--color-accent)">${m.label}</text>`);
	}
	p.push('</g></svg>');
	return { svg: p.join(''), toData, bounds: opts.bounds };
}
