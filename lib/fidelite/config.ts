/**
 * Raccordements extérieurs de la carte de fidélité. Tout est facultatif : sans
 * compte Apple, Google ou e-mail, la carte vit sur sa page web et les messages
 * s'y affichent.
 */

const lire = (nom: string) => process.env[nom]?.trim() || null;
const lireBase64 = (nom: string) => {
  const v = lire(nom);
  if (!v) return null;
  // PEM ou JSON collé tel quel, ou encodé en base64.
  return v.startsWith("-----") || v.startsWith("{") ? v.replace(/\\n/g, "\n") : Buffer.from(v, "base64").toString("utf8");
};

/** Adresse publique du CRM (liens de carte, service web Apple Wallet). */
export function urlPublique(): string {
  const v = lire("CRM_URL_PUBLIQUE") ?? (lire("VERCEL_PROJECT_PRODUCTION_URL") ? `https://${lire("VERCEL_PROJECT_PRODUCTION_URL")}` : "http://localhost:3100");
  return v.replace(/\/+$/, "");
}
export const lienCarte = (jeton: string) => `${urlPublique()}/carte/${jeton}`;
/** Ouvre le site en reconnaissant la carte. Le jeton est après le # : il n'est jamais envoyé à Shopify. `ouvre` : la carte, ou la dernière offre. */
export const lienSite = (jeton: string, ouvre: "carte" | "offre" = "carte") =>
  `${(lire("SITE_URL_PUBLIQUE") ?? (process.env.NODE_ENV === "production" ? "https://rdm-parfumerie.com" : "http://localhost:3200")).replace(/\/+$/, "")}/#${ouvre}=${jeton}`;

export function configApple() {
  const c = {
    passTypeId: lire("APPLE_WALLET_PASS_TYPE_ID"),
    teamId: lire("APPLE_WALLET_TEAM_ID"),
    certificat: lireBase64("APPLE_WALLET_CERTIFICAT"),
    cle: lireBase64("APPLE_WALLET_CLE"),
    wwdr: lireBase64("APPLE_WALLET_WWDR"),
  };
  if (!c.passTypeId || !c.teamId || !c.certificat || !c.cle || !c.wwdr) return null;
  return { passTypeId: c.passTypeId, teamId: c.teamId, certificat: c.certificat, cle: c.cle, wwdr: c.wwdr, motDePasse: lire("APPLE_WALLET_CLE_MOT_DE_PASSE") ?? undefined };
}

export function configGoogle() {
  const emetteur = lire("GOOGLE_WALLET_EMETTEUR_ID");
  const brut = lireBase64("GOOGLE_WALLET_COMPTE_SERVICE");
  if (!emetteur || !brut) return null;
  try {
    const j = JSON.parse(brut) as { client_email?: string; private_key?: string };
    if (!j.client_email || !j.private_key) return null;
    return { emetteur, email: j.client_email, clePrivee: j.private_key };
  } catch {
    return null;
  }
}

export function configEmail() {
  const cle = lire("RESEND_API_KEY");
  const expediteur = lire("FIDELITE_EMAIL_EXPEDITEUR");
  return cle && expediteur ? { cle, expediteur } : null;
}

/**
 * Les fiches contiennent noms, téléphones et e-mails. Tant que le CRM en ligne
 * s'ouvre sans connexion (CRM_SANS_CONNEXION=1), n'importe quel visiteur
 * pourrait les lire : les inscriptions restent donc fermées en production.
 */
export function inscriptionsBloquees(): boolean {
  return process.env.NODE_ENV === "production" && process.env.CRM_SANS_CONNEXION === "1";
}

export function etatRaccordements() {
  return { apple: configApple() !== null, google: configGoogle() !== null, email: configEmail() !== null, bloque: inscriptionsBloquees() };
}
