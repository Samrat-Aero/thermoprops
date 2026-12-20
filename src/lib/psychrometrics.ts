import { linearInterpolate } from './interpolation';

/**
 * Moist-air (psychrometric) properties, computed the way they are taught by hand:
 * dry air and water vapour as ideal gases (Dalton), with the saturation pressure and the vapour enthalpy read from
 * a saturated-water table and interpolated LINEARLY between its 1 C rows. No humid-air equation of state is used.
 *
 *   W  = 0.622 Pv / (P - Pv)              humidity ratio, kg vapour / kg dry air
 *   Pv = RH * Pg(T)                       Pg = saturation pressure at the dry-bulb temperature
 *   h  = cp,a T + W hg(T)                 kJ per kg dry air (cp,a = 1.005 kJ/kg.K)
 *   v  = Ra T / (P - Pv)                  m3 per kg dry air (Ra = 0.287 kJ/kg.K, T in K)
 *   Tdp = Tsat(Pv)                        dew point: temperature at which Pg = Pv
 *   W  = [cp,a (Twb - T) + W2 hfg(Twb)] / [hg(T) - hf(Twb)],  W2 = 0.622 Pg(Twb)/(P - Pg(Twb))   adiabatic saturation
 */
export interface PsySatRow {
	T_C: number;
	P_sat_kPa: number;
	hf_kJkg: number;
	hfg_kJkg: number;
	hg_kJkg: number;
}

export const CP_AIR = 1.005;
export const R_AIR = 0.287;
export const MW_RATIO = 0.622;
export const STANDARD_PRESSURE_KPA = 101.325;
export const T_MIN = 0.01;
export const T_MAX = 60;
export const P_MIN_KPA = 60;
export const P_MAX_KPA = 110;

export type KnownWith = 'RH' | 'W' | 'Twb' | 'Tdp' | 'h';

export interface SatLookup {
	T_C: number;
	Pg_kPa: number;
	hf: number;
	hfg: number;
	hg: number;
	lowerT: number;
	upperT: number;
	fraction: number;
}

export interface PsyState {
	T_C: number;
	P_kPa: number;
	W: number;
	RH: number; // fraction 0-1
	Pv_kPa: number;
	h_kJkgDa: number;
	v_m3kgDa: number;
	Tdp_C: number;
	Twb_C: number;
	/** Saturation lookups used, for display of the bracketing rows. */
	sat: { dryBulb: SatLookup; dewPoint: SatLookup; wetBulb: SatLookup };
}

export class PsyError extends Error {}

export function satAt(table: readonly PsySatRow[], T_C: number): SatLookup {
	if (!(T_C >= T_MIN && T_C <= T_MAX)) throw new PsyError(`Temperature must be between ${T_MIN}°C and ${T_MAX}°C.`);
	const r = linearInterpolate(table, T_C, 'T_C', ['P_sat_kPa', 'hf_kJkg', 'hfg_kJkg', 'hg_kJkg'] as const);
	return {
		T_C,
		Pg_kPa: r.values.P_sat_kPa,
		hf: r.values.hf_kJkg,
		hfg: r.values.hfg_kJkg,
		hg: r.values.hg_kJkg,
		lowerT: r.lowerRow.T_C,
		upperT: r.upperRow.T_C,
		fraction: r.fraction,
	};
}

/** Inverse lookup: temperature at which the saturation pressure equals Pv (linear between the table rows). */
export function tSatAt(table: readonly PsySatRow[], Pv_kPa: number): SatLookup {
	const lo = table[0].P_sat_kPa;
	const hi = table[table.length - 1].P_sat_kPa;
	if (!(Pv_kPa >= lo * 0.999999 && Pv_kPa <= hi)) throw new PsyError(`Vapour pressure ${Pv_kPa.toFixed(3)} kPa is outside the table range (${lo.toFixed(3)}–${hi.toFixed(2)} kPa).`);
	const r = linearInterpolate(table, Math.max(Pv_kPa, lo), 'P_sat_kPa', ['T_C'] as const);
	return satAt(table, r.values.T_C);
}

export const wFromPv = (Pv: number, P: number) => (MW_RATIO * Pv) / (P - Pv);
export const pvFromW = (W: number, P: number) => (W * P) / (MW_RATIO + W);

