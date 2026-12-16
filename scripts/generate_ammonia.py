#!/usr/bin/env python3
"""Generate src/data/ammonia/*.json from the CoolProp implementation of the
Tillner-Roth & Baehr (1993) ammonia equation of state (the same formulation
NIST WebBook serves). Reference state: IIR (h = 200 kJ/kg, s = 1 kJ/(kg K) for
saturated liquid at 0 C). Re-runnable documentation: python3 scripts/generate_ammonia.py
Values are computed at fixed table rows; the site still interpolates linearly
between those rows, exactly like a printed table."""
import json, os
import CoolProp.CoolProp as CP

F = 'Ammonia'
CP.set_reference_state(F, 'IIR')
K = 273.15
OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'data', 'ammonia')
os.makedirs(OUT, exist_ok=True)

def r(x, n): return round(x + 0.0, n)

def sat_from_T(T_C):
    T = T_C + K
    P = CP.PropsSI('P', 'T', T, 'Q', 0, F)
    return sat_props(T, P)

def sat_props(T, P):
    g = lambda out, q: CP.PropsSI(out, 'T', T, 'Q', q, F)
    vf, vg = 1 / g('D', 0), 1 / g('D', 1)
    uf, ug = g('U', 0) / 1e3, g('U', 1) / 1e3
    hf, hg = g('H', 0) / 1e3, g('H', 1) / 1e3
    sf, sg = g('S', 0) / 1e3, g('S', 1) / 1e3
    return dict(P=P / 1e6, vf=vf, vg=vg, uf=uf, ug=ug, hf=hf, hg=hg, sf=sf, sg=sg)

def sat_row(s):
    return {
        'vf_m3kg': r(s['vf'], 7), 'vg_m3kg': r(s['vg'], 5),
        'uf_kJkg': r(s['uf'], 2), 'ufg_kJkg': r(s['ug'] - s['uf'], 2), 'ug_kJkg': r(s['ug'], 2),
        'hf_kJkg': r(s['hf'], 2), 'hfg_kJkg': r(s['hg'] - s['hf'], 2), 'hg_kJkg': r(s['hg'], 2),
        'sf_kJkgK': r(s['sf'], 5), 'sfg_kJkgK': r(s['sg'] - s['sf'], 5), 'sg_kJkgK': r(s['sg'], 5),
    }

# --- saturated by temperature: -50 to 130 C every 5 C ---
sat_temp = []
for T_C in range(-50, 135, 5):
    s = sat_from_T(T_C)
    sat_temp.append({'T_C': float(T_C), 'P_sat_MPa': r(s['P'], 5), **sat_row(s)})

# --- saturated by pressure ---
P_LIST = [0.05, 0.06, 0.08, 0.10, 0.12, 0.15, 0.20, 0.25, 0.30, 0.40, 0.50, 0.60, 0.70, 0.80, 0.90,
          1.00, 1.20, 1.40, 1.60, 1.80, 2.00, 2.50, 3.00, 3.50, 4.00, 5.00, 6.00, 7.00, 8.00, 9.00, 10.0, 11.0]
sat_pressure = []
for P_MPa in P_LIST:
    P = P_MPa * 1e6
    T = CP.PropsSI('T', 'P', P, 'Q', 0, F)
    s = sat_props(T, P)
    sat_pressure.append({'P_MPa': P_MPa, 'T_sat_C': r(T - K, 2), **sat_row(s)})

# --- superheated: P x T grid, Sat. row first, then fixed temperature grid above Tsat ---
SH_P = [0.05, 0.10, 0.20, 0.40, 0.60, 0.80, 1.00, 1.20, 1.40, 1.60, 2.00, 2.50, 3.00, 4.00, 5.00]
T_GRID = [-40, -20, 0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200]
superheated = []
for P_MPa in SH_P:
    P = P_MPa * 1e6
    Ts = CP.PropsSI('T', 'P', P, 'Q', 1, F)
    s = sat_props(Ts, P)
    rows = [{'T_C': r(Ts - K, 2), 'v_m3kg': r(s['vg'], 5), 'u_kJkg': r(s['ug'], 2),
             'h_kJkg': r(s['hg'], 2), 's_kJkgK': r(s['sg'], 4)}]
    for T_C in T_GRID:
        if T_C + K <= Ts + 1e-9:
            continue
        T = T_C + K
        rows.append({'T_C': float(T_C),
                     'v_m3kg': r(1 / CP.PropsSI('D', 'T', T, 'P', P, F), 5),
                     'u_kJkg': r(CP.PropsSI('U', 'T', T, 'P', P, F) / 1e3, 2),
                     'h_kJkg': r(CP.PropsSI('H', 'T', T, 'P', P, F) / 1e3, 2),
                     's_kJkgK': r(CP.PropsSI('S', 'T', T, 'P', P, F) / 1e3, 4)})
    superheated.append({'P_MPa': P_MPa, 'T_sat_C': r(Ts - K, 2), 'rows': rows})

for name, obj in [('sat-temp', sat_temp), ('sat-pressure', sat_pressure), ('superheated', superheated)]:
    with open(os.path.join(OUT, name + '.json'), 'w') as f:
        json.dump(obj, f, indent=1)
        f.write('\n')
print(len(sat_temp), len(sat_pressure), sum(len(b['rows']) for b in superheated))
