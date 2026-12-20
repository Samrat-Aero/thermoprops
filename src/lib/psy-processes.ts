import {
	CP_AIR,
	PsyError,
	T_MAX,
	T_MIN,
	psyState,
	satAt,
	type KnownWith,
	type PsySatRow,
	type PsyState,
} from './psychrometrics';

/**
 * A/C process calculations on top of the moist-air state model. Everything is a mass balance (dry air, water) and an
 * energy balance on the humid-air stream, with the student choosing the process, the end condition and the assumptions.
 * Sign convention: Q > 0 = heat added to the air stream; flows are kg/s of DRY air and kW.
 */
export interface WaterStream {
	kind: 'liquid' | 'vapour';
	T_C: number;
}

export interface ProcessResult {
	m_da: number;
	state1: PsyState;
	state2: PsyState;
	dh: number;
	dW: number;
	/** Air-side sensible: temperature change at the inlet humidity ratio (kW). */
	Q_sens: number;
	/** Air-side latent: humidity change at the outlet temperature (kW). */
	Q_lat: number;
	/** m (h2 - h1), kW. */
	Q_air: number;
	/** Water added to (+) or removed from (-) the air, kg/s. */
	water_kgs: number;
	/** Specific enthalpy of the water stream crossing the boundary, kJ/kg (0 if none). */
	h_water: number;
	/** Heat transferred to the air stream from the surroundings / coil / heater (kW; negative = removed). */
	Q_net: number;
	/** Sensible heat factor |Qs| / (|Qs| + |Ql|), or null when the sensible and latent parts have opposite signs or both vanish. */
	shf: number | null;
}

export function waterEnthalpy(table: readonly PsySatRow[], w: WaterStream): number {
	const s = satAt(table, w.T_C);
	return w.kind === 'liquid' ? s.hf : s.hg;
}

export function hMoist(table: readonly PsySatRow[], T: number, W: number): number {
	return CP_AIR * T + W * satAt(table, T).hg;
}

/** State from humidity ratio and enthalpy (needed after mixing and for coil exit states). */
export function stateFromWH(table: readonly PsySatRow[], W: number, h: number, P: number): PsyState {
	const f = (T: number) => hMoist(table, T, W) - h;
	if (f(T_MIN) > 0 || f(T_MAX) < 0) throw new PsyError('The resulting state is outside the 0.01–60 °C range of this tool.');
	let lo = T_MIN;
	let hi = T_MAX;
	for (let i = 0; i < 80; i++) {
		const mid = (lo + hi) / 2;
		if (f(mid) < 0) lo = mid;
		else hi = mid;
	}
	const T = (lo + hi) / 2;
	try {
		return psyState(table, T, P, 'W', W);
	} catch (e) {
		if (e instanceof PsyError && /supersaturated/.test(e.message)) {
			throw new PsyError('The resulting state is supersaturated (fog): it lies above the saturation curve at its temperature.');
		}
		throw e;
	}
}

export function massFlowFromVolume(s1: PsyState, V_m3s: number): number {
	return V_m3s / s1.v_m3kgDa;
}

export function twoStateProcess(
	table: readonly PsySatRow[],
	s1: PsyState,
	s2: PsyState,
	m_da: number,
	water?: WaterStream
): ProcessResult {
	if (!(m_da > 0)) throw new PsyError('Air mass flow must be positive.');
	const dh = s2.h_kJkgDa - s1.h_kJkgDa;
	const dW = s2.W - s1.W;
	const Q_sens = m_da * (hMoist(table, s2.T_C, s1.W) - hMoist(table, s1.T_C, s1.W));
	const Q_lat = m_da * (hMoist(table, s2.T_C, s2.W) - hMoist(table, s2.T_C, s1.W));
	const Q_air = m_da * dh;
	const water_kgs = m_da * dW;
	let h_water = 0;
	if (Math.abs(dW) > 1e-12) {
		const w: WaterStream =
			water ?? (dW < 0 ? { kind: 'liquid', T_C: s2.T_C } : { kind: 'liquid', T_C: s1.T_C });
		h_water = waterEnthalpy(table, w);
	}
	const Q_net = Q_air - water_kgs * h_water;
	const sameSign = Q_sens * Q_lat >= 0 && Math.abs(Q_sens) + Math.abs(Q_lat) > 1e-12;
	const shf = sameSign ? Math.abs(Q_sens) / (Math.abs(Q_sens) + Math.abs(Q_lat)) : null;
	return { m_da, state1: s1, state2: s2, dh, dW, Q_sens, Q_lat, Q_air, water_kgs, h_water, Q_net, shf };
}

