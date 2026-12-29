"""telecharger.py : range dans donnees/ les enregistrements de mouvements et les données MakeHuman (voir LISEZMOI.md)."""

import io
import tarfile
import urllib.request
from pathlib import Path

from chemins import CMU, MAKEHUMAN

MOUVEMENTS = ['07_12', '09_01', '16_09', '18_10', '19_08', '90_30', '93_08', '141_12', '142_04']
SOURCE_CMU = 'https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data'
SOURCE_MAKEHUMAN = 'https://registry.npmjs.org/ara3d-data/-/ara3d-data-1.4.0.tgz'


def lire(url):
    with urllib.request.urlopen(url) as r:
        return r.read()


for dossier in (CMU, MAKEHUMAN):
    Path(dossier).mkdir(parents=True, exist_ok=True)

for nom in MOUVEMENTS:
    sujet = nom.split('_')[0].zfill(3)
    with open(f'{CMU}{nom}.bvh', 'wb') as f:
        f.write(lire(f'{SOURCE_CMU}/{sujet}/{nom}.bvh'))
    print('mouvement', nom)

with tarfile.open(fileobj=io.BytesIO(lire(SOURCE_MAKEHUMAN))) as paquet:
    prefixe = 'package/assets/'
    for fichier in paquet.getmembers():
        if fichier.isfile() and fichier.name.startswith(prefixe):
            fichier.name = fichier.name[len(prefixe) :]
            paquet.extract(fichier, MAKEHUMAN, filter='data')
print('données MakeHuman')
