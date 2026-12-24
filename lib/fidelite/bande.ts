import { MONOGRAMME } from "./monogramme";

/**
 * Bandeau de la carte Wallet : le fourgon RDM roule de cadeau en cadeau.
 * Tout vient des paliers du CRM : en ajouter, en retirer ou les déplacer
 * redessine la route. SVG sans texte : aucune police à installer en ligne.
 */
export const BANDE = { largeur: 1125, hauteur: 432 }; // 375 x 144 points Apple, en x3
const VUE = 4; // cadeaux visibles à la fois : au-delà, la vue suit le fourgon
const PAS = 226;

/** Dégradés communs aux paquets et aux phares. */
export const TEINTES = `<linearGradient id="metal" x2="1" y2="1"><stop stop-color="#9a886e"/><stop offset=".42" stop-color="#f3ebde"/><stop offset=".7" stop-color="#b9a78c"/><stop offset="1" stop-color="#dcd0bb"/></linearGradient>
<linearGradient id="nuit" x2="1" y2="1"><stop stop-color="#34312c"/><stop offset="1" stop-color="#1d1c1a"/></linearGradient>
<linearGradient id="phare"><stop stop-color="#fff3d9" stop-opacity=".62"/><stop offset="1" stop-color="#fff3d9" stop-opacity="0"/></linearGradient>
<radialGradient id="halo"><stop stop-color="#f3e6cc" stop-opacity=".42"/><stop offset="1" stop-color="#f3e6cc" stop-opacity="0"/></radialGradient>`;

type Etat = "pris" | "cible" | "avenir";
const INTERRO = "M40.5 61.5a7.6 7.6 0 1 1 10.9 6.9c-2.5 1.2-3.4 2.4-3.4 4.7M48 79.4v.1";

/** Paquet cadeau dans un carré de 96 : ouvert, brillant ou encore dans l'ombre. */
export function paquet(etat: Etat) {
  const ruban = etat === "avenir" ? "#57524a" : "#0b0b0c";
  const boite = etat === "avenir" ? "url(#nuit)" : "url(#metal)";
  const noeud = `<path d="M48 33C41 33 25 32 24 22c-.8-8.5 13-10.5 24 11 11-21.5 24.8-19.5 24-11-1 10-17 11-24 11Z" fill="none" stroke="${etat === "avenir" ? "#6b655b" : etat === "cible" ? "#f3ebde" : "#cdbfa8"}" stroke-width="4.6" stroke-linejoin="round"/>`;
  const couvercle = `${noeud}<rect x="11" y="33" width="74" height="16" rx="3.5" fill="${boite}"/><rect x="11" y="46" width="74" height="3" fill="#000" opacity=".22"/><rect x="42" y="33" width="12" height="16" fill="${ruban}"/>`;
  const corps = `<path d="M16 49h64v35q0 6-6 6H22q-6 0-6-6Z" fill="${boite}"/><path d="M16 49h64v6H16Z" fill="#000" opacity=".2"/>`;
  if (etat === "pris")
    return `<g><path d="M44 30l2 4.8 4.8 2-4.8 2-2 4.8-2-4.8-4.8-2 4.8-2ZM64 33l1.5 3.5 3.5 1.5-3.5 1.5L64 43l-1.5-3.5L59 38l3.5-1.5Z" fill="#fff6e3"/><g transform="translate(-3 -21) rotate(-15 48 41)">${couvercle}</g>${corps}<path d="m37 69 8 8 15-16" fill="none" stroke="#0b0b0c" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  return `${corps}<path d="${INTERRO}" fill="none" stroke="${etat === "cible" ? "#0b0b0c" : "#8f877a"}" stroke-width="5.6" stroke-linecap="round" stroke-linejoin="round"/>${couvercle}`;
}

const roue = (c: number) =>
  `<circle cx="${c}" cy="84" r="18" fill="#0a0a0a"/><g class="rt-roue"><circle cx="${c}" cy="84" r="12.5" fill="#1b1b1c" stroke="#e8e4dc" stroke-width="3"/><path stroke="#e8e4dc" stroke-width="2" d="M${c} 75v18M${c - 9} 84h18M${c - 6.4} 77.6l12.8 12.8M${c + 6.4} 77.6l-12.8 12.8"/><circle cx="${c}" cy="84" r="3.2" fill="#fff"/></g>`;
