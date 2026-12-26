"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { AccesRefuse, verifierEspaceAdmin } from "@/lib/auth/acces";
import { estMarqueMaison, type MarqueId } from "@/lib/domaine";
import { journaliser } from "@/lib/audit";
import { estDateIso } from "@/lib/dates";
import { analyserImport, type AnalyseImport } from "@/lib/import";
import { champ, ErreurMetier, executer, type Resultat } from "@/lib/services/resultat";

/**
 * Marque maison concernée (champ caché « espace ») : Maison Maya et Amari ont
 * chacune leur registre de coûts et leur reprise de catalogue.
 */
async function verifierMarque(fd: FormData) {
  const espace = champ(fd, "espace");
  if (!estMarqueMaison(espace)) throw new AccesRefuse();
  return { u: await verifierEspaceAdmin(espace), E: espace };
}

/** Décimal exact saisi (« 1,06 », « 0.111 ») → chaîne normalisée, ou null. */
function decimal(s: string, max = 4): string | null {
  const t = s.replace(/\s/g, "").replace(",", ".");
  return new RegExp(`^\\d+(\\.\\d{1,${max}})?$`).test(t) ? t : null;
}

function dateEffet(fd: FormData): Date {
  const d = champ(fd, "dateEffet");
  if (!estDateIso(d)) throw new ErreurMetier("Date d'effet invalide.", { dateEffet: "Date invalide." });
  return new Date(`${d}T00:00:00.000Z`);
}

type GenreCout = "taux_perte" | "composant" | "faconnage" | "prix_liquide";

/** Lit et contrôle une valeur du registre. `id` : valeur en cours de correction, ignorée dans la recherche de doublon. */
async function lireValeur(fd: FormData, E: MarqueId, genre: string, de: Date, id: string | null) {
  const contenance = () => {
    const cont = Number(champ(fd, "contenanceMl"));
    if (!Number.isInteger(cont) || cont <= 0) throw new ErreurMetier("Contenance invalide.", { contenanceMl: "Invalide." });
    return cont;
  };
  const autre = id ? { NOT: { id } } : {};
  // Deux valeurs à la même date se masqueraient l'une l'autre : on corrige celle qui existe.
  const refuserDoublon = (existe: unknown) => {
    if (existe) throw new ErreurMetier("Une valeur existe déjà à cette date d'effet : corrigez-la dans la liste, ou choisissez une autre date.", { dateEffet: "Date déjà utilisée." });
  };
  if (genre === "taux_perte") {
    const v = decimal(champ(fd, "valeur"), 5);
    if (!v || Number(v) >= 1) throw new ErreurMetier("Taux de perte décimal entre 0 et 1 (ex. 0,111).", { valeur: "Invalide." });
    refuserDoublon(await prisma.parametreMaya.findFirst({ where: { activiteId: E, cle: "taux_perte", dateEffet: de, ...autre } }));
    return { genre, data: { valeur: v, dateEffet: de }, resume: `Taux de perte ${v}` } as const;
  }
  if (genre === "composant") {
    const libelle = champ(fd, "libelle");
    const v = decimal(champ(fd, "valeur"));
    if (libelle.length < 2) throw new ErreurMetier("Libellé obligatoire.", { libelle: "Obligatoire." });
    const contenanceMl = contenance();
    if (!v) throw new ErreurMetier("Coût unitaire HT invalide.", { valeur: "Invalide." });
    refuserDoublon(await prisma.composantMaya.findFirst({ where: { activiteId: E, libelle, contenanceMl, dateEffet: de, ...autre } }));
    return { genre, data: { libelle, contenanceMl, coutUnitHT: v, optionnel: fd.get("optionnel") === "on", dateEffet: de }, resume: `Composant ${libelle} ${contenanceMl} ml : ${v} €` } as const;
  }
  if (genre === "faconnage") {
    const contenanceMl = contenance();
    const fixe = decimal(champ(fd, "coutFixeSerie"), 2);
    const varU = decimal(champ(fd, "valeur") || "0");
    const lot = Number(champ(fd, "qteLotRef"));
    if (!fixe) throw new ErreurMetier("Coût fixe de série invalide.", { coutFixeSerie: "Invalide." });
    if (!varU) throw new ErreurMetier("Coût variable invalide.", { valeur: "Invalide." });
    if (!Number.isInteger(lot) || lot <= 0) throw new ErreurMetier("Quantité de lot invalide.", { qteLotRef: "Entier positif." });
    refuserDoublon(await prisma.faconnageMaya.findFirst({ where: { activiteId: E, contenanceMl, dateEffet: de, ...autre } }));
    return { genre, data: { contenanceMl, coutFixeSerie: fixe, coutVarUnitHT: varU, qteLotRef: lot, dateEffet: de }, resume: `Façonnage ${contenanceMl} ml : ${fixe} € / ${lot}` } as const;
  }
  if (genre === "prix_liquide") {
    const ref = await prisma.reference.findFirst({ where: { id: champ(fd, "referenceId"), activiteId: E } });
    const v = decimal(champ(fd, "valeur"), 2);
    if (!ref) throw new ErreurMetier("Parfum inconnu.", { referenceId: "Inconnu." });
    if (!v) throw new ErreurMetier("Prix au litre invalide.", { valeur: "Invalide." });
    refuserDoublon(await prisma.prixLiquide.findFirst({ where: { referenceId: ref.id, dateEffet: de, ...autre } }));
    return { genre, data: { referenceId: ref.id, prixLitreHT: v, dateEffet: de }, resume: `Prix du liquide ${ref.libelle} : ${v} €/L` } as const;
  }
  throw new ErreurMetier("Type de valeur inconnu.");
}

