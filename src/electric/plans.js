// Plans des salles pour les menus, tirés de leurs collisions : 10 unités par mètre, vus du dessus.
// walls : murs et meubles hauts, benches : tables, spawns : départs de chaque équipe.

export const PLANS = {
  arena: {
    size: [280, 200], spawns: { A: [[20, 100], [20, 75], [20, 125]], B: [[260, 100], [260, 125], [260, 75]] },
    walls: 'M262 186h-24v12h24zM90 186h-20v12h20zM210 2h-20v12h20zM42 2h-24v12h24z',
    benches: 'M122 133h-14v44h14zM202 133h-14v44h14zM230 85h-10v30h10zM60 85h-10v30h10zM165 93h-50v14h50zM172 23h-14v44h14zM92 23h-14v44h14z',
  },
  bigArena: {
    size: [400, 300], spawns: { A: [[25, 150], [25, 125], [25, 175]], B: [[375, 150], [375, 175], [375, 125]] },
    walls: 'M125 288h-30v12h30zM380 288h-30v12h30zM12 225h-12v30h12zM170 201h-35v8h35zM265 201h-35v8h35zM310 201h-35v8h35zM90 201v8h35v-8zM68 120h-8v60h8zM340 120h-8v60h8zM206 144h-12v12h12zM125 91h-35v8h35zM170 91h-35v8h35zM265 91h-35v8h35zM310 91h-35v8h35zM388 45v30h12v-30zM305 0h-30v12h30zM50 0h-30v12h30z',
    benches: 'M300 276h-60v14h60zM220 225v40h12v-40zM160 243h-40v14h40zM281 160h-12v30h12zM220 169h-40v14h40zM119 110v30h12v-30zM180 117v14h40v-14zM180 35h-12v40h12zM280 43h-40v14h40zM100 10v14h60v-14z',
  },
  realRoom: {
    size: [208, 86], spawns: { A: [[5, 49], [10, 44], [10, 54]], B: [[194, 49], [184, 54], [184, 44]] },
    walls: 'M0 17l7 -1v-11h-1v-5h196v4l-1 1v44h0v14l7 1v22h-3v-2h-2l-1 2h-96v-3h-3v-12h-2v15h-95v-2h-3v2h-3zM111 53h2v-12h-2zM101 58h2v-18h-2z',
    benches: 'M199 78h7v-13h-7zM195 86h4v-5h-4zM158 86h30v-7h-24v1h-6zM161 25v21h0v8h12v-8h-1v-21zM139 86h11v-71h-11zM113 86h12v-71h-12zM83 15v71h12v-71zM61 86h12v-71h-12zM40 86h11v-71h-11zM10 67v19h18v-71h-12v52z',
  },
};

// Dessin du plan, en traits fins. players : joueurs par équipe (points bleus et rouges)
export function planSvg(key, players = 0) {
  const { size: [w, h], walls, benches, spawns } = PLANS[key] ?? PLANS.arena, order = [[], [0], [1, 2], [0, 1, 2]][players] ?? [];
  const dots = (team) => order.map((i) => `<circle class="start ${team}" cx="${spawns[team][i][0]}" cy="${spawns[team][i][1]}" r="${(w / 75).toFixed(1)}"/>`).join('');
  const frame = key === 'realRoom' ? '' : `<path class="wall" pathLength="1" d="M0 0h${w}v${h}h${-w}z"/>`;
  return `<svg class="plan" aria-hidden="true" viewBox="-3 -3 ${w + 6} ${h + 6}">${frame}<path class="wall" pathLength="1" d="${walls}"/><path class="bench" pathLength="1" d="${benches}"/>${dots('A')}${dots('B')}</svg>`;
}
