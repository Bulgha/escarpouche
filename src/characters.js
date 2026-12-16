// Liste des personnages : nom, apparence, capacités (affichées sur l'écran de choix).
//
// face : zone du visage dans l'image du portrait, en fractions de l'image
//        (u0,u1 = gauche → droite ; v0,v1 = bas → haut). Sert à plaquer le visage sur la tête.
// sleeve : couleur des avant-bras (manches longues = couleur du haut ; t-shirt = peau).

export const CHARACTERS = {
  hugues: {
    name: 'Hugues', color: 0x3b7dd8, portrait: 'assets/Hugues.jpeg',
    face: { u0: 0.434, u1: 0.563, v0: 0.735, v1: 0.94 },
    hair: 0x3a3530, skin: 0xe0a882, top: 0x2b2b2e, legs: 0x1c1c1f, shoes: 0x111111,
    abilities: ['Générateur', 'Pince'],
  },
  arthur: {
    name: 'Arthur', color: 0xd8583b, portrait: 'assets/Arthur.jpeg',
    face: { u0: 0.416, u1: 0.601, v0: 0.70, v1: 0.90 },
    hair: 0xb5713a, skin: 0xf0c0a0, top: 0xc8b08a, legs: 0x2b3240, shoes: 0x2a2a2a,
    abilities: ['Frappe aérienne', 'Mur de cheveux'],
  },
  gaspouille: {
    name: 'Gaspouille', color: 0x4caf50, portrait: 'assets/Gaspouille.jpeg',
    face: { u0: 0.384, u1: 0.591, v0: 0.785, v1: 0.948 },
    hair: 0x6b4a2e, skin: 0xf2c4a6, top: 0x232325, legs: 0x1e2128, shoes: 0x151515,
    abilities: ['GHB', 'Enfant'],
  },
  // Julien et Mael : pas encore de modèle 3D, ils ont la forme simple avec leur visage.
  // Portraits recadrés à partir de Julien.jpeg et Mael.jpeg (dossier du projet).
  julien: {
    name: 'Julien', color: 0xf2c12e, portrait: 'assets/Julien.jpeg',
    face: { u0: 0.283, u1: 0.717, v0: 0.156, v1: 0.706 },
    hair: 0x5b3f2a, skin: 0xe7b48f, top: 0xa3a3a5, legs: 0x2a2a2c, shoes: 0x9a9ca0, sleeve: 0xe7b48f,
    abilities: ['Pipi chaud', 'Pouvoir de la famille'],
  },
  mael: {
    name: 'Mael', color: 0x9b59b6, portrait: 'assets/Mael.jpeg',
    face: { u0: 0.293, u1: 0.713, v0: 0.260, v1: 0.794 },
    hair: 0x6b4a30, skin: 0xf0c4a8, top: 0x232325, legs: 0xc8b48a, shoes: 0x222222,
    abilities: ['Manifestation', 'Tiers temps'],
  },
};

export const DEFAULT_CHARACTER = 'hugues';
