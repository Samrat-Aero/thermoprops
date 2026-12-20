import { describe, it, expect } from 'vitest';
import tableRaw from '../data/psychrometrics/sat-water-1c.json';
import { psyState, PsyError, satAt, type PsySatRow } from './psychrometrics';
import {
	coilExit,
	evaporativeCooler,
	hMoist,
	massFlowFromVolume,
	mixStreams,
	roomSupply,
	stateFromWH,
	twoStateProcess,
} from './psy-processes';

const table = tableRaw as PsySatRow[];
const P = 101.325;

describe('state from W and h', () => {
	it('round-trips a state', () => {
		const a = psyState(table, 27, P, 'RH', 55);
		const b = stateFromWH(table, a.W, a.h_kJkgDa, P);
		expect(b.T_C).toBeCloseTo(27, 6);
		expect(b.RH).toBeCloseTo(0.55, 6);
	});
	it('reports fog for a supersaturated mixture state', () => {
		expect(() => stateFromWH(table, 0.03, 60, P)).toThrow(PsyError);
	});
});

describe('two-state process: balances', () => {
	it('sensible heating: W constant, Q = m cp dT, no water, sensible only', () => {
		const s1 = psyState(table, 15, P, 'RH', 60);
		const s2 = psyState(table, 35, P, 'W', s1.W);
		const r = twoStateProcess(table, s1, s2, 2);
		expect(r.water_kgs).toBe(0);
		expect(r.Q_lat).toBeCloseTo(0, 9);
		expect(r.Q_sens).toBeCloseTo(r.Q_air, 9);
		expect(r.Q_net).toBeCloseTo(r.Q_air, 9);
		expect(r.Q_air).toBeCloseTo(2 * (1.005 * 20 + s1.W * (satAt(table, 35).hg - satAt(table, 15).hg)), 9);
		expect(r.shf).toBeCloseTo(1, 9);
	});
	it('cooling and dehumidification: sensible + latent = air-side change; condensate enthalpy enters the coil load', () => {
		const s1 = psyState(table, 32, P, 'RH', 60);
		const s2 = psyState(table, 14, P, 'RH', 90);
		const r = twoStateProcess(table, s1, s2, 1.5);
		expect(r.Q_sens + r.Q_lat).toBeCloseTo(r.Q_air, 9);
		expect(r.water_kgs).toBeLessThan(0);
		expect(r.Q_sens).toBeLessThan(0);
		expect(r.Q_lat).toBeLessThan(0);
		// coil load is more negative than the air-side change by the condensate enthalpy leaving
		expect(r.Q_net).toBeCloseTo(r.Q_air + Math.abs(r.water_kgs) * satAt(table, 14).hf, 9);
		expect(r.shf).toBeGreaterThan(0);
		expect(r.shf).toBeLessThan(1);
	});
});

describe('cooling coil with chosen ADP and BPF', () => {
	const s1 = psyState(table, 30, P, 'RH', 60);
	it('exit state lies on the chord between the entering state and the ADP (W and h mass-weighted)', () => {
		const { adp, exit } = coilExit(table, s1, 10, 0.2, P);
		expect(exit.W).toBeCloseTo(adp.W + 0.2 * (s1.W - adp.W), 9);
		expect(exit.h_kJkgDa).toBeCloseTo(adp.h_kJkgDa + 0.2 * (s1.h_kJkgDa - adp.h_kJkgDa), 6);
		expect(exit.T_C).toBeGreaterThan(adp.T_C);
		expect(exit.T_C).toBeLessThan(s1.T_C);
		expect(adp.RH).toBeCloseTo(1, 9);
	});
	it('BPF 0 gives the ADP itself; BPF 1 gives the entering state', () => {
		expect(coilExit(table, s1, 10, 0, P).exit.T_C).toBeCloseTo(10, 4);
		expect(coilExit(table, s1, 10, 1, P).exit.T_C).toBeCloseTo(30, 4);
	});
	it('rejects an ADP above the entering temperature, an out-of-range BPF', () => {
		expect(() => coilExit(table, s1, 31, 0.2, P)).toThrow(PsyError);
		expect(() => coilExit(table, s1, 10, 1.2, P)).toThrow(PsyError);
	});
});

