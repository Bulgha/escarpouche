// Ce que raconte Mme Roux. Elle commence par OPENING, puis enchaîne les sujets sans jamais conclure.
// Pour en ajouter : une liste de phrases de plus dans TOPICS. La première est annoncée par un numéro (« Troisièmement : … »).

const OPENING = [
  'Bon. Je ne vous dérange pas ? J\'en ai pour deux minutes.',
  'Alors, j\'ai trois petits points. Enfin, trois… On verra.',
];

const TOPICS = [
  ['les blouses. Une blouse, ça se porte. Ça ne se pose pas sur une chaise.',
    'Et ça se lave. Ne regardez pas ailleurs, je sais très bien de qui je parle.'],
  ['qui a laissé un oscilloscope allumé tout le week-end ?',
    'Je ne vise personne. Mais j\'ai des noms.',
    'Lundi matin, il affichait encore une sinusoïde. Il avait l\'air fatigué.'],
  ['les tableaux de Karnaugh. À votre âge, je les remplissais à la main.',
    'À la bougie, parfois. Et je disais merci.'],
  ['les comptes rendus. Trois captures d\'écran et un « voilà », ce n\'est pas une conclusion.',
    'Une conclusion, ça conclut. Moi, par exemple, je n\'en suis pas encore là.'],
  ['le rouleau de scotch. Il se range dans l\'armoire, pas n\'importe où.',
    'Je ne vois pas du tout à quoi il pourrait vous servir pendant que je parle.'],
  ['ce lance-pierre, c\'est pour quel module, exactement ?',
    'Parce que je l\'ai cherché dans le programme. Page par page. Deux fois.'],
  ['le condensateur. Un condensateur, ça se décharge dans une résistance. Pas sur un camarade.',
    'C\'est écrit dans le règlement, page douze.',
    'D\'ailleurs, qui a lu le règlement ? Voilà. C\'est bien ce que je pensais.'],
  ['le code couleur des résistances. En première année, nous, on le chantait.',
    'Noir, marron, rouge, orange… Non, je ne vais pas chanter. Quoique.'],
  ['la machine à café. Elle n\'accepte pas les composants. Même les petits.',
    'Le technicien y a retrouvé quatre LED et un fusible. Un fusible !'],
  ['l\'emploi du temps. Il a changé. Deux fois. Depuis ce matin.',
    'Il est affiché dans le couloir. Enfin, il était affiché.'],
  ['les fils. Le rouge, c\'est le plus. Le noir, c\'est la masse. Ce n\'est pas une opinion.',
    'Celui qui a tout câblé en jaune, je l\'attends dans mon bureau.'],
  ['la fenêtre. On ne passe pas par la fenêtre. Le toit d\'à côté n\'est pas une salle de pause.',
    'Et encore moins un studio de danse. Il se reconnaîtra.'],
  ['ça me rappelle la promotion 2009. Ah, la promotion 2009…',
    'Ils rangeaient leurs fils par longueur. Et par couleur. Sans qu\'on leur demande.'],
  ['le boomerang. C\'est interdit. Même s\'il revient.',
    'Surtout s\'il revient.'],
  ['les tabourets. Un tabouret, ça a quatre pieds, et ils touchent tous le sol.',
    'Ça s\'appelle un équilibre stable. C\'est au programme, justement.'],
];

const ORDER = [
  'Premièrement :', 'Deuxièmement :', 'Troisièmement, et c\'est mon dernier point :', 'Quatrièmement :',
  'J\'en étais où ? Ah oui. Cinquièmement :', 'Sixièmement :', 'Septièmement, et après je vous laisse :', 'Huitièmement :',
  'Neuvièmement :', 'Je termine, je termine. Dixièmement :', 'Onzièmement :', 'Douzièmement, je crois :', 'Treizièmement :',
  'Quatorzièmement, et là, notez :', 'Quinzièmement :',
];
const AGAIN = ['Je me répète, mais', 'J\'insiste :', 'Et j\'y reviens, parce que personne ne note :', 'Donc, je disais :'];

// Suite de phrases sans fin. random : hasard partagé, pour que tout le monde entende la même leçon
export function* tunnel(random) {
  yield* OPENING;
  const [first, ...others] = TOPICS;
  for (let i = others.length - 1; i > 0; i--) { // les sujets dans le désordre, sauf le premier
    const j = Math.floor(random() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  const topics = [first, ...others];
  for (let n = 0; ; n++) {
    const [title, ...rest] = topics[n % topics.length];
    yield `${n < topics.length ? ORDER[n] ?? 'Ensuite :' : AGAIN[n % AGAIN.length]} ${title}`;
    yield* rest;
  }
}
