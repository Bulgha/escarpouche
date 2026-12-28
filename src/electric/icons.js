// Icônes des armes et des capacités : des traits blancs, comme la sérigraphie d'une carte électronique.
// Chaque icône tient dans un carré de 48 × 48.

const dot = (x, y, r = 1.6) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

export const ICONS = {
  // Armes
  slingshot: `M24 44V29M24 29C15 28 12 21 12 9M24 29C33 28 36 21 36 9M12 11L21 22M36 11L27 22M20 22h8v4h-8z`,
  blowgun: `M4 39L31 12M9 44L36 17M4 39l5 5M31 12l5 5M37 11l6-6M39 4.500h5V9.500M14 29l5 5`,
  boomerang: `M7 37C6 21 17 8 35 6c5-.5 8 5 4 8-3 2-7 2-10 4-8 4-11 10-12 19-.5 6-9.500 6-10 0zM13 34c0-4 1-7 2-9M27 13c2-1 5-1.500 8-2`,
  capacitor: `M15 12c0-4 18-4 18 0v20H15zM15 12c0 4 18 4 18 0M20 32v11M28 32v11M28 19v9M5 14l5 3M4 24h6M5 34l5-3M43 14l-5 3M44 24h-6M43 34l-5-3`,
  coax: `M20 42C9 42 5 35 5 28s6-13 14-13 13 5 13 11-4 10-10 10-9-3-9-8 3-6 6-6 5 2 5 5M32 25l3-9M31 14l8 3 3-9-8-3zM38.500 6.500L40 2.500`,
  // Hugues
  generator: `M4 11h40v27H4zM9 16h17v11H9zM11.500 21.500c2-5 4-5 6 0s4 5 6 0${dot(35, 19, 3.6)}M35 15.400v3${dot(35, 31, 2.4)}${dot(12, 32.500)}${dot(20, 32.500)}M10 38v3M38 38v3`,
  endOfClass: `M12 3h20v16H12zM12 19v7M32 19v7M12 26h20l7 6H19zM12 26v14M19 32v14M39 32v14M32 32v8M7 8c8 4 22 4 30 0l5-2M7 13c8 4 22 4 30 0l5 3`,
  // Arthur
  airstrike: `M24 3v17M24 9L6 17v3l18-3 18 3v-3zM18 22l6-2 6 2M24 25v5M12 37a12 6 0 0 0 24 0 12 6 0 0 0-24 0M24 33v8M6 37h7M35 37h7`,
  redHair: `M8 40C3 21 10 6 24 6s21 15 16 34c-4-3-6-9-6-16-8 1-15-2-18-6-1 9-3 17-8 22zM13 34c2-4 3-8 3-13M35 34c-1-3-1-6-1-10M20 11c3-2 8-2 11 0`,
  // Gaspouille
  ghb: `M9 15h22l-3 28H12zM10.500 25h19M15 31h3M22 36h3M20 25l6-17h6M35 6h8l-8 9h8M37 21h5l-5 6h5`,
  kid: `${dot(18, 13, 6)}M18 19v12M18 23l-8 5M18 23l9 1M18 31l-6 12M18 31l6 12${dot(34, 13, 6)}M34 13c2-2 4 0 3 2M32.500 19L28 30`,
  // Julien
  pee: `M24 10c-7 9-12 14-12 21a12 12 0 0 0 24 0c0-7-5-12-12-21zM18 31c0 4 2 6 5 6M9 6c-3 3 3 5 0 9M39 6c-3 3 3 5 0 9M24 2.500c-1.500 1.500 1.500 2.500 0 4`,
  jagerbomb: `M20 3h8v9l6 7v25H14V19l6-7zM20 7h8M14 25h20M14 36h20M20 30.500h8M38 8l5-4M40 15h6M4 8l5 4`,
  // Mael
  sign: `M5 5h38v21H5zM21.500 26h5v19h-5zM11 12h26M11 19h17M1 33l5-3M42 30l5 3`,
  thirdTime: `M24 7a18 18 0 1 0 .01 0zM24 14v11l8 5M20 2.500h8M24 2.500V7M39.500 34a18 18 0 0 1-31 0M38 9l4 4`,
  // Victor
  question: `M4 6h40v26H23L13 42V32H4zM18.500 16.500c0-7 11-7 11 0 0 4-5.500 4-5.500 7.500M24 27.500v.6`,
  scarf: `M3 13c9-8 17 5 27-1 7-4 12-1 15 2l-5 11c-3-2-7-3-11-1-10 5-16-7-24-1zM12 9.500l-2 10M21 13l-1 11M31 11.500l1 11M40 25l-2 10M35 23l-3 10M30 24l-4 9`,
  // Gilles
  quake: `M3 18h6l4-10 5 24 5-29 5 26 4-16 3 5h10M3 40l9-3 6 5 8-6 7 5 12-4`,
  selfQuake: `${dot(24, 24, 5)}M15 15c-5 5-5 13 0 18M33 15c5 5 5 13 0 18M8.500 9c-8 8-8 22 0 30M39.500 9c8 8 8 22 0 30`,
};

// Icône d'une arme ou d'une capacité, en SVG. La couleur est celle du texte autour.
export const icon = (name, size = 48, width = 2.4) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"><path d="${ICONS[name]}"></path></svg>`;

// Les deux capacités de chaque personnage, dans l'ordre des touches A et E (voir characters.js)
export const ABILITY_ICONS = {
  hugues: ['generator', 'endOfClass'], arthur: ['airstrike', 'redHair'], gaspouille: ['ghb', 'kid'],
  julien: ['pee', 'jagerbomb'], mael: ['sign', 'thirdTime'], victor: ['question', 'scarf'], gilles: ['quake', 'selfQuake'],
};
