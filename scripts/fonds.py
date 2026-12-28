#!/usr/bin/env python3
"""Tuiles de profondeur du jeu : public/fonds/<lat>_<lon>.webp (30° × 30°, un point tous les 5', bord répété) et public/fonds/monde.webp (15').

  python3 scripts/fonds.py grille.nc [--isobathes dossier/] public/fonds

grille.nc   ETOPO5 (https://github.com/NOAA-PMEL/FerretDatasets, domaine public) ou toute grille netCDF lat/lon en mètres (GEBCO, ETOPO 2022…)
isobathes   ne_10m_bathymetry_*.geojson de Natural Earth (domaine public) : recale le talus et les hauts-fonds sur les lignes 200, 1000, 2000 m…
Codage : v = 1 + 254 · ln(1 + p / 10) / ln(1 + 11000 / 10), p = profondeur en mètres (pas de 0,3 m par petits fonds, 3 % au large) ; 0 = terre.
Les terres proches de la mer reçoivent la profondeur voisine : c'est le trait de côte du jeu qui décide où finit l'eau.
Dépendances : numpy, netCDF4, opencv-python, pillow. Ne pas utiliser pour naviguer."""
import glob, json, os, re, sys
import cv2, numpy as np
from netCDF4 import Dataset
from PIL import Image

a = sys.argv[1:]; iso = None
if '--isobathes' in a: k = a.index('--isobathes'); iso = a[k + 1]; del a[k:k + 2]
src, out = a; os.makedirs(out, exist_ok=True)
NX, NY, STEP = 4320, 2161, 5 / 60  # colonnes −180 … 179°55', lignes 90° … −90°
d = Dataset(src); name = max((k for k in d.variables if d[k].ndim == 2), key=lambda k: d[k].size); v = d[name]
lat, lon = (np.array(d[x][:], 'f8') for x in v.dimensions); Z = np.array(v[:], 'f4')
if lat[0] < lat[-1]: Z, lat = Z[::-1], lat[::-1]
sy, sx = (lat[0] - lat[-1]) / (len(lat) - 1), (lon[-1] - lon[0]) / (len(lon) - 1)
if STEP / sx > 1.5: Z = cv2.blur(Z, (int(STEP / sx) | 1, int(STEP / sy) | 1), borderType=cv2.BORDER_REPLICATE)  # grille plus fine : moyenne avant réduction
n = int(round(360 / sx)); Z = np.hstack([Z[:, :n], Z[:, :2]])
X, Y = np.meshgrid(((-180 + np.arange(NX) * STEP - lon[0]) % 360) / sx, (lat[0] - (90 - np.arange(NY) * STEP)) / sy)
Z = cv2.remap(Z, X.astype('f4'), Y.astype('f4'), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
P = -Z; mer = P > 0
if iso:
    S = 4; lv = {}  # couverture de chaque polygone « plus profond que N mètres », suréchantillonnée 4 ×
    for f in glob.glob(os.path.join(iso, '*.json')) + glob.glob(os.path.join(iso, '*.geojson')):
        m = re.search(r'[A-L]_(\d+)', os.path.basename(f))
        if not m or int(m[1]) == 0: continue
        M = np.zeros((NY * S // 2, NX * S // 2), 'u1'); q = S / 2 / STEP
        for ft in json.load(open(f))['features']:
            g = ft['geometry']; polys = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
            for poly in polys: cv2.fillPoly(M, [np.round(np.c_[(np.array(r)[:, 0] + 180) * q, (90 - np.array(r)[:, 1]) * q] * 8).astype('i4') for r in poly], 255, shift=3)
        lv[int(m[1])] = cv2.resize(M, (NX, NY), interpolation=cv2.INTER_AREA).astype('f4') / 255
    L = sorted(lv); avant = P.copy()
    for i, m in enumerate(L):  # au-delà de la ligne : au moins N m ; en deçà : au plus N m ; fondu sur la maille que la ligne traverse
        c = lv[m]; P = np.where(mer, np.where(c > 0.5, np.maximum(P, m * (0.9 + 0.2 * (c - 0.5))), np.minimum(P, m * (1.1 - 0.2 * (0.5 - c) - 0.1))), P)
    ch = np.abs(P - avant)[mer] > 0.15 * avant[mer]; print(f'isobathes {L} : {100 * ch.mean():.1f} % des points de mer recalés de plus de 15 %')
    P = np.where(mer, cv2.GaussianBlur(P, (0, 0), 0.6), P)
# hauts-fonds mal rendus par ETOPO5 (−10 y veut dire « moins de 10 m », et l'interpolation entre deux bancs est fausse) : lat min, lat max, lon min, lon max, profondeur
la, lo = 90 - np.arange(NY) * STEP, -180 + np.arange(NX) * STEP
if iso:
    for y0, y1, x0, x1, m in [(21.9, 27.6, -79.5, -74.2, 6), (21.0, 22.0, -72.6, -71.0, 5), (17.2, 17.75, -63.9, -63.15, 30)]:  # bancs des Bahamas, des Caïques, de Saba
        B = np.ix_((la >= y0) & (la <= y1), (lo >= x0) & (lo <= x1)); P[B] = np.where(mer[B] & (lv[200][B] < 0.35), np.minimum(P[B], m), P[B])
for y, x, m in [(36.52, -11.57, 25), (36.70, -11.16, 33), (36.67, -14.25, 170)]: P[np.argmin(abs(la - y)), np.argmin(abs(lo - x))] = m  # Gorringe (Gettysburg, Ormonde), Joséphine
P = np.where(mer, np.maximum(P, 1.5), 0)
# terres côtières : profondeur de la mer voisine, de proche en proche sur 4 mailles
fill, ok = np.log1p(P / 10).astype('f4') * mer, mer.astype('f4')
for _ in range(4):
    w = cv2.blur(ok, (3, 3)); f = cv2.blur(fill, (3, 3)) / np.maximum(w, 1e-6); new = (ok == 0) & (w > 1e-4); fill = np.where(new, f, fill); ok = np.where(new, 1, ok)
V = np.where(ok > 0, 1 + np.round(254 * np.clip(fill / np.log1p(1100), 0, 1)), 0).astype('u1')
total = 0
def ecrit(im, nom):
    global total; p = os.path.join(out, nom); Image.fromarray(im, 'L').convert('RGB').save(p, 'WEBP', lossless=True, quality=100, method=6); total += os.path.getsize(p)
ecrit(cv2.resize(V[:2160], (1440, 720), interpolation=cv2.INTER_AREA), 'monde.webp')
W = np.hstack([V, V[:, :1]]); nb = 0
for r in range(6):
    for c in range(12):
        t = W[r * 360:r * 360 + 361, c * 360:c * 360 + 361]
        ecrit(t, f'{90 - r * 30}_{-180 + c * 30}.webp'); nb += 1
print(nb, 'tuiles,', total // 1024, 'Ko')
