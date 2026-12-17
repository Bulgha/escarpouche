// Toutes les valeurs d'équilibrage du jeu, au même endroit.
// Modifie un chiffre ici, recharge la page : le jeu s'adapte.

export const CONFIG = {
  player: {
    maxHealth: 100,
    walkSpeed: 7.5,        // m/s : arcade et nerveux
    jumpSpeed: 7,          // vitesse verticale au moment du saut (m/s)
    gravity: 22,           // m/s²
    airControl: 0.6,       // contrôle en l'air (0 = aucun, 1 = total)
    eyeHeight: 1.6,        // hauteur des yeux (m)
    radius: 0.35,          // rayon de collision (m)
    height: 1.8,
    mouseSensitivity: 0.0022,
  },

  arena: {
    width: 20,             // largeur de la salle (m) — axe X
    length: 28,            // longueur de la salle (m) — axe Z
    wallHeight: 4,
    // Points d'apparition symétriques, par équipe : le 1er sert en 1c1, les 2 suivants en 2c2
    spawns: {
      A: [{ x: 0, z: 12, yaw: 0 }, { x: -2.5, z: 12, yaw: 0 }, { x: 2.5, z: 12, yaw: 0 }],                   // regarde vers -Z
      B: [{ x: 0, z: -12, yaw: Math.PI }, { x: 2.5, z: -12, yaw: Math.PI }, { x: -2.5, z: -12, yaw: Math.PI }], // regarde vers +Z
    },
  },

  // Armes. Vitesses en m/s, rayons de collision en m.
  weapons: {
    slingshot: {
      minDamage: 25, maxDamage: 80,
      fullChargeTime: 1.2,       // temps pour charger à fond (s)
      minSpeed: 30, maxSpeed: 60, // vitesse du caillou selon la charge
      gravity: 6,                // le caillou retombe un peu
      reload: 0.4,               // délai après un tir (s)
      radius: 0.12,
    },
    blowgun: {
      damage: 40,
      fireInterval: 0.8,         // un tir toutes les 0,8 s
      speed: 70,
      gravity: 0,
      radius: 0.07,
    },
    boomerang: {
      damage: 20,
      range: 15,                 // distance avant de faire demi-tour (m)
      speed: 20,
      returnSpeed: 24,
      radius: 0.7,               // grande zone de collision
      maxFlightTime: 4,          // sécurité : revient dans la main au bout de 4 s quoi qu'il arrive
    },
  },

  combat: {
    hitRadius: 0.45,             // rayon de la "boîte de touche" d'un joueur
    hitHeight: 1.9,
  },

  // Capacités des personnages
  characters: {
    hugues: {
      generator: {
        damagePerTick: 15,       // dégâts au contact du générateur…
        minDamagePerTick: 15,    // …et au bout du signal (mettre moins pour que ça baisse avec la distance)
        tickInterval: 0.5,       // un "coup" de signal toutes les 0,5 s
        maxActive: 1,            // un seul générateur, actif jusqu'à la fin de la manche
        placeDistance: 1.8,      // posé à 1,8 m devant Hugues
        size: [1.1, 1.7, 1.1],   // largeur, hauteur, profondeur (taille humaine)
        beamRange: 14,           // longueur max du signal (s'arrête aux murs et armoires)
        beamWidth: 2.2,          // largeur de la zone touchée
        beamHeight: 2.4,
      },
      pince: {
        damage: 30, range: 5, cooldown: 8,
        speed: 11,               // la pince avance à 11 m/s
        radius: 0.4,
        gravity: 0,
      },
    },
    arthur: {
      airstrike: {
        delay: 2,              // impact 2 s après la pose du repère
        radius: 3,             // rayon de l'explosion (m)
        damage: 50,
        cooldown: 15,
        maxRange: 30,          // si on vise trop haut, repère posé à 30 m maximum
        planeHeight: 3.3,      // l'avion vole juste sous le plafond
        planeSpeed: 15,
        fallTime: 0.5,         // durée de chute de l'obus
      },
      hairWall: {
        duration: 8,
        cooldown: 15,
        distance: 2.5,         // posé à 2,5 m devant Arthur
        width: 5,
        height: 4,             // jusqu'au plafond : bloque complètement la vue
        riseTime: 0.4,         // temps pour sortir du sol
      },
    },
    gaspouille: {
      ghb: {
        cooldown: 10,
        sleep: 2,              // l'adversaire qui marche sur le verre dort 2 s
        radius: 0.6,           // il suffit de passer à 0,6 m du verre
        maxActive: 2,          // verres posés en même temps (le plus ancien disparaît)
        placeDistance: 0.8,    // posé juste devant Gaspouille
      },
      kid: {
        cooldown: 20,
        lifetime: 15,          // l'enfant repart au bout de 15 s… ou au premier tir reçu
        speed: 5,              // court moins vite qu'un joueur (7,5 m/s)
        damage: 8,             // un coup de sucette…
        hitInterval: 0.8,      // …toutes les 0,8 s
        reach: 1.1,            // portée de la sucette (m)
        height: 1.15,          // taille de l'enfant (pour le toucher)
        radius: 0.3,
      },
    },
    julien: {
      pee: {
        duration: 6,
        cooldown: 15,          // compté à partir du début du pipi
        damagePerTick: 4,
        tickInterval: 0.25,    // 16 dégâts par seconde au maximum
        speed: 8,              // vitesse du jet (m/s) : environ 5 m de portée
        width: 0.25,           // épaisseur du jet pour toucher
      },
      jagerbomb: {
        duration: 3,           // adversaires bourrés 3 s : écran qui clignote, souris inversée
        cooldown: 20,
      },
    },
    mael: {
      sign: {
        maxDuration: 8,        // la pancarte se baisse toute seule au bout de 8 s
        cooldown: 6,           // compté à partir du moment où elle est baissée
        speedFactor: 0.25,     // très lent : 25 % de la vitesse normale
      },
      tiersTemps: {
        freeze: 3,             // adversaires figés 3 s (ni bouger, ni tirer)…
        blur: 3,               // …et Mael voit flou pendant 3 s…
        drool: 1.5,            // …avec de la bave sur son écran pendant 1,5 s
        cooldown: 20,
      },
    },
    victor: {
      question: {
        cooldown: 20,
        answerTime: 10,        // secondes pour répondre (les questions sont dans src/questions.js)
        penalty: 4,            // mauvaise réponse ou trop tard : vue aplatie 4 s de plus
        flatten: 0.25,         // vue aplatie : l'image ne fait plus que 25 % de la hauteur de l'écran
      },
      scarf: {
        cooldown: 10,
        range: 8,              // portée (m) : l'écharpe s'arrête aux murs et aux meubles
        speed: 40,             // vitesse de l'écharpe (m/s)
        width: 0.3,            // épaisseur de l'écharpe pour toucher (m)
        pullDistance: 1.5,     // l'adversaire touché est ramené à 1,5 m devant Victor…
        pullSpeed: 20,         // …à 20 m/s…
        pullHop: 7,            // …avec un petit saut pour passer par-dessus les paillasses
      },
    },
    gilles: {
      tremor: {
        duration: 5,           // les armes des adversaires tremblent 5 s…
        spread: 5,             // …et leurs tirs partent jusqu'à 5 degrés de travers
        cooldown: 20,
      },
      crack: {
        duration: 5,           // écran cassé chez les adversaires pendant 5 s
        cooldown: 20,
      },
    },
  },

  audio: {
    volume: 0.5,           // volume général (0 à 1) ; touche M pour couper
    falloff: 0.15,         // plus c'est grand, plus les sons lointains sont faibles
  },

  network: {
    sendRate: 20,          // envois de position par seconde
    interpDelay: 0.1,      // on affiche l'adversaire avec 100 ms de retard pour lisser
  },

  match: {
    players: { '1v1': 2, '2v2': 4 }, // nombre de joueurs selon le mode
    killsToWin: 10,        // éliminations (d'équipe en 2c2) pour gagner
    pickTime: 5,      // secondes pour choisir perso + arme (validé à la fin)
    roundEndTime: 2.5, // pause après une élimination avant l'écran de choix
  },
};