/** Nouvelle valeur historisée : la précédente reste appliquée avant la date d'effet. */
export async function ajouterValeurMaya(fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const { u, E } = await verifierMarque(fd);
    const de = dateEffet(fd);
    const v = await lireValeur(fd, E, champ(fd, "genre"), de, null);
    if (v.genre === "taux_perte") await prisma.parametreMaya.create({ data: { ...v.data, activiteId: E, cle: "taux_perte" } });
    else if (v.genre === "composant") await prisma.composantMaya.create({ data: { ...v.data, activiteId: E } });
    else if (v.genre === "faconnage") await prisma.faconnageMaya.create({ data: { ...v.data, activiteId: E } });
    else await prisma.prixLiquide.create({ data: v.data });
    await journaliser({ activiteId: E, auteur: u, action: "maya.cout", entite: "RegistreMaya", resume: `${v.resume} (effet ${de.toISOString().slice(0, 10)})` });
    revalidatePath(`/${E}`, "layout");
    return { ok: true, message: "Valeur enregistrée. Les coûts sont recalculés à partir de sa date d'effet." };
  });
}

/** Valeur du registre appartenant bien à cette marque, ou erreur. */
async function valeurExistante(E: MarqueId, genre: string, id: string) {
  const where = { id, activiteId: E };
  const v = genre === "taux_perte" ? await prisma.parametreMaya.findFirst({ where })
    : genre === "composant" ? await prisma.composantMaya.findFirst({ where })
    : genre === "faconnage" ? await prisma.faconnageMaya.findFirst({ where })
    : genre === "prix_liquide" ? await prisma.prixLiquide.findFirst({ where: { id, reference: { activiteId: E } } })
    : null;
  if (!v) throw new ErreurMetier("Valeur introuvable dans ce registre.");
  return v;
}

/** Corrige une valeur mal saisie (montant, libellé, date d'effet). */
export async function modifierValeurMaya(id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const { u, E } = await verifierMarque(fd);
    const genre = champ(fd, "genre");
    const avant = await valeurExistante(E, genre, id);
    const de = dateEffet(fd);
    const v = await lireValeur(fd, E, genre, de, id);
    if (v.genre === "taux_perte") await prisma.parametreMaya.update({ where: { id }, data: v.data });
    else if (v.genre === "composant") await prisma.composantMaya.update({ where: { id }, data: v.data });
    else if (v.genre === "faconnage") await prisma.faconnageMaya.update({ where: { id }, data: v.data });
    else await prisma.prixLiquide.update({ where: { id }, data: v.data });
    await journaliser({ activiteId: E, auteur: u, action: "maya.cout_modification", entite: "RegistreMaya", entiteId: id, resume: `${v.resume} (corrigé, effet ${de.toISOString().slice(0, 10)})`, details: { avant, apres: v.data } });
    revalidatePath(`/${E}`, "layout");
    return { ok: true, message: "Valeur corrigée : les coûts de revient sont recalculés." };
  });
}

