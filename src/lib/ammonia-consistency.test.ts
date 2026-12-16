import { describe, expect, it } from 'vitest';
import satTempData from '../data/ammonia/sat-temp.json';
import satPressureData from '../data/ammonia/sat-pressure.json';
import superheatedData from '../data/ammonia/superheated.json';

interface SatRow {
  P_sat_MPa?: number;
  T_C?: number;
  vf_m3kg: number; vg_m3kg: number;
  uf_kJkg: number; ufg_kJkg: number; ug_kJkg: number;
  hf_kJkg: number; hfg_kJkg: number; hg_kJkg: number;
  sf_kJkgK: number; sfg_kJkgK: number; sg_kJkgK: number;
}
interface Block { P_MPa: number; T_sat_C: number; rows: { T_C: number; v_m3kg: number; u_kJkg: number; h_kJkg: number; s_kJkgK: number }[] }

const temp = satTempData as SatRow[];
const pres = satPressureData as SatRow[];
const sh = superheatedData as Block[];

// Values were rounded independently from unrounded EOS output, so each f + fg = g
// identity can drift by at most the sum of rounding steps (0.005 each) = ~0.015.
const E_TOL = 0.015;
const S_TOL = 0.00002;

function checkSat(table: SatRow[], label: string) {
  it(`${label}: ug = uf + ufg, hg = hf + hfg, sg = sf + sfg on every row`, () => {
    for (const r of table) {
      expect(Math.abs(r.ug_kJkg - (r.uf_kJkg + r.ufg_kJkg))).toBeLessThanOrEqual(E_TOL);
      expect(Math.abs(r.hg_kJkg - (r.hf_kJkg + r.hfg_kJkg))).toBeLessThanOrEqual(E_TOL);
      expect(Math.abs(r.sg_kJkgK - (r.sf_kJkgK + r.sfg_kJkgK))).toBeLessThanOrEqual(S_TOL);
    }
  });
  it(`${label}: vapour volume > liquid volume; hg > hf; sg > sf`, () => {
    for (const r of table) {
      expect(r.vg_m3kg).toBeGreaterThan(r.vf_m3kg);
      expect(r.hg_kJkg).toBeGreaterThan(r.hf_kJkg);
      expect(r.sg_kJkgK).toBeGreaterThan(r.sf_kJkgK);
    }
  });
  it(`${label}: two-phase mixture at x = 0 and x = 1 reproduces the saturated columns`, () => {
    for (const r of table) {
      for (const [x, v, h, s] of [[0, r.vf_m3kg, r.hf_kJkg, r.sf_kJkgK], [1, r.vg_m3kg, r.hg_kJkg, r.sg_kJkgK]] as const) {
        expect(r.vf_m3kg + x * (r.vg_m3kg - r.vf_m3kg)).toBeCloseTo(v, 9);
        expect(r.hf_kJkg + x * r.hfg_kJkg).toBeCloseTo(h, 1);
        expect(r.sf_kJkgK + x * r.sfg_kJkgK).toBeCloseTo(s, 4);
      }
    }
  });
}

describe('ammonia saturated tables', () => {
  checkSat(temp, 'sat-temp');
  checkSat(pres, 'sat-pressure');

  it('rows ascend strictly and pressure rises with temperature', () => {
    for (let i = 1; i < temp.length; i++) {
      expect(temp[i].T_C!).toBeGreaterThan(temp[i - 1].T_C!);
      expect(temp[i].P_sat_MPa!).toBeGreaterThan(temp[i - 1].P_sat_MPa!);
      expect(temp[i].hf_kJkg).toBeGreaterThan(temp[i - 1].hf_kJkg);
    }
  });

  it('IIR reference state: hf = 200 and sf = 1 at 0°C', () => {
    const r = temp.find((x) => x.T_C === 0)!;
    expect(r.hf_kJkg).toBe(200);
    expect(r.sf_kJkgK).toBe(1);
  });
});

