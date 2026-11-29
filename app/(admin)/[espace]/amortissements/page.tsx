import type { Metadata } from "next";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { euros } from "@/lib/argent";
import { aujourdhui } from "@/lib/dates";
import { couvertureEspace } from "@/lib/requetes/couverture";
import { EntetePage, Section } from "@/components/entete-page";
import { Indicateur } from "@/components/indicateur";
import { Card } from "@/components/ui/card";
import { Jauge } from "@/components/jauge";
import { CarteAmortissement } from "@/components/amortissements";
import { NouvelAmortissement } from "@/components/lots/formulaires";

export const metadata: Metadata = { title: "Amortissements" };

export default async function Amortissements({ params }: { params: Promise<{ espace: string }> }) {
  const { espace: brut } = await params;
  const u = await exigerEspaceAdmin(brut);
  const espace = u.espace;
  const [c, postes] = await Promise.all([couvertureEspace(espace), prisma.poste.findMany({ where: { activiteId: espace, actif: true }, orderBy: { libelle: "asc" } })]);

  return (
    <div className="space-y-6">
      <EntetePage
        titre="Amortissements"
        description="Investissements (rénovation du camion, matériel…) remboursés par la marge des ventes : prix de vente moins coût des lots. La marge rembourse d'abord les testeurs de la référence vendue, puis les amortissements dans l'ordre de leur date de début. Un amortissement couvert passe dans « Amortis »."
        actions={<NouvelAmortissement espace={espace} postes={postes} aujourdhui={aujourdhui()} />}
      />
      <div className="crm-kpi-grid">
        <Indicateur titre="Couvert" vedette valeur={euros(c.couvertCents)} detail={`sur ${euros(c.totalCents)} à amortir`} />
        <Indicateur titre="Reste à amortir" valeur={euros(c.totalCents - c.couvertCents)} detail={`${c.enCours.length} en cours · ${c.amortis.length} amorti(s)`} />
        <Indicateur
          titre="Marge libre"
          valeur={euros(c.margeLibreCents)}
          detail={c.lignesSansCout ? `${c.lignesSansCout} ligne(s) de vente sans coût connu, non comptées` : "Marge restante après testeurs et amortissements"}
          definition="Marge des ventes qui n'a remboursé ni testeur ni amortissement (aucun en cours à cette date, ou tout est couvert)."
        />
      </div>
      {c.totalCents > 0 && (
        <Card className="p-5">
          <Jauge couvertCents={c.couvertCents} totalCents={c.totalCents} libelle="Amortissements, tous confondus" />
        </Card>
      )}
      <Section titre={`En cours · ${c.enCours.length}`}>
        {c.enCours.length === 0 ? <p className="text-sm text-muted-foreground">Aucun amortissement en cours.</p> : (
          <div className="crm-amortissements">{c.enCours.map((a) => <CarteAmortissement key={a.id} a={a} espace={espace} gestion />)}</div>
        )}
      </Section>
      <Section titre={`Amortissements amortis · ${c.amortis.length}`}>
        {c.amortis.length === 0 ? <p className="text-sm text-muted-foreground">Aucun amortissement encore totalement couvert.</p> : (
          <div className="crm-amortissements">{c.amortis.map((a) => <CarteAmortissement key={a.id} a={a} espace={espace} gestion />)}</div>
        )}
      </Section>
    </div>
  );
}
