import {
  sb, esc, para, po, poHTML, dateCourte, toast, msgErreur,
  ETATS_BESOIN, STATUTS_PROJET, STATUTS_MISSION, STATUTS_NAVIRE, STATUTS_COMMANDE, TYPES_JOURNAL, RAYONS,
} from './commun.js';

const CLE_MDP = 'colonie_iristhale_mdp';
let mdp = localStorage.getItem(CLE_MDP) || '';
let E = null;                // état complet renvoyé par la base
let filtreJournal = 'tout';

const $ = s => document.querySelector(s);
const contenu = $('#contenu');

// ---------------------------------------------------------------- Accès
async function rpc(nom, args = {}) {
  const { data, error } = await sb.rpc(nom, { p_mdp: mdp, ...args });
  if (error) throw error;
  return data;
}

async function charger() {
  E = await rpc('portail_etat');
  rendreEntete();
  rendre();
}

async function entrer(motDePasse) {
  mdp = motDePasse.trim();
  try {
    await charger();
    localStorage.setItem(CLE_MDP, mdp);
    $('#entree').hidden = true;
    $('#portail').hidden = false;
  } catch (e) {
    localStorage.removeItem(CLE_MDP);
    $('#entree').hidden = false;
    $('#portail').hidden = true;
    $('#entree-erreur').textContent = /Mot de passe/.test(msgErreur(e))
      ? 'Ce mot de passe ne figure pas au registre.'
      : 'Le registre est inaccessible pour le moment. Réessayez dans un instant.';
  }
}

$('#form-entree').addEventListener('submit', ev => {
  ev.preventDefault();
  $('#entree-erreur').textContent = '';
  entrer($('#mdp').value);
});
$('#sortir').addEventListener('click', () => {
  localStorage.removeItem(CLE_MDP);
  location.hash = '';
  location.reload();
});

// Action joueur générique : appelle la base, affiche le message, recharge
async function agir(nom, args, bouton) {
  if (bouton) bouton.disabled = true;
  try {
    const r = await rpc(nom, args);
    toast(r?.message || 'C\'est fait.');
    bouton?.closest('form')?.reset();
    await charger();
    if (ficheCourante && $('#fenetre').open) ouvrirFiche(ficheCourante.type, ficheCourante.id);
  } catch (e) {
    toast(msgErreur(e), 'erreur');
    if (bouton) bouton.disabled = false;
  }
}

// ---------------------------------------------------------------- En-tête
function rendreEntete() {
  const v = E.village || {};
  $('#nom-village').textContent = v.nom || 'Le camp';
  const cy = E.cycle;
  $('#horloge').textContent = [`Jour ${v.jour_actuel ?? '?'}`, cy ? `Cycle ${cy.numero}` : null, v.palier].filter(Boolean).join(' · ');
  $('#solde').innerHTML = poHTML(E.moi.solde);
  $('#nom-moi').textContent = E.moi.personnage;
  $('#avatar').innerHTML = E.moi.portrait_url
    ? `<img src="${esc(E.moi.portrait_url)}" alt="">` : `<span>${esc((E.moi.personnage || '?').trim()[0] || '?')}</span>`;
  $('#avatar').title = E.moi.personnage;
  const aVoter = E.scrutins.filter(s => s.statut === 'ouvert' && !s.mon_choix).length;
  $('#pastille-votes').hidden = !aVoter;
  $('#pastille-votes').textContent = aVoter;
}

// ---------------------------------------------------------------- Routage
const PAGES = { village, region, echoppe, missions, votes, journal, habitants, bestiaire, carnet, fiche };

let pageAffichee = null;
function rendre() {
  const page = (location.hash.slice(1) || 'village');
  const f = PAGES[page] || village;
  document.querySelectorAll('.onglets a').forEach(a => a.classList.toggle('actif', a.getAttribute('href') === '#' + (PAGES[page] ? page : 'village')));
  // Sur la même page, on garde ce que le joueur était en train d'écrire
  const saisie = page === pageAffichee ? memoriserSaisie(contenu) : null;
  contenu.innerHTML = f();
  brancher(page);
  if (saisie) restaurerSaisie(contenu, saisie);
  pageAffichee = page;
}
window.addEventListener('hashchange', () => { if (E) { rendre(); contenu.focus({ preventScroll: true }); window.scrollTo(0, 0); } });

// Au retour sur l'onglet (alt+tab), on rafraîchit les données. Si le joueur est
// en train d'écrire quelque part, on ne touche pas à la page : seulement l'en-tête.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !E) return;
  try {
    if (saisieEnCours()) { E = await rpc('portail_etat'); rendreEntete(); }
    else await charger();
  } catch { /* hors ligne : on réessaiera au prochain retour */ }
});

