# Escarpouche

Jeu de tir 3D en 1 contre 1, 2 contre 2 ou 3 contre 3, dans le navigateur, dans une salle de TP d'électronique.

## Jouer
- **Ton nom**, en haut du menu : le nom que voient les autres joueurs (16 caractères au plus). Le navigateur le garde
  pour la prochaine fois. On peut le changer à tout moment dans le menu, même dans le salon ou en pause.
  Sans nom, un joueur s'appelle « Joueur 2 », « Joueur 3 »…
- Un joueur clique sur **Créer une partie**, choisit **1 contre 1**, **2 contre 2** ou **3 contre 3**, et donne le code à 5 caractères.
- Les autres le tapent dans **Rejoindre**.
- En 2 contre 2 et en 3 contre 3, chacun choisit son équipe (Bleus ou Rouges) dans le salon, puis l'hôte clique
  sur **Lancer la partie** quand les deux équipes sont complètes.
- **Entraînement** : contre un mannequin qui bouge, dans la salle de TP, la grande salle ou la vraie salle.
  Le choix du personnage n'a pas de limite de temps : on lance la manche avec le bouton **Lancer l'entraînement**.
  **Échap** propose de retourner au menu (« Non, rester » reprend l'entraînement).
- Avant chaque manche : 5 secondes pour choisir son personnage et son arme, puis la manche démarre toute seule.
- Une manche se termine quand une équipe est entièrement éliminée : l'autre équipe gagne la manche.
  Le score en haut de l'écran compte les manches gagnées ; la première équipe à 10 manches remporte la partie.
- En fin de partie, un tableau montre les dégâts, les éliminations et les morts de chaque joueur.
  Le jeu ne relance pas tout seul : seul l'hôte peut cliquer sur **Rejouer** (tout le monde peut revenir au menu).

Contrôles (clavier AZERTY) : ZQSD se déplacer · Espace sauter · Souris viser · Clic tirer · A / E capacités · M couper le son · Échap pause.
Les touches sont aussi rappelées dans **Réglages**, avec le volume, la sensibilité de la souris, l'axe vertical,
la trajectoire avant de lancer, les effets électriques des menus et le compteur d'images par seconde (`src/settings.js`).

**Voir la trajectoire avant de lancer** (éteint au départ) : A ou E ne lance plus la capacité tout de suite, mais montre où
elle va partir ; un clic la lance, la même touche l'annule (`src/abilities/aiming.js` et `src/fx/preview.js`).

Les noms apparaissent dans le salon, dans les messages d'élimination (« Tu as éliminé Léa ! », « Éliminé par Hugo »),
sous « ÉLIMINÉ » quand on regarde un coéquipier, et dans le tableau de fin de partie. Le code est dans `src/names.js`.

## Salles
| Salle | Modes | Description |
|---|---|---|
| Salle de TP (20 × 28 m) | 1 contre 1, 2 contre 2 | Paillasses, armoires et une paillasse au centre |
| Grande salle (30 × 40 m) | 3 contre 3 | Deux fois plus de place. Deux rangées de grandes étagères font trois allées (gauche, centre, droite), avec un passage étroit au milieu de chaque rangée. Une baie de serveurs au centre. Chaque équipe part d'une zone peinte au sol à sa couleur, abritée derrière une grande étagère : les deux équipes ne se voient pas en début de manche |
| Vraie salle de TP (22 × 11 m) | Tous, si l'hôte choisit « Vraie salle de TP » en créant la partie | Les salles 113 et 112 et leur bout de couloir, refaites d'après un scan 3D et agrandies de 20 % pour pouvoir circuler. On peut sauter sur toutes les tables, courir dessus et tirer de là-haut ; les sauts y sont plus courts qu'ailleurs, à la taille de la salle. On passe d'une salle à l'autre par la cloison ouverte, par le couloir ou par-dessus les paillasses. Chaque équipe part d'une salle, cachée derrière le panneau central de la cloison |

Les deux premières salles sont symétriques (demi-tour autour du centre) : aucune équipe n'est avantagée.
La vraie salle ne l'est pas : les équipes y changent de côté à chaque manche.
Les meubles sont placés dans `src/map.js` ; les dimensions, les points de départ et la salle de chaque mode
sont dans `src/config.js` (`arena`, `bigArena`, `realRoom` et `match.rooms`).

### La vraie salle de TP
- `src/realRoom.js` : ce qui bloque les joueurs et les tirs (liste `SOLIDS`, en mètres réels) et l'éclairage.
- `public/models/salle_tp.glb` (la salle) et `salle_tp_reflets.webp` (ce qui se reflète dedans) : téléchargés
  seulement quand on va dans cette salle. En attendant, ou s'ils manquent, on joue dans une version simple
  faite de boîtes, avec exactement les mêmes obstacles.
- La lumière est calculée d'avance et rangée dans le modèle : si on déplace un meuble dans Blender, il faut
  refaire ce calcul (et déplacer son obstacle dans `SOLIDS`).
- Les fenêtres donnent sur le toit du bâtiment voisin. Une fenêtre, la porte de la 113 et celle du bout du couloir
  s'ouvrent pour de vrai pendant les happenings (`src/happenings/openings.js`).

### Les happenings
Quelqu'un débarque : la caméra de tous les joueurs se tourne vers lui, et c'est la trêve (ni tir, ni capacité, ni dégâts)
jusqu'à la fin. On peut toujours marcher. Seulement dans les salles qui ont des portes : pour l'instant, la vraie salle.
- **Mme Roux** entrouvre la porte et nous met un tunnel. Elle ne s'arrête que si un joueur s'approche et clique pour lui
  coller un ruban de scotch sur la bouche ; elle s'en va, et chacun retrouve sa caméra.
- **Victor** traverse la salle, passe par la fenêtre, fait un TikTok sur le toit et repart en sprintant.

C'est rare, pour que ça reste une surprise : à peu près **une partie sur cinq**, entraînement compris, et **jamais deux fois dans
la même partie**. L'hôte tire au sort au début de la partie : y en aura-t-il un, lequel, et pendant quelle manche (de la 2e à
la 8e). Les chances et le moment se règlent dans `src/config.js` (`happenings`) ; pour essayer une scène, y mettre `chance: 1`
et `rounds: [1, 1]`.

