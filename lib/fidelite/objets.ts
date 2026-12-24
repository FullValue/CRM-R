/** Dessin de chaque type de cadeau (huile, cire, flacon…), dans un carré de 96. Site et carte en ligne. */
type Forme = { corps: string; niveau: number; capots: number[][]; col?: number[]; traits?: string; etiquette?: number[]; genre?: "flamme" | "mystere" | "paquet" };
const FORMES: Record<string, Forme> = {
  HUILE: { corps: "M31 48q0-8 8-8h18q8 0 8 8v31q0 9-9 9H40q-9 0-9-9Z", niveau: 52, capots: [[41, 6, 14, 19, 7], [36.5, 24, 23, 11, 2.5]], col: [42, 34, 12, 7], traits: "M48 40v27", etiquette: [31, 60, 34, 13] },
  CIRE: { corps: "M23 45h50v32q0 11-11 11H34q-11 0-11-11Z", niveau: 52, capots: [], traits: "M48 52V36", etiquette: [35, 61, 26, 15], genre: "flamme" },
  FLACON: { corps: "M35 44q0-4 4-4h18q4 0 4 4v39q0 5-5 5H40q-5 0-5-5Z", niveau: 47, capots: [[37, 6, 22, 27, 3]], col: [41, 33, 14, 7], traits: "M48 40v36", etiquette: [35, 56, 26, 15] },
  MYSTERE: { corps: "M18 44q0-8 8-8h44q8 0 8 8v35q0 9-9 9H27q-9 0-9-9Z", niveau: 48, capots: [[33, 5, 30, 20, 3]], col: [39, 25, 18, 11], genre: "mystere" },
  CADEAU: { corps: "M16 49h64v35q0 6-6 6H22q-6 0-6-6Z", niveau: 0, capots: [[11, 33, 74, 16, 3.5]], genre: "paquet" },
};
const FLAMME = "M48 9c6.5 8 9.5 12.5 9.5 17.5a9.5 9.5 0 0 1-19 0C38.5 21.5 41.5 17 48 9Z";

/** `id` distinct par dessin : les dégradés d'une même page ne se mélangent pas. */
export function dessinCadeau(type: string, id: string): string {
  const f = FORMES[type] ?? FORMES.CADEAU, i = `cadeau-${id}`;
  const couleurs = f.genre === "paquet" ? ["#9a886e", "#f3ebde", "#b9a78c", "#dcd0bb"] : ["#050505", "#77736d", "#121212", "#2f2d2a"];
  const y = f.niveau;
  return `<svg viewBox="0 0 96 96" aria-hidden="true"><defs>
<linearGradient id="${i}v"><stop stop-color="#fff"/><stop offset=".4" stop-color="#f6f2ea"/><stop offset="1" stop-color="#cfc5b5"/></linearGradient>
<linearGradient id="${i}l" x2="0" y2="1"><stop stop-color="#e9d8bb"/><stop offset="1" stop-color="#ab8a62"/></linearGradient>
<linearGradient id="${i}c"><stop stop-color="${couleurs[0]}"/><stop offset=".28" stop-color="${couleurs[1]}"/><stop offset=".55" stop-color="${couleurs[2]}"/><stop offset="1" stop-color="${couleurs[3]}"/></linearGradient>
<radialGradient id="${i}f" cy=".7"><stop stop-color="#fffaf0"/><stop offset=".5" stop-color="#ffdc9b"/><stop offset="1" stop-color="#e08f3e"/></radialGradient><clipPath id="${i}k"><path d="${f.corps}"/></clipPath></defs>
${f.col ? `<rect x="${f.col[0]}" y="${f.col[1]}" width="${f.col[2]}" height="${f.col[3] + 1}" fill="url(#${i}c)" opacity=".85"/>` : ""}
<path d="${f.corps}" fill="url(#${i}${f.genre === "paquet" ? "c" : "v"})"/>
${f.genre === "paquet" ? '<path d="M42 33h12v57H42Z" fill="#0b0b0c"/>' : `<g clip-path="url(#${i}k)"><rect x="10" y="${y}" width="76" height="60" fill="url(#${i}l)"/><ellipse cx="48" cy="${y}" rx="32" ry="1.8" fill="#fbf2e2"/><path d="M${f.genre ? 27 : 37} 38v50" stroke="#fff" stroke-width="${f.genre ? 5 : 3}" opacity=".55"/></g>`}
${f.traits ? `<path d="${f.traits}" stroke="#4c4337" stroke-opacity=".6" stroke-width="1.5"/>` : ""}
${f.etiquette ? `<rect x="${f.etiquette[0]}" y="${f.etiquette[1]}" width="${f.etiquette[2]}" height="${f.etiquette[3]}" fill="#0b0b0c"/><path d="M${f.etiquette[0] + f.etiquette[2] / 2 - 6} ${f.etiquette[1] + f.etiquette[3] / 2}h12" stroke="#eee4d3" stroke-width="1.6"/>` : ""}
${f.genre === "mystere" ? '<path d="M41 57a7.2 7.2 0 1 1 10.2 6.600c-2.3 1.1-3.2 2.3-3.2 4.600M48 75.500v.1" fill="none" stroke="#0b0b0c" stroke-width="5" stroke-linecap="round"/>' : ""}
${f.genre === "paquet" ? "" : `<path d="${f.corps}" fill="none" stroke="#8d8273" stroke-opacity=".6" stroke-width="1.2"/>`}
${f.capots.map(([x, yy, l, h, r]) => `<rect x="${x}" y="${yy}" width="${l}" height="${h}" rx="${r}" fill="url(#${i}c)"/>`).join("")}
${f.genre === "paquet" ? '<path d="M42 33h12v16H42Z" fill="#0b0b0c"/><path d="M48 33C41 33 25 32 24 22c-.8-8.5 13-10.5 24 11 11-21.5 24.8-19.5 24-11-1 10-17 11-24 11Z" fill="none" stroke="#0b0b0c" stroke-width="4.6" stroke-linejoin="round"/>' : ""}
${f.genre === "flamme" ? `<path class="cadeau-flamme" d="${FLAMME}" fill="url(#${i}f)"/>` : ""}</svg>`;
}
