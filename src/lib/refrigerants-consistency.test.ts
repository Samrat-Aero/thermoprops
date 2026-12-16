import { describe, expect, it } from 'vitest';
import r22Temp from '../data/r22/sat-temp.json';
import r22Pres from '../data/r22/sat-pressure.json';
import r22Sh from '../data/r22/superheated.json';
import r32Temp from '../data/r32/sat-temp.json';
import r32Pres from '../data/r32/sat-pressure.json';
import r32Sh from '../data/r32/superheated.json';

interface SatRow {
  T_C?: number; P_sat_MPa?: number; P_MPa?: number;
  vf_m3kg: number; vg_m3kg: number;
  uf_kJkg: number; ufg_kJkg: number; ug_kJkg: number;
  hf_kJkg: number; hfg_kJkg: number; hg_kJkg: number;
  sf_kJkgK: number; sfg_kJkgK: number; sg_kJkgK: number;
}
interface Block { P_MPa: number; T_sat_C: number; rows: { T_C: number; v_m3kg: number; u_kJkg: number; h_kJkg: number; s_kJkgK: number }[] }

// [T°C, Psat MPa, Dliq mol/l, uf, hf, sf, Dvap mol/l, ug, hg, sg] — NIST Chemistry WebBook (IIR reference), read 2026-12-16
type NistSat = [number, number, number, number, number, number, number, number, number, number];
// [P MPa, T°C, D mol/l, u, h, s]
type NistSh = [number, number, number, number, number, number];

const R22_SAT: NistSat[] = [
  [-60, 0.037505, 16.927, 133.24, 133.27, 0.726, 0.021544, 358.46, 378.59, 1.877],
  [-45, 0.082917, 16.437, 149.38, 149.44, 0.79919, 0.045114, 364.53, 385.79, 1.8351],
  [-30, 0.16389, 15.927, 165.76, 165.88, 0.86873, 0.085332, 370.48, 392.69, 1.8015],
  [-15, 0.2962, 15.39, 182.47, 182.7, 0.93544, 0.1492, 376.2, 399.16, 1.774],
  [0, 0.49798, 14.821, 199.61, 200.0, 1.0, 0.24552, 381.59, 405.05, 1.7507],
  [15, 0.78931, 14.208, 217.28, 217.92, 1.063, 0.38583, 386.5, 410.16, 1.7302],
  [30, 1.1919, 13.54, 235.61, 236.62, 1.1252, 0.5864, 390.75, 414.26, 1.7111],
  [45, 1.7292, 12.791, 254.8, 256.36, 1.1872, 0.87265, 394.04, 416.95, 1.6919],
  [60, 2.4275, 11.916, 275.26, 277.61, 1.2504, 1.2906, 395.79, 417.55, 1.6705],
  [75, 3.3177, 10.806, 297.91, 301.46, 1.3177, 1.9447, 394.76, 414.49, 1.6424],
  [90, 4.4423, 9.0219, 326.39, 332.09, 1.4001, 3.2454, 386.04, 401.87, 1.5922],
];
const R22_SH: NistSh[] = [
  [1.0, 60, 0.40419, 413.82, 442.43, 1.8143], [1.0, 100, 0.34652, 440.64, 474.01, 1.9038],
  [1.0, 140, 0.30579, 468.26, 506.08, 1.9854], [1.0, 180, 0.27475, 496.99, 539.08, 2.0617],
  [2.0, 60, 0.95375, 402.62, 426.87, 1.7119], [2.0, 100, 0.75678, 433.5, 464.06, 1.8174],
  [2.0, 140, 0.64629, 462.94, 498.73, 1.9057], [2.0, 180, 0.57025, 492.74, 533.3, 1.9856],
];
const R32_SAT: NistSat[] = [
  [-60, 0.064955, 23.753, 101.32, 101.38, 0.59581, 0.037849, 459.12, 492.11, 2.4289],
  [-45, 0.14062, 22.958, 125.08, 125.2, 0.70352, 0.078178, 465.13, 499.7, 2.345],
  [-30, 0.27344, 22.123, 149.21, 149.45, 0.80597, 0.14684, 470.48, 506.27, 2.2735],
  [-15, 0.48807, 21.237, 173.86, 174.31, 0.9044, 0.25654, 475.01, 511.58, 2.2109],
  [0, 0.8131, 20.284, 199.23, 200.0, 1.0, 0.42463, 478.49, 515.3, 2.1543],
  [15, 1.2808, 19.239, 225.56, 226.84, 1.094, 0.67643, 480.54, 516.93, 2.1008],
  [30, 1.9275, 18.061, 253.27, 255.32, 1.1881, 1.0529, 480.54, 515.72, 2.0471],
  [45, 2.7948, 16.67, 283.09, 286.31, 1.2847, 1.6311, 477.36, 510.29, 1.9887],
  [60, 3.9332, 14.865, 316.84, 321.93, 1.3898, 2.5991, 468.35, 497.44, 1.9166],
  [75, 5.4168, 11.646, 363.45, 372.39, 1.5314, 4.9129, 440.53, 461.72, 1.788],
];
const R32_SH: NistSh[] = [
  [1.0, 20, 0.47932, 492.64, 532.74, 2.1879], [1.0, 60, 0.3947, 526.93, 575.63, 2.3251],
  [1.0, 100, 0.34122, 560.24, 616.57, 2.4412], [1.0, 140, 0.30252, 594.78, 658.32, 2.5475],
  [3.0, 60, 1.5429, 494.83, 532.2, 2.0484], [3.0, 100, 1.1737, 540.35, 589.48, 2.2112],
  [3.0, 140, 0.98781, 580.18, 638.56, 2.3363],
];

