# Offing

*Same wind. Your race.*

Jeu de course au large en 3D dans le navigateur. Le Défi du jour et la Course de la semaine ont un classement en ligne : le chrono est vérifié par rejeu côté serveur.

Course de la semaine : un parcours du large (450 à 1 300 nm) par semaine ISO (lundi, heure de Paris), même météo toute la semaine, toutes les classes. Même table `bests` que le défi du jour, avec `day` = date du lundi ; journal `log.week`, rejeu au pas de 5 s (≈ 2 s pour 60 h de course).

Garde-robe (moteur v16) : le joueur embarque 3 voiles (côtier) ou 5 (large) parmi 7 avant le départ, plus le tourmentin toujours à bord ; le journal porte `log.kit` (identifiants parmi `j3 j2 j1 fr0 c0 gk a2`), validé et appliqué par `serverReplay` avant le rejeu. La trinquette envoyée en plus (« double headed ») est un contrôle du journal (13e champ de `c`).

Météo de Méditerranée (moteur v16) : épisodes tirés au sort selon la date de la course (mistral, coup d'est, libeccio, calme, meltem, coup de nord / de sud), dépressions de Gênes, brise thermique, mer limitée par le fetch. Hors Méditerranée, la météo est inchangée. Class40 / Mini : jauge de charge déterministe (rafales calculées depuis la graine), plus de tirage aléatoire de départ au lof.

- **Front** : `public/index.html`, un seul fichier + `public/lib/three.min.js` (Three.js r187, WebGL 2, empaqueté en IIFE `THREE` avec esbuild), servis en statique par Vercel.
- **API** : fonctions Node dans `api/`. Elles chargent le moteur du jeu (le même `index.html`) dans une sandbox `vm` et rejouent le journal d'ordres du joueur.
- **Base** : Supabase Postgres (tables `players` et `bests`). Elle n'est accessible que par l'API, avec la clé secrète ; RLS est activée sans policy.

## Flux d'un défi

0. Le tirage du jour (2 parcours × 2 classes) est calculé par la date de Paris, à l'identique côté jeu et côté serveur (`dailyPick`).
1. `GET /api/ghosts` charge les fantômes :
   - premier essai du jour : le top 10 (mis en cache 60 s par le CDN) ;
   - ensuite : les 10 meilleurs temps les plus proches du tien.
2. Le client court à pas fixe d'1 s, avec la graine du jour (date de Paris + parcours) et le même hasard pour tous. Il enregistre les ordres du joueur.
3. À l'arrivée, `POST /api/submit` envoie le journal (~15 à 70 Ko).
4. Le serveur vérifie le jeton du joueur, le jour, la version du moteur (`ENGINE_VER`) et un quota de 40 envois par jour et par défi.
5. Le serveur rejoue la course, compte le chrono rejoué et génère la trace du fantôme. Le chrono envoyé par le client est ignoré.
6. La fonction SQL `submit_best` garde le meilleur temps par joueur, jour, parcours et classe. La réponse contient le rang et le top 10.

## Mise en place (≈ 15 min)

### 1. Supabase

1. Crée un projet sur supabase.com (région Europe, par exemple Paris `eu-west-3`).
2. Ouvre **SQL Editor > New query**, colle `supabase/migrations/0001_init.sql`, puis **Run** ; fais de même avec `0002_accounts.sql` (comptes et livrées) et `0003_vendee_globe.sql` (palmarès du Vendée Globe, ménage adapté aux éditions mensuelles).
3. Dans **Project Settings > API Keys**, note l'**URL du projet** et une **Secret key** (`sb_secret_…`). Sur un projet ancien, la clé `service_role` fonctionne aussi.

### 2. GitHub

```bash
git init && git add . && git commit -m "Offing : défi du jour en ligne"
git branch -M main
git remote add origin git@github.com:<toi>/offing.git
git push -u origin main
```

### 3. Vercel (déploiement synchronisé avec GitHub)

1. **Add New > Project**, puis importe le dépôt GitHub. Framework : **Other**. Garde le reste par défaut, `vercel.json` s'en charge.
2. Dans **Settings > Environment Variables** (Production et Preview), ajoute :

   | Variable | Valeur |
   |---|---|
   | `SUPABASE_URL` | `https://xxxx.supabase.co` |
   | `SUPABASE_SECRET_KEY` | `sb_secret_…` |
   | `CRON_SECRET` | une chaîne aléatoire (`openssl rand -hex 32`) |
   | `IP_SALT` | une chaîne aléatoire |

3. Lance **Deploy**, puis **Redeploy** si tu as ajouté les variables après le premier déploiement.
4. Ensuite, chaque push sur `main` déploie en production et chaque pull request reçoit une URL de preview. La CI GitHub (`npm test`) tourne en parallèle.

Pour vérifier : `https://offing.vercel.app/api/health` (ou le domaine attribué par Vercel) doit renvoyer `{"ok":true,"day":"…","engine":2,…}`.

## Vendée Globe par étapes

- 5 étapes de cap à cap (`vg1`…`vg5`, ligne `VG_STAGES` lue par le serveur), en IMOCA seulement, à courir dans l'ordre.
- Une édition par mois : clé = 1ᵉʳ du mois (heure de Paris), même météo pour tous pendant le mois ; envois acceptés jusqu'à 12 h après la fin du mois.
- Rejeu au pas de 10 s (journaux jusqu'à 1,5 Mo / 60 000 ordres, ≈ 20 s de rejeu pour les plus longues étapes, sous la limite de 60 s des fonctions).
- Classement par étape (table `bests`), au cumulé (joueurs ayant couru les 5 étapes) et palmarès : le cron archive le podium de l'édition précédente dans `vg_podiums`. Le vainqueur débloque la livrée « Trophée blanc ».
- Ouverture : le **mercredi 16 décembre 2026** (`VG_LAUNCH` côté jeu, `VG_OPEN` côté serveur, modifiable par variable d'environnement). Avant, les étapes sont verrouillées et le serveur refuse les envois (403). `?vgpreview` dans l'URL permet de courir avant l'ouverture, sans envoi en ligne (tournage, tests).

## Modèles 3D

Le Class40 et le Mini 6.50 viennent de `python3 tools/gen_ponts.py` : coque, pont, rouf, cockpit et accastillage dessinés aux cotes des jauges 2026 (le script s'arrête si une cote sort de la jauge). Le modèle fournit aussi les cotes de l'habitacle du Class40 (`meta.cab`), le pied des safrans (`meta.safran`) et le couvercle qui cache l'eau dans la coque (`meta.masque`).

L'IMOCA et l'Ocean Fifty viennent de `python3 tools/gen_grands.py` (`-hi` : joueur, aménagement compris ; `-lo` : adversaires). Le script s'arrête si une cote sort de la jauge. IMOCA : étrave haute et fine, pont bombé, rouf vitré, cockpit fermé avec siège de veille central. Ocean Fifty : flotteurs fins à l'arrière ouvert, bras en X, cabane fermée avec volant. Le mât, le gréement, la bôme, la quille et les foils de l'IMOCA viennent du modèle d'origine (`tools/imoca-greement-{hi,lo}.json`), sans retouche des foils, que la Rafale 30 utilise aussi. `meta.cab` donne la place de l'œil, les écrans, les winchs et les pivots ; le module `CKP` y branche les écrans vivants, les manivelles, le volant et la lumière de nuit. Si un fichier ne se charge pas, le jeu garde le modèle paramétrique.

## Tests avant fusion

Trois contrôles tournent sur chaque PR (`.github/workflows/ci.yml`) :

| Contrôle | Commande | Ce qu'il protège |
|---|---|---|
| `test` | `npm test` | rejeux de référence, API, course temps réel |
| `unitaires` | `npm run test:unit` | polaires, navigation, virement, échouement, parcours, météo, sauvegarde, fichiers publics |
| `navigateur` | `npm run test:browser` | le vrai jeu dans Chromium : menu, départ, barre, routeur, sons, reprise, téléphone |

La sécurité a son propre flux (`securite.yml`), sur chaque PR et chaque lundi :

| Contrôle | Outil | Ce qu'il cherche |
|---|---|---|
| `secrets` | gitleaks | clés, jetons et mots de passe dans tout l'historique |
| `dependances` | npm audit | failles connues dans les paquets npm |
| `codeql` | CodeQL | injections, XSS, chemins de fichiers, droits des flux GitHub ; alertes dans l'onglet Security |

Pour bloquer la fusion quand un contrôle échoue : GitHub, Settings, Rules, nouvelle règle sur `main` avec ces contrôles obligatoires. En local, `PW_CHROME=/chemin/vers/chromium` utilise un navigateur déjà installé.

## Sons

`public/sons` (1,6 Mo, chargé à la demande, module `SMP`) : 6 ambiances, 8 chocs d'étrave, 8 claquements de voile ; auteurs dans `public/sons/CREDITS.txt`. Si un fichier manque, la synthèse d'origine joue seule. Les sifflements (`AUD.aeol`) sont synthétisés : trois câbles de 8, 5 et 3 mm, note f = 0,2 × vent / diamètre, suivie par les rafales (`gustHear`).

**Rendu** (qualités moyenne et haute ; « Basse » garde l'ancien rendu, sauf le ciel) :
- **Nuages en lancer de rayons** (`SKY_CLOUDS`, `cuDen`) : cumulus en volume (28 à 44 pas par rayon, 5 mesures vers le soleil, diffusion multiple approchée en 3 octaves), calculés à demi-résolution et accumulés d'une image à l'autre (`renderClouds`). « Auto » : volume sur ordinateur, photo sur téléphone et en qualité basse.
- **Écume au jacobien** (`fftCompute`, `uJt`) : la mousse naît là où la surface se replie, reste 2 à 7 s, et les embruns partent des mêmes crêtes (`foamAt`). Seuil calé sur la couverture de moutons observée en mer (0,4 % à 15 nd, 2,7 % à 26 nd, 7 % à 35 nd).
- **Absorption selon la profondeur** (`uAbs`, `uBot`, `uWeed`) : Beer-Lambert par couleur, un jeu de valeurs par région ; fond de sable et d'herbiers, caustiques, carène et foils visibles sous l'eau (`uSub`). La profondeur vient des tuiles ci-dessous.
- **Fonds marins** (`FND`, `depthAt`, `shoreTex`, `fndPaint`) : `public/fonds`, 72 tuiles de 30° au pas de 5' (≈ 9 km) et une vue du monde, 1,65 Mo en tout, chargées selon la position (40 Ko au plus par tuile). ETOPO5 (NOAA) recalé sur les isobathes Natural Earth, domaine public. Près du rivage, le fond descend du trait de côte du jeu vers la profondeur mesurée. Bouton « Fonds » de la carte : dégradé, isobathes, sondes. Rendu et carte seulement : ni le moteur de course ni l'échouement ne s'en servent. Pour plus fin, avec une grille GEBCO : `python3 scripts/fonds.py gebco.nc --isobathes dossier/ public/fonds`.
- **Ciel photo** (`PHS`) : `public/ciel/cumulus.webp` (95 Ko), tiré d'un panorama HDR par `scripts/ciel.py`. La carte météo décide de la couverture, le jeu refait la lumière. Pour un ciel plus fin : `python3 scripts/ciel.py panorama_4k.hdr public/ciel/cumulus.webp`.
- **Occlusion** (`AOV`, `aoBuild`) : volume 3D calculé une fois par bateau, lu par la coque, le pont et la mer ; relief : 8 directions par sommet (`LT`).
- **Matières PBR** (`PBR`, `surfShader`) : rugosité, métal, vernis, motifs et bruit par matière, greffés dans les nuanceurs standard.
- **Passe finale** (`FXP`, `LOOKS`) : flou de mouvement par la profondeur (pose de 1/60 s, bateau net) et étalonnage selon l'heure, la couverture et la latitude.
- **Voiles** (`CLOTH`, `clothSails`) : simulation de tissu pour les voiles du joueur (315 points par voile, 120 pas/s, ≈ 0,6 ms par voile et par image). La forme réglée donne la coupe ; vent apparent, poids et mouvements du bateau donnent le reste. La chute est retenue laize par laize (`tenir`) : au plus 4,5° de vrillage en plus de la forme réglée sous le vent, 2,5° au vent, davantage quand la voile bat. Les autres bateaux gardent la forme calculée par le nuanceur.
- **Élagage hors champ** : mer en 3 couronnes et secteurs (`oceanCull`), relief en 36 tuiles, bâtiments, arbres et bateaux de Lorient par cellules de 700 m (`decoupe`), voiles par sphère englobante.
- **Upscaling** (`FXP.s`, `upBase`, `agr`) : la 3D est dessinée plus petite, puis agrandie par la passe finale (bicubique Catmull-Rom en 5 lectures, netteté adaptée au contraste local). Auto : 77 % en moyenne, 100 % en haute et sur téléphone ; `perfAdapt` descend jusqu'à 50 % si ça rame. Sans effet en basse. F8 affiche les deux définitions.
- **Fluidité** : carte graphique puissante demandée au navigateur (`powerPreference`, sauf téléphone) ; qualité « Auto » déduite du nom de la carte (`gpuTier`, repli sur le nombre de cœurs) ; nuanceurs compilés en arrière-plan pendant le chargement (`warmShaders`) ; carte d'ombre redessinée une image sur deux et recalée sur le bateau entre-temps (`drawScene`, `SHD`) ; `castShadow` ne bascule plus jamais en jeu (recompilation de tous les nuanceurs), seule `shadow.intensity` change ; pas de `backdrop-filter` au-dessus de la 3D. Mesure : F8.
- **Garde-fou** (`SAFE`, `gpuCheck`) : nuanceur refusé, image noire ou contexte perdu → l'effet en cause est coupé et mémorisé (`offing.gpu`). Bilan et bouton « Réessayer » dans Réglages > Qualité graphique. Pas de flou sur téléphone (`PHONE`) : il impose de copier une profondeur anticrénelée.

Réglages : Résolution 3D, Nuages, Couleurs, Flou de mouvement. Finition, pavillon et sillage sont enregistrés par bateau (`COS.by`).

## First 31.7, rade de Lorient, côtes et mers du Sud

- **First 31.7** (`f31`, module `F31`) : modèle procédural aux cotes réelles (9,5 × 3,23 m, tirant d'eau 1,90 m, I 11,87 / J 3,44 / P 10,80 / E 3,90, quille en L à bulbe, barre franche). Polaire `V0_F31` : valeurs ORC publiées (4 à 24 nd), estimation au-delà. Solo seulement (`SOLO_CLASSES`) : pas de classement en ligne.
- **Moteur et hissage** : `player.rig` (`m` grand-voile, `h` voile d'avant, `eng` gaz) et `rigStep`. La grand-voile ne monte que face au vent. En course, le moteur est plombé. Le champ `rig` n'existe sur aucun autre bateau : l'état des courses classées ne change pas.
- **Plaisance** (`rxPlais`, `SITES`, `PORTS`, `SITEV`, `PORTV`) : menu à part, sans chrono ni adversaires. Départ amarré à un ponton, moteur (`b.rig`) pour toutes les classes ; les croiseurs (`CRUISE_CLASSES` : First 31.7, Oceanis 40.1, Pogo 36, Boréal 44.2, fabrique `CRO`, fiches `PLB`) ne sont proposés dans aucune course. Leurs polaires sont estimées à partir de celle du First 31.7 (`polCro`), sauf celle du First (certificat ORC).
  - `lorient` : rade, chenal et tour de Groix ; marques de l'entrée aux positions officielles (arrêté 2010/282 de la préfecture maritime de l'Atlantique, décision DIRM 2020-191).
  - `bretagne` : 22 ports. Données réelles dans `public/plaisance/` (4,3 Mo, sources dans `CREDITS.txt`, fabrication dans `scripts/plaisance/`), chargées par `BZ` à l'entrée dans la zone et jamais en course : fonds du Shom (100 m, 45 m dans le Morbihan), trait de côte, 11 982 rochers et bâtiments de l'IGN, 2 849 balises et 165 phares du Shom (`BALI`, feux au rythme officiel la nuit). Sans ces fichiers, l'ancien contour (`scripts/bretagne.py`) prend le relais.
  - Photos aériennes et altitudes fines : demandées en cours de partie à `data.geopf.fr` (IGN) par le navigateur du joueur, qui lui transmet donc son adresse IP. Sans réponse, le relief embarqué et l'habillage du jeu restent.
  - Tirant d'eau (`TIRANT`) : sur un haut-fond, le bateau talonne et tombe à 0,8 nd. Les accès des ports sont creusés à 5 m (`chenaux.py`). Le routeur évite les terres, pas les hauts-fonds. Ni marée ni courants : profondeurs au niveau moyen de la mer.
  - Ne sert pas à la navigation.
- **Terres en relief** (`LT`, `RELIEF`) : deux grilles autour du bateau, altitude tirée de la distance au trait de côte. Rendu seulement : échouement et routage gardent leurs polygones.
- **Mers du Sud** (`southSea`, `seaTargets`) : hauteurs calées sur une bouée au sud de l'île Campbell (moyenne 3,75 m, 1 % au-dessus de 8,1 m). Rendu seulement.
- Tests : `scripts/test-first.js`.

## Rafale 30 (classe fictive)

- 9,14 m, coque étroite à bouchain rond qui gîte jusqu'à 30°, quille pendulaire, foils de l'IMOCA (géométrie du modèle IMOCA à l'échelle 1/2), safrans en T. Pas d'avarie.
- Physique : polaire entre le Mini proto et le Class40 (+10 % dans le petit temps), vol dès ≈ 10 nd de vent, matossage plus exigeant que le Proto (`BAL.r30`). Classe ajoutée sans toucher aux autres : `ENGINE_VER` inchangé, les rejeux existants restent valides.

### Voile auto (moteur v17)

Plus de va-et-vient entre deux voiles voisines : la voile auto change tout de suite si la meilleure voile apporte plus de 10 % (au plus une fois toutes les 5 min), si la voile actuelle sort de son domaine (< 80 % d'efficacité) ou si elle est en surcharge. Un petit gain (3 à 10 %) doit durer 15 min, et 10 min au moins après le dernier changement. Sur 24 h de vent qui oscille (81 cas simulés), l'IMOCA passe de 1060 à 102 changements et gagne 5 % de vitesse moyenne. `ENGINE_VER` passe à 17, les deux fixtures ont été régénérées.
- Modèle procédural (`R30`) : cockpit inspiré du Class40 : rouf blanc prolongé en casquette à grands vitrages, pont anthracite et cockpit gris clair, nacelles blanches de radeaux aux angles du tableau, panneau solaire sur le rouf, cockpit enfoncé dans la coque (60 cm), aucun instrument au mât : tableau de cloison avec carte, vitesse, angle au vent, gîte, vent réel, cap/pilote et VMG, répétiteurs suspendus sous la casquette face à la barre, six winchs (drisse, primaire, secondaire), baie dans la cloison de descente ; vue cabine assise sous la casquette avec écrans en direct (vitesse, angle du vent, gîte, vent réel).
- Disponible au défi du jour et à la course de la semaine (`DAILY_CLASSES`) ; le tirage des classes mises en avant chaque jour ne change pas.

## Menu et livrées

- **Course rapide** (accueil) : lance d'un clic une des cinq courses côtières les plus courtes.
- **Solo, Multi, Plaisance** (`rxLayout`, `bxDraw`) : la carte du parcours choisi remplit l'écran (fonds, terres, tracé), liste à gauche, fiche, bateau et départ en bas ; une course décrit sa carte par `det().map`. Sur téléphone, flèches pour changer de course, liste complète en touchant le titre. En plaisance, les ports se choisissent sur la carte. Changer de bateau : flèches, ou toutes les classes en touchant son nom.
- **Éditeur de livrée** (`livartView`, `studioFrame`) : cinq rubriques (livrées prêtes, peindre la coque, voiles, carène et foils, collection), bateau sous voiles devant une image de mer du jeu (`img/studio-mer.jpg`), vu de près pour peindre, hors de l'eau pour la carène. Glisser le fait pivoter ; de haut en bas, on voit le pont. Palette de 15 couleurs plus les couleurs récentes (mémorisées).

## Rendu (purement visuel, hors rejeu)

- **Résolution** : qualité haute plafonnée à ×1,5 (mobile ×1,25) ; la résolution adaptative baisse dès ~50 i/s.
- **Océan** : le shader saute ce qui vaut zéro (sillage loin des coques, lune le jour, stries d'écume sous 24 nd, motif d'écume au-delà de 420 m, houle au-delà de 6 km) ; anneaux lointains allégés. Sous ciel couvert, le ciel reflété vire au gris mat (teinte analytique, sans carte d'environnement) ; la petite cascade de vagues n'est plus lue au-delà de 450 m.
- **Ocean Fifty (cockpit)** : cabane fermée, volant qui suit la barre, quatre winchs et colonne de moulin à café animés pendant les manœuvres, écrans course, carte, vitesse-vent-angle-cap et flotteurs-foils, poste extérieur sur chaque bras arrière (vue à bord).
- **Bateau mouillé** (`WET`, joueur seul, qualités moyenne et haute) : humidité 0..1 qui monte avec les paquets de mer, l'eau d'étrave, la mer formée à vitesse et la pluie, puis sèche (vent, soleil). Greffe sur les matériaux du pont, du rouf, des vitres et de la coque : antidérapant assombri, film brillant, flaques sous le vent, filets d'eau le long de la pente (vers le bord sous le vent sur le pont quand le bateau gîte), gouttes posées. Aucun coût quand le pont est sec.
- **Embruns** : gouttes filées dans le sens de leur vitesse et effacées au contact de l'eau, deux fois plus fines et nombreuses en qualité haute ; brume (bouffées lentes, rétroéclairées à contre-jour) sur les gros impacts, la moustache et les crêtes qui fument, plafonnée selon la qualité (280 / 120 / 0). Lame d'eau sur le pont après un paquet de mer : front blanc de l'étrave au tableau, traînée qui s'écoule sous le vent.
- **Son** (tout est synthétisé, aucun fichier) : bus ambiance (vent, mer, pluie), effets (chocs, manœuvres, faune) et interface, avec un volume par bus dans les réglages (mémorisé). Ambiance et effets sont étouffés en vue cabine. Compresseur puis limiteur doux : rien ne sature, même gerbes et tonnerre cumulés. Plafond de 28 sons ponctuels (les secondaires sautent). Contexte suspendu quand le son est coupé ou l'onglet masqué, repris au geste suivant après une interruption. Sons d'événements : cliquet de winch, claquement de voile au choc, paquet de mer sur le pont, bôme à l'empannage ; le ruissellement de coque s'efface quand le bateau vole.

## En local

```bash
npm install
npm test          # rejeu de référence + API sur base en mémoire
npm run local     # http://localhost:3000 (base en mémoire, ou ta base si SUPABASE_URL est défini)
```

## Faire évoluer la physique ou la météo

Le chrono n'est valable que si le client et le serveur ont le même moteur. Après toute modification qui change la trajectoire d'un bateau (polaires, météo, manœuvres, pas de temps) :

1. Incrémente `ENGINE_VER` dans `public/index.html`. Le serveur refuse alors les journaux de l'ancienne version et les clients ouverts sont invités à recharger la page.
2. Régénère `scripts/fixtures/daily-ref.json` et `scripts/fixtures/weekly-ref.json` (un journal du nouveau moteur avec son `expectT`). Tant que ce n'est pas fait, `check-engine` ignore le test.

Évite de déployer un tel changement en pleine journée : les chronos déjà enregistrés ce jour-là viennent de l'ancien moteur.

## Limites des offres gratuites

- **Vercel Hobby** :
  - usage personnel et non commercial uniquement ;
  - 4 h de CPU actif par mois : un rejeu coûte 0,5 à 2,5 s, donc environ 6 000 à 25 000 envois par mois ;
  - 1 cron par jour, qui suffit ici.
- **Supabase Free** :
  - 500 Mo de base et 5 Go de sortie par mois. Un appel aux fantômes pèse jusqu'à ~300 Ko ; le top 10 est mis en cache par le CDN.
  - Le projet se met en pause après 7 jours sans activité. Le cron quotidien `/api/cron` le garde actif ; il efface aussi les journaux au-delà de 14 jours et les chronos au-delà de `KEEP_DAYS` (30 jours par défaut) ; Vendée Globe : journaux 45 jours, chronos 70 jours.

## Course en temps réel (Brest → La Corogne)

Le bateau avance aussi jeu fermé. Les ordres sont datés par le serveur en secondes de course ; toutes les 5 min, `/api/race?a=tick` fait avancer chaque bateau depuis son dernier état enregistré (pas de 5 s, moteur de course `RT_VER` distinct d'`ENGINE_VER`) et publie la flotte. Une tranche donne exactement le même bateau qu'un calcul d'un seul tenant (vérifié par `scripts/check-engine.js` et `scripts/test-race.js`).

Dans le jeu : menu « Brest → La Corogne » (inscription, liste d'attente), garde-robe avant le départ, temps à ×1 calé sur l'horloge ; à l'entrée et après chaque calcul du serveur, le jeu repart du dernier état serveur et rejoue les ordres jusqu'à maintenant. Flotte : 8 bateaux les plus proches en maquette, les autres jusqu'à 20 km en silhouettes (une seule géométrie instanciée) ; carte avec filtres, traînes, trajectoire médiane et trace du bateau choisi. Jeu fermé (bateau mené par le journal) : plafonds écoute 95 / 93 %, voiles 99 / 95 %, foils 85 / 80 % (journal à la main / routage appliqué) au lieu des aides du jeu ouvert ; perf du journal en 3 niveaux (15e valeur du réglage : −1 prudent, 0 conseillée, 1 attaque) : conseillée = perf conseillée du vent rencontré (pRec 98 % sous 8 nd, 96 % de 12 à 22 nd, 92 % au-delà de 28 nd), attaque +2 points (0,15 incident / h), prudent −3 points ; grosse brise en conseillée ou attaque : jusqu'à 0,06 incident / h à 30 nd ; incidents déterministes (départ au lof ou chute des foils) ; moins de 2 nm de côte devant : le bateau se met à la cape. Au départ, sans ordre : angle au vent du départ, aides auto, journal à la main, perf conseillée. Programmation : « + Point » puis clic sur la trajectoire prévue (heure de passage du bateau), cercle de cap coloré par la vitesse polaire, voile conseillée affichée à chaque point. Appliquer le routage : le moteur hors-ligne court la route dans l'espace (recalage toutes les 15 min). En local, `npm run local` crée une course d'essai qui part dans 2 min (`RT_START_MIN`), ou à une date donnée (`RT_START_AT=2027-01-04T20:00:00Z`).

Journal : chaque point placé sur la trajectoire est un **point à l'endroit** (ordre `p` : position, cap de la trajectoire, heure limite = heure estimée + 6 h). Il part quand le bateau franchit la perpendiculaire à sa trajectoire passant par le point (à 25 nm au plus sur le côté), quelle que soit l'heure : un incident, d'autres voiles ou un autre niveau de perf ne décalent plus l'endroit où le bateau change d'angle. Le virement ou l'empannage se décide au déclenchement, d'après le bord réel. Mode « Cap sur l'arrivée » : cap visé depuis la position réelle au déclenchement ; « Appliquer le routage » finit par ce point à 25 nm de l'arrivée quand le cap direct se tient. `{ r: 1 }` vide la file (chaque journal enregistré la remplace). Les incidents du jeu fermé sont tirés par bateau (`rtSeed(id joueur)`).

**Moteur figé** : `npm run rt:freeze` copie le moteur publié dans `api/_lib/rt/engine-v<RT_VER>.js` ; le serveur calcule chaque course avec le moteur de sa version, quoi qu'il arrive ensuite au jeu. `scripts/check-engine.js` vérifie que la copie donne l'empreinte de la fixture. Une fois une version figée, toute modification de la physique de course demande `RT_VER` + 1 (nouvelle copie, nouvelle course). Le jeu publié doit garder la physique de la course en cours, sinon l'écart affiché grandit entre deux recalages (mesuré à chaque recalage : `RTC.drifts`).

Répétition et charge : `npm run rehearsal` (160 inscrits pour 150 places, bots en direct, sur journal, absents, reprise en main, spammeur, calcul toutes les 5 min simulées jusqu'à la fermeture) ; `npm run loadtest -- 2000` (temps de calcul, taille de la flotte, rattrapage d'une panne). Mesures : 150 bateaux ≈ 0,35 s par calcul, flotte ≤ 53 Ko ; 2 000 bateaux ≈ 4 s, flotte ≈ 440 Ko. Chaque appel s'arrête à 40 s de calcul (Vercel coupe à 60 s) : une panne de 6 h se rattrape en quelques appels.

Date : départ le lundi 4 janvier 2027 à 21 h (Paris), fermeture de la ligne le mercredi 6 à 15 h (42 h : temps de référence 36 h 23 au routage conseillé × 1,15). `RT_RACES` donne le jour (saison) et l'heure UTC du départ (`h`) : jour, nuit et brise thermique suivent la vraie heure de la course.

Récompenses, à la fermeture : le serveur renvoie à chaque joueur son rang final (`me` → `award: { r, n, fin }`) ; le jeu le garde sur l'appareil et débloque les succès « Pionnier d'Offing » (tous les partants : titre et pavillon) et, pour les 3 premiers arrivés, « Vainqueur / 2ᵉ / 3ᵉ Brest → La Corogne » (titre et pavillon or, argent, bronze). Le titre affiché dans les classements est vérifié par le serveur sur le classement final (`titleOK`). La carto live montre 🥇🥈🥉 dès l'arrivée des 3 premiers.

Départ décalé : jusqu'à 2 h après le départ, s'il reste une place, un joueur peut encore partir (« Prendre le départ », garde-robe obligatoire, pas de liste d'attente). Son bateau quitte la ligne au pas de calcul qui suit son inscription (`start_t`, même état qu'au départ officiel), son temps reste compté depuis le départ officiel : la pénalité vaut son retard. Cartes (jeu et carto live) : au dézoom, 3 bateaux ou plus dans une case de 26–28 px fusionnent en une pastille (le podium et le bateau choisi restent visibles), un clic zoome dessus.

Mise en place : exécuter `supabase/migrations/0005_realtime_race.sql`, `0006_rt_date.sql` (date, flotte réécrite à chaque appel de rattrapage) puis `0007_rt_depart_decale.sql` (départ décalé, et points `p` du journal autorisés en base), puis, quand la course approche, activer `pg_cron` et `pg_net` et planifier l'appel (requête en commentaire à la fin du fichier). Coût mesuré : ≈ 0,3 s de calcul par tranche pour 150 bateaux (+ 0,14 s de chargement à froid).

## Ce que le rejeu garantit (et ce qu'il ne garantit pas)

- **Garanti** : la course est physiquement possible avec la météo du jour, sans téléportation, sans faux chrono et sans manœuvre instantanée. La trace du fantôme vient du serveur, pas du client.
- **Non garanti** : un joueur peut calculer ses ordres avec un programme (un routeur externe, par exemple). Pour aller plus loin, il faudrait des contrôles statistiques ou une limite de cadence des ordres.

## Endpoints

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/api/health` | état, jour du défi, version du moteur, tirage du jour |
| POST | `/api/register` | `{name}` crée un profil et renvoie `{id, token}` ; `{id, token, name}` renomme |
| GET | `/api/ghosts?course&cls&player[&mode=top][&week=1]` | fantômes du jour (traces allégées à 1 point toutes les 2 min) ou de la semaine (`week=1`, 1 point / 10 min) ; `mode=top` : le top 10, pour l'analyse de course |
| POST | `/api/me` | `{id, token}` : restaure un profil avec le code de récupération |
| POST | `/api/account` | comptes pseudo + mot de passe : `signup` (crée, ou protège le profil de l'appareil avec `id, token`), `login` (ouvre une session par appareil, renvoie la livrée), `logout`, `password` (ferme les autres sessions), `livery` (lit ou enregistre la livrée du compte, 300 Ko max). Mots de passe hachés avec scrypt ; 5 échecs = connexion bloquée 15 min. |
| POST | `/api/submit` | `{id, token, log}` : rejeu, enregistrement, rang |
| GET | `/api/leaderboard?course&cls&player[&week=1]` | top 50 du jour (ou de la semaine) et ta place |
| GET | `/api/leaderboard?vg=cumul[&ed][&player]` | Vendée Globe : classement au cumulé des 5 étapes d'une édition |
| GET | `/api/leaderboard?vg=palmares[&player]` | Vendée Globe : podium de chaque édition terminée |
| GET | `/api/cron` | ménage quotidien et archivage du podium du Vendée Globe (appelé par Vercel avec `CRON_SECRET`) |
| GET | `/api/race?a=info&race` | course temps réel : départ, places, inscrits, liste d'attente (cache 30 s) |
| GET | `/api/race?a=fleet&race` | course temps réel : dernier point, cap, vitesse et rang de chaque bateau, traînes de 6 h, trajectoire médiane (cache 2 min, recalculé toutes les 5 min) |
| GET | `/api/race?a=trace&race&n` | course temps réel : trace complète d'un bateau (1 point / 10 min) |
| POST | `/api/race` | `{a, id, token, race, …}` : `join` (`kit` facultatif ; place ou liste d'attente), `leave`, `kit`, `order` (`o: [genre, données]`, daté par le serveur ; 6 d'affilée puis 1 / 10 s, 3 dépassements = 5 min de blocage), `journal` (`pts`, 200 points, 1 envoi / 30 s), `me` (inscription, dernier état calculé, ordres en attente) |
| GET | `/live.html[?race]` | carto live publique de la course temps réel (sans compte) : terres du parcours (`live-land.json`, généré par `node scripts/build-live.js`), dernier point prolongé à cap et vitesse constants, traînes, trajectoire médiane, classement avec recherche, trace du bateau choisi |
| POST | `/api/race?a=tick` | calcul des positions de la course temps réel (Supabase `pg_cron` toutes les 5 min, avec `CRON_SECRET`) |
