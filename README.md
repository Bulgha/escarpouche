# Escarpouche

Jeu de tir 3D en 1 contre 1 ou 2 contre 2, dans le navigateur, dans une salle de TP d'électronique.

## Jouer
- Un joueur clique sur **Créer une partie**, choisit **1 contre 1** ou **2 contre 2**, et donne le code à 5 caractères.
- Les autres le tapent dans **Rejoindre**.
- En 2 contre 2, chacun choisit son équipe (Bleus ou Rouges) dans le salon, puis l'hôte clique sur **Lancer la partie**.
- Avant chaque manche : 5 secondes pour choisir son personnage et son arme, puis la manche démarre toute seule.
- Une manche se termine quand une équipe est entièrement éliminée. Première équipe à 10 éliminations.

Contrôles (clavier AZERTY) : ZQSD se déplacer · Espace sauter · Souris viser · Clic tirer · A / E capacités · M couper le son · Échap pause.

## Personnages
| Personnage | A | E |
|---|---|---|
| Hugues | **Générateur** : signal qui blesse devant lui | **Fin de séance** : il désigne un élève (n'importe quel joueur) qui doit ramasser 3 pinces par terre en 10 s, sinon il est ligoté à une chaise (immobile, 2 fois moins de dégâts, ~20 clics pour se détacher, 8 s max) |
| Arthur | **Frappe aérienne** : un obus tombe là où il vise | **Mur de cheveux** : bloque la vue |
| Gaspouille | **GHB** : grand verre posé par terre, l'adversaire qui marche dessus dort 2 s | **Enfant** : se bat à ses côtés avec une sucette, part au premier tir reçu |
| Julien | **Pipi chaud** : gros jet de 5 s qui blesse | **Jägerbomb** : il lance une bouteille de Jäger ; les adversaires à moins de 4 m de l'endroit où elle éclate sont bourrés 3 s (écran qui clignote, souris inversée) |
| Mael | **Manifestation** : pancarte « + de CAVU » levée = invincible mais très lent et sans tirer (8 s max, A pour la baisser) | **Tiers temps** : adversaires figés 1,5 s, mais Mael se bave dessus et voit flou |
| Victor | **Question de merde** : les adversaires reçoivent une question à deux réponses (touches 1 et 2) ; mauvaise réponse ou pas de réponse = vue aplatie 4 s | **Coup d'écharpe** : attrape un adversaire jusqu'à 8 m et le ramène devant Victor |
| Gilles Roux | **Tremblement** : l'arme des adversaires tremble et vise mal pendant 3 s | **Auto-tremblement** : son arme à lui tremble 3 s, mais ses tirs font 2 fois plus de dégâts |

Le code des capacités est dans `src/abilities.js` (Générateur de Hugues, Arthur) et `src/abilities/` (un fichier par personnage).
Les questions de Victor sont dans `src/questions.js` : deux réponses par question, la bonne est toujours la première.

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
