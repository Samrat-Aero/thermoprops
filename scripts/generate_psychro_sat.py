"""Saturated water at 1 C steps (0.01-60 C) for the psychrometrics tool.
Source: CoolProp IAPWS-95 (default reference: u = s = 0 for saturated liquid at the triple point, same as the steam tables).
Cross-checked in src/lib/psychrometrics.test.ts against the shipped steam table rows and NIST WebBook values."""
import json, CoolProp.CoolProp as CP
F = 'Water'
rows = []
for T_C in [0.01] + list(range(1, 61)):
    T = T_C + 273.15
    g = lambda o, q: CP.PropsSI(o, 'T', T, 'Q', q, F)
    hf, hg = g('H', 0) / 1e3, g('H', 1) / 1e3
    rows.append({'T_C': float(T_C), 'P_sat_kPa': round(g('P', 0) / 1e3, 5),
                 'hf_kJkg': round(hf, 3), 'hfg_kJkg': round(hg - hf, 3), 'hg_kJkg': round(hg, 3)})
json.dump(rows, open('src/data/psychrometrics/sat-water-1c.json', 'w'), indent=1)
print(len(rows), rows[0], rows[25], rows[-1])
