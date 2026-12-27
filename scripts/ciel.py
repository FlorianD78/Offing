#!/usr/bin/env python3
"""Nuages photographiques du jeu, tirés d'un panorama HDR de ciel (équirectangulaire, horizon au milieu).

  python3 scripts/ciel.py panorama.hdr|.exr public/ciel/cumulus.webp

Le jeu refait la lumière lui-même (heure, météo) : on ne garde donc du panorama que deux cartes en gris, l'une sous l'autre :
  moitié haute  : opacité des nuages
  moitié basse  : luminance des nuages, exposition du ciel et halo du soleil retirés (128 = moyenne)
Azimut du soleil de la photo ramené à la colonne 0. Un panorama de 4096 px ou plus est repris tel quel ; en dessous, le contour est
agrandi puis creusé par un bruit fractal pour rester net à l'écran. Dépendances : numpy, opencv-python, OpenEXR (fichiers .exr)."""
import sys
import cv2
import numpy as np

W, H = 2048, 512  # demi-dôme : 360° × 90°


def lire(p):
    if p.endswith('.exr'):
        import OpenEXR
        with OpenEXR.File(p) as e:
            c = e.channels()
            a = c['RGB'].pixels if 'RGB' in c else np.dstack([c[k].pixels for k in 'RGB'])
    else:
        a = cv2.imread(p, cv2.IMREAD_UNCHANGED)[..., ::-1]
    return np.nan_to_num(np.asarray(a, np.float32)[..., :3], posinf=6e4, neginf=0.0)


def fractal(h, w, base, oct_, seed):  # bruit de valeur pavable en azimut
    r, s, n, amp = np.random.default_rng(seed), np.zeros((h, w), np.float32), 0.0, 1.0
    for k in range(oct_):
        c = base * 2 ** k
        g = r.random((max(2, c // 4) + 3, c), np.float32)
        g = np.hstack([g, g[:, :4]])
        y, x = np.mgrid[0:h, 0:w].astype(np.float32)
        s += amp * cv2.remap(g, x / w * c, y / h * (c // 4), cv2.INTER_CUBIC)
        n += amp
        amp *= 0.55
    return s / n - 0.5


def flou(a, s):  # flou qui boucle en azimut
    p = min(a.shape[1], int(4 * s) + 2)
    b = cv2.GaussianBlur(np.hstack([a[:, -p:], a, a[:, :p]]), (0, 0), s)
    return b[:, p:-p]


def sm(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


src = lire(sys.argv[1])
h0, w0 = src.shape[:2]
lum = src @ np.array([.2126, .7152, .0722], np.float32)
lum = np.clip(lum, 0, None)
ys, xs = np.unravel_index(np.argmax(flou(lum, 1.0)), lum.shape)
src = np.roll(src, -xs, 1)[:h0 // 2]
dy, dx = np.mgrid[0:h0 // 2, 0:w0].astype(np.float32)
el, az = np.pi / 2 - (dy + .5) / h0 * np.pi, (dx + .5) / w0 * 2 * np.pi
es = np.pi / 2 - (ys + .5) / h0 * np.pi
ang = np.degrees(np.arccos(np.clip(np.sin(el) * np.sin(es) + np.cos(el) * np.cos(es) * np.cos(az), -1, 1)))
print('soleil de la photo : hauteur %.0f°, source %d px' % (np.degrees(es), w0))
# disque solaire et artefacts de compression : bouchés
trou = ((ang < 7) | (src.min(2) < 0)).astype(np.uint8)
cl = np.clip(src, 0, 6)
src = cv2.inpaint((np.sqrt(cl / 6) * 255).astype(np.uint8), trou, 3, cv2.INPAINT_TELEA).astype(np.float32) if trou.any() else None
src = np.where(trou[..., None] > 0, (src / 255) ** 2 * 6, cl)
lum = src @ np.array([.2126, .7152, .0722], np.float32)
rb = src[..., 0] / np.maximum(src[..., 2], 1e-3)
# ciel pur : rapport rouge / bleu le plus bas par hauteur, plus élevé vers l'horizon et le soleil
clair = np.percentile(rb, 12, axis=1)[:, None] + 0.10 * np.exp(-ang / 22)
blanc = (rb - clair) / np.maximum(0.80 - clair, 0.12)
loc = lum / np.maximum(flou(lum, w0 / 40), 1e-3)
bas = sm(0.26, 0.10, el)  # brume de l'horizon : le contraste local y sépare mieux les nuages que la couleur
alpha = np.clip(blanc, 0, 1) * (1 - bas) + bas * np.clip((loc - 0.80) / 0.5, 0, 1) * np.clip(blanc + 0.35, 0, 1)
# luminance des nuages, sans le halo du soleil
halo = 1 + 2.4 * np.exp(-ang / 9) + 0.8 * np.exp(-ang / 28)
L = lum / halo
# moyenne des nuages voisins ramenée à 1 : reste le modelé (sommets clairs, bases grises), le jeu refait l'éclairage d'ensemble
pw = (alpha ** 2 + 1e-4).astype(np.float32)
moy = flou((L * pw).astype(np.float32), w0 / 14) / flou(pw, w0 / 14)
L = 1 + (L / np.maximum(moy, 1e-3) - 1) * 1.25
# bords : la luminance du cœur du nuage est prolongée vers l'extérieur (sinon le bleu du ciel y laisse une frange sombre)
pl, bourre = np.clip((alpha - 0.35) / 0.5, 0, 1).astype(np.float32), np.zeros_like(L, np.float32)
poids = np.zeros_like(bourre)
for sg in (w0 / 220, w0 / 90, w0 / 32, w0 / 10):
    g, v = flou(pl, sg), flou((L * pl).astype(np.float32), sg)
    k = np.clip(g / 0.12, 0, 1) * (1 - poids)
    bourre += k * v / np.maximum(g, 1e-4)
    poids += k
bourre += (1 - poids)
L = L * pl + np.maximum(L, bourre * 1.04) * (1 - pl)
# agrandissement : bordures bouclées, contour creusé par le bruit
pad = 8
up = lambda a: cv2.resize(np.hstack([a[:, -pad:], a, a[:, :pad]]).astype(np.float32), (W + 2 * pad * W // w0, H), interpolation=cv2.INTER_CUBIC)[:, pad * W // w0:][:, :W]
A, B = up(alpha), up(L)
if w0 < W:
    f = fractal(H, W, 48, 5, 7)
    fin = fractal(H, W, 192, 3, 9)
    bord = np.clip(4 * A * (1 - A), 0, 1)
    A = A + bord * (0.85 * f + 0.35 * fin)
    B = np.maximum(B, 1e-3) ** 1.15 * (1 + 0.30 * f + 0.18 * fin)
A = sm(0.08, 0.80, A)
B = np.clip(B, 0, 2)
img = (np.clip(np.vstack([A, B / 2]), 0, 1) * 255 + .5).astype(np.uint8)
cv2.imwrite(sys.argv[2], cv2.merge([img, img, img]), [cv2.IMWRITE_WEBP_QUALITY, 82])
print('couverture %.0f %%' % (100 * A.mean()))
