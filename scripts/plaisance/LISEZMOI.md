# Données de la zone « Côtes de Bretagne »

Ces scripts fabriquent `public/plaisance/`. Ils ne tournent ni en CI ni au déploiement. À lancer depuis un dossier de travail, avec `JEU` = racine du dépôt (Python 3, numpy, scipy, shapely, netCDF4, Pillow) et `PYTHONPATH` = ce dossier.

| Ordre | Script | Rôle |
|---|---|---|
| 1 | `dl.py` | lecture du WFS de la Géoplateforme (IGN), utilisé par les autres |
| 2 | `cote.py`, `terre.py` | limite terre-mer (BD TOPO) → polygones de terre |
| 3 | `alti.py` | altitudes RGE ALTI, pas de 100 m |
| 4 | `sol.py` | altitudes + profondeurs Shom → `sol/*.webp` |
| 5 | `cote2.py` | trait de côte simplifié, rochers, position des pontons → `cote.json` |
| 6 | `chenaux.py` | 5 m d'eau garantis entre chaque ponton et le large (la grille de 100 m ferme les passes étroites) |
| 7 | `balises.py`, `bati.py` | balisage et feux du Shom, bâtiments IGN autour des ports |

À télécharger à la main : les MNT du Shom (`shom/`, liens dans `public/plaisance/CREDITS.txt`), le balisage maritime (`shom/bal/`) et `ltm.json` (`BDTOPO_V3:limite_terre_mer`). `cote.py` attend aussi `u.pkl`, l'union des communes produite par `scripts/bretagne.py`.

Codage d'une hauteur : 10 bits, 512 = niveau moyen de la mer, `h = signe(v) · 4 · (exp(|v| / K) − 1)`, `v = code − 512`, `K = 511 / ln(101)` ; rouge = code >> 2, vert = (code & 3) × 85.
