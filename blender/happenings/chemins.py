"""chemins.py : où sont les données téléchargées (voir LISEZMOI.md) et où ranger les fichiers de travail."""

import os
from pathlib import Path

DONNEES = Path(os.environ.get('ESCARPOUCHE_DONNEES') or Path(__file__).resolve().parent / 'donnees')
MAKEHUMAN = f'{DONNEES}/makehuman/'  # corps, vêtements et cheveux libres (CC0)
CMU = f'{DONNEES}/cmu/'  # enregistrements de mouvements (.bvh)


def travail(nom):
    """Dossier des images de contrôle et des fichiers intermédiaires d'un personnage."""
    d = DONNEES / 'travail' / nom
    d.mkdir(parents=True, exist_ok=True)
    return f'{d}/'
