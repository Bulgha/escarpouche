// Toutes les valeurs d'équilibrage du jeu, au même endroit.
// Modifie un chiffre ici, recharge la page : le jeu s'adapte.

export const CONFIG = {
  player: {
    maxHealth: 100,
    walkSpeed: 7.5,        // m/s : arcade et nerveux
    jumpSpeed: 7,          // vitesse verticale au moment du saut (m/s)
    gravity: 22,           // m/s²
    airControl: 0.6,       // contrôle en l'air (0 = aucun, 1 = total)
    airSpeed: 7.5,         // vitesse gardée pendant un saut (m/s) : elle règle sa longueur
    ledge: 0.4,            // en sautant contre un meuble bas, on monte dessus s'il manque moins de 40 cm…
    maxClimb: 1.5,         // …mais jamais sur les meubles de plus de 1,5 m (armoires, étagères)
    eyeHeight: 1.6,        // hauteur des yeux (m)
    seated: 0.3,           // assis (ligoté à une chaise) : la vue descend de 30 cm
    radius: 0.35,          // rayon de collision (m)
    height: 1.8,
    mouseSensitivity: 0.0022,
  },

  // Les salles (meubles placés dans src/map.js). La salle de chaque mode est dans match.rooms, plus bas.
  // Points d'apparition symétriques, 3 par équipe : le 1er sert en 1c1, les 2 suivants en 2c2, les 3 en 3c3.
  arena: {                 // Salle de TP : 1c1, 2c2, entraînement
    width: 20,             // largeur de la salle (m) — axe X
    length: 28,            // longueur de la salle (m) — axe Z
    wallHeight: 4,
    spawns: {
      A: [{ x: 0, z: 12, yaw: 0 }, { x: -2.5, z: 12, yaw: 0 }, { x: 2.5, z: 12, yaw: 0 }],                   // regarde vers -Z
      B: [{ x: 0, z: -12, yaw: Math.PI }, { x: 2.5, z: -12, yaw: Math.PI }, { x: -2.5, z: -12, yaw: Math.PI }], // regarde vers +Z
    },
    dummy: { z: -7, swing: 6 }, // entraînement : le mannequin va et vient à z = -7, jusqu'à 6 m du centre
  },
  bigArena: {              // Grande salle : 3c3 (2 fois plus de place que la salle de TP)
    width: 30,
    length: 40,
    wallHeight: 4,
    spawns: {
      A: [{ x: 0, z: 17.5, yaw: 0 }, { x: -2.5, z: 17.5, yaw: 0 }, { x: 2.5, z: 17.5, yaw: 0 }],
      B: [{ x: 0, z: -17.5, yaw: Math.PI }, { x: 2.5, z: -17.5, yaw: Math.PI }, { x: -2.5, z: -17.5, yaw: Math.PI }],
    },
    dummy: { z: -9.5, swing: 4 },
  },
  realRoom: {              // Vraie salle de TP, d'après un scan (salles 113 et 112) : au choix, dans tous les modes
    scale: 1.2,            // agrandie de 20 % : à taille réelle, on passe à peine entre les paillasses
    width: 21.8,           // dimensions une fois agrandie, couloir compris
    length: 11.4,
    wallHeight: 3.92,
    swapSides: true,       // elle n'est pas symétrique : les équipes changent de côté à chaque manche
    // Lumière des joueurs et des objets (la salle a la sienne, dans son modèle) : le sol et les murs orange
    // la réchauffent, et elle tombe presque droit du plafond
    light: { ground: 0xa88a70, ambient: 1.9, sun: 1.5, sunPosition: [6, 30, 4] },
    // Son saut : aussi haut, à 15 cm près (on monte toujours sur les tables), mais 2 fois plus court que dans les
    // grandes salles, 2,3 m avec de l'élan. L'élan se perd en l'air, et on retombe plus vite.
    jump: { jumpSpeed: 7.55, gravity: 30, airSpeed: 3.2 },
    kidJumps: true,        // l'enfant de Gaspouille saute sur les tables : les rangées sont trop longues à contourner
    spawns: {
      // Chaque équipe démarre dans une salle, cachée de l'autre par le panneau central de la cloison
      A: [{ x: -9.9, z: 1.9, yaw: -Math.PI / 2 }, { x: -9.4, z: 1.35, yaw: -Math.PI / 2 }, { x: -9.4, z: 2.45, yaw: -Math.PI / 2 }], // 113
      B: [{ x: 9, z: 1.9, yaw: Math.PI / 2 }, { x: 8, z: 2.45, yaw: Math.PI / 2 }, { x: 8, z: 1.35, yaw: Math.PI / 2 }],            // 112
    },
    dummy: { z: -2.1, swing: 7 }, // le mannequin va et vient dans l'allée, le long du mur du couloir
  },

  // Happenings : dans les salles qui ont des portes (la vraie salle), quelqu'un débarque et tout le monde le regarde.
  // Un seul par partie au plus, et la plupart des parties n'en ont pas : ça doit rester une surprise.
  happenings: {
    chance: 1 / 5,         // une partie sur cinq, entraînement compris (0 : jamais, 1 : à chaque partie)
    rounds: [2, 8],        // il arrive pendant une de ces manches, au hasard (une partie en compte au moins 10)…
    delay: [6, 20],        // … après tant de secondes de jeu ; si elle finit avant, ce sera à la suivante
    quiet: 6,              // jamais juste après le début d'une manche
    reach: 1.9,            // de quelle distance on peut scotcher la bouche de Mme Roux (m)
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
    capacitor: {                 // Condensateur explosif
      damage: 35,                // dégâts au centre de l'explosion…
      blastRadius: 3,            // …de moins en moins en s'éloignant : 0 à 3 m du centre
      fireInterval: 1.5,         // un lancer toutes les 1,5 s
      speed: 15,
      lift: 0.3,                 // lancé un peu vers le haut : trajectoire en cloche
      gravity: 16,
      burstHeight: 1,            // explose en redescendant à 1 m du sol
                                 // (ou tout de suite s'il touche quelqu'un ; il rebondit sur les murs et le plafond)
      radius: 0.15,
    },
    coax: {                      // Câble coaxial : coup de fouet
      damage: 35,
      fireInterval: 0.9,         // un coup toutes les 0,9 s
      range: 6,                  // le bout du câble part jusqu'à 6 m…
      speed: 32,                 // …très vite…
      returnSpeed: 26,           // …puis revient dans la main (sans toucher personne au retour)
      radius: 0.3,               // bout du câble assez large pour toucher facilement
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
      endOfClass: {              // Fin de séance
        cooldown: 25,            // (pas de limite de temps pour choisir l'élève : E pour annuler)
        pliers: 3,               // pinces à ramasser par terre…
        collectTime: 6,          // …en moins de 6 s, sinon ligoté à une chaise
        minDistance: 3,          // les pinces apparaissent entre 3 et 7 m de l'élève désigné
        maxDistance: 7,
        pickRadius: 0.9,         // il suffit de passer à 0,9 m d'une pince pour la ramasser
        clicks: 10,              // ligoté : environ 10 clics rapides pour se détacher…
        untieDecay: 0.12,        // …la barre redescend de 12 % par seconde quand on ne clique pas…
        maxTied: 8,              // …et on est détaché au bout de 8 s quoi qu'il arrive
        damageTaken: 0.5,        // ligoté : 2 fois moins de dégâts reçus
      },
    },
    arthur: {
      airstrike: {
        delay: 2,              // impact 2 s après la pose du repère
        radius: 4,             // rayon de l'explosion (m)
        damage: 50,
        cooldown: 15,
        maxRange: 30,          // si on vise trop haut, repère posé à 30 m maximum
        planeHeight: 3.3,      // l'avion vole juste sous le plafond
        planeSpeed: 15,
        fallTime: 0.5,         // durée de chute de l'obus
      },
      redHair: {               // Cheveux roux
        cooldown: 15,
        duration: 5,           // l'adversaire qui marche sur la perruque la porte 5 s :
                               // elle lui cache le haut et les côtés de l'écran
        radius: 0.7,           // il suffit de passer à 0,7 m de la perruque
        maxActive: 2,          // perruques posées en même temps (la plus ancienne disparaît)
        placeDistance: 0.8,    // posée juste devant Arthur
      },
    },
    gaspouille: {
      ghb: {
        cooldown: 10,
        sleep: 2,              // l'adversaire qui marche sur le verre dort 2 s
        radius: 0.6,           // il suffit de passer à 0,6 m du verre
        size: 2.5,             // taille du verre : 2,5 fois un vrai verre (bien visible)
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
        duration: 5,
        cooldown: 15,          // compté à partir du début du pipi
        damagePerTick: 8,
        tickInterval: 0.25,    // 32 dégâts par seconde au maximum
        drops: 220,            // gouttes par seconde (le débit du jet)
        speed: 12,             // puissance du jet (m/s) : environ 10 m de portée (15 m en visant un peu vers le haut)
        width: 0.25,           // épaisseur du jet pour toucher
      },
      jagerbomb: {
        duration: 3,           // adversaires bourrés 3 s : ils voient double, souris inversée
        radius: 4,             // zone autour de la bouteille éclatée (m)
        throwSpeed: 13,        // vitesse de la bouteille lancée (m/s)
        gravity: 14,           // elle retombe en cloche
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
        freeze: 1.5,           // adversaires figés 1,5 s (ni bouger, ni tirer)…
        blur: 1.5,             // …et Mael voit flou pendant 1,5 s…
        drool: 1.5,            // …avec de la bave sur son écran pendant 1,5 s
        cooldown: 15,
      },
    },
    victor: {
      question: {
        cooldown: 20,
        answerTime: 5,         // secondes pour répondre (les questions sont dans src/questions.js)
        penalty: 4,            // mauvaise réponse ou trop tard : vue aplatie pendant 4 s
        flatten: 0.25,         // vue aplatie : l'image ne fait plus que 25 % de la hauteur de l'écran
      },
      scarf: {
        cooldown: 10,
        range: 12,             // portée (m) : l'écharpe s'arrête aux murs et aux meubles
        speed: 40,             // vitesse de l'écharpe (m/s)
        width: 1,              // largeur de la zone qui attrape (m) : elle attrape même en visant un peu à côté
        pullDistance: 1.5,     // l'adversaire touché est ramené à 1,5 m devant Victor…
        pullSpeed: 20,         // …à 20 m/s…
        pullHop: 7,            // …avec un petit saut pour passer par-dessus les paillasses
      },
    },
    gilles: {
      tremor: {
        duration: 3,           // les armes des adversaires tremblent 3 s…
        spread: 5,             // …et leurs tirs partent jusqu'à 5 degrés de travers
        cooldown: 20,
      },
      selfTremor: {
        duration: 3,           // Auto-tremblement : l'arme de Gilles tremble 3 s (mêmes tirs de travers)…
        damage: 2,             // …mais ses tirs font 2 fois plus de dégâts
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
    players: { '1v1': 2, '2v2': 4, '3v3': 6 }, // nombre de joueurs selon le mode
    rooms: { '1v1': 'arena', '2v2': 'arena', '3v3': 'bigArena' }, // salle de chaque mode (voir plus haut)
    roundsToWin: 10,       // manches à gagner pour remporter la partie (le score en haut de l'écran)
    pickTime: 5,      // secondes pour choisir perso + arme (validé à la fin)
    roundEndTime: 2.5, // pause après une élimination avant l'écran de choix
  },
};
