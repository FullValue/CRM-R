import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowUpRightIcon } from "lucide-react";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { euros } from "@/lib/argent";
import { aujourdhui } from "@/lib/dates";
import { ESPACE_AMORTISSEMENTS, ESPACES } from "@/lib/domaine";
import { couvertureEspace } from "@/lib/requetes/couverture";
import { EntetePage, Section } from "@/components/entete-page";
import { Indicateur } from "@/components/indicateur";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Jauge } from "@/components/jauge";
import { CarteAmortissement } from "@/components/amortissements";
import { NouvelAmortissement } from "@/components/lots/formulaires";

export const metadata: Metadata = { title: "Amortissements" };

/**
 * Investissements de la Parfumerie Mobile (achat et aménagement du camion,
 * création du CRM…) amortis par la marge des ventes d'Amari. Amari les gère ;
 * la Parfumerie Mobile les consulte, sans pouvoir les modifier.
 */
export default async function Amortissements({ params }: { params: Promise<{ espace: string }> }) {
  const { espace: brut } = await params;
  const u = await exigerEspaceAdmin(brut);
  const espace = ESPACE_AMORTISSEMENTS;
  const gestion = u.espace === espace;
  // Vue Parfumerie Mobile : réservée aux comptes qui ont aussi accès à Amari (ACC-01).
  if (!gestion && !(u.espace === "pm" && u.espaces.includes(espace))) notFound();
  const marque = ESPACES[espace].nom;
  const [c, postes] = await Promise.all([
    couvertureEspace(espace),
    gestion ? prisma.poste.findMany({ where: { activiteId: espace, actif: true }, orderBy: { libelle: "asc" } }) : [],
  ]);

  return (
    <div className="space-y-6">
      <EntetePage
        titre={gestion ? "Amortissements" : "Investissements"}
        description={`Investissements de la Parfumerie Mobile (achat et aménagement du camion, création du CRM…) remboursés par la marge des ventes ${marque} : prix de vente moins coût des séries. La marge rembourse d'abord les testeurs de la référence vendue, puis les investissements dans l'ordre de leur date de début. Un investissement couvert passe dans « Amortis ».`}
        actions={gestion
          ? <NouvelAmortissement espace={espace} postes={postes} aujourdhui={aujourdhui()} />
          : <Button asChild variant="outline"><Link href={`/${espace}/amortissements`}>Gérer dans {marque} <ArrowUpRightIcon /></Link></Button>}
      />
      <div className="crm-kpi-grid">
        <Indicateur titre="Couvert" vedette valeur={euros(c.couvertCents)} detail={`sur ${euros(c.totalCents)} à amortir`} />
        <Indicateur titre="Reste à amortir" valeur={euros(c.totalCents - c.couvertCents)} detail={`${c.enCours.length} en cours · ${c.amortis.length} amorti(s)`} />
        <Indicateur
          titre={`Marge libre ${marque}`}
          valeur={euros(c.margeLibreCents)}
          detail={c.lignesSansCout ? `${c.lignesSansCout} ligne(s) de vente sans coût connu, non comptées` : "Marge restante après testeurs et amortissements"}
          definition="Marge des ventes qui n'a remboursé ni testeur ni amortissement (aucun en cours à cette date, ou tout est couvert)."
        />
      </div>
      {c.totalCents > 0 && (
        <Card className="p-5">
          <Jauge couvertCents={c.couvertCents} totalCents={c.totalCents} libelle="Investissements, tous confondus" />
        </Card>
      )}
      <Section titre={`En cours · ${c.enCours.length}`}>
        {c.enCours.length === 0 ? <p className="text-sm text-muted-foreground">Aucun investissement en cours d’amortissement.</p> : (
          <div className="crm-amortissements">{c.enCours.map((a) => <CarteAmortissement key={a.id} a={a} espace={espace} gestion={gestion} postes={postes} />)}</div>
        )}
      </Section>
      <Section titre={`Amortis · ${c.amortis.length}`}>
        {c.amortis.length === 0 ? <p className="text-sm text-muted-foreground">Aucun investissement encore totalement couvert.</p> : (
          <div className="crm-amortissements">{c.amortis.map((a) => <CarteAmortissement key={a.id} a={a} espace={espace} gestion={gestion} postes={postes} />)}</div>
        )}
      </Section>
    </div>
  );
}
