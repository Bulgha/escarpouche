# Escarpouche

Jeu de tir 3D en 1 contre 1 ou 2 contre 2, dans le navigateur, dans une salle de TP d'électronique.

## Jouer
- Un joueur clique sur **Créer une partie**, choisit **1 contre 1** ou **2 contre 2**, et donne le code à 5 caractères.
- Les autres le tapent dans **Rejoindre**.
- En 2 contre 2, chacun choisit son équipe (Bleus ou Rouges) dans le salon, puis l'hôte clique sur **Lancer la partie**.
- Avant chaque manche : 5 secondes pour choisir son personnage et son arme, puis la manche démarre toute seule.
- Une manche se termine quand une équipe est entièrement éliminée. Première équipe à 10 éliminations.

Contrôles (clavier AZERTY) : ZQSD se déplacer · Espace sauter · Souris viser · Clic tirer · A / E capacités · M couper le son · Échap pause.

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
