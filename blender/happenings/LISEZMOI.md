# Personnages et mouvements des happenings

| Fichier du jeu | Personnage | Mouvements |
|---|---|---|
| `public/models/roux.glb` | `roux_modele.py` (Mme Roux, inventée) | `roux.py` |
| `public/models/victor_toit.glb` | `Victor3D.glb` (voir le README) | `victor.py` |

Les mouvements sont écrits en coordonnées du jeu (mètres, y vers le haut) : le personnage reste à l'origine, et ce sont ses
os qui l'emmènent à la porte, sur le tabouret, par la fenêtre… Si un obstacle bouge dans `src/realRoom.js`, il faut le
déplacer aussi en haut de `victor.py`, puis refaire le fichier.

## Préparer
Python 3.13 avec Blender en module, puis les données libres (100 Mo, une seule fois, rangées dans `donnees/`) :
```
pip install bpy numpy scipy pillow
python blender/happenings/telecharger.py
```

## Refaire Mme Roux
```
python blender/happenings/roux_modele.py corps.glb
python blender/happenings/roux.py corps.glb roux.glb
node blender/emballer.mjs roux.glb public/models/roux.glb 84
```

## Refaire le TikTok de Victor
Depuis le dossier du projet, avec `Victor3D.glb` et `Victor3D.json` à côté de `package.json` :
```
blender -b --factory-startup --python blender/animer_personnages.py -- Victor3D.glb anime.glb journal.txt - victor_T.glb
python blender/happenings/victor.py victor_T.glb toit.glb
node blender/emballer.mjs toit.glb public/models/victor_toit.glb 86
```
Le script affiche les moments importants (saut, fenêtre, danse…) : les recopier dans `AT`, en haut de
`src/happenings/victor.js`. Avec `vite` à la fin de la commande, il ne dessine pas les images de contrôle.

## Ajouter un mouvement
- `mouvements.py` : reprend un enregistrement sur n'importe quel squelette du jeu (`transfere`), le fait marcher le long d'un
  chemin, pose les pieds et les mains au bon endroit, mélange deux mouvements, écrit le `.glb`.
- `squelette.py` : dessine un mouvement en bonshommes bâtons, pour le contrôler sans lancer le jeu.
- `makehuman.py`, `makehuman_blender.py`, `personnage.py` : fabriquent un personnage habillé, avec un visage qui parle.
- Les enregistrements disponibles sont décrits sur http://mocap.cs.cmu.edu ; ajouter leur numéro dans `telecharger.py`.

## Licences
- Mouvements : « The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from
  NSF EIA-0196217. » Fichiers BVH convertis par B. Hahne.
- Corps, cheveux et vêtements : MakeHuman (CC0), dans le paquet npm `ara3d-data`.