// ---------------------------------------------------------------- Saisie en cours
const CHAMPS = 'input:not([type=hidden]):not([type=file]):not([type=submit]):not([type=button]), textarea, select';
function champModifie(el) {
  if (el.type === 'checkbox' || el.type === 'radio') return el.checked !== el.defaultChecked;
  if (el.tagName === 'SELECT') return [...el.options].some(o => o.selected !== o.defaultSelected);
  return el.value !== el.defaultValue;
}
function cleChamp(el) {
  const f = el.closest('form');
  const ref = el.id ? '#' + el.id
    : (f ? (f.id || f.className + ':' + Object.entries(f.dataset).map(([k, v]) => k + '=' + v).join('&')) : '') + '|' + (el.name || '');
  return el.type === 'radio' ? ref + '=' + el.value : ref;
}
function saisieEnCours() {
  const zones = [contenu, $('#fenetre').open ? $('#fenetre-corps') : null].filter(Boolean);
  const a = document.activeElement;
  if (a && a.matches(CHAMPS) && zones.some(z => z.contains(a))) return true;
  return zones.some(z => [...z.querySelectorAll(CHAMPS)].some(champModifie));
}
function memoriserSaisie(zone) {
  const valeurs = new Map();
  zone.querySelectorAll(CHAMPS).forEach(el => {
    if (champModifie(el)) valeurs.set(cleChamp(el), el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value);
  });
  const a = document.activeElement;
  const focus = a && zone.contains(a) && a.matches(CHAMPS) ? { cle: cleChamp(a), debut: a.selectionStart, fin: a.selectionEnd } : null;
  return { valeurs, focus };
}
function restaurerSaisie(zone, { valeurs, focus }) {
  if (!valeurs.size && !focus) return;
  zone.querySelectorAll(CHAMPS).forEach(el => {
    const cle = cleChamp(el);
    if (valeurs.has(cle)) {
      if (el.type === 'checkbox' || el.type === 'radio') el.checked = valeurs.get(cle); else el.value = valeurs.get(cle);
      for (let d = el.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true;
    }
    if (focus && cle === focus.cle) {
      el.focus({ preventScroll: true });
      try { el.setSelectionRange(focus.debut, focus.fin); } catch { /* champ sans curseur */ }
    }
  });
}

// ---------------------------------------------------------------- Pages
function village() {
  const v = E.village || {};
  const cy = E.cycle;
  const enCours = E.projets.filter(p => p.statut === 'en_cours');
  const ouverts = E.scrutins.filter(s => s.statut === 'ouvert');
  return `
  <h1 class="titre-page">${esc(v.nom || 'Le camp')}</h1>
  <p class="chapeau">${v.description ? esc(v.description) : `${esc(v.palier || 'Campement')} de la Compagnie du Levant sur Iristhale.`}</p>

  <div class="deux-colonnes">
    <div>
      ${carteVillage()}

      <h2 class="titre-section">Les besoins du village <small>ce qui manque encore pour vivre ici</small></h2>
      <div class="besoins">${E.besoins.map(besoin).join('') || '<p class="vide">Aucun besoin recensé.</p>'}</div>

      <h2 class="titre-section">Les chantiers</h2>
      ${blocProjets()}
    </div>

    <aside>
      ${cy ? `<div class="panneau">
        <h3>Cycle ${esc(cy.numero)}${cy.titre ? ` · ${esc(cy.titre)}` : ''}</h3>
        ${cy.jour_debut ? `<p class="meta">Depuis le jour ${esc(cy.jour_debut)}${cy.jour_fin ? `, jusqu'au jour ${esc(cy.jour_fin)}` : ''}</p>` : ''}
        ${cy.resume ? `<p>${esc(cy.resume)}</p>` : ''}
        ${enCours.length ? `<p><strong>Chantier :</strong> ${enCours.map(p => esc(p.nom)).join(', ')}</p>` : ''}
        ${ouverts.length ? `<p><a href="#votes">🗳️ ${ouverts.length} vote${ouverts.length > 1 ? 's' : ''} en cours</a></p>` : ''}
      </div>` : ''}

      <div class="panneau">
        <h3>Navires</h3>
        ${E.navires.map(n => `
          <p><strong>${esc(n.nom)}</strong> <span class="badge ${n.statut === 'a_quai' ? 'vert' : n.statut === 'perdu' ? 'rouge' : 'or'}">${STATUTS_NAVIRE[n.statut]}</span></p>
          ${n.capitaine ? `<p class="meta">Capitaine ${esc(n.capitaine)}</p>` : ''}
          ${n.jour_prevu ? `<p class="meta">Attendu le jour ${esc(n.jour_prevu)}</p>` : ''}
          ${n.annonce ? `<p>${esc(n.annonce)}</p>` : ''}
          ${n.cargaison ? `<p class="meta">Cargaison : ${esc(n.cargaison)}</p>` : ''}
        `).join('<hr style="border:0;border-top:1px solid rgba(169,166,189,.15)">') || '<p class="vide">Aucun navire annoncé.</p>'}
      </div>

      <div class="panneau">
        <h3>Au camp, ces derniers temps</h3>
        <ul class="fil">${E.activite.slice(0, 12).map(a => `<li><time>${dateCourte(a.cree_le)}</time>${esc(a.message)}</li>`).join('') || '<li class="vide">Rien à signaler.</li>'}</ul>
      </div>

      ${E.journal.length ? `<div class="panneau">
        <h3>Ce qui s'est passé ces derniers temps</h3>
        ${E.journal.slice(0, 4).map(j => `<a href="#journal" class="encart encart-${j.type}">
          <span class="encart-type">${{ rapport: '📜 Rapport', evenement: '⚡ Événement', annonce: '📣 Annonce' }[j.type] || ''}${j.jour ? ` · jour ${esc(j.jour)}` : ''}</span>
          <strong>${esc(j.titre)}</strong>
          ${j.contenu ? `<span class="encart-extrait">${esc(j.contenu.length > 140 ? j.contenu.slice(0, 140).replace(/\s+\S*$/, '') + '…' : j.contenu)}</span>` : ''}
        </a>`).join('')}
      </div>` : ''}
    </aside>
  </div>`;
}

function carteVillage() {
  const c = E.carte;
  if (!c || !c.image_url) {
    return `<div class="carte-absente parchemin"><p>Il n'y a pas encore de plan du village.</p></div>`;
  }
  const reperes = c.emplacements.map((e, i) => {
    const p = e.projet;
    const cls = p ? (p.statut === 'en_cours' ? 'chantier' : 'bati') : 'libre';
    return `<button class="repere ${cls}" style="left:${Number(e.x)}%;top:${Number(e.y)}%" data-emp="${i}"
      aria-label="${esc(p ? p.nom : e.nom)}"><span class="icone">${p ? esc(p.icone || '🏠') : ''}</span><span class="nom">${esc(p ? p.nom : e.nom)}</span></button>`;
  }).join('');
  return `<div class="carte-village"><img src="${esc(c.image_url)}" alt="Plan du village : ${esc(c.nom)}">${reperes}</div>`;
}

function besoin(b) {
  const e = ETATS_BESOIN[b.etat] || ETATS_BESOIN.insuffisant;
  const mot = (b.libelles && b.libelles[b.etat]) || e.label;
  return `<div class="besoin parchemin" data-etat="${b.etat}" data-niveau="${e.niveau}">
    <div class="besoin-tete"><span class="ico" aria-hidden="true">${esc(b.icone || '•')}</span><h3>${esc(b.nom)}</h3></div>
    <div class="jauge" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <span class="etat">${esc(mot)}</span>${b.provisoire ? '<span class="ancre" title="Ne tient que grâce aux navires de la Compagnie">⚓ grâce aux navires</span>' : ''}
    ${b.note ? `<p class="note">${esc(b.note)}</p>` : b.description ? `<p class="note">${esc(b.description)}</p>` : ''}
  </div>`;
}

function blocProjets() {
  const groupes = [
    ['en_cours', 'En chantier'], ['en_vote', 'Soumis au vote'], ['disponible', 'Possibles dès maintenant'],
    ['verrouille', 'Pas encore à notre portée'], ['termine', 'Construits'],
  ];
  const html = groupes.map(([st, titre]) => {
    const ps = E.projets.filter(p => p.statut === st);
    if (!ps.length) return '';
    return `<h3 style="font-size:1.15rem;color:var(--doux);margin:1.2em 0 .6em">${titre}</h3>
      <div class="grille">${ps.map(projet).join('')}</div>`;
  }).join('');
  return html || '<p class="vide">Aucun chantier envisagé pour l\'instant.</p>';
}

function projet(p) {
  return `<div class="projet parchemin ${p.statut}">
    <span class="ico" aria-hidden="true">${esc(p.icone || '')}</span>
    <h3>${esc(p.nom)}</h3>
    <p class="meta">${p.besoin ? esc(p.besoin) : ''}${p.commande_compagnie ? ' · <span class="badge cire">Commande de la Compagnie</span>' : ''}</p>
    ${p.description ? `<p>${esc(p.description)}</p>` : ''}
    ${p.statut === 'verrouille' && p.conditions ? `<p class="il-faut"><strong>Il faudra :</strong> ${esc(p.conditions)}</p>` : ''}
    ${p.effet ? `<p class="effet">${p.statut === 'termine' ? '' : 'Une fois construit : '}${esc(p.effet)}</p>` : ''}
  </div>`;
}

function echoppe() {
  const peutPayer = prix => Number(E.moi.solde) >= Number(prix);
  const ligne = o => `<tr>
    <td><span class="nom-objet">${esc(o.nom)}</span>${o.rarete ? ` <span class="badge or">${esc(o.rarete)}</span>` : ''}
      ${o.description ? `<span class="desc">${esc(o.description)}</span>` : ''}
      ${o.details || o.poids ? `<span class="stats">${[o.details, o.poids ? `poids ${o.poids}` : null].filter(Boolean).map(esc).join(' · ')}</span>` : ''}
      ${o.texte ? texteObjet(o.texte) : ''}</td>
    <td class="prix">${poHTML(o.prix)}</td>
    <td class="stock">${o.stock === null ? '' : o.stock > 0 ? `Reste ${o.stock}` : '<span class="badge rouge">Épuisé</span>'}</td>
    <td class="col-achat"><div class="achat">
      ${o.stock === 0 ? '' : `<input type="number" min="1" max="${o.stock ?? 50}" value="1" aria-label="Quantité" data-qte="${o.id}">
      <button class="bouton petit" data-acheter="${o.id}" ${peutPayer(o.prix) ? '' : 'disabled title="Pas assez d\'or"'}>Acheter</button>`}
    </div></td></tr>`;

  const table = objets => {
    let cat = null;
    return `<table class="etal"><thead><tr><th>Article</th><th>Prix</th><th></th><th></th></tr></thead><tbody>${
      objets.map(o => {
        let h = '';
        if (o.categorie !== cat) { cat = o.categorie; h += `<tr class="categorie"><td colspan="4">${esc(cat || 'Divers')}</td></tr>`; }
        return h + ligne(o);
      }).join('')}</tbody></table>`;
  };
  // Objets en vedette : une carte dorée chacun, tout en haut de l'échoppe
  const RARETES = { 'courant': 'courant', 'peu courant': 'peu-courant', 'rare': 'rare', 'très rare': 'tres-rare', 'légendaire': 'legendaire' };
  const carteVedette = o => `<article class="vedette parchemin">
    <div class="vedette-tete">
      ${o.rarete ? `<span class="rarete ${RARETES[o.rarete] || ''}">${esc(o.rarete)}</span>` : ''}
      <h3>${esc(o.nom)}</h3>
      ${o.description ? `<p class="desc">${esc(o.description)}</p>` : ''}
    </div>
    ${o.texte ? `<div class="vedette-texte">${texteObjet(o.texte)}</div>` : ''}
    <div class="vedette-pied">
      <span class="prix">${poHTML(o.prix)}</span>
      <span class="stock">${o.stock === null ? '' : o.stock > 0 ? `Reste ${o.stock}` : '<span class="badge rouge">Épuisé</span>'}</span>
      <div class="achat">
        ${o.stock === 0 ? '' : `<input type="number" min="1" max="${o.stock ?? 50}" value="1" aria-label="Quantité" data-qte="${o.id}">
        <button class="bouton petit" data-acheter="${o.id}" ${peutPayer(o.prix) ? '' : 'disabled title="Pas assez d\'or"'}>Acheter</button>`}
      </div>
    </div>
  </article>`;

  const parCat = l => [...l].sort((a, b) => (a.categorie || '').localeCompare(b.categorie || '', 'fr'));
  const vedettes = E.objets.filter(o => o.vedette);
  const arrivage = E.objets.filter(o => o.rayon !== 'fonds' && !o.vedette);
  const fonds = parCat(E.objets.filter(o => o.rayon === 'fonds' && !o.vedette));
  const jasmine = E.pnj.find(p => /jasmine/i.test(p.nom));

  return `
  <h1 class="titre-page">L'échoppe</h1>
  <p class="chapeau">Tenue par la guilde des commerçants. Tout ce qui est ici a traversé l'océan, et cela se ressent sur les prix.</p>
  <div class="jasmine parchemin">
    ${jasmine?.portrait_url ? `<img class="portrait" src="${esc(jasmine.portrait_url)}" alt="">` : '<div class="portrait" aria-hidden="true">J</div>'}
    <div><blockquote>« Approchez, approchez ! Le dernier navire m'a laissé quelques merveilles, et je ne les garderai pas longtemps. »</blockquote>
    <p class="meta" style="margin:.4em 0 0">Votre bourse : <strong>${poHTML(E.moi.solde)}</strong></p></div>
  </div>

  ${vedettes.length ? `<h2 class="titre-section">En vedette <small>les pièces que Jasmine garde derrière le comptoir</small></h2>
  <div class="vedettes">${vedettes.map(carteVedette).join('')}</div>` : ''}

  <h2 class="titre-section">Arrivage${E.cycle ? ` du cycle ${esc(E.cycle.numero)}` : ''} <small>en quantité limitée, premier arrivé, premier servi</small></h2>
  <div class="parchemin carte-p">${arrivage.length ? table(arrivage) : '<p class="vide">Rien de neuf dans les caisses pour le moment.</p>'}</div>

  <h2 class="titre-section">Fonds de l'échoppe <small>toujours disponible</small></h2>
  <div class="parchemin carte-p">${fonds.length ? table(fonds) : '<p class="vide">Les étagères sont vides.</p>'}</div>

  <p class="meta" style="font-size:.8rem;margin:.6em 0 0">Descriptions et prix de référence issus du Document de Référence du Système 5.2.1 (Wizards of the Coast LLC), licence CC-BY-4.0.</p>

  <h2 class="titre-section">Commande pour Estoria <small>livrée par un prochain navire, si la Compagnie accepte</small></h2>
  <div class="deux-colonnes">
    <form id="form-commande" class="parchemin carte-p">
      <label class="champ"><span>Ce que vous voulez faire venir d'Estoria</span>
        <textarea name="demande" maxlength="600" required placeholder="Ex. : une longue-vue, un livre sur la flore des îles, des pointes de flèches en argent…"></textarea></label>
      <button class="bouton" type="submit">Passer commande</button>
    </form>
    <div class="parchemin carte-p">
      <h3>Mes commandes</h3>
      ${E.moi.commandes.length ? E.moi.commandes.map(k => `<p><span class="badge ${k.statut === 'refusee' ? 'rouge' : k.statut === 'livree' ? 'vert' : 'or'}">${STATUTS_COMMANDE[k.statut]}</span>
        ${esc(k.demande)}${k.prix ? ` · <strong>${poHTML(k.prix)}</strong>` : ''}${k.reponse ? `<br><span class="meta">${esc(k.reponse)}</span>` : ''}</p>`).join('') : '<p class="vide">Aucune commande.</p>'}
    </div>
  </div>`;
}

// Description officielle : première phrase visible, la suite dépliable
// Description officielle : première phrase visible, la suite dépliable
function texteObjet(t) {
  const m = t.match(/^(.{20,230}?[.!?])\s+(.*)$/s);
  if (!m) return `<span class="texte-objet">${esc(t)}</span>`;
  return `<span class="texte-objet">${esc(m[1])}</span><details class="suite-objet"><summary>Lire la suite</summary><span class="texte-objet">${esc(m[2])}</span></details>`;
}

// Journal : le premier paragraphe, puis un bouton pour le reste
function corpsJournal(t) {
  if (!t) return '';
  let paras = t.trim().split(/\n{2,}/);
  if (paras.length === 1 && paras[0].length > 450) {
    const phrases = paras[0].match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || [paras[0]];
    let debut = '', k = 0;
    while (k < phrases.length && (debut.length < 300 || k < 1)) debut += phrases[k++];
    const reste = phrases.slice(k).join('').trim();
    paras = reste ? [debut.trim(), reste] : [paras[0]];
  }
  if (paras.length === 1) return para(paras[0]);
  return `${para(paras[0])}<details class="suite-journal"><summary><span class="bouton-suite">Afficher la suite</span></summary>${para(paras.slice(1).join('\n\n'))}<button type="button" class="bouton-suite replier" data-replier>Afficher moins</button></details>`;
}

function missions() {
  const actives = E.missions.filter(m => ['ouverte', 'en_cours'].includes(m.statut));
  const closes = E.missions.filter(m => !['ouverte', 'en_cours'].includes(m.statut));
  const couleur = s => ({ ouverte: 'vert', en_cours: 'ambre', terminee: 'or', echouee: 'rouge', annulee: 'gris' }[s]);

  // Un avis épinglé : l'essentiel, l'ordre complet s'ouvre dans une fenêtre
  const avis = (m, i) => {
    const n = m.inscrits.length;
    return `<article class="avis parchemin ${i % 2 ? 'penche-d' : 'penche-g'}">
      <div class="ligne"><span class="badge ${couleur(m.statut)}">${STATUTS_MISSION[m.statut]}</span>
        <span class="volontaires" title="${esc(m.inscrits.map(x => x.personnage).join(', '))}">${n ? `${n} volontaire${n > 1 ? 's' : ''}` : 'Aucun volontaire'}</span></div>
      <h3>${esc(m.titre)}</h3>
      ${m.donneur ? `<p class="meta">Ordre de ${esc(m.donneur)}</p>` : ''}
      ${m.resume ? `<p class="resume">${esc(m.resume)}</p>` : ''}
      ${m.recompense ? `<p class="recompense">🪙 ${esc(m.recompense)}</p>` : ''}
      ${n ? `<p class="noms">${m.inscrits.map(x => esc(x.personnage)).join(', ')}</p>` : ''}
      <div class="avis-pied">
        <button class="bouton discret petit" data-ordre="${m.id}">Lire l'ordre</button>
        ${m.inscrit
          ? `<button class="bouton discret petit" data-desinscrire="${m.id}">Me retirer</button>`
          : `<details class="volontaire"><summary class="bouton petit">Me porter volontaire</summary>
              <form class="form-inscription" data-mission="${m.id}">
                <label class="champ"><span>Un mot pour le groupe (facultatif)</span><input name="message" maxlength="500" placeholder="Ex. : dispo samedi soir"></label>
                <button class="bouton petit" type="submit">Confirmer</button>
              </form></details>`}
      </div>
    </article>`;
  };

  const passee = m => `<li class="passee">
      <span class="badge ${couleur(m.statut)}">${STATUTS_MISSION[m.statut]}</span>
      <span class="titre">${esc(m.titre)}</span>
      <span class="actions">
        <button class="bouton discret petit" data-ordre="${m.id}">Ordre</button>
        ${rapportDe(m) ? `<button class="bouton discret petit" data-rapport="${m.rapport_id}">📖 Rapport</button>` : ''}
      </span></li>`;

  return `
  <h1 class="titre-page">Ordres de mission</h1>
  <p class="chapeau">Les avis affichés par le chef du camp. Lisez l'ordre, puis portez-vous volontaire pour signaler aux autres que vous êtes partant.</p>
  <div class="tableau-avis">${actives.map(avis).join('') || '<p class="vide">Aucun ordre affiché pour le moment.</p>'}</div>
  ${closes.length ? `<h2 class="titre-section">Missions passées</h2><ul class="missions-passees parchemin">${closes.map(passee).join('')}</ul>` : ''}`;
}

// L'ordre complet, comme une lettre scellée. La description est écrite au format
// Discord : « > » pour la citation, « -# » pour la signature, et des lignes
// 📜 / 💰 / 🏕️ qu'on range dans des cases pour ne pas répéter le reste.
function ordreMission(m) {
  const citation = [], texte = [];
  let signature = '', pourCamp = '', recompense = '';
  for (const brut of (m.description || '').split('\n')) {
    let l = brut.trim();
    const cite = l.startsWith('>');
    if (cite) l = l.replace(/^>\s?/, '');
    if (l.startsWith('-#')) { signature = l.replace(/^-#\s*/, ''); continue; }
    if (l.startsWith('📜')) continue;
    if (l.startsWith('💰')) { recompense = l.replace(/^💰\s*(Récompense\s*:\s*)?/i, ''); continue; }
    if (l.startsWith('🏕️') || l.startsWith('🏕')) { pourCamp = l.replace(/^🏕️?\s*(Pour le camp\s*:\s*)?/i, ''); continue; }
    (cite ? citation : texte).push(l);
  }
  // Ancien format sans « > » : une citation entre guillemets suivie du nom du donneur
  if (!citation.length && texte.length && texte[0].startsWith('«')) {
    citation.push(texte.shift());
    if (!signature && texte.length && m.donneur && texte[0] === m.donneur) signature = texte.shift();
  }
  const bloc = t => t.join('\n').trim();
  const rapport = rapportDe(m);
  return `<div class="ordre">
    <div class="sceau" aria-hidden="true">☀</div>
    <p class="meta" style="margin:0">Ordre de mission · <span class="badge ${({ ouverte: 'vert', en_cours: 'ambre', terminee: 'or', echouee: 'rouge', annulee: 'gris' })[m.statut]}">${STATUTS_MISSION[m.statut]}</span></p>
    <h2>${esc(m.titre)}</h2>
    ${bloc(citation) ? `<blockquote class="lettre">${para(bloc(citation))}</blockquote>` : ''}
    ${signature || m.donneur ? `<p class="signature">${esc(signature || m.donneur)}</p>` : ''}
    ${bloc(texte) ? para(bloc(texte)) : ''}
    <div class="cases">
      ${m.resume ? `<div class="case"><span>Ordre</span>${esc(m.resume)}</div>` : ''}
      ${m.recompense || recompense ? `<div class="case"><span>Récompense</span>${esc(m.recompense || recompense)}</div>` : ''}
      ${pourCamp ? `<div class="case"><span>Pour le camp</span>${esc(pourCamp)}</div>` : ''}
    </div>
    ${m.inscrits.length ? `<p><strong>Volontaires :</strong></p><ul class="inscrits">${m.inscrits.map(i => `<li>${esc(i.personnage)}${i.message ? ` <span class="meta">« ${esc(i.message)} »</span>` : ''}</li>`).join('')}</ul>` : ''}
    ${m.lien_discord || rapport ? `<p class="liens-mission">${m.lien_discord ? `<a href="${esc(m.lien_discord)}" target="_blank" rel="noopener">💬 Discussion sur le Discord</a>` : ''}
      ${rapport ? `<button class="bouton discret petit" data-rapport-fenetre="${m.rapport_id}">📖 Lire le rapport</button>` : ''}</p>` : ''}
  </div>`;
}

function rapportDe(m) { return m.rapport_id ? E.journal.find(j => j.id === m.rapport_id) : null; }

function votes() {
  const s = E.scrutins;
  const bloc = sc => {
    const ouvert = sc.statut === 'ouvert';
    const total = Number(sc.total) || 0;
    return `<article class="scrutin parchemin">
      <div class="ligne"><h3>${esc(sc.titre)}</h3><span class="badge ${ouvert ? 'vert' : 'gris'}">${ouvert ? 'Vote ouvert' : 'Clos'}</span></div>
      ${sc.description ? para(sc.description) : ''}
      <div class="choix-liste">${sc.choix.map(ch => {
        const pct = total ? Math.round(100 * ch.voix / total) : 0;
        return `<button class="choix ${sc.mon_choix === ch.id ? 'mien' : ''}" data-voter="${ch.id}" ${ouvert ? '' : 'disabled'}>
          <span class="barre" style="width:${pct}%"></span>
          <span><strong>${esc(ch.libelle)}</strong><span>${ch.voix} voix${sc.mon_choix === ch.id ? ' · votre choix' : ''}</span></span>
          ${ch.description ? `<small>${esc(ch.description)}</small>` : ''}
        </button>`;
      }).join('')}</div>
      <p class="meta">${total} votant${total > 1 ? 's' : ''}${sc.votants.length ? ` : ${sc.votants.map(esc).join(', ')}` : ''}${ouvert ? '. Vous pouvez changer d\'avis tant que le vote est ouvert.' : ''}</p>
      ${sc.resultat ? `<p><strong>Décision :</strong> ${esc(sc.resultat)}</p>` : ''}
    </article>`;
  };
  return `
  <h1 class="titre-page">Le conseil vote</h1>
  <p class="chapeau">Un colon, une voix. Débattez sur le Discord, tranchez ici.</p>
  ${s.map(bloc).join('') || '<p class="vide">Aucun vote pour le moment.</p>'}`;
}

function journal() {
  const liste = E.journal.filter(j => filtreJournal === 'tout' || j.type === filtreJournal);
  return `
  <h1 class="titre-page">Le journal du village</h1>
  <p class="chapeau">Rapports d'expédition et événements du camp, du plus récent au plus ancien.</p>
  <div class="filtres">${[['tout', 'Tout'], ...Object.entries(TYPES_JOURNAL)].map(([k, l]) => `<button data-filtre="${k}" class="${filtreJournal === k ? 'actif' : ''}">${l}</button>`).join('')}</div>
  ${liste.map(j => `<article class="entree-journal parchemin type-${j.type}">
    <p class="meta" style="margin:0">${j.jour ? `Jour ${esc(j.jour)} · ` : ''}${TYPES_JOURNAL[j.type]}${j.auteur ? ` · ${esc(j.auteur)}` : ''}</p>
    <h3>${esc(j.titre)}</h3>
    <div class="corps">${corpsJournal(j.contenu)}</div>
    ${j.lien_discord ? `<p><a href="${esc(j.lien_discord)}" target="_blank" rel="noopener">Lire sur le Discord</a></p>` : ''}
  </article>`).join('') || '<p class="vide">Le journal est encore vierge.</p>'}`;
}

function initiale(nom) { return esc((nom || '?').trim()[0] || '?'); }
function portrait(url, nom, grand = false) {
  return url ? `<img class="portrait${grand ? ' grand' : ''}" src="${esc(url)}" alt="" loading="lazy">`
    : `<div class="portrait${grand ? ' grand' : ''}" aria-hidden="true">${initiale(nom)}</div>`;
}

function habitants() {
  const carte = (p, type) => `<button class="personne parchemin" data-sujet="${type}" data-id="${p.id}">
    ${portrait(p.portrait_url, type === 'pnj' ? p.nom : p.personnage)}
    <div><h3>${esc(type === 'pnj' ? p.nom : p.personnage)}</h3>
      <p class="role">${type === 'pnj' ? esc(p.role || '') : [p.espece, p.niveau ? `niv. ${p.niveau}` : null].filter(Boolean).map(esc).join(' · ')}${p.statut && p.statut !== 'vivant' ? ` · <span class="badge rouge">${esc(p.statut)}</span>` : ''}</p>
      ${p.description ? `<p class="apercu">${esc(p.description)}</p>` : ''}
      <p class="meta" style="margin:.3em 0 0">${resumeSavoirs(p)}</p>
    </div></button>`;
  return `
  <h1 class="titre-page">Les habitants</h1>
  <p class="chapeau">Qui vit au camp ou croise sa route, et ce que vous savez de chacun. Ouvrez une fiche pour lire ce que sait le village, ajouter une information pour tous ou prendre vos propres notes.</p>
  <div class="barre-actions"><button class="bouton" data-ajouter="pnj">+ Inscrire un personnage rencontré</button></div>
  <h2 class="titre-section">Figures du camp et rencontres</h2>
  <div class="grille">${E.pnj.map(p => carte(p, 'pnj')).join('') || '<p class="vide">Personne pour l\'instant.</p>'}</div>
  <h2 class="titre-section">Les colons</h2>
  <div class="grille">${E.colons.map(c => carte(c, 'colon')).join('')}</div>`;
}

function resumeSavoirs(p) {
  const n = p.notes || { partagees: [], perso: [] };
  const village = p.savoirs.filter(s => !s.restreint).length + n.partagees.length;
  const bouts = [];
  if (village) bouts.push(`🌐 ${village} info${village > 1 ? 's' : ''} du village`);
  if (p.savoirs.some(s => s.restreint)) bouts.push('🔒 secret partagé');
  if (n.perso.length) bouts.push(`✒️ ${n.perso.length} note${n.perso.length > 1 ? 's' : ''} perso`);
  if (p.ajoute_par) bouts.push(`inscrit par ${esc(p.ajoute_par)}`);
  return bouts.join(' · ');
}

// ---------- Fiche d'un PNJ, d'un colon ou d'une créature, avec les notes
let ficheCourante = null;
function sujet(type, id) {
  return (type === 'pnj' ? E.pnj : type === 'colon' ? E.colons : E.bestiaire).find(x => x.id === id);
}
function ouvrirFiche(type, id) {
  ficheCourante = { type, id };
  const p = sujet(type, id);
  if (!p) { $('#fenetre').close(); return; }
  $('#fenetre-corps').innerHTML = ficheSujet(p, type);
  if (!$('#fenetre').open) $('#fenetre').showModal();
}
function ficheSujet(p, type) {
  const nom = type === 'pnj' ? p.nom : type === 'colon' ? p.personnage : p.nom;
  const n = p.notes || { partagees: [], perso: [] };
  const officiels = (p.savoirs || []).filter(s => !s.restreint);
  const secrets = (p.savoirs || []).filter(s => s.restreint);
  let tete;
  if (type === 'creature') {
    tete = `${p.image_url ? `<img src="${esc(p.image_url)}" alt="" style="width:100%;border-radius:3px;margin-bottom:10px">` : ''}
      <div class="ligne"><h2>${esc(nom)}</h2>${p.danger ? `<span class="badge cire">${esc(p.danger)}</span>` : ''}</div>
      <p class="meta" style="margin:.2em 0">${[p.categorie, p.habitat ? `habitat : ${p.habitat}` : null].filter(Boolean).map(esc).join(' · ')}</p>
      <p class="meta" style="margin:0">${p.decouvert_par ? `Documenté par ${esc(p.decouvert_par)}${p.jour ? `, jour ${esc(p.jour)}` : ''}` : ''}</p>`;
  } else {
    tete = `<div class="fenetre-tete">${portrait(p.portrait_url, nom, true)}
      <div><h2>${esc(nom)}</h2>
      <p class="meta" style="margin:.2em 0">${type === 'pnj' ? esc(p.role || '') : [p.espece, p.niveau ? `niveau ${p.niveau}` : null].filter(Boolean).map(esc).join(' · ')}</p>
      ${type === 'colon' ? `<p class="meta" style="margin:0">Joué par ${esc(p.joueur)}${p.responsabilite ? ` · ${esc(p.responsabilite)}` : ''}</p>` : ''}
      ${p.ajoute_par ? `<p class="meta" style="margin:0">Inscrit au registre par ${esc(p.ajoute_par)}</p>` : ''}</div></div>`;
  }
  return `${tete}
    ${p.description ? para(p.description) : '<p class="vide">Pas encore de description.</p>'}

    <section class="bloc-savoir village">
      <h3>🌐 Ce que tout le village sait</h3>
      <p class="consigne-bloc">Visible par tous les colons. Chacun peut compléter ou corriger les informations ajoutées par les joueurs.</p>
      <ul class="savoirs">
        ${officiels.map(s => `<li class="officiel">${esc(s.texte)}<span class="qui"><span class="badge cire">Registre du MJ</span>${s.jour ? ` · jour ${esc(s.jour)}` : ''}</span></li>`).join('')}
        ${n.partagees.map(x => `<li class="joueur" data-note="${x.id}"><span class="texte-note">${esc(x.texte)}</span>
          <span class="qui">Ajouté par ${esc(x.auteur)}${x.modifie_par ? `, modifié par ${esc(x.modifie_par)}` : ''} · ${dateCourte(x.modifie_le)}</span>
          <span class="actions-note"><button class="lien-note" data-modifier-note="${x.id}">Modifier</button>${x.mienne ? `<button class="lien-note" data-supprimer-note="${x.id}">Supprimer</button>` : ''}</span></li>`).join('')}
        ${!officiels.length && !n.partagees.length ? '<li class="vide">Le village ne sait encore rien de particulier.</li>' : ''}
      </ul>
      <form class="form-note" data-prive="false">
        <textarea name="texte" maxlength="4000" placeholder="Ajouter une information que tout le village saura…" required></textarea>
        <button class="bouton petit" type="submit">🌐 Partager avec le village</button>
      </form>
    </section>

    ${secrets.length ? `<section class="bloc-savoir secret">
      <h3>🔒 Connu de quelques-uns</h3>
      <p class="consigne-bloc">Transmis par le MJ à vous et à quelques autres seulement.</p>
      <ul class="savoirs">${secrets.map(s => `<li class="restreint">${esc(s.texte)}${s.jour ? `<span class="qui">jour ${esc(s.jour)}</span>` : ''}</li>`).join('')}</ul>
    </section>` : ''}

    <section class="bloc-savoir perso">
      <h3>✒️ Mes notes personnelles</h3>
      <p class="consigne-bloc">Visibles de vous seul (et du MJ). Les autres colons ne les voient pas.</p>
      <ul class="notes-perso">${n.perso.map(x => `<li data-note="${x.id}"><span class="texte-note">${esc(x.texte)}</span>
        <span class="qui">${dateCourte(x.modifie_le)}</span>
        <span class="actions-note"><button class="lien-note" data-modifier-note="${x.id}">Modifier</button><button class="lien-note" data-supprimer-note="${x.id}">Supprimer</button></span></li>`).join('')
        || '<li class="vide">Aucune note pour l\'instant.</li>'}</ul>
      <form class="form-note" data-prive="true">
        <textarea name="texte" maxlength="4000" placeholder="Ce que vous voulez retenir, pour vous seul…" required></textarea>
        <button class="bouton discret petit" type="submit">✒️ Noter pour moi seul</button>
      </form>
    </section>`;
}

function trouverNote(id) {
  for (const l of [E.pnj, E.colons, E.bestiaire]) for (const p of l) {
    const x = [...(p.notes?.partagees || []), ...(p.notes?.perso || [])].find(n => n.id === id);
    if (x) return x;
  }
  return E.carnet.find(n => n.id === id);
}

// Délégation des actions dans la fenêtre (notes)
$('#fenetre-corps').addEventListener('submit', ev => {
  const f = ev.target.closest('.form-note');
  if (!f || !ficheCourante) return;
  ev.preventDefault();
  agir('portail_note_enregistrer', { p_id: null, p_cible_type: ficheCourante.type, p_cible_id: ficheCourante.id,
    p_texte: f.texte.value, p_prive: f.dataset.prive === 'true' }, f.querySelector('button'));
});
document.addEventListener('click', ev => {
  const m = ev.target.closest('[data-modifier-note]');
  if (m) {
    const li = m.closest('li'); const x = trouverNote(m.dataset.modifierNote);
    li.innerHTML = `<form class="edition-note"><textarea class="saisie" name="texte" maxlength="4000" required>${esc(x.texte)}</textarea>
      ${x.titre !== undefined ? '' : ''}<div class="actions-note"><button class="bouton petit">Enregistrer</button><button type="button" class="lien-note" data-annuler>Annuler</button></div></form>`;
    li.querySelector('[data-annuler]').onclick = () => (ficheCourante && $('#fenetre').open ? ouvrirFiche(ficheCourante.type, ficheCourante.id) : rendre());
    li.querySelector('form').onsubmit = e2 => {
      e2.preventDefault();
      agir('portail_note_enregistrer', { p_id: x.id, p_cible_type: null, p_cible_id: null, p_texte: e2.target.texte.value, p_prive: null, p_titre: x.titre ?? null }, e2.target.querySelector('button'));
    };
    return;
  }
  const d = ev.target.closest('[data-supprimer-note]');
  if (d) {
    if (confirm('Supprimer cette note ?')) agir('portail_note_supprimer', { p_id: d.dataset.supprimerNote }, d);
  }
});
$('#fenetre').addEventListener('close', () => { ficheCourante = null; });

function formulaireAjout(type) {
  ficheCourante = null;
  $('#fenetre-corps').innerHTML = type === 'pnj' ? `<h2>Inscrire un personnage</h2>
    <p class="meta">Une personne rencontrée qui n'est pas encore au registre. Tout le village la verra.</p>
    <form id="form-ajout">
      <label class="champ"><span>Nom</span><input name="nom" required maxlength="80"></label>
      <label class="champ"><span>Qui est-ce ? (rôle, lieu de la rencontre)</span><input name="role" maxlength="120"></label>
      <label class="champ"><span>Description</span><textarea name="description" maxlength="4000"></textarea></label>
      <button class="bouton">Inscrire au registre</button></form>`
    : `<h2>Documenter une créature</h2>
    <p class="meta">Une créature croisée sur Iristhale. Elle entre au bestiaire, à votre nom.</p>
    <form id="form-ajout">
      <label class="champ"><span>Nom</span><input name="nom" required maxlength="80"></label>
      <label class="champ"><span>Type (bête, plante, esprit…)</span><input name="categorie" maxlength="80"></label>
      <label class="champ"><span>Où l'avez-vous vue ?</span><input name="habitat" maxlength="160"></label>
      <label class="champ"><span>Danger estimé</span><select name="danger"><option value="">Inconnu</option><option>Inoffensif</option><option>Méfiance</option><option>Dangereux</option><option>Mortel</option></select></label>
      <label class="champ"><span>Description, comportement, observations</span><textarea name="description" maxlength="4000"></textarea></label>
      <button class="bouton">Ajouter au bestiaire</button></form>`;
  $('#fenetre').showModal();
  $('#form-ajout').onsubmit = async ev => {
    ev.preventDefault(); const f = ev.target;
    if (type === 'pnj') await agir('portail_ajouter_pnj', { p_nom: f.nom.value, p_role: f.role.value, p_description: f.description.value }, f.querySelector('button'));
    else await agir('portail_ajouter_creature', { p_nom: f.nom.value, p_categorie: f.categorie.value, p_habitat: f.habitat.value, p_danger: f.danger.value, p_description: f.description.value }, f.querySelector('button'));
    if ($('#fenetre').open && !ficheCourante) $('#fenetre').close();
  };
}

function bestiaire() {
  return `
  <h1 class="titre-page">Bestiaire d'Iristhale</h1>
  <p class="chapeau">Les créatures rencontrées et documentées par les colons. Ouvrez une fiche pour compléter ce que sait le village ou prendre vos notes.</p>
  <div class="barre-actions"><button class="bouton" data-ajouter="creature">+ Documenter une créature</button></div>
  <div class="grille">${E.bestiaire.map(b => `<button class="creature parchemin" data-sujet="creature" data-id="${b.id}">
    ${b.image_url ? `<img src="${esc(b.image_url)}" alt="" loading="lazy">` : ''}
    <div class="carte-p">
      <div class="ligne"><h3>${esc(b.nom)}</h3>${b.danger ? `<span class="badge cire">${esc(b.danger)}</span>` : ''}</div>
      ${b.categorie ? `<p class="meta">${esc(b.categorie)}</p>` : ''}
      ${b.description ? `<p class="apercu">${esc(b.description)}</p>` : ''}
      <p class="meta" style="margin:.4em 0 0">${b.decouvert_par ? `Documenté par ${esc(b.decouvert_par)}${b.jour ? `, jour ${esc(b.jour)}` : ''}` : ''}${(b.notes?.partagees.length || b.notes?.perso.length) ? ` · ${resumeSavoirs({ savoirs: [], notes: b.notes })}` : ''}</p>
    </div></button>`).join('') || '<p class="vide">Aucune créature documentée pour l\'instant.</p>'}</div>`;
}

function carnet() {
  return `
  <h1 class="titre-page">Mon carnet</h1>
  <p class="chapeau">Vos notes de colon : pistes, rendez-vous, soupçons, listes de courses pour l'échoppe… Visibles de vous seul (et du MJ).</p>
  <div class="deux-colonnes">
    <div class="carnet-liste">${E.carnet.map(n => `<article class="page-carnet" data-note="${n.id}">
      <div class="ligne"><h3>${esc(n.titre || 'Sans titre')}</h3><time>${dateCourte(n.modifie_le)}</time></div>
      <div class="texte-note">${para(n.texte)}</div>
      <div class="actions-note"><button class="lien-note" data-editer-carnet="${n.id}">Modifier</button><button class="lien-note" data-supprimer-note="${n.id}">Supprimer</button></div>
    </article>`).join('') || '<p class="vide">Le carnet est vierge.</p>'}</div>
    <form id="form-carnet" class="page-carnet">
      <h3>Nouvelle note</h3>
      <label class="champ"><span>Titre</span><input name="titre" maxlength="120" placeholder="Ex. : Ce que cache Jasmine"></label>
      <label class="champ"><span>Note</span><textarea name="texte" maxlength="4000" required style="min-height:12em"></textarea></label>
      <button class="bouton">Ajouter au carnet</button>
    </form>
  </div>`;
}

function fiche() {
  const m = E.moi;
  return `
  <div class="fiche-tete parchemin">${portrait(m.portrait_url, m.personnage, true)}
    <div><h2>${esc(m.personnage)}</h2>
    <p class="meta" style="margin:.2em 0">${[m.espece, m.niveau ? `niveau ${m.niveau}` : null].filter(Boolean).map(esc).join(' · ')}</p>
    <p style="margin:.2em 0">Joué par ${esc(m.joueur)}${m.responsabilite ? ` · <strong>${esc(m.responsabilite)}</strong>` : ''}</p></div>
  </div>
  <div class="deux-colonnes">
    <form id="form-fiche" class="parchemin carte-p">
      <h3>Ma description</h3>
      <p class="meta">Ce que les autres colons voient de votre personnage : apparence, caractère, ce qu'il laisse paraître.</p>
      <label class="champ"><span>Description</span><textarea name="description" maxlength="6000" style="min-height:14em">${esc(m.description || '')}</textarea></label>
      <label class="champ"><span>Lien vers un portrait (https://…)</span><input name="portrait" type="url" value="${esc(m.portrait_url || '')}" placeholder="https://i.imgur.com/…"></label>
      <button class="bouton" type="submit">Enregistrer</button>
    </form>
    <div class="parchemin carte-p">
      <div class="ligne"><h3>Ma bourse</h3><strong style="font-size:1.3rem">${poHTML(m.solde)}</strong></div>
      <table class="registre">${m.transactions.map(t => `<tr>
        <td>${esc(t.motif)}<br><time>${dateCourte(t.cree_le)}</time></td>
        <td class="montant ${Number(t.montant) >= 0 ? 'credit' : 'debit'}">${Number(t.montant) >= 0 ? '+' : ''}${poHTML(t.montant)}</td></tr>`).join('')
        || '<tr><td class="vide">Aucun mouvement.</td></tr>'}</table>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- Carte de la région
const TYPES_REPERE = {
  lieu: { label: 'Lieu', icone: '📍' }, ressource: { label: 'Ressource', icone: '🌿' },
  danger: { label: 'Danger', icone: '⚠️' }, rumeur: { label: 'Rumeur', icone: '❓' }, autre: { label: 'Autre', icone: '✦' },
};
const vue = { z: 1, x: 0, y: 0 };
const filtresCarte = { lieu: true, ressource: true, danger: true, rumeur: true, autre: true, perso: true };

function region() {
  const url = E.village?.carte_region_url;
  const entete = `<h1 class="titre-page">Carte de la région</h1>`;
  if (!url) return entete + `<div class="carte-absente parchemin"><p>Il n'y a pas encore de carte de la région.</p></div>`;
  const reperes = E.reperes.filter(r => filtresCarte[r.type] && (!r.prive || filtresCarte.perso));
  return `${entete}
  <p class="chapeau">Molette ou pincement pour zoomer, glisser pour vous déplacer. Cliquez sur un endroit pour y poser un repère, pour tout le village ou pour vous seul.</p>
  <div class="filtres filtres-carte">${Object.entries(TYPES_REPERE).map(([k, t]) =>
      `<button data-filtre-carte="${k}" class="${filtresCarte[k] ? 'actif' : ''}">${t.icone} ${t.label}</button>`).join('')}
    <button data-filtre-carte="perso" class="${filtresCarte.perso ? 'actif' : ''}">🔒 Mes repères perso</button></div>
  <div class="visionneuse" id="visionneuse">
    <div class="toile" id="toile">
      <img src="${esc(url)}" alt="Carte de la région" id="img-region" draggable="false">
      ${reperes.map(r => `<button class="repere-carte ${r.officiel ? 'officiel' : r.prive ? 'perso' : 'village'} type-${r.type}"
          style="left:${Number(r.x)}%;top:${Number(r.y)}%" data-repere="${r.id}" title="${esc(r.titre)}">
          <span class="epingle"><i>${r.prive ? '🔒' : TYPES_REPERE[r.type]?.icone || '📍'}</i></span><span class="etiquette">${esc(r.titre)}</span></button>`).join('')}
    </div>
    <div class="zoom-btns"><button data-zoom="1.5" aria-label="Zoomer">+</button><button data-zoom="0.66" aria-label="Dézoomer">−</button><button data-zoom="0" aria-label="Recentrer">⟲</button></div>
  </div>
  <div class="legende-carte"><span><i class="pastille-leg officiel"></i> Repère officiel (MJ)</span><span><i class="pastille-leg village"></i> Repère du village</span><span><i class="pastille-leg perso"></i> Repère personnel</span></div>`;
}

function appliquerVue() {
  const t = $('#toile'); if (!t) return;
  t.style.transform = `translate(${vue.x}px, ${vue.y}px) scale(${vue.z})`;
  t.style.setProperty('--z', vue.z);
}
function bornerVue() {
  const v = $('#visionneuse'), t = $('#toile'); if (!v || !t) return;
  const W = v.clientWidth, H = v.clientHeight, w = t.offsetWidth * vue.z, h = t.offsetHeight * vue.z;
  vue.x = w <= W ? (W - w) / 2 : Math.min(0, Math.max(W - w, vue.x));
  vue.y = h <= H ? (H - h) / 2 : Math.min(0, Math.max(H - h, vue.y));
}
function zoomer(facteur, cx, cy) {
  const z2 = Math.min(10, Math.max(1, vue.z * facteur));
  vue.x = cx - (cx - vue.x) * (z2 / vue.z);
  vue.y = cy - (cy - vue.y) * (z2 / vue.z);
  vue.z = z2; bornerVue(); appliquerVue();
}

function brancherCarte() {
  const v = $('#visionneuse'); if (!v) return;
  const img = $('#img-region');
  // la fenêtre s'ajuste à la hauteur de la carte, sans dépasser 72 % de l'écran
  const ajuster = () => { v.style.height = Math.min(window.innerHeight * 0.72, $('#toile').offsetHeight || 400) + 'px'; bornerVue(); appliquerVue(); };
  img.complete ? ajuster() : img.addEventListener('load', ajuster);
  window.onresize = ajuster;

  v.addEventListener('wheel', ev => {
    ev.preventDefault();
    const r = v.getBoundingClientRect();
    zoomer(ev.deltaY < 0 ? 1.2 : 1 / 1.2, ev.clientX - r.left, ev.clientY - r.top);
  }, { passive: false });

  const doigts = new Map();
  let depart = null, bouge = false, pinch = null;
  v.addEventListener('pointerdown', ev => {
    if (ev.target.closest('.zoom-btns')) return;
    v.setPointerCapture(ev.pointerId);
    doigts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (doigts.size === 1) { depart = { x: ev.clientX, y: ev.clientY, vx: vue.x, vy: vue.y, cible: ev.target }; bouge = false; }
    if (doigts.size === 2) {
      const [a, b] = [...doigts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: vue.z }; bouge = true;
    }
  });
  v.addEventListener('pointermove', ev => {
    if (!doigts.has(ev.pointerId)) return;
    doigts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    const r = v.getBoundingClientRect();
    if (doigts.size === 2 && pinch) {
      const [a, b] = [...doigts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomer((pinch.z * d / pinch.d) / vue.z, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      return;
    }
    if (!depart) return;
    const dx = ev.clientX - depart.x, dy = ev.clientY - depart.y;
    if (Math.hypot(dx, dy) > 5) bouge = true;
    if (bouge) { vue.x = depart.vx + dx; vue.y = depart.vy + dy; bornerVue(); appliquerVue(); }
  });
  const fin = ev => {
    doigts.delete(ev.pointerId);
    if (doigts.size < 2) pinch = null;
    if (doigts.size > 0 || !depart) return;
    const cible = depart.cible; depart = null;
    if (bouge || ev.type === 'pointercancel') return;
    const rep = cible.closest('[data-repere]');
    if (rep) { ouvrirRepere(rep.dataset.repere); return; }
    const r = img.getBoundingClientRect();
    const x = (ev.clientX - r.left) / r.width * 100, y = (ev.clientY - r.top) / r.height * 100;
    if (x >= 0 && x <= 100 && y >= 0 && y <= 100) formulaireRepere(null, x, y);
  };
  v.addEventListener('pointerup', fin);
  v.addEventListener('pointercancel', fin);
  v.querySelectorAll('[data-zoom]').forEach(b => b.addEventListener('click', () => {
    const f = Number(b.dataset.zoom);
    if (!f) { vue.z = 1; vue.x = 0; vue.y = 0; bornerVue(); appliquerVue(); return; }
    zoomer(f, v.clientWidth / 2, v.clientHeight / 2);
  }));
  contenu.querySelectorAll('[data-filtre-carte]').forEach(b => b.addEventListener('click', () => {
    filtresCarte[b.dataset.filtreCarte] = !filtresCarte[b.dataset.filtreCarte]; rendre();
  }));
}

function ouvrirRepere(id) {
  const r = E.reperes.find(x => x.id === id); if (!r) return;
  ficheCourante = null;
  const t = TYPES_REPERE[r.type] || TYPES_REPERE.autre;
  const peutModifier = !r.officiel && (!r.prive || r.mien);
  $('#fenetre-corps').innerHTML = `<p class="meta" style="margin:0">${t.icone} ${t.label} · ${r.officiel ? '<span class="badge cire">Repère officiel du MJ</span>' : r.prive ? '<span class="badge" style="color:#33468A">🔒 Repère personnel, visible de vous seul</span>' : '<span class="badge or">🌐 Repère du village</span>'}</p>
    <h2>${esc(r.titre)}</h2>
    ${r.texte ? para(r.texte) : '<p class="vide">Pas de description.</p>'}
    ${!r.officiel ? `<p class="meta">Posé par ${esc(r.auteur)}${r.modifie_par ? `, modifié par ${esc(r.modifie_par)}` : ''} · ${dateCourte(r.modifie_le)}</p>` : ''}
    <div class="actions-note">${peutModifier ? '<button class="bouton petit" id="modifier-repere">Modifier</button>' : ''}${r.mien ? '<button class="bouton discret petit" id="retirer-repere">Retirer ce repère</button>' : ''}</div>`;
  if (!$('#fenetre').open) $('#fenetre').showModal();
  $('#modifier-repere')?.addEventListener('click', () => formulaireRepere(r));
  $('#retirer-repere')?.addEventListener('click', async ev => {
    if (!confirm('Retirer ce repère de la carte ?')) return;
    await agir('portail_repere_supprimer', { p_id: r.id }, ev.target);
    $('#fenetre').close();
  });
}

function formulaireRepere(r, x, y) {
  ficheCourante = null;
  $('#fenetre-corps').innerHTML = `<h2>${r ? 'Modifier le repère' : 'Nouveau repère'}</h2>
    <form id="form-repere">
      <label class="champ"><span>Nom</span><input name="titre" required maxlength="80" value="${esc(r?.titre || '')}" placeholder="Ex. : Gué des castors"></label>
      <label class="champ"><span>Type</span><select name="type">${Object.entries(TYPES_REPERE).map(([k, t]) => `<option value="${k}" ${r?.type === k ? 'selected' : ''}>${t.icone} ${t.label}</option>`).join('')}</select></label>
      <label class="champ"><span>Ce qu'il faut savoir</span><textarea name="texte" maxlength="2000">${esc(r?.texte || '')}</textarea></label>
      ${r ? '' : `<fieldset class="choix-visibilite"><legend>Qui le voit ?</legend>
        <label><input type="radio" name="prive" value="false" checked> 🌐 Tout le village</label>
        <label><input type="radio" name="prive" value="true"> 🔒 Moi seul</label></fieldset>`}
      <button class="bouton">${r ? 'Enregistrer' : 'Poser le repère'}</button>
    </form>`;
  if (!$('#fenetre').open) $('#fenetre').showModal();
  $('#form-repere').onsubmit = async ev => {
    ev.preventDefault(); const f = ev.target;
    await agir('portail_repere_enregistrer', {
      p_id: r?.id ?? null, p_type: f.type.value, p_titre: f.titre.value, p_texte: f.texte.value,
      p_x: r ? null : Math.round(x * 100) / 100, p_y: r ? null : Math.round(y * 100) / 100,
      p_prive: r ? null : f.prive.value === 'true',
    }, f.querySelector('button'));
    if ($('#fenetre').open) $('#fenetre').close();
  };
}

// ---------------------------------------------------------------- Interactions
function ouvrirFenetre(html) {
  $('#fenetre-corps').innerHTML = html;
  if (!$('#fenetre').open) $('#fenetre').showModal();
  $('#fenetre').scrollTop = 0;
}

function ouvrirRapport(id) {
  const j = E.journal.find(x => x.id === id);
  if (!j) return;
  ouvrirFenetre(`<p class="meta" style="margin:0">${j.jour ? `Jour ${esc(j.jour)} · ` : ''}${TYPES_JOURNAL[j.type]}${j.auteur ? ` · ${esc(j.auteur)}` : ''}</p>
    <h2>${esc(j.titre)}</h2>${para(j.contenu)}
    ${j.lien_discord ? `<p><a href="${esc(j.lien_discord)}" target="_blank" rel="noopener">Lire sur le Discord</a></p>` : ''}`);
}

function brancher(page) {
  if (page === 'region') brancherCarte();
  if (page === 'village' || !PAGES[page]) {
    contenu.querySelectorAll('[data-emp]').forEach(b => b.addEventListener('click', () => {
      const e = E.carte.emplacements[b.dataset.emp];
      const p = e.projet;
      ouvrirFenetre(`<h2>${esc(p ? p.nom : e.nom)}</h2>
        ${p ? `<p class="meta">${esc(e.nom)} · ${STATUTS_PROJET[p.statut]}</p>${p.effet ? `<p>${esc(p.effet)}</p>` : ''}`
            : `<p class="meta">Emplacement libre</p>`}
        ${e.description ? para(e.description) : ''}`);
    }));
  }
  contenu.querySelectorAll('[data-acheter]').forEach(b => b.addEventListener('click', () => {
    const q = Number(contenu.querySelector(`[data-qte="${b.dataset.acheter}"]`)?.value || 1);
    agir('portail_acheter', { p_objet: b.dataset.acheter, p_quantite: q }, b);
  }));
  contenu.querySelectorAll('[data-voter]').forEach(b => b.addEventListener('click', () => agir('portail_voter', { p_choix: b.dataset.voter }, b)));
  contenu.querySelectorAll('[data-desinscrire]').forEach(b => b.addEventListener('click', () => agir('portail_desinscrire', { p_mission: b.dataset.desinscrire }, b)));
  contenu.querySelectorAll('.form-inscription').forEach(f => f.addEventListener('submit', ev => {
    ev.preventDefault();
    agir('portail_inscrire', { p_mission: f.dataset.mission, p_message: f.message.value }, f.querySelector('button'));
  }));
  contenu.querySelectorAll('[data-ordre]').forEach(b => b.addEventListener('click', () => {
    const m = E.missions.find(x => x.id === b.dataset.ordre);
    if (!m) return;
    ficheCourante = null;
    ouvrirFenetre(ordreMission(m));
    const r = $('#fenetre-corps [data-rapport-fenetre]');
    if (r) r.addEventListener('click', () => ouvrirRapport(r.dataset.rapportFenetre));
  }));
  contenu.querySelectorAll('[data-rapport]').forEach(b => b.addEventListener('click', () => ouvrirRapport(b.dataset.rapport)));
  contenu.querySelectorAll('[data-replier]').forEach(b => b.addEventListener('click', () => {
    const d = b.closest('details'); d.open = false;
    const art = d.closest('.entree-journal');
    if (art && art.getBoundingClientRect().top < 120) art.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }));
  contenu.querySelectorAll('[data-filtre]').forEach(b => b.addEventListener('click', () => { filtreJournal = b.dataset.filtre; rendre(); }));
  contenu.querySelectorAll('[data-sujet]').forEach(b => b.addEventListener('click', () => ouvrirFiche(b.dataset.sujet, b.dataset.id)));
  contenu.querySelectorAll('[data-ajouter]').forEach(b => b.addEventListener('click', () => formulaireAjout(b.dataset.ajouter)));
  const fcar = $('#form-carnet');
  if (fcar) fcar.addEventListener('submit', ev => {
    ev.preventDefault();
    agir('portail_note_enregistrer', { p_id: null, p_cible_type: 'carnet', p_cible_id: null, p_texte: fcar.texte.value, p_prive: true, p_titre: fcar.titre.value }, fcar.querySelector('button'));
  });
  contenu.querySelectorAll('[data-editer-carnet]').forEach(b => b.addEventListener('click', () => {
    const n = E.carnet.find(x => x.id === b.dataset.editerCarnet);
    const art = b.closest('.page-carnet');
    art.innerHTML = `<form><label class="champ"><span>Titre</span><input name="titre" maxlength="120" value="${esc(n.titre || '')}"></label>
      <label class="champ"><span>Note</span><textarea name="texte" maxlength="4000" required style="min-height:10em">${esc(n.texte)}</textarea></label>
      <div class="actions-note"><button class="bouton petit">Enregistrer</button><button type="button" class="lien-note" data-annuler>Annuler</button></div></form>`;
    art.querySelector('[data-annuler]').onclick = () => rendre();
    art.querySelector('form').onsubmit = ev => {
      ev.preventDefault();
      agir('portail_note_enregistrer', { p_id: n.id, p_cible_type: null, p_cible_id: null, p_texte: ev.target.texte.value, p_prive: null, p_titre: ev.target.titre.value }, ev.target.querySelector('button'));
    };
  }));
  const fc = $('#form-commande');
  if (fc) fc.addEventListener('submit', ev => { ev.preventDefault(); agir('portail_commander', { p_demande: fc.demande.value }, fc.querySelector('button')); });
  const ff = $('#form-fiche');
  if (ff) ff.addEventListener('submit', ev => {
    ev.preventDefault();
    agir('portail_maj_fiche', { p_description: ff.description.value, p_portrait_url: ff.portrait.value }, ff.querySelector('button'));
  });
}

// ---------------------------------------------------------------- Démarrage
if (mdp) entrer(mdp); else $('#mdp').focus();