function checkP(P: number) {
	if (!(P >= P_MIN_KPA && P <= P_MAX_KPA)) throw new PsyError(`Total pressure must be between ${P_MIN_KPA} and ${P_MAX_KPA} kPa.`);
}

/** Humidity ratio of the state that adiabatically saturates at Twb while the air starts at dry-bulb T. */
export function wFromWetBulb(table: readonly PsySatRow[], T: number, Twb: number, P: number): number {
	const a = satAt(table, T);
	const b = satAt(table, Twb);
	const W2 = wFromPv(b.Pg_kPa, P);
	return (CP_AIR * (Twb - T) + W2 * b.hfg) / (a.hg - b.hf);
}

function wetBulbFrom(table: readonly PsySatRow[], T: number, W: number, P: number): number {
	// wFromWetBulb increases with Twb; Twb = T gives the saturated humidity ratio, so bisect on [T_MIN, T].
	let lo = T_MIN;
	let hi = T;
	if (wFromWetBulb(table, T, lo, P) > W) return lo; // drier than the table's lowest wet-bulb: report the limit
	for (let i = 0; i < 60; i++) {
		const mid = (lo + hi) / 2;
		if (wFromWetBulb(table, T, mid, P) < W) lo = mid;
		else hi = mid;
	}
	return (lo + hi) / 2;
}

/** Complete state from dry-bulb temperature, total pressure and ONE other known quantity. */
export function psyState(
	table: readonly PsySatRow[],
	T_C: number,
	P_kPa: number,
	know: KnownWith,
	value: number
): PsyState {
	checkP(P_kPa);
	const dry = satAt(table, T_C);
	let W: number;
	switch (know) {
		case 'RH': {
			if (!(value >= 0 && value <= 100)) throw new PsyError('Relative humidity must be between 0 and 100 %.');
			W = wFromPv((value / 100) * dry.Pg_kPa, P_kPa);
			break;
		}
		case 'W': {
			if (!(value >= 0)) throw new PsyError('Humidity ratio cannot be negative.');
			W = value;
			break;
		}
		case 'Tdp': {
			if (value > T_C) throw new PsyError('Dew point cannot be above the dry-bulb temperature.');
			W = wFromPv(satAt(table, value).Pg_kPa, P_kPa);
			break;
		}
		case 'Twb': {
			if (value > T_C) throw new PsyError('Wet-bulb temperature cannot be above the dry-bulb temperature.');
			W = wFromWetBulb(table, T_C, value, P_kPa);
			if (W < 0) throw new PsyError('That wet-bulb temperature is too low for this dry-bulb temperature (it would need a negative humidity ratio).');
			break;
		}
		case 'h': {
			W = (value - CP_AIR * T_C) / dry.hg;
			if (W < 0) throw new PsyError('That enthalpy is too low for this dry-bulb temperature (it would need a negative humidity ratio).');
			break;
		}
	}
	const Pv = pvFromW(W, P_kPa);
	if (Pv > dry.Pg_kPa * (1 + 1e-9)) throw new PsyError('That state is supersaturated (above 100 % relative humidity) at this dry-bulb temperature and pressure.');
	const Pvc = Math.min(Pv, dry.Pg_kPa);
	const RH = Pvc / dry.Pg_kPa;
	const dew = Pvc <= table[0].P_sat_kPa ? satAt(table, T_MIN) : tSatAt(table, Pvc);
	const Twb = know === 'Twb' ? value : wetBulbFrom(table, T_C, W, P_kPa);
	const wet = satAt(table, Twb);
	return {
		T_C,
		P_kPa,
		W,
		RH,
		Pv_kPa: Pvc,
		h_kJkgDa: CP_AIR * T_C + W * dry.hg,
		v_m3kgDa: (R_AIR * (T_C + 273.15)) / (P_kPa - Pvc),
		Tdp_C: dew.T_C,
		Twb_C: Twb,
		sat: { dryBulb: dry, dewPoint: dew, wetBulb: wet },
	};
}

/** Humidity ratio on a constant-RH curve (for chart curves). */
export function wAtRH(table: readonly PsySatRow[], T: number, RH: number, P: number): number {
	return wFromPv(RH * satAt(table, T).Pg_kPa, P);
}
