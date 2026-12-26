import { prisma, estDoublon, type Tx } from "@/lib/db";
import { journaliser } from "@/lib/audit";
import { estClientDePassage, normaliserNomClient } from "@/lib/calcul/clients";
import type { EspaceId } from "@/lib/domaine";
import { ErreurMetier } from "./resultat";

/**
 * Fiche client d'une vente : celle choisie dans la liste (`clientId`), sinon
 * celle dont le nom normalisé est identique, créée au besoin. Un client de
 * passage n'a pas de fiche (null).
 */
export async function ficheDeVente(tx: Tx, espace: EspaceId, nom: string, clientId?: string | null): Promise<{ id: string; nom: string } | null> {
  if (clientId) {
    const c = await tx.client.findFirst({ where: { id: clientId, activiteId: espace } });
    if (c) return { id: c.id, nom: c.nom };
  }
  if (estClientDePassage(nom)) return null;
  const nomNormalise = normaliserNomClient(nom);
  if (nomNormalise.length < 2) return null;
  const c = await tx.client.upsert({
    where: { activiteId_nomNormalise: { activiteId: espace, nomNormalise } },
    create: { activiteId: espace, nom: nom.trim().replace(/\s+/g, " "), nomNormalise },
    update: {},
  });
  return { id: c.id, nom: c.nom };
}

export type CoordonneesClient = { nom: string; telephone: string | null; email: string | null; note: string | null };

function validerCoordonnees(s: CoordonneesClient) {
  const champs: Record<string, string> = {};
  const nom = s.nom.trim().replace(/\s+/g, " ");
  if (nom.length < 2 || nom.length > 120) champs.nom = "Nom de 2 à 120 caractères.";
  if (estClientDePassage(nom)) champs.nom = "Donnez le nom du client.";
  if (s.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email)) champs.email = "Adresse e-mail invalide.";
  if (s.telephone && !/^[+\d][\d\s.-]{5,19}$/.test(s.telephone)) champs.telephone = "Numéro invalide.";
  if ((s.note ?? "").length > 1000) champs.note = "1 000 caractères au maximum.";
  if (Object.keys(champs).length) throw new ErreurMetier("Certains champs sont à corriger.", champs);
  return { nom, nomNormalise: normaliserNomClient(nom), telephone: s.telephone || null, email: s.email?.toLowerCase() || null, note: s.note || null };
}

/** Crée une fiche sans attendre une première vente. */
export async function creerClient(espace: EspaceId, s: CoordonneesClient, auteur: { id: string; nom: string }) {
  const data = validerCoordonnees(s);
  try {
    const c = await prisma.client.create({ data: { ...data, activiteId: espace } });
    await journaliser({ activiteId: espace, auteur, action: "client.creation", entite: "Client", entiteId: c.id, resume: `Fiche client ${c.nom} créée` });
    return c;
  } catch (e) {
    if (estDoublon(e)) throw new ErreurMetier("Une fiche porte déjà ce nom.", { nom: "Client déjà enregistré." });
    throw e;
  }
}

/**
 * Supprime une fiche (droit à l'effacement). Ses ventes restent au journal avec
 * le nom saisi, sans fiche. Une carte de fidélité se supprime d'abord à part :
 * ses points partiraient sinon sans prévenir.
 */
export async function supprimerClient(espace: EspaceId, id: string, auteur: { id: string; nom: string }) {
  const c = await prisma.client.findFirst({ where: { id, activiteId: espace }, include: { carte: { select: { id: true } }, _count: { select: { ventes: true } } } });
  if (!c) throw new ErreurMetier("Fiche client introuvable.");
  if (c.carte) throw new ErreurMetier("Ce client a une carte de fidélité : supprimez d'abord sa carte, puis sa fiche.");
  await prisma.client.delete({ where: { id } });
  await journaliser({ activiteId: espace, auteur, action: "client.suppression", entite: "Client", entiteId: id, resume: `Fiche client supprimée (${c._count.ventes} vente(s) conservée(s))` });
}

/** Met à jour la fiche (nom, téléphone, e-mail, note). Les ventes gardent le nom saisi à l'époque. */
export async function modifierClient(espace: EspaceId, id: string, s: CoordonneesClient, auteur: { id: string; nom: string }) {
  const data = validerCoordonnees(s);
  const avant = await prisma.client.findFirst({ where: { id, activiteId: espace } });
  if (!avant) throw new ErreurMetier("Fiche client introuvable.");
  try {
    await prisma.client.update({ where: { id }, data });
  } catch (e) {
    if (estDoublon(e)) throw new ErreurMetier("Une autre fiche porte déjà ce nom.", { nom: "Nom déjà utilisé par une autre fiche." });
    throw e;
  }
  await journaliser({ activiteId: espace, auteur, action: "client.modification", entite: "Client", entiteId: id, resume: `Fiche client ${data.nom} mise à jour` });
}