/** Cooling coil with a student-chosen apparatus dew point and bypass factor: bypassed air mixes with air at the ADP. */
export function coilExit(table: readonly PsySatRow[], s1: PsyState, adp_C: number, bpf: number, P: number) {
	if (!(bpf >= 0 && bpf <= 1)) throw new PsyError('Bypass factor must be between 0 and 1.');
	if (adp_C >= s1.T_C) throw new PsyError('The apparatus dew point must be below the entering dry-bulb temperature.');
	const adp = psyState(table, adp_C, P, 'RH', 100);
	const W2 = adp.W + bpf * (s1.W - adp.W);
	const h2 = adp.h_kJkgDa + bpf * (s1.h_kJkgDa - adp.h_kJkgDa);
	return { adp, exit: stateFromWH(table, W2, h2, P) };
}

export interface MixResult {
	mixed: PsyState;
	m_total: number;
}

export function mixStreams(table: readonly PsySatRow[], s1: PsyState, m1: number, s2: PsyState, m2: number, P: number): MixResult {
	if (!(m1 > 0 && m2 > 0)) throw new PsyError('Both air mass flows must be positive.');
	const m = m1 + m2;
	const W = (m1 * s1.W + m2 * s2.W) / m;
	const h = (m1 * s1.h_kJkgDa + m2 * s2.h_kJkgDa) / m;
	return { mixed: stateFromWH(table, W, h, P), m_total: m };
}

/** Direct evaporative cooler: exit on the constant wet-bulb line, effectiveness = (T1 - T2)/(T1 - Twb1). */
export function evaporativeCooler(table: readonly PsySatRow[], s1: PsyState, effectiveness: number, P: number) {
	if (!(effectiveness > 0 && effectiveness <= 1)) throw new PsyError('Saturation effectiveness must be above 0 and at most 100 %.');
	const T2 = s1.T_C - effectiveness * (s1.T_C - s1.Twb_C);
	return psyState(table, T2, P, 'Twb', s1.Twb_C);
}

export interface RoomSupplyResult {
	room: PsyState;
	supply: PsyState;
	m_da: number;
	V_supply_m3s: number;
	Q_sens: number;
	Q_lat: number;
	shf: number;
}

/**
 * Supply-air quantity for given room loads and a chosen supply dry-bulb temperature.
 *   Qs = m [h(Tr, Ws) - h(Ts, Ws)],  Ql = m (Wr - Ws) hg(Tr)
 * solved for m and Ws.
 */
export function roomSupply(
	table: readonly PsySatRow[],
	room: PsyState,
	Qs_kW: number,
	Ql_kW: number,
	Ts_C: number,
	P: number
): RoomSupplyResult {
	if (!(Qs_kW > 0)) throw new PsyError('Sensible load must be positive (heat gain to the room).');
	if (!(Ql_kW >= 0)) throw new PsyError('Latent load cannot be negative.');
	if (!(Ts_C < room.T_C)) throw new PsyError('Supply temperature must be below the room dry-bulb temperature.');
	const hgR = satAt(table, room.T_C).hg;
	const hgS = satAt(table, Ts_C).hg;
	const num = Qs_kW + (Ql_kW * (hgR - hgS)) / hgR;
	const den = CP_AIR * (room.T_C - Ts_C) + room.W * (hgR - hgS);
	const m = num / den;
	const Ws = room.W - Ql_kW / (m * hgR);
	if (Ws < 0) throw new PsyError('That latent load is too large for this air flow: the supply air would need a negative humidity ratio.');
	let supply: PsyState;
	try {
		supply = psyState(table, Ts_C, P, 'W', Ws);
	} catch (e) {
		if (e instanceof PsyError && /supersaturated/.test(e.message)) {
			throw new PsyError(
				`With these loads and a supply temperature of ${Ts_C} °C the supply air would need a humidity ratio of ${Ws.toFixed(5)} kg/kg, above saturation at that temperature. Choose a higher supply temperature or a smaller latent load.`
			);
		}
		throw e;
	}
	return {
		room,
		supply,
		m_da: m,
		V_supply_m3s: m * supply.v_m3kgDa,
		Q_sens: Qs_kW,
		Q_lat: Ql_kW,
		shf: Qs_kW / (Qs_kW + Ql_kW),
	};
}

export type { KnownWith };
