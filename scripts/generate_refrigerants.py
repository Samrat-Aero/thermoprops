#!/usr/bin/env python3
"""Generate src/data/<fluid>/{sat-temp,sat-pressure,superheated}.json for pure refrigerants
from CoolProp (reference helmholtz equations of state), IIR reference state
(h = 200 kJ/kg, s = 1 kJ/(kg K) for saturated liquid at 0 C).
Run: python3 scripts/generate_refrigerants.py   (re-runnable documentation)
The site never evaluates the equation of state: it only interpolates linearly between these rows."""
import json, os
from math import floor, log10
import CoolProp.CoolProp as CP

K = 273.15
ROOT = os.path.join(os.path.dirname(__file__), '..', 'src', 'data')
T_GRID = list(range(-40, 181, 20))

FLUIDS = {
    'r22': dict(cp='R22', name='R-22', tmin=-60, tmax=90,
        P=[0.05, 0.06, 0.08, 0.10, 0.15, 0.20, 0.30, 0.40, 0.50, 0.60, 0.80, 1.0, 1.2, 1.4, 1.6, 1.8, 2.0, 2.5, 3.0, 3.5, 4.0, 4.4],
        SH=[0.05, 0.10, 0.20, 0.30, 0.40, 0.60, 0.80, 1.0, 1.2, 1.4, 1.6, 2.0, 2.4, 2.8, 3.2, 3.6, 4.0]),
    'r32': dict(cp='R32', name='R-32', tmin=-60, tmax=75,
        P=[0.07, 0.08, 0.10, 0.15, 0.20, 0.30, 0.40, 0.50, 0.60, 0.80, 1.0, 1.2, 1.4, 1.6, 1.8, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.4],
        SH=[0.10, 0.20, 0.40, 0.60, 0.80, 1.0, 1.4, 1.8, 2.2, 2.6, 3.0, 3.5, 4.0, 4.5]),
    'co2': dict(cp='CO2', name='R-744 (CO2)', tmin=-55, tmax=30,
        P=[0.6, 0.7, 0.8, 0.9, 1.0, 1.2, 1.4, 1.6, 1.8, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.2],
        SH=[0.6, 0.8, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0,
            7.4, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0, 11.0, 12.0, 14.0, 16.0, 20.0],
        grid=[-40, -30, -20, -10, 0, 10, 20, 30, 35, 40, 45, 50, 60, 70, 80, 100, 120, 140, 160, 180, 200]),
    # R-410A held back (2026-12-16). CoolProp 'R410A' (pseudo-pure) vs Arkema Forane 410A saturation table (REFPROP 9.0),
    #     -40..60 C: P within 0.03%, density within 0.05%, h within 0.2 kJ/kg, s within 0.001 -> saturation checks out.
    #     But the only independent SUPERHEATED data found (Chemours Freon 410A, own EOS) differs by 1-3.5 kJ/kg in h
    #     and ~0.01 in s at 1-3 MPa, i.e. not a tight check, and R-410A is a blend (bubble/dew glide ~0.1 K) that the
    #     single-row-per-T layout cannot show. Revisit if REFPROP-grade superheated data becomes available.
    # R-1234yf held back: NIST's free WebBook has no fluid data page for it, so no independent check yet.
    #     'r1234yf': dict(cp='R1234yf', name='R-1234yf', tmin=-50, tmax=90,
    #         P=[0.05, 0.06, 0.08, 0.10, 0.15, 0.20, 0.25, 0.30, 0.40, 0.50, 0.60, 0.80, 1.0, 1.2, 1.4, 1.6, 1.8, 2.0, 2.4, 2.8, 3.0],
    #         SH=[0.05, 0.10, 0.15, 0.20, 0.30, 0.40, 0.60, 0.80, 1.0, 1.2, 1.4, 1.6, 2.0, 2.4, 2.8, 3.0]),
}

def sig(x, n=5):
    return float(f'{x:.{n - 1}e}') if x else 0.0

def r(x, n): return round(x + 0.0, n)

