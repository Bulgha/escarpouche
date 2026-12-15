# Escarpouche

Jeu de tir 3D en 1 contre 1, dans le navigateur, dans une salle de TP d'électronique.

## Jouer
- Un joueur clique sur **Créer une partie** et donne le code à 5 caractères.
- L'autre le tape dans **Rejoindre**.
- Premier à 10 éliminations.

Contrôles (clavier AZERTY) : ZQSD se déplacer · Espace sauter · Souris viser · Clic tirer · A / E capacités · M couper le son · Échap pause.

## Développer
```
npm install
npm run dev
```
Puis ouvrir http://localhost:5173. Les valeurs d'équilibrage sont dans `src/config.js`.

Chaque envoi sur la branche `main` met le jeu en ligne automatiquement (GitHub Pages).