`src/happenings.js` s'occupe de ce qui est commun (tirage, caméra, trêve, réseau) et `src/happenings/` contient une scène par
fichier (`roux.js`, `victor.js`), le personnage (`actor.js`), les répliques de Mme Roux (`tunnel.js`) et les voix
(`speech.js`). Pour ajouter une scène : un fichier sur le modèle de `victor.js`, une ligne dans `SCENES`, et ses mouvements
faits comme expliqué dans `blender/happenings/`.

## Personnages
| Personnage | A | E |
|---|---|---|
| Hugues | **Générateur** : signal qui blesse devant lui | **Fin de séance** : après E, il prend son temps (pas de limite, E pour annuler) ; au clic, le joueur le plus proche du viseur parmi ceux qu'il voit est désigné (n'importe quel joueur, pas besoin de viser précisément). L'élève doit ramasser 3 pinces par terre en 6 s (bleues ou rouges : la couleur de son équipe), sinon il est ligoté à une chaise (immobile, 2 fois moins de dégâts, ~10 clics pour se détacher, 8 s max) |
| Arthur | **Frappe aérienne** : un obus tombe là où il vise (explosion de 4 m) | **Cheveux roux** : il pose une perruque rousse par terre devant lui ; l'adversaire qui marche dessus la porte 5 s, et elle lui cache le haut et les côtés de l'écran |
| Gaspouille | **GHB** : grand verre posé par terre, l'adversaire qui marche dessus dort 2 s | **Enfant** : se bat à ses côtés avec une sucette, part au premier tir reçu |
| Julien | **Pipi chaud** : gros jet puissant de 5 s qui blesse (environ 10 m de portée) | **Jägerbomb** : il lance une bouteille de Jäger ; les adversaires à moins de 4 m de l'endroit où elle éclate sont bourrés 3 s (ils voient double, souris inversée) |
| Mael | **Manifestation** : pancarte « + de CAVU » levée = invincible mais très lent et sans tirer (8 s max, A pour la baisser) | **Tiers temps** : adversaires figés 1,5 s, mais Mael se bave dessus et voit flou |
| Victor | **Question de merde** : les adversaires reçoivent une question à deux réponses (touches 1 et 2) et ont 5 s pour répondre ; mauvaise réponse ou pas de réponse = vue aplatie 4 s | **Coup d'écharpe** : attrape un adversaire jusqu'à 12 m (même en visant un peu à côté) et le ramène devant Victor |
| Gilles | **Tremblement** : l'arme des adversaires tremble et vise mal pendant 3 s | **Auto-tremblement** : son arme à lui tremble 3 s, mais ses tirs font 2 fois plus de dégâts |

Le code des capacités est dans `src/abilities.js` (règles communes) et `src/abilities/` (un fichier par personnage,
et `generator.js` pour le générateur de Hugues).
Les questions de Victor sont dans `src/questions.js` : deux réponses par question, la bonne est toujours la première.

## Armes
| Arme | Fonctionnement |
|---|---|
| Lance-pierre | Maintenir le clic pour charger : 25 à 80 dégâts |
| Sarbacane | 40 dégâts, un tir toutes les 0,8 s |
| Boomerang | 20 dégâts, revient dans la main |
| Condensateur explosif | Lancé en cloche, un toutes les 1,5 s. Il explose en redescendant à 1 m du sol, ou tout de suite s'il touche quelqu'un ; il rebondit sur les murs et le plafond (et explose s'il retombe sur le dessus d'un meuble). 35 dégâts au centre de l'explosion, de moins en moins jusqu'à 0 à 3 m. Jamais de dégâts pour le lanceur ni ses coéquipiers |
| Câble coaxial | Coup de fouet : le bout du câble part jusqu'à 6 m puis revient dans la main. 35 dégâts à la première personne touchée, un coup toutes les 0,9 s |

