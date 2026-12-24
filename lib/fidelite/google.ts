import { createSign } from "node:crypto";
import { apercuCarte, type ApercuCarte } from "./apercu";
import { configGoogle, lienCarte, urlPublique } from "./config";

/** Google Wallet : carte de fidélité signée, puis mise à jour et messages par l'API. */

const API = "https://walletobjects.googleapis.com/walletobjects/v1";
type Config = NonNullable<ReturnType<typeof configGoogle>>;

function signer(charge: object, clePrivee: string) {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const corps = `${b64({ alg: "RS256", typ: "JWT" })}.${b64(charge)}`;
  return `${corps}.${createSign("RSA-SHA256").update(corps).sign(clePrivee, "base64url")}`;
}

const idClasse = (g: Config) => `${g.emetteur}.rdm_fidelite`;
const idObjet = (g: Config, carteId: string) => `${g.emetteur}.${carteId}`;

function classe(g: Config, a: ApercuCarte) {
  return {
    id: idClasse(g),
    issuerName: "RDM Parfumerie",
    programName: a.programme.nom,
    programLogo: { sourceUri: { uri: `${urlPublique()}/fidelite/logo-wallet.png` }, contentDescription: { defaultValue: { language: "fr", value: "RDM Parfumerie" } } },
    hexBackgroundColor: "#0A0A0A",
    reviewStatus: "UNDER_REVIEW",
    countryCode: "FR",
  };
}

function objet(g: Config, a: ApercuCarte) {
  return {
    id: idObjet(g, a.carte.id),
    classId: idClasse(g),
    state: a.carte.statut === "ACTIVE" ? "ACTIVE" : "INACTIVE",
    accountId: a.carte.numero,
    accountName: `${a.carte.prenom} ${a.carte.nom}`,
    loyaltyPoints: { label: "Points", balance: { int: a.points } },
    barcode: { type: "QR_CODE", value: a.carte.numero, alternateText: a.carte.numero },
    textModulesData: [
      { id: "prochain", header: "Prochain cadeau", body: a.prochain ? `${a.prochain.palier.libelle} (encore ${a.prochain.manquants} points)` : "Parcours terminé" },
      { id: "cadeaux", header: "À récupérer", body: a.disponibles.map((r) => r.libelle).join(", ") || "Rien pour le moment" },
    ],
    // L'adresse change avec les points et les cadeaux : Google relit l'image.
    ...(urlPublique().startsWith("https://") ? { heroImage: { sourceUri: { uri: `${urlPublique()}/api/public/fidelite/carte/${a.carte.jeton}/bande?v=${a.points}-${a.carte.majLe.getTime()}` }, contentDescription: { defaultValue: { language: "fr", value: "La route des cadeaux" } } } } : {}),
    linksModuleData: { uris: [{ id: "carte", uri: lienCarte(a.carte.jeton), description: "Voir ma carte" }] },
  };
}

/** Lien « Ajouter à Google Wallet », ou null si le compte n'est pas raccordé. */
export function lienGoogle(a: ApercuCarte): string | null {
  const g = configGoogle();
  if (!g) return null;
  const jwt = signer(
    { iss: g.email, aud: "google", typ: "savetowallet", iat: Math.floor(Date.now() / 1000), origins: [urlPublique()], payload: { loyaltyClasses: [classe(g, a)], loyaltyObjects: [objet(g, a)] } },
    g.clePrivee,
  );
  return `https://pay.google.com/gp/v/save/${jwt}`;
}

let jetonAcces: { valeur: string; expire: number } | null = null;
async function jeton(g: Config) {
  if (jetonAcces && jetonAcces.expire > Date.now() + 60_000) return jetonAcces.valeur;
  const iat = Math.floor(Date.now() / 1000);
  const assertion = signer({ iss: g.email, scope: "https://www.googleapis.com/auth/wallet_object.issuer", aud: "https://oauth2.googleapis.com/token", iat, exp: iat + 3600 }, g.clePrivee);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`connexion refusée (${r.status})`);
  const j = (await r.json()) as { access_token: string; expires_in: number };
  jetonAcces = { valeur: j.access_token, expire: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

/** Appel à l'API ; false si le client n'a finalement pas ajouté la carte (404). */
async function appeler(g: Config, methode: string, chemin: string, corps: object) {
  const r = await fetch(`${API}/${chemin}`, {
    method: methode,
    headers: { Authorization: `Bearer ${await jeton(g)}`, "Content-Type": "application/json" },
    body: JSON.stringify(corps),
    signal: AbortSignal.timeout(10000),
  });
  if (r.status === 404) return false;
  if (!r.ok) throw new Error(`réponse ${r.status}`);
  return true;
}

export async function majObjetGoogle(carteId: string): Promise<boolean> {
  const g = configGoogle();
  const a = g && (await apercuCarte({ id: carteId }));
  if (!g || !a) return false;
  return appeler(g, "PATCH", `loyaltyObject/${idObjet(g, carteId)}`, objet(g, a));
}

export async function messageGoogle(carteId: string, m: { id: string; titre: string; message: string }): Promise<boolean> {
  const g = configGoogle();
  if (!g) return false;
  return appeler(g, "POST", `loyaltyObject/${idObjet(g, carteId)}/addMessage`, { message: { id: m.id, header: m.titre, body: m.message, messageType: "TEXT_AND_NOTIFY" } });
}