// Independent NIST Chemistry WebBook values (IIR reference state), read from the
// WebBook on 2026-12-16 — permanent regression protection against bad regeneration.
// [T°C, Psat MPa, hf, hg, sf, sg]
const NIST_SAT: [number, number, number, number, number, number][] = [
  [-50, 0.040776, -25.294, 1392.0, 0.092036, 6.4433],
  [-30, 0.11938, 63.572, 1423.3, 0.47289, 6.0651],
  [-10, 0.29064, 154.06, 1450.3, 0.82947, 5.7552],
  [10, 0.61479, 246.49, 1471.7, 1.1661, 5.4933],
  [30, 1.1665, 341.57, 1486.2, 1.4874, 5.2631],
  [50, 2.033, 440.46, 1491.4, 1.7985, 5.0507],
  [70, 3.3125, 545.02, 1484.3, 2.1052, 4.8425],
  [90, 5.1164, 658.65, 1459.3, 2.4168, 4.6216],
  [110, 7.5775, 789.93, 1403.4, 2.7539, 4.3551],
  [130, 10.888, 990.53, 1238.4, 3.2401, 3.8549],
];
// [P MPa, T°C, u, h, s]
const NIST_SH: [number, number, number, number, number][] = [
  [1.0, 40, 1389.6, 1528.2, 5.4666], [1.0, 80, 1471.2, 1633.9, 5.7847], [1.0, 120, 1548.0, 1732.7, 6.0498],
  [1.0, 160, 1624.6, 1830.6, 6.2868], [1.0, 200, 1702.9, 1929.5, 6.5053], [0.2, 0, 1354.4, 1483.7, 6.0549],
  [0.2, 100, 1527.7, 1708.2, 6.7557], [0.2, 200, 1712.3, 1942.4, 7.3109], [3.0, 100, 1458.2, 1613.4, 5.2433],
  [3.0, 200, 1678.4, 1896.2, 5.917],
];

describe('ammonia vs NIST WebBook', () => {
  it('saturation rows agree with NIST within printing precision', () => {
    for (const [T, P, hf, hg, sf, sg] of NIST_SAT) {
      const r = temp.find((x) => x.T_C === T)!;
      expect(Math.abs(r.P_sat_MPa! - P) / P).toBeLessThan(0.0005);
      expect(Math.abs(r.hf_kJkg - hf)).toBeLessThan(0.08);
      expect(Math.abs(r.hg_kJkg - hg)).toBeLessThan(0.08);
      expect(Math.abs(r.sf_kJkgK - sf)).toBeLessThan(0.0002);
      expect(Math.abs(r.sg_kJkgK - sg)).toBeLessThan(0.0002);
    }
  });
  it('superheated rows agree with NIST within printing precision', () => {
    for (const [P, T, u, h, s] of NIST_SH) {
      const row = sh.find((b) => b.P_MPa === P)!.rows.find((x) => x.T_C === T)!;
      expect(Math.abs(row.u_kJkg - u)).toBeLessThan(0.08);
      expect(Math.abs(row.h_kJkg - h)).toBeLessThan(0.08);
      expect(Math.abs(row.s_kJkgK - s)).toBeLessThan(0.0002);
    }
  });
});

describe('ammonia superheated grid', () => {
  it('Sat. row first, T ascends, h and s rise with T, and v falls with P at fixed T', () => {
    for (const b of sh) {
      expect(b.rows[0].T_C).toBeCloseTo(b.T_sat_C, 2);
      for (let i = 1; i < b.rows.length; i++) {
        expect(b.rows[i].T_C).toBeGreaterThan(b.rows[i - 1].T_C);
        expect(b.rows[i].h_kJkg).toBeGreaterThan(b.rows[i - 1].h_kJkg);
        expect(b.rows[i].s_kJkgK).toBeGreaterThan(b.rows[i - 1].s_kJkgK);
        expect(b.rows[i].v_m3kg).toBeGreaterThan(b.rows[i - 1].v_m3kg);
      }
    }
    for (let i = 1; i < sh.length; i++) {
      const a = sh[i - 1], b = sh[i];
      for (const row of b.rows.slice(1)) {
        const prev = a.rows.find((x) => x.T_C === row.T_C);
        if (prev) expect(row.v_m3kg).toBeLessThan(prev.v_m3kg);
      }
    }
  });
  it('Sat. rows match the saturated-pressure table where pressures coincide', () => {
    for (const b of sh) {
      const p = pres.find((x) => x.P_MPa === b.P_MPa);
      if (!p) continue;
      expect(Math.abs(b.rows[0].h_kJkg - p.hg_kJkg)).toBeLessThan(0.02);
      expect(Math.abs(b.rows[0].s_kJkgK - p.sg_kJkgK)).toBeLessThan(0.0002);
    }
  });
});