def sat_props(F, T, P):
    g = lambda out, q: CP.PropsSI(out, 'T', T, 'Q', q, F)
    return dict(vf=1 / g('D', 0), vg=1 / g('D', 1), uf=g('U', 0) / 1e3, ug=g('U', 1) / 1e3,
                hf=g('H', 0) / 1e3, hg=g('H', 1) / 1e3, sf=g('S', 0) / 1e3, sg=g('S', 1) / 1e3)

def sat_row(s):
    return {'vf_m3kg': sig(s['vf']), 'vg_m3kg': sig(s['vg']),
            'uf_kJkg': r(s['uf'], 2), 'ufg_kJkg': r(s['ug'] - s['uf'], 2), 'ug_kJkg': r(s['ug'], 2),
            'hf_kJkg': r(s['hf'], 2), 'hfg_kJkg': r(s['hg'] - s['hf'], 2), 'hg_kJkg': r(s['hg'], 2),
            'sf_kJkgK': r(s['sf'], 5), 'sfg_kJkgK': r(s['sg'] - s['sf'], 5), 'sg_kJkgK': r(s['sg'], 5)}

def write(fid, name, obj):
    d = os.path.join(ROOT, fid); os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, name + '.json'), 'w') as f:
        json.dump(obj, f, indent=1); f.write('\n')

for fid, c in FLUIDS.items():
    F = c['cp']; CP.set_reference_state(F, 'IIR')
    st = []
    for T_C in range(c['tmin'], c['tmax'] + 1, 5):
        T = T_C + K
        P = CP.PropsSI('P', 'T', T, 'Q', 0, F)
        st.append({'T_C': float(T_C), 'P_sat_MPa': sig(P / 1e6), **sat_row(sat_props(F, T, P))})
    sp = []
    for P_MPa in c['P']:
        P = P_MPa * 1e6; T = CP.PropsSI('T', 'P', P, 'Q', 0, F)
        sp.append({'P_MPa': P_MPa, 'T_sat_C': r(T - K, 2), **sat_row(sat_props(F, T, P))})
    sh = []
    grid = c.get('grid', T_GRID)
    Pc = CP.PropsSI('pcrit', F); Tc = CP.PropsSI('Tcrit', F)
    for P_MPa in c['SH']:
        P = P_MPa * 1e6
        if P >= Pc:
            # supercritical pressure: no saturation state; T_sat_C is the critical temperature as a documented sentinel
            # (same convention as the steam table); rows start at 35 C, above the critical temperature.
            Ts = Tc; rows = []; start = 35
        else:
            Ts = CP.PropsSI('T', 'P', P, 'Q', 1, F); s = sat_props(F, Ts, P); start = None
            rows = [{'T_C': r(Ts - K, 2), 'v_m3kg': sig(s['vg']), 'u_kJkg': r(s['ug'], 2), 'h_kJkg': r(s['hg'], 2), 's_kJkgK': r(s['sg'], 4)}]
        for T_C in grid:
            if T_C + K <= Ts + 1e-9: continue
            if start is not None and T_C < start: continue
            T = T_C + K
            rows.append({'T_C': float(T_C), 'v_m3kg': sig(1 / CP.PropsSI('D', 'T', T, 'P', P, F)),
                         'u_kJkg': r(CP.PropsSI('U', 'T', T, 'P', P, F) / 1e3, 2),
                         'h_kJkg': r(CP.PropsSI('H', 'T', T, 'P', P, F) / 1e3, 2),
                         's_kJkgK': r(CP.PropsSI('S', 'T', T, 'P', P, F) / 1e3, 4)})
        sh.append({'P_MPa': P_MPa, 'T_sat_C': r(Ts - K, 2), 'rows': rows})
    write(fid, 'sat-temp', st); write(fid, 'sat-pressure', sp); write(fid, 'superheated', sh)
    print(fid, len(st), len(sp), sum(len(b['rows']) for b in sh), 'Tc=%.2f' % (CP.PropsSI('Tcrit', F) - K))
