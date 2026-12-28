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
- **Entraînement solo** : contre un mannequin qui bouge, dans la salle de TP, la grande salle ou la vraie salle.
  Le choix du personnage n'a pas de limite de temps : on lance la manche avec le bouton **Lancer l'entraînement**.
  **Échap** propose de retourner au menu (« Non, rester » reprend l'entraînement).
- Avant chaque manche : 5 secondes pour choisir son personnage et son arme, puis la manche démarre toute seule.
- Une manche se termine quand une équipe est entièrement éliminée : l'autre équipe gagne la manche.
  Le score en haut de l'écran compte les manches gagnées ; la première équipe à 10 manches remporte la partie.
- En fin de partie, un tableau montre les dégâts, les éliminations et les morts de chaque joueur.
  Le jeu ne relance pas tout seul : seul l'hôte peut cliquer sur **Rejouer** (tout le monde peut revenir au menu).

Contrôles (clavier AZERTY) : ZQSD se déplacer · Espace sauter · Souris viser · Clic tirer · A / E capacités · M couper le son · Échap pause.

Les noms apparaissent dans le salon, dans les messages d'élimination (« Tu as éliminé Léa ! », « Éliminé par Hugo »),
sous « ÉLIMINÉ » quand on regarde un coéquipier, et dans le tableau de fin de partie. Le code est dans `src/names.js`.

## Salles
| Salle | Modes | Description |
|---|---|---|
| Salle de TP (20 × 28 m) | 1 contre 1, 2 contre 2 | Paillasses, armoires et une paillasse au centre |
| Grande salle (30 × 40 m) | 3 contre 3 | Deux fois plus de place. Deux rangées de grandes étagères font trois allées (gauche, centre, droite), avec un passage étroit au milieu de chaque rangée. Une baie de serveurs au centre. Chaque équipe part d'une zone peinte au sol à sa couleur, abritée derrière une grande étagère : les deux équipes ne se voient pas en début de manche |
| Vraie salle de TP (22 × 11 m) | Tous, si l'hôte coche « Jouer dans la vraie salle de TP » en créant la partie | Les salles 113 et 112 et leur bout de couloir, refaites d'après un scan 3D et agrandies de 20 % pour pouvoir circuler. On passe d'une salle à l'autre par la cloison ouverte, par le couloir ou en sautant sur les paillasses. Chaque équipe part d'une salle, cachée derrière le panneau central de la cloison |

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

## Personnages
| Personnage | A | E |
|---|---|---|
| Hugues | **Générateur** : signal qui blesse devant lui | **Fin de séance** : après E, il prend son temps (pas de limite, E pour annuler) ; au clic, le joueur le plus proche du viseur parmi ceux qu'il voit est désigné (n'importe quel joueur, pas besoin de viser précisément). L'élève doit ramasser 3 pinces par terre en 6 s (bleues ou rouges : la couleur de son équipe), sinon il est ligoté à une chaise (immobile, 2 fois moins de dégâts, ~10 clics pour se détacher, 8 s max) |
| Arthur | **Frappe aérienne** : un obus tombe là où il vise (explosion de 4 m) | **Cheveux roux** : il pose une perruque rousse par terre devant lui ; l'adversaire qui marche dessus la porte 5 s, et elle lui cache le haut et les côtés de l'écran |
| Gaspouille | **GHB** : grand verre posé par terre, l'adversaire qui marche dessus dort 2 s | **Enfant** : se bat à ses côtés avec une sucette, part au premier tir reçu |
| Julien | **Pipi chaud** : gros jet puissant de 5 s qui blesse (environ 10 m de portée) | **Jägerbomb** : il lance une bouteille de Jäger ; les adversaires à moins de 4 m de l'endroit où elle éclate sont bourrés 3 s (écran qui clignote, souris inversée) |
| Mael | **Manifestation** : pancarte « + de CAVU » levée = invincible mais très lent et sans tirer (8 s max, A pour la baisser) | **Tiers temps** : adversaires figés 1,5 s, mais Mael se bave dessus et voit flou |
| Victor | **Question de merde** : les adversaires reçoivent une question à deux réponses (touches 1 et 2) et ont 5 s pour répondre ; mauvaise réponse ou pas de réponse = vue aplatie 4 s | **Coup d'écharpe** : attrape un adversaire jusqu'à 12 m (même en visant un peu à côté) et le ramène devant Victor |
| Gilles | **Tremblement** : l'arme des adversaires tremble et vise mal pendant 3 s | **Auto-tremblement** : son arme à lui tremble 3 s, mais ses tirs font 2 fois plus de dégâts |

Le code des capacités est dans `src/abilities.js` (Générateur de Hugues) et `src/abilities/` (un fichier par personnage).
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
et `src/weaponModels.js` (formes 3D du condensateur et du câble).

Images des cartes de l'écran de choix : `public/assets/illustrations/<personnage>.jpeg` (format portrait 2:3, par exemple 600 x 900),
indiquées par `illustration` dans `src/characters.js`. Un personnage sans illustration a une étiquette à son nom.

## Développer
```
npm install
npm run dev
```
Puis ouvrir http://localhost:5173. Les valeurs d'équilibrage sont dans `src/config.js`.

Chaque envoi sur la branche `main` met le jeu en ligne automatiquement (GitHub Pages).

## Personnages animés (Blender)
Les modèles `public/models/hugues.glb`, `arthur.glb` et `gaspouille.glb` sont fabriqués automatiquement
à partir des modèles d'origine (`Hugues3D.glb`, `Arthur3D.jpeg`, `Gaspouille3D.jpeg`) : squelette,
pose « arme en main » et animations Repos, Marche, Tir, Lancer. Pour les refaire (Blender doit être installé) :
```
powershell -ExecutionPolicy Bypass -File blender\animer.ps1 -Planches
```
Les images de contrôle arrivent dans `blender\rendus\`. Le script est `blender\animer_personnages.py`.
