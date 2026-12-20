import { describe, it, expect } from 'vitest';
import tableRaw from '../data/psychrometrics/sat-water-1c.json';
import steamSat from '../data/water/sat-temp.json';
import ref from './psychro-reference.json';
import { psyState, satAt, tSatAt, wAtRH, PsyError, type PsySatRow } from './psychrometrics';

const table = tableRaw as PsySatRow[];

describe('saturated-water table for psychrometrics', () => {
	it('agrees with the shipped steam table at the shared temperatures (P within 0.02 %, h within 0.1 kJ/kg)', () => {
		for (const r of steamSat) {
			if (r.T_C < 0.01 || r.T_C > 60) continue;
			const a = table.find((q) => q.T_C === r.T_C)!;
			expect(a).toBeDefined();
			expect(Math.abs(a.P_sat_kPa / (r.P_sat_MPa * 1000) - 1)).toBeLessThan(2e-4);
			expect(Math.abs(a.hg_kJkg - r.hg_kJkg)).toBeLessThan(0.1);
			expect(Math.abs(a.hf_kJkg - r.hf_kJkg)).toBeLessThan(0.1);
		}
	});
	it('NIST WebBook-style anchors (IAPWS-95): Psat(25 C) = 3.1699 kPa, Psat(50 C) = 12.352 kPa, hg(25 C) = 2546.5', () => {
		expect(satAt(table, 25).Pg_kPa).toBeCloseTo(3.1699, 3);
		expect(satAt(table, 50).Pg_kPa).toBeCloseTo(12.352, 2);
		expect(satAt(table, 25).hg).toBeCloseTo(2546.5, 0);
	});
	it('is strictly increasing in T and P', () => {
		for (let i = 1; i < table.length; i++) {
			expect(table[i].T_C).toBeGreaterThan(table[i - 1].T_C);
			expect(table[i].P_sat_kPa).toBeGreaterThan(table[i - 1].P_sat_kPa);
			expect(table[i].hg_kJkg).toBeGreaterThan(table[i - 1].hg_kJkg);
		}
	});
});

describe('moist-air state vs an independent humid-air implementation (CoolProp HAPropsSI, ASHRAE real-gas)', () => {
	// The tool uses the ideal-gas mixture model taught in textbooks, so small, systematic differences are expected.
	const valid = (ref as any[]).filter((q) => q.Tdp > 0.5 && q.Twb > 0.5);
	it('T + RH -> W within 0.8 %, h within 2.5 kJ/kg, v within 0.06 %, Tdp and Twb within 0.06 K', () => {
		expect(valid.length).toBeGreaterThan(40);
		for (const r of valid) {
			const s = psyState(table, r.T, r.P_kPa, 'RH', r.RH);
			expect(Math.abs(s.W / r.W - 1)).toBeLessThan(0.008);
			expect(Math.abs(s.h_kJkgDa - r.h)).toBeLessThan(2.5);
			expect(Math.abs(s.v_m3kgDa / r.v - 1)).toBeLessThan(6e-4);
			expect(Math.abs(s.Tdp_C - r.Tdp)).toBeLessThan(0.06);
			expect(Math.abs(s.Twb_C - r.Twb)).toBeLessThan(0.06);
		}
	});
	it('reproduces the hand calculation for 30 C, 50 % RH, 101.325 kPa (Pg = 4.2469 kPa, Pv = 2.1235 kPa, W = 0.622 Pv/(P - Pv))', () => {
		const s = psyState(table, 30, 101.325, 'RH', 50);
		expect(s.W).toBeCloseTo(0.013314, 5);
		expect(s.h_kJkgDa).toBeCloseTo(64.2, 0);
		expect(s.Tdp_C).toBeCloseTo(18.4, 0);
		expect(s.Twb_C).toBeCloseTo(22.0, 0);
	});
});