Le code des armes est dans `src/weapons.js` (projectiles), `src/combat.js` (tirs, dégâts, explosion du condensateur)
et `src/fx/rigs.js` (gestes des mains à la première personne).

Images des cartes de l'écran de choix : `public/assets/illustrations/<personnage>.jpeg` (format portrait 2:3, par exemple 600 x 900),
indiquées par `illustration` dans `src/characters.js`. Sans illustration, le jeu photographie lui-même le personnage en 3D
(`src/portraits.js`), comme il le fait pour les armes.

## Des attaques réalistes
- **Objets** : `public/models/armes.glb`, `mains.glb`, `capacites.glb` et `generateur.glb`, modélisés dans Blender. Si un
  fichier manque, le jeu utilise des formes simples : on peut toujours jouer.
- **Effets** (`src/fx/`) : fumée et feu simulés (`sprites.js`), débris qui rebondissent (`debris.js`), marques sur les murs
  (`decals.js`), éclairs qui éclairent la salle (`lights.js`), câble et écharpe souples (`cable.js`, `scarf.js`), reflets de
  la salle sur le métal et le verre (`environment.js`), ce que voit un joueur endormi, figé ou bourré (`screenEffects.js`).
  Un tir abîme différemment le plâtre, le bois, le métal, le verre ou le carrelage (`surfaces.js`).
- **Sons** : aucun fichier audio. Chaque son est calculé au démarrage d'après l'objet qui le produit (`src/fx/sounds.js`,
  une recette par son) et résonne selon la taille de la salle.
- **Répétition** (`rehearsal.js`) : pendant que les menus cachent le jeu, chaque effet est joué une fois, sans son, pour
  que rien ne fige l'image au premier tir.

## L'interface
Les menus se passent dans la vraie salle, la nuit. Le titre est un fil lumineux posé sur le mur, et le tableau blanc porte
les menus. Un bouton est un texte sur un fil : sous la souris, le fil passe sous tension, prend la forme d'un signal
(sinus, carré, triangle, trame série, charge de condensateur…), et les oscilloscopes de la salle l'affichent.
- `index.html` : les écrans. `data-signal` donne le signal de chaque bouton.
- `src/style.css` : les couleurs et les polices sont au début du fichier.
- `src/electric/` : les lumières de la salle (`night.js`), les signaux (`stage.js`, `wave.js`), les oscilloscopes
  (`scope.js`), les arcs (`arcs.js`), les icônes des armes et des capacités (`icons.js`).
- `public/assets/menu/` : l'image de la salle, une par lumière, additionnées à l'écran.

Les polices B612 et Playwrite sont libres (licences dans `src/fonts/`). Les effets se calment tout seuls si l'ordinateur
demande moins d'animations, et le réglage « Effets électriques » les coupe.

## Développer
```
npm install
npm run dev
```
Puis ouvrir http://localhost:5173. Les valeurs d'équilibrage sont dans `src/config.js`.

Chaque envoi sur la branche `main` met le jeu en ligne automatiquement (GitHub Pages).

## Personnages animés (Blender)
Les modèles des personnages (`public/models/`) sont fabriqués par `blender\animer_personnages.py` à partir de modèles
immobiles : squelette, pose « arme en main » et animations Repos, Marche, Tir, Lancer.
- Hugues, Arthur et Gaspouille : modèles d'origine `Hugues3D.glb`, `Arthur3D.jpeg`, `Gaspouille3D.jpeg`.
- Victor, Julien et Mael : modèles faits d'après leur photo, `Victor3D.glb`, `Julien3D.glb`, `Mael3D.glb`. Chacun est
  accompagné d'un `.json` qui donne la place de ses articulations.

Ces fichiers d'origine restent sur ton PC, dans le dossier du projet : ils ne sont pas publiés. Pour refaire les
personnages (Blender doit être installé) :
```
powershell -ExecutionPolicy Bypass -File blender\animer.ps1 -Planches
```
Les images de contrôle arrivent dans `blender\rendus\`. Pour n'en refaire qu'un, ajouter son nom avant `-Planches`.
On peut ensuite compresser un modèle avec `blender\emballer.mjs` (1 Mo → 400 Ko, facultatif). Si la main d'un personnage
change, régler sa ligne dans `SHAPES` (`src/avatarArms.js`). Gilles n'a pas encore de modèle : il a une forme simple.

## Crédits
- Mouvements de Mme Roux et de Victor : « The data used in this project was obtained from mocap.cs.cmu.edu. The database was
  created with funding from NSF EIA-0196217. » (fichiers BVH convertis par B. Hahne), retouchés et complétés à la main.
- Corps de Mme Roux : données libres de MakeHuman (CC0). Le personnage est inventé.
- Formes de Victor, Julien et Mael : ébauchées avec TripoSG (licence MIT), puis reprises d'après leur photo.
- Moteur 3D : Three.js (MIT). Connexion entre joueurs : PeerJS (MIT). Polices : B612 et Playwrite (OFL).