export async function supprimerValeurMaya(espace: string, genre: GenreCout, id: string): Promise<Resultat> {
  return executer(async () => {
    if (!estMarqueMaison(espace)) throw new AccesRefuse();
    const u = await verifierEspaceAdmin(espace);
    const avant = await valeurExistante(espace, genre, id);
    if (genre === "taux_perte") await prisma.parametreMaya.delete({ where: { id } });
    else if (genre === "composant") await prisma.composantMaya.delete({ where: { id } });
    else if (genre === "faconnage") await prisma.faconnageMaya.delete({ where: { id } });
    else await prisma.prixLiquide.delete({ where: { id } });
    await journaliser({ activiteId: espace, auteur: u, action: "maya.cout_suppression", entite: "RegistreMaya", entiteId: id, resume: "Valeur du registre de coûts supprimée", details: { genre, avant } });
    revalidatePath(`/${espace}`, "layout");
    return { ok: true, message: "Valeur supprimée : la précédente, si elle existe, s'applique de nouveau." };
  });
}

export type ResultatEssai = AnalyseImport & { nomFichier: string };

/** Import d'essai (MAY-02) : analyse sans écriture, avec relevé des rejets. */
export async function essaiImport(fd: FormData): Promise<Resultat<ResultatEssai>> {
  return executer(async () => {
    const { u, E } = await verifierMarque(fd);
    const { texte, nom } = await lireFichier(fd);
    const existants = new Set((await prisma.format.findMany({ where: { activiteId: E }, select: { sku: true } })).map((f) => f.sku));
    const a = analyserImport(texte, existants);
    await prisma.importLot.create({
      data: { activiteId: E, nomFichier: nom, statut: "ESSAI", lignesOk: a.aCreer.length, lignesRejet: a.rejets.length, doublons: a.doublons.length, releve: JSON.stringify([...a.rejets, ...a.doublons]), auteurNom: u.nom },
    });
    revalidatePath(`/${E}/import`);
    return { ok: true, message: `Essai : ${a.aCreer.length} ligne(s) prêtes, ${a.doublons.length} doublon(s), ${a.rejets.length} rejet(s).`, donnees: { ...a, nomFichier: nom } };
  });
}

/** Application de l'import : mêmes règles que l'essai, dans une seule transaction. */
export async function appliquerImport(fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const { u, E } = await verifierMarque(fd);
    const { texte, nom } = await lireFichier(fd);
    const existants = new Set((await prisma.format.findMany({ where: { activiteId: E }, select: { sku: true } })).map((f) => f.sku));
    const a = analyserImport(texte, existants);
    if (a.aCreer.length === 0) throw new ErreurMetier("Aucune ligne à importer.");
    await prisma.$transaction(async (tx) => {
      const refs = new Map<string, string>();
      for (const l of a.aCreer) {
        let refId = refs.get(l.codeReference);
        if (!refId) {
          const existante = await tx.reference.findUnique({ where: { activiteId_code: { activiteId: E, code: l.codeReference } } });
          refId = existante?.id ?? (await tx.reference.create({ data: { activiteId: E, code: l.codeReference, libelle: l.libelle } })).id;
          refs.set(l.codeReference, refId);
        }
        const f = await tx.format.create({ data: { activiteId: E, referenceId: refId, sku: l.sku, libelle: l.format, contenanceMl: l.contenanceMl, prixVenteCents: l.prixCents, quantite: l.quantite } });
        if (l.quantite !== 0) {
          await tx.mouvementStock.create({ data: { formatId: f.id, type: "IMPORT", quantite: l.quantite, stockApres: l.quantite, origine: "IMPORT", auteurId: u.id, auteurNom: u.nom, motif: `Import ${nom} ligne ${l.numero}` } });
        }
      }
      await tx.importLot.create({
        data: { activiteId: E, nomFichier: nom, statut: "APPLIQUE", lignesOk: a.aCreer.length, lignesRejet: a.rejets.length, doublons: a.doublons.length, releve: JSON.stringify([...a.rejets, ...a.doublons]), auteurNom: u.nom },
      });
      await journaliser({ activiteId: E, auteur: u, action: "import.application", entite: "ImportLot", resume: `Import ${nom} : ${a.aCreer.length} format(s) créés, ${a.rejets.length + a.doublons.length} écarté(s)` }, tx);
    });
    revalidatePath(`/${E}`, "layout");
    return { ok: true, message: `${a.aCreer.length} format(s) importé(s). Les lignes écartées figurent dans le relevé.` };
  });
}

async function lireFichier(fd: FormData) {
  const fichier = fd.get("fichier");
  const colle = champ(fd, "contenu");
  if (fichier instanceof File && fichier.size > 0) {
    if (fichier.size > 2_000_000) throw new ErreurMetier("Fichier trop volumineux (2 Mo maximum).");
    return { texte: await fichier.text(), nom: fichier.name };
  }
  if (colle) return { texte: colle, nom: "contenu collé" };
  throw new ErreurMetier("Choisissez un fichier CSV ou collez son contenu.", { fichier: "Fichier requis." });
}
