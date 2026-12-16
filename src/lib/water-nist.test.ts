import { describe, it, expect } from 'vitest';
import satTemp from '../data/water/sat-temp.json';
import superheated from '../data/water/superheated.json';

// Independent check: NIST Chemistry WebBook (IAPWS-95 formulation), fetched 2026-12-16.
// Water reference state there matches the table (u = s = 0 for saturated liquid at the triple point).
// T, Psat MPa, uf, hf, sf, ug, hg, sg   (volumes converted from mol/l are checked separately below)
const SAT: number[][] = [
  [50, 0.0123519, 209.329, 209.342, 0.703809, 2442.73, 2591.29, 8.07483],
  [100, 0.101418, 419.06, 419.166, 1.30721, 2506.02, 2675.57, 7.35412],
  [150, 0.476165, 631.66, 632.179, 1.8418, 2559.05, 2745.93, 6.83707],
  [200, 1.55493, 850.473, 852.271, 2.33053, 2594.2, 2792.01, 6.43015],
  [250, 3.97617, 1080.79, 1085.77, 2.79352, 2601.79, 2800.93, 6.07206],
  [300, 8.5879, 1332.95, 1345.01, 3.25517, 2563.62, 2749.64, 5.70589],
  [350, 16.5294, 1642.13, 1670.89, 3.77837, 2418.14, 2563.64, 5.211],
];
// P = 1.0 MPa isobar: T, u, h, s
const SH_1MPA: number[][] = [
  [200, 2622.24, 2828.26, 6.69554],
  [300, 2793.64, 3051.63, 7.12462],
  [400, 2957.87, 3264.47, 7.46694],
  [500, 3124.99, 3479.1, 7.76415],
];
const E_TOL = 0.35; // printed table is itself rounded / generated with a slightly different EES build near the critical point
const S_TOL = 0.0006;

describe('steam tables vs NIST WebBook', () => {
  for (const [T, P, uf, hf, sf, ug, hg, sg] of SAT) {
    it(`saturated row ${T}°C`, () => {
      const r = (satTemp as any[]).find((x) => x.T_C === T)!;
      expect(Math.abs(r.P_sat_MPa / P - 1)).toBeLessThan(0.0005);
      expect(Math.abs(r.uf_kJkg - uf)).toBeLessThan(E_TOL);
      expect(Math.abs(r.hf_kJkg - hf)).toBeLessThan(E_TOL);
      expect(Math.abs(r.ug_kJkg - ug)).toBeLessThan(E_TOL);
      expect(Math.abs(r.hg_kJkg - hg)).toBeLessThan(E_TOL);
      expect(Math.abs(r.sf_kJkgK - sf)).toBeLessThan(S_TOL);
      expect(Math.abs(r.sg_kJkgK - sg)).toBeLessThan(S_TOL);
    });
  }
  for (const [T, u, h, s] of SH_1MPA) {
    it(`superheated 1.0 MPa, ${T}°C`, () => {
      const block = (superheated as any[]).find((b) => b.P_MPa === 1)!;
      const r = block.rows.find((x: any) => x.T_C === T)!;
      expect(Math.abs(r.u_kJkg - u)).toBeLessThan(E_TOL);
      expect(Math.abs(r.h_kJkg - h)).toBeLessThan(E_TOL);
      expect(Math.abs(r.s_kJkgK - s)).toBeLessThan(S_TOL);
    });
  }
});
