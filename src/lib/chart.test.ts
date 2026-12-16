import { describe, it, expect } from 'vitest';
import { buildChartModel, renderChart, niceTicks, logTicks, statePointXY } from './chart';
import steamSat from '../data/water/sat-temp.json';
import steamSh from '../data/water/superheated.json';
import co2Sat from '../data/co2/sat-temp.json';
import co2Sh from '../data/co2/superheated.json';
import type { SatTempRow, SuperheatedBlock } from './interpolation';

describe('chart model', () => {
	it('steam h-s: dome closes at the critical point and has isobars', () => {
		const m = buildChartModel('hs', steamSat as SatTempRow[], steamSh as SuperheatedBlock[]);
		const dome = m.curves[0].points;
		expect(dome.length).toBe(2 * steamSat.length);
		// liquid and vapour branches meet near the critical point (s ~ 4.41, h ~ 2084)
		const last = steamSat[steamSat.length - 1] as SatTempRow;
		expect(Math.abs(last.sf_kJkgK - last.sg_kJkgK)).toBeLessThan(0.02);
		expect(m.curves.filter((c) => c.kind === 'isobar').length).toBeGreaterThanOrEqual(6);
		expect(m.region).not.toBeNull();
	});
	it('co2 P-h: log axis, isotherms built from shared grid temperatures', () => {
		const m = buildChartModel('ph', co2Sat as SatTempRow[], co2Sh as SuperheatedBlock[]);
		expect(m.yLog).toBe(true);
		expect(m.curves.filter((c) => c.kind === 'isotherm').length).toBeGreaterThanOrEqual(5);
		for (const c of m.curves.filter((c) => c.kind === 'isotherm')) {
			const ps = c.points.map((p) => p.y);
			expect(ps).toEqual([...ps].sort((a, b) => a - b));
		}
	});
	it('renders an SVG with the marker; point maps to the right coordinates', () => {
		const m = buildChartModel('hs', steamSat as SatTempRow[], steamSh as SuperheatedBlock[]);
		const pt = { label: 'State', P_MPa: 1, h_kJkg: 3000, s_kJkgK: 7 };
		expect(statePointXY('hs', pt)).toEqual({ x: 7, y: 3000 });
		const geo = renderChart(m, { bounds: m.region!, points: [pt] });
		expect(geo.svg).toContain('<circle');
		expect(geo.svg).toContain('State');
		// inverse mapping of the marker pixel returns the data point
		const cx = Number(/<circle cx="([\d.]+)" cy="([\d.]+)"/.exec(geo.svg)![1]);
		const cy = Number(/<circle cx="([\d.]+)" cy="([\d.]+)"/.exec(geo.svg)![2]);
		const back = geo.toData(cx, cy);
		expect(back.x).toBeCloseTo(7, 6);
		expect(back.y).toBeCloseTo(3000, 4);
	});
	it('ticks are sensible', () => {
		expect(niceTicks(0, 10)).toContain(4);
		expect(logTicks(0.05, 12)).toEqual(expect.arrayContaining([0.1, 1, 10]));
	});
	it('quality lines are mixtures of the saturated liquid and vapor rows', () => {
		const m = buildChartModel('hs', steamSat as SatTempRow[], steamSh as SuperheatedBlock[]);
		const q = m.curves.filter((c) => c.kind === 'quality');
		expect(q.length).toBe(4);
		const r = steamSat[10] as SatTempRow;
		const half = q.find((c) => c.label === 'x=0.4')!.points[10];
		expect(half.y).toBeCloseTo(r.hf_kJkg + 0.4 * (r.hg_kJkg - r.hf_kJkg), 9);
		expect(half.x).toBeCloseTo(r.sf_kJkgK + 0.4 * (r.sg_kJkgK - r.sf_kJkgK), 9);
	});
});

import r134Sat from '../data/r134a/sat-temp.json';
import r134Sh from '../data/r134a/superheated.json';
import { isentropePoints } from './chart';

describe('T-s diagram, isentropes, exact bounds', () => {
	it('T-s dome uses the tabulated temperatures; quality lines are mixtures in s', () => {
		const m = buildChartModel('ts', steamSat as SatTempRow[], steamSh as SuperheatedBlock[]);
		expect(m.yLabel).toContain('T');
		const dome = m.curves[0].points;
		expect(dome[0]).toEqual({ x: (steamSat[0] as SatTempRow).sf_kJkgK, y: (steamSat[0] as SatTempRow).T_C });
		const r = steamSat[10] as SatTempRow;
		const q = m.curves.find((c) => c.label === 'x=0.6')!.points[10];
		expect(q.y).toBe(r.T_C);
		expect(q.x).toBeCloseTo(r.sf_kJkgK + 0.6 * (r.sg_kJkgK - r.sf_kJkgK), 9);
		expect(m.curves.filter((c) => c.kind === 'isobar').length).toBeGreaterThanOrEqual(6);
	});
	it('isentropes (P-h only): ascending in P, constant s along superheated crossings', () => {
		const m = buildChartModel('ph', r134Sat as SatTempRow[], r134Sh as SuperheatedBlock[]);
		const iso = m.curves.filter((c) => c.kind === 'isentrope');
		expect(iso.length).toBeGreaterThanOrEqual(4);
		for (const c of iso) {
			const ps = c.points.map((p) => p.y);
			expect(ps).toEqual([...ps].sort((a, b) => a - b));
		}
		expect(buildChartModel('hs', steamSat as SatTempRow[], steamSh as SuperheatedBlock[]).curves.some((c) => c.kind === 'isentrope')).toBe(false);
		// a vapour-region point: h at P = block pressure reproduces s when read back from that block
		const blocks = r134Sh as SuperheatedBlock[];
		const b = blocks[blocks.length - 1];
		const mid = b.rows[4];
		const pts = isentropePoints(mid.s_kJkgK, r134Sat as SatTempRow[], blocks);
		const at = pts.find((p) => p.y === b.P_MPa)!;
		expect(at.x).toBeCloseTo(mid.h_kJkg, 6);
	});
	it('exact bounds are used untouched (zoom/pan) and returned', () => {
		const m = buildChartModel('hs', steamSat as SatTempRow[], steamSh as SuperheatedBlock[]);
		const b = { xmin: 6, xmax: 8, ymin: 2800, ymax: 3500 };
		const geo = renderChart(m, { bounds: b, points: [{ label: 'S', P_MPa: 1, h_kJkg: 100, s_kJkgK: 1 }], exact: true });
		expect(geo.bounds).toEqual(b);
		const loose = renderChart(m, { bounds: b, points: [{ label: 'S', P_MPa: 1, h_kJkg: 100, s_kJkgK: 1 }] });
		expect(loose.bounds.ymin).toBeLessThan(200);
	});
	it('a T-s state without T is skipped, not drawn at NaN', () => {
		const m = buildChartModel('ts', steamSat as SatTempRow[], steamSh as SuperheatedBlock[]);
		const geo = renderChart(m, { bounds: m.full, points: [{ label: 'NoT', P_MPa: 1, h_kJkg: 3000, s_kJkgK: 7 }] });
		expect(geo.svg).not.toContain('NaN');
		expect(geo.svg).not.toContain('NoT');
	});
});