describe('adiabatic mixing', () => {
	const s1 = psyState(table, 25, P, 'RH', 50);
	const s2 = psyState(table, 35, P, 'RH', 30);
	it('conserves dry air, water and energy', () => {
		const r = mixStreams(table, s1, 3, s2, 1, P);
		expect(r.m_total).toBe(4);
		expect(4 * r.mixed.W).toBeCloseTo(3 * s1.W + s2.W, 9);
		expect(4 * r.mixed.h_kJkgDa).toBeCloseTo(3 * s1.h_kJkgDa + s2.h_kJkgDa, 6);
		expect(r.mixed.T_C).toBeGreaterThan(25);
		expect(r.mixed.T_C).toBeLessThan(35);
	});
	it('is symmetric in the two streams', () => {
		const a = mixStreams(table, s1, 3, s2, 1, P).mixed;
		const b = mixStreams(table, s2, 1, s1, 3, P).mixed;
		expect(a.T_C).toBeCloseTo(b.T_C, 9);
	});
	it('mixing two saturated streams can produce fog', () => {
		const c = psyState(table, 5, P, 'RH', 100);
		const d = psyState(table, 35, P, 'RH', 100);
		expect(() => mixStreams(table, c, 1, d, 1, P)).toThrow(/fog|supersaturated/);
	});
});

describe('direct evaporative cooler', () => {
	const s1 = psyState(table, 38, P, 'RH', 20);
	it('100 % effectiveness reaches saturation at the wet-bulb temperature; enthalpy nearly constant', () => {
		const s2 = evaporativeCooler(table, s1, 1, P);
		expect(s2.T_C).toBeCloseTo(s1.Twb_C, 6);
		expect(s2.RH).toBeCloseTo(1, 3);
		// energy balance of the adiabatic saturator: h2 - h1 = (W2 - W1) hf(Twb)
		expect(s2.h_kJkgDa - s1.h_kJkgDa).toBeCloseTo((s2.W - s1.W) * satAt(table, s1.Twb_C).hf, 6);
	});
	it('80 % effectiveness gives T2 = T1 - 0.8 (T1 - Twb1) on the same wet-bulb line', () => {
		const s2 = evaporativeCooler(table, s1, 0.8, P);
		expect(s2.T_C).toBeCloseTo(38 - 0.8 * (38 - s1.Twb_C), 9);
		expect(s2.Twb_C).toBeCloseTo(s1.Twb_C, 6);
		expect(s2.W).toBeGreaterThan(s1.W);
	});
});

describe('room supply air for given loads', () => {
	const room = psyState(table, 25, P, 'RH', 50);
	it('reproduces the sensible and latent loads from the supply state it finds', () => {
		const r = roomSupply(table, room, 12, 3, 13, P);
		const Qs = r.m_da * (hMoist(table, 25, r.supply.W) - hMoist(table, 13, r.supply.W));
		const Ql = r.m_da * (room.W - r.supply.W) * satAt(table, 25).hg;
		expect(Qs).toBeCloseTo(12, 9);
		expect(Ql).toBeCloseTo(3, 9);
		expect(r.shf).toBeCloseTo(0.8, 9);
		expect(r.supply.W).toBeLessThan(room.W);
		expect(r.V_supply_m3s).toBeCloseTo(r.m_da * r.supply.v_m3kgDa, 12);
	});
	it('a lower supply temperature needs less air', () => {
		expect(roomSupply(table, room, 12, 3, 13, P).m_da).toBeLessThan(roomSupply(table, room, 12, 3, 17, P).m_da);
		expect(() => roomSupply(table, room, 12, 3, 11, P)).toThrow(/above saturation/);
	});
	it('guards', () => {
		expect(() => roomSupply(table, room, 0, 3, 13, P)).toThrow(PsyError);
		expect(() => roomSupply(table, room, 12, 3, 26, P)).toThrow(PsyError);
		expect(() => roomSupply(table, room, 5, 40, 20, P)).toThrow(PsyError);
	});
});

describe('flow conversion', () => {
	it('mass flow from volume flow at the inlet state', () => {
		const s = psyState(table, 30, P, 'RH', 50);
		expect(massFlowFromVolume(s, 2)).toBeCloseTo(2 / s.v_m3kgDa, 12);
	});
});