const FLUIDS = [
  { id: 'r22', M: 86.4689, temp: r22Temp as SatRow[], pres: r22Pres as SatRow[], sh: r22Sh as Block[], nistSat: R22_SAT, nistSh: R22_SH },
  { id: 'r32', M: 52.024, temp: r32Temp as SatRow[], pres: r32Pres as SatRow[], sh: r32Sh as Block[], nistSat: R32_SAT, nistSh: R32_SH },
];

// Each value is rounded independently from unrounded EOS output: f + fg = g can drift by ~0.015.
const E_TOL = 0.015;
const S_TOL = 0.00002;

for (const f of FLUIDS) {
  describe(`${f.id} saturated tables`, () => {
    for (const [label, table] of [['sat-temp', f.temp], ['sat-pressure', f.pres]] as const) {
      it(`${label}: ug = uf + ufg, hg = hf + hfg, sg = sf + sfg on every row`, () => {
        for (const r of table) {
          expect(Math.abs(r.ug_kJkg - (r.uf_kJkg + r.ufg_kJkg))).toBeLessThanOrEqual(E_TOL);
          expect(Math.abs(r.hg_kJkg - (r.hf_kJkg + r.hfg_kJkg))).toBeLessThanOrEqual(E_TOL);
          expect(Math.abs(r.sg_kJkgK - (r.sf_kJkgK + r.sfg_kJkgK))).toBeLessThanOrEqual(S_TOL);
        }
      });
      it(`${label}: vg > vf, hg > hf, sg > sf; two-phase x = 0 and x = 1 reproduce the saturated columns`, () => {
        for (const r of table) {
          expect(r.vg_m3kg).toBeGreaterThan(r.vf_m3kg);
          expect(r.hg_kJkg).toBeGreaterThan(r.hf_kJkg);
          expect(r.sg_kJkgK).toBeGreaterThan(r.sf_kJkgK);
          expect(r.hf_kJkg + 0 * r.hfg_kJkg).toBe(r.hf_kJkg);
          expect(r.hf_kJkg + 1 * r.hfg_kJkg).toBeCloseTo(r.hg_kJkg, 1);
          expect(r.sf_kJkgK + 1 * r.sfg_kJkgK).toBeCloseTo(r.sg_kJkgK, 4);
        }
      });
    }
    it('sat-temp rows ascend strictly with rising Psat and hf', () => {
      for (let i = 1; i < f.temp.length; i++) {
        expect(f.temp[i].T_C!).toBeGreaterThan(f.temp[i - 1].T_C!);
        expect(f.temp[i].P_sat_MPa!).toBeGreaterThan(f.temp[i - 1].P_sat_MPa!);
        expect(f.temp[i].hf_kJkg).toBeGreaterThan(f.temp[i - 1].hf_kJkg);
      }
    });
    it('IIR reference state: hf = 200 and sf = 1 at 0°C', () => {
      const r = f.temp.find((x) => x.T_C === 0)!;
      expect(r.hf_kJkg).toBe(200);
      expect(r.sf_kJkgK).toBe(1);
    });
  });

  describe(`${f.id} vs NIST WebBook`, () => {
    it('saturation rows (P, v, u, h, s; liquid and vapour) agree within NIST printing precision', () => {
      for (const [T, P, Dl, ul, hl, sl, Dv, uv, hv, sv] of f.nistSat) {
        const r = f.temp.find((x) => x.T_C === T)!;
        expect(Math.abs(r.P_sat_MPa! - P) / P).toBeLessThan(0.0005);
        expect(Math.abs(r.vf_m3kg * Dl * f.M - 1)).toBeLessThan(0.0005);
        expect(Math.abs(r.vg_m3kg * Dv * f.M - 1)).toBeLessThan(0.0005);
        expect(Math.abs(r.uf_kJkg - ul)).toBeLessThan(0.08);
        expect(Math.abs(r.hf_kJkg - hl)).toBeLessThan(0.08);
        expect(Math.abs(r.sf_kJkgK - sl)).toBeLessThan(0.0002);
        expect(Math.abs(r.ug_kJkg - uv)).toBeLessThan(0.08);
        expect(Math.abs(r.hg_kJkg - hv)).toBeLessThan(0.08);
        expect(Math.abs(r.sg_kJkgK - sv)).toBeLessThan(0.0002);
      }
    });
    it('superheated rows agree within NIST printing precision', () => {
      for (const [P, T, D, u, h, s] of f.nistSh) {
        const row = f.sh.find((b) => b.P_MPa === P)!.rows.find((x) => x.T_C === T)!;
        expect(Math.abs(row.v_m3kg * D * f.M - 1)).toBeLessThan(0.0005);
        expect(Math.abs(row.u_kJkg - u)).toBeLessThan(0.08);
        expect(Math.abs(row.h_kJkg - h)).toBeLessThan(0.08);
        expect(Math.abs(row.s_kJkgK - s)).toBeLessThan(0.0002);
      }
    });
  });

  describe(`${f.id} superheated grid`, () => {
    it('Sat. row first; T, h, s, v ascend along each block; v falls with P at fixed T', () => {
      for (const b of f.sh) {
        expect(b.rows[0].T_C).toBeCloseTo(b.T_sat_C, 2);
        for (let i = 1; i < b.rows.length; i++) {
          expect(b.rows[i].T_C).toBeGreaterThan(b.rows[i - 1].T_C);
          expect(b.rows[i].h_kJkg).toBeGreaterThan(b.rows[i - 1].h_kJkg);
          expect(b.rows[i].s_kJkgK).toBeGreaterThan(b.rows[i - 1].s_kJkgK);
          expect(b.rows[i].v_m3kg).toBeGreaterThan(b.rows[i - 1].v_m3kg);
        }
      }
      for (let i = 1; i < f.sh.length; i++) {
        for (const row of f.sh[i].rows.slice(1)) {
          const prev = f.sh[i - 1].rows.find((x) => x.T_C === row.T_C);
          if (prev) expect(row.v_m3kg).toBeLessThan(prev.v_m3kg);
        }
      }
    });
    it('Sat. rows match the saturated-pressure table where pressures coincide', () => {
      for (const b of f.sh) {
        const p = f.pres.find((x) => x.P_MPa === b.P_MPa);
        if (!p) continue;
        expect(Math.abs(b.rows[0].h_kJkg - p.hg_kJkg)).toBeLessThan(0.02);
        expect(Math.abs(b.rows[0].s_kJkgK - p.sg_kJkgK)).toBeLessThan(0.0002);
      }
    });
  });
}
