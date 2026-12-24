import http2 from "node:http2";
import { PKPass } from "passkit-generator";
import { prisma } from "@/lib/db";
import { dateCourte, dateParis } from "@/lib/dates";
import { apercuCarte, type ApercuCarte } from "./apercu";
import { configApple, lienCarte, lienSite, urlPublique } from "./config";
import { bandePng } from "./bande";
import { IMAGES_WALLET } from "./images-wallet";

/** Apple Wallet : fabrication de la carte signée (.pkpass) et notifications. */

/** Contenu de la carte. Séparé de la signature pour être vérifiable sans certificat. */
export function contenuPass(a: ApercuCarte, ids: { passTypeId: string; teamId: string }) {
  const dernier = a.carte.envois[0];
  return {
    formatVersion: 1,
    passTypeIdentifier: ids.passTypeId,
    teamIdentifier: ids.teamId,
    organizationName: "RDM Parfumerie",
    description: "Carte de fidélité RDM Parfumerie",
    serialNumber: a.carte.id,
    authenticationToken: a.carte.jeton,
    // Apple n'accepte qu'une adresse https ; en local la carte ne se met pas à jour seule.
    ...(urlPublique().startsWith("https://") ? { webServiceURL: `${urlPublique()}/api/wallet/apple` } : {}),
    backgroundColor: "rgb(10, 10, 10)",
    foregroundColor: "rgb(255, 255, 255)",
    labelColor: "rgb(203, 189, 165)",
    suppressStripShine: true,
    voided: a.carte.statut !== "ACTIVE",
    barcodes: [{ format: "PKBarcodeFormatQR", message: a.carte.numero, messageEncoding: "iso-8859-1", altText: a.carte.numero }],
    storeCard: {
      headerFields: [{ key: "points", label: "POINTS", value: a.points, changeMessage: "Tu as maintenant %@ points" }],
      primaryFields: [],
      // Sous la route : le nom du prochain cadeau, tel qu'écrit dans le CRM.
      secondaryFields: [
        { key: "prochain", label: "PROCHAIN CADEAU", value: a.prochain ? a.prochain.palier.libelle : "Parcours terminé" },
        ...(a.prochain ? [{ key: "manquants", label: "ENCORE", value: `${a.prochain.manquants} point${a.prochain.manquants > 1 ? "s" : ""}`, textAlignment: "PKTextAlignmentRight" }] : []),
      ],
      auxiliaryFields: [],
      backFields: [
        { key: "client", label: "Client", value: `${a.carte.prenom} ${a.carte.nom}` },
        // Le changement de ce champ fait apparaître le message sur l'écran verrouillé.
        { key: "message", label: "Dernier message", value: dernier ? `${dernier.titre} : ${dernier.message}` : "Bienvenue chez RDM Parfumerie.", changeMessage: "%@" },
        { key: "cadeaux", label: "Cadeaux à récupérer", value: a.disponibles.map((r) => `• ${r.libelle}`).join("\n") || "Aucun pour le moment" },
        { key: "paliers", label: "Les paliers", value: a.paliers.map((p) => `${p.points} points : ${p.libelle}`).join("\n") },
        { key: "site", label: "Mes points sur le site RDM", value: lienSite(a.carte.jeton) },
        { key: "lien", label: "Ma carte en ligne", value: lienCarte(a.carte.jeton) },
        ...(a.programme.lienWhatsapp ? [{ key: "whatsapp", label: "Chaîne WhatsApp", value: a.programme.lienWhatsapp }] : []),
        { key: "depuis", label: "Client depuis le", value: dateCourte(dateParis(a.carte.createdAt)) },
      ],
    },
  };
}

export async function fabriquerPass(carteId: string): Promise<Buffer | null> {
  const c = configApple();
  const a = c && (await apercuCarte({ id: carteId }));
  if (!c || !a) return null;
  const [x1, x2, x3] = await Promise.all([375, 750, 1125].map((l) => bandePng(a.paliers, a.points, l)));
  const pass = new PKPass(
    { "strip.png": x1, "strip@2x.png": x2, "strip@3x.png": x3, ...Object.fromEntries(Object.entries(IMAGES_WALLET).map(([n, b]) => [n, Buffer.from(b, "base64")])), "pass.json": Buffer.from(JSON.stringify(contenuPass(a, c))) },
    { wwdr: c.wwdr, signerCert: c.certificat, signerKey: c.cle, signerKeyPassphrase: c.motDePasse },
  );
  return pass.getAsBuffer();
}

const LOT = 200;
/**
 * Prévient les iPhone que la carte a changé : ils viennent la relire, et
 * affichent le message. Un appareil qui a supprimé la carte est oublié.
 */
export async function notifierApple(appareils: { id: string; jetonPush: string }[]): Promise<number> {
  if (appareils.length > LOT) {
    let envoyes = 0;
    for (let i = 0; i < appareils.length; i += LOT) envoyes += await notifierApple(appareils.slice(i, i + LOT));
    return envoyes;
  }
  const c = configApple();
  if (!c || appareils.length === 0) return 0;
  const session = http2.connect("https://api.push.apple.com", { cert: c.certificat, key: c.cle, passphrase: c.motDePasse });
  try {
    const statuts = await Promise.all(
      appareils.map(
        (a) =>
          new Promise<number>((ok, ko) => {
            session.once("error", ko);
            const req = session.request({ ":method": "POST", ":path": `/3/device/${a.jetonPush}`, "apns-topic": c.passTypeId, "apns-push-type": "alert", "apns-priority": "10" });
            req.setTimeout(10000, () => { req.close(); ko(new Error("délai dépassé")); });
            req.on("response", (h) => ok(Number(h[":status"])));
            req.on("error", ko);
            req.resume();
            req.end("{}");
          }),
      ),
    );
    const partis = appareils.filter((_, i) => statuts[i] === 410);
    if (partis.length) await prisma.appareilWallet.deleteMany({ where: { id: { in: partis.map((p) => p.id) } } });
    const autres = statuts.filter((s) => s !== 200 && s !== 410);
    if (autres.length === statuts.length) throw new Error(`Apple a répondu ${autres[0]}`);
    return statuts.filter((s) => s === 200).length;
  } finally {
    session.close();
  }
}