describe('every input combination describes the same state', () => {
	const base = psyState(table, 28, 101.325, 'RH', 60);
	it('RH, W, Tdp, Twb and h inputs round-trip', () => {
		const cases: [Parameters<typeof psyState>[3], number][] = [
			['W', base.W],
			['Tdp', base.Tdp_C],
			['Twb', base.Twb_C],
			['h', base.h_kJkgDa],
		];
		for (const [k, v] of cases) {
			const s = psyState(table, 28, 101.325, k, v);
			expect(s.RH * 100).toBeCloseTo(60, 2);
			expect(s.W).toBeCloseTo(base.W, 6);
		}
	});
	it('saturated air has Tdp = Twb = T', () => {
		const s = psyState(table, 20, 101.325, 'RH', 100);
		expect(s.Tdp_C).toBeCloseTo(20, 6);
		expect(s.Twb_C).toBeCloseTo(20, 4);
	});
});

describe('guards', () => {
	it('rejects supersaturation, impossible wet bulb, out-of-range inputs', () => {
		expect(() => psyState(table, 20, 101.325, 'W', 0.05)).toThrow(PsyError);
		expect(() => psyState(table, 20, 101.325, 'Twb', 25)).toThrow(PsyError);
		expect(() => psyState(table, 20, 101.325, 'Tdp', 25)).toThrow(PsyError);
		expect(() => psyState(table, 70, 101.325, 'RH', 50)).toThrow(PsyError);
		expect(() => psyState(table, 20, 150, 'RH', 50)).toThrow(PsyError);
		expect(() => psyState(table, 20, 101.325, 'RH', 120)).toThrow(PsyError);
	});
	it('inverse saturation lookup is consistent', () => {
		expect(tSatAt(table, satAt(table, 33.3).Pg_kPa).T_C).toBeCloseTo(33.3, 1);
		expect(wAtRH(table, 25, 1, 101.325)).toBeGreaterThan(wAtRH(table, 25, 0.5, 101.325));
	});
});

import { buildPsychroModel, renderPsychroChart } from './psychro-chart';

describe('psychrometric chart model', () => {
	it('builds saturation, RH, enthalpy and wet-bulb curves from the same table', () => {
		const m = buildPsychroModel(table, 101.325);
		expect(m.curves.filter((c) => c.kind === 'rh').length).toBe(9);
		expect(m.curves.filter((c) => c.kind === 'enthalpy').length).toBeGreaterThan(8);
		expect(m.curves.filter((c) => c.kind === 'wetbulb').length).toBeGreaterThan(4);
		const sat = m.curves[0].points;
		expect(sat[25].y).toBeCloseTo(psyState(table, sat[25].x, 101.325, 'RH', 100).W, 12);
	});
	it('enthalpy and wet-bulb lines are lines of constant h / Twb', () => {
		const m = buildPsychroModel(table, 101.325);
		const h50 = m.curves.find((c) => c.label === 'h=50')!;
		for (const q of h50.points.filter((_, i) => i % 7 === 0)) expect(psyState(table, q.x, 101.325, 'W', q.y).h_kJkgDa).toBeCloseTo(50, 6);
		const w20 = m.curves.find((c) => c.kind === 'wetbulb' && c.label === '20°')!;
		for (const q of w20.points.filter((_, i) => i % 9 === 0)) expect(psyState(table, q.x, 101.325, 'W', q.y).Twb_C).toBeCloseTo(20, 3);
	});
	it('renders the marker at the right place and returns the exact bounds', () => {
		const m = buildPsychroModel(table, 101.325);
		const s = psyState(table, 30, 101.325, 'RH', 50);
		const geo = renderPsychroChart(m, { bounds: m.standard, markers: [{ label: 'State', T_C: s.T_C, W: s.W }] });
		expect(geo.bounds).toEqual(m.standard);
		const c = /<circle cx="([\d.]+)" cy="([\d.]+)"/.exec(geo.svg)!;
		const back = geo.toData(Number(c[1]), Number(c[2]));
		expect(back.x).toBeCloseTo(30, 6);
		expect(back.y).toBeCloseTo(s.W, 8);
		expect(geo.svg).not.toContain('NaN');
	});
});