/** Le fourgon, dans un cadre de 240 x 104. Les classes `rt-` servent aux animations des pages web. */
export const FOURGON = `<path fill="#fbfaf8" d="M18 14h130c14 0 24 6 31 17l15 23h18c9 0 14 6 14 14v12c0 3-2 4-5 4H15c-3 0-5-2-5-5V22c0-5 3-8 8-8z"/><path fill="#d9d4cb" d="M10 70h216v10c0 3-2 4-5 4H15c-3 0-5-2-5-5z"/><path fill="#17181a" d="M158 25h3c6 0 10 2 13 7l13 21h-29z"/><path fill="#fff" opacity=".18" d="M163 25l12 28h-9l-8-20v-8z"/><path stroke="#0a0a0a" stroke-opacity=".2" stroke-width="1.2" d="M151 15v68M158 60h12"/><rect x="216" y="59" width="10" height="8" rx="2" fill="#fff2d2"/><rect x="10" y="56" width="4" height="12" rx="1.5" fill="#a33"/><image href="${MONOGRAMME}" x="33" y="27" width="94" height="31"/>${roue(54)}${roue(186)}`;

export function bandeRoute(paliers: { points: number }[], points: number): string {
  const { largeur: L, hauteur: H } = BANDE;
  const i = paliers.findIndex((p) => p.points > points);
  const suivant = i < 0 ? paliers.length : i;
  const avant = suivant ? paliers[suivant - 1].points : 0;
  const part = i < 0 ? 1 : Math.max(0, points - avant) / (paliers[i].points - avant);
  const debut = Math.max(0, Math.min(suivant - 1, paliers.length - VUE));
  const X = (k: number) => 300 + (k - debut) * PAS;
  // Avant du fourgon : entre le dernier cadeau pris et le prochain, selon les points.
  const nez = suivant === 0 ? 226 + part * 40 : i < 0 ? X(paliers.length - 1) + 60 : X(suivant - 1) + 66 + part * (PAS - 96);
  const sol = 330;
  const cadeaux = paliers
    .map((_, k) => {
      if (k < debut || k > debut + VUE) return "";
      const etat: Etat = k < suivant ? "pris" : k === suivant ? "cible" : "avenir";
      const taille = etat === "cible" ? 186 : 128, cy = etat === "cible" ? 142 : 158;
      return `<ellipse cx="${X(k)}" cy="${sol + 2}" rx="${taille * 0.3}" ry="6" fill="#000" opacity=".6"/>${etat === "cible" ? `<circle cx="${X(k)}" cy="${cy}" r="150" fill="url(#halo)" class="rt-halo"/>` : ""}<g transform="translate(${X(k) - taille / 2} ${cy - taille / 2}) scale(${taille / 96})"><g class="rt-${etat}">${paquet(etat)}</g></g>`;
    })
    .join("");
  const etoiles = Array.from({ length: 34 }, (_, k) => `<circle cx="${(k * 167 + 40) % L}" cy="${((k * 61 + 14) % 190) + 24}" r="${k % 5 ? 1.3 : 2.2}" fill="#fff" opacity="${0.12 + (k % 4) * 0.09}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L} ${H}" width="${L}" height="${H}"><defs>
<linearGradient id="ciel" x2="0" y2="1"><stop offset=".08" stop-color="#0b0b0c"/><stop offset=".6" stop-color="#121110"/><stop offset=".77" stop-color="#26221e"/></linearGradient>
<linearGradient id="bitume" x2="0" y2="1"><stop stop-color="#1c1b1b"/><stop offset=".9" stop-color="#0b0b0c"/></linearGradient>
${TEINTES}</defs>
<rect width="${L}" height="${H}" fill="url(#ciel)"/>${etoiles}
<path d="M0 292c120-46 210-30 330-8s210-56 350-34 220 34 445-14v100H0Z" fill="#1b1917"/><path d="M0 316c170-32 270 4 430-10s260-34 420-12 180 8 275-6v50H0Z" fill="#131212"/>
<rect y="${sol}" width="${L}" height="${H - sol}" fill="url(#bitume)"/><path d="M0 ${sol}H${L}" stroke="#3b3833" stroke-width="3"/>
<path class="rt-tirets" d="M-20 394H${L + 130}" stroke="#d9d3c8" stroke-opacity=".45" stroke-width="6" stroke-dasharray="70 52"/>${cadeaux}
<g class="rt-fourgon"><path d="M-900 ${sol}H${nez - 20}" stroke="#cbbda5" stroke-width="5"/><path class="rt-phare" d="M${nez - 8} 312L${nez + 180} 276V378L${nez - 8} 326Z" fill="url(#phare)"/><ellipse cx="${nez - 116}" cy="364" rx="124" ry="8" fill="#000" opacity=".65"/>
<g transform="translate(${nez - 240} 258)"><g class="rt-caisse">${FOURGON}</g></g></g></svg>`;
}

/** PNG du bandeau, à la largeur demandée. `recadrage` : hauteur exacte pour Google Wallet. */
export async function bandePng(paliers: { points: number }[], points: number, largeur: number, recadrage?: number): Promise<Buffer> {
  const { default: sharp } = await import("sharp");
  return sharp(Buffer.from(bandeRoute(paliers, points)))
    .resize(largeur, recadrage ?? Math.round((largeur * BANDE.hauteur) / BANDE.largeur), { fit: "cover" })
    .png({ compressionLevel: 9, palette: false })
    .toBuffer();
}
