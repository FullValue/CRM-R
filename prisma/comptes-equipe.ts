/**
 * Comptes de l'équipe, créés UNE fois (repère « comptes.equipe ») : un compte
 * de direction « Admin » et deux vendeurs de la Parfumerie Mobile, Raphaël et
 * Samuel. Un compte dont l'adresse existe déjà n'est pas touché.
 *
 * Aucun mot de passe n'est fixé ici : chaque compte reçoit un mot de passe
 * aléatoire que personne ne connaît. La direction le définit ensuite dans
 * Administration › Utilisateurs et accès (champ « mot de passe » du compte).
 * Usage : npx tsx prisma/comptes-equipe.ts
 */
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { prisma } from "../lib/db";
import { hacherMotDePasse } from "../lib/auth/motdepasse";

const REPERE = "comptes.equipe";

const COMPTES = [
  { email: "admin@rdm-parfumerie.fr", nom: "Admin", role: "ADMIN", gestionnaire: true, espaces: ["maya", "amari", "pm"] },
  { email: "raphael@rdm-parfumerie.fr", nom: "Raphaël", role: "VENDEUR", gestionnaire: false, espaces: ["pm"] },
  { email: "samuel@rdm-parfumerie.fr", nom: "Samuel", role: "VENDEUR", gestionnaire: false, espaces: ["pm"] },
] as const;

export async function creerComptesEquipe() {
  if (await prisma.reglage.findUnique({ where: { cle: REPERE } })) return;
  for (const c of COMPTES) {
    if (await prisma.utilisateur.findUnique({ where: { email: c.email } })) continue;
    await prisma.utilisateur.create({
      data: {
        email: c.email,
        nom: c.nom,
        role: c.role,
        gestionnaire: c.gestionnaire,
        motDePasseHash: await hacherMotDePasse(randomBytes(24).toString("base64url")),
        habilitations: { create: c.espaces.map((activiteId) => ({ activiteId })) },
      },
    });
    console.log(`Compte créé : ${c.nom} (${c.role === "ADMIN" ? "direction" : "vendeur"}).`);
  }
  await prisma.reglage.create({ data: { cle: REPERE, valeur: new Date().toISOString() } });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  creerComptesEquipe()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
