import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { etatCamion } from "@/lib/requetes/camion";
import { nombre } from "@/lib/argent";
import { EntetePage, Section } from "@/components/entete-page";
import { Indicateur } from "@/components/indicateur";
import { ChargementCamion } from "@/components/camion/chargement-camion";

export const metadata: Metadata = { title: "Camion et dépôt" };

/**
 * Stock de la Parfumerie Mobile réparti entre le camion et le dépôt (point de
 * stockage) : chargement, retour au dépôt et alertes de rupture à bord.
 */
export default async function PageCamion({ params }: { params: Promise<{ espace: string }> }) {
  const { espace } = await params;
  if (espace !== "pm") notFound();
  await exigerEspaceAdmin(espace);
  const e = await etatCamion(espace);

  return (
    <div className="space-y-8">
      <EntetePage
        titre="Camion et dépôt"
        description="Le site vend depuis le dépôt ; les ventes en direct (terrain, WhatsApp…) sortent du camion. Chargez le camion depuis le dépôt et soyez prévenu avant qu'un parfum vienne à manquer à bord."
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Indicateur titre="Dans le camion" valeur={nombre(e.unitesCamion)} detail={`${e.references} parfum(s) à bord`} vedette />
        <Indicateur titre="Au dépôt" valeur={nombre(e.unitesDepot)} detail="Disponible pour le site et le réassort" />
        <Indicateur
          titre="À recharger"
          valeur={e.alertes.length}
          ton={e.alertes.length ? "alerte" : "ok"}
          detail={e.alertes.length ? "Bientôt en rupture à bord" : "Le camion est bien fourni"}
          definition="Articles dont le stock à bord est au niveau du seuil d'alerte ou en dessous, alors que le dépôt peut encore les fournir."
        />
        <Indicateur titre="Stock total" valeur={nombre(e.unitesCamion + e.unitesDepot)} detail="Camion + dépôt" lien={`/${espace}/stock`} />
      </div>
      <Section titre="Charger le camion" description="« + » fait passer une unité du dépôt au camion, « − » la rend au dépôt ; validez une fois le chargement prêt. « Stock » ajoute, retire ou corrige directement le stock du camion ou du dépôt (réception, casse, comptage).">
        <ChargementCamion articles={e.articles} />
      </Section>
    </div>
  );
}
