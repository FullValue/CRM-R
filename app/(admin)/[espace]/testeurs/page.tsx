import type { Metadata } from "next";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { euros, nombre } from "@/lib/argent";
import { aujourdhui, dateCourte } from "@/lib/dates";
import { couvertureEspace } from "@/lib/requetes/couverture";
import { EntetePage, Section } from "@/components/entete-page";
import { Indicateur } from "@/components/indicateur";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Jauge } from "@/components/jauge";
import { ModifierTesteur, NouveauTesteur, RemettreTesteur, RetirerTesteur, SupprimerTesteur, type OptionTesteur } from "@/components/lots/formulaires";
import { coutsTesteurs } from "@/lib/requetes/couts-testeurs";
import { mlPreleves } from "@/lib/requetes/decantes";
import { resteDecantableMl, volumeTesteurMl } from "@/lib/calcul/decantes";

export const metadata: Metadata = { title: "Testeurs" };

export default async function Testeurs({ params }: { params: Promise<{ espace: string }> }) {
  const { espace: brut } = await params;
  const u = await exigerEspaceAdmin(brut);
  const espace = u.espace;
  const auj = aujourdhui();
  const [c, formats] = await Promise.all([
    couvertureEspace(espace),
    prisma.format.findMany({ where: { activiteId: espace, etat: "ACTIF", quantite: { gt: 0 }, reference: { etat: "ACTIF" } }, include: { reference: true }, orderBy: [{ reference: { libelle: "asc" } }, { contenanceMl: "asc" }] }),
  ]);
  const [couts, preleves] = await Promise.all([coutsTesteurs(espace, formats.map((f) => f.id)), mlPreleves(c.testeurs.map((x) => x.id))]);
  const options: OptionTesteur[] = formats.map((f) => {
    const c = couts.get(f.id);
    return { id: f.id, reference: f.reference.libelle, code: f.reference.code, format: f.libelle, groupe: f.reference.marque ?? f.reference.famille ?? undefined, detail: c?.cents == null ? "coût inconnu" : euros(c.cents), coutCents: c?.cents ?? null, coutSource: c?.source ?? "" };
  });
  const t = c.testeurs;
  const cout = t.reduce((a, x) => a + x.coutCents, 0);
  const couvert = t.reduce((a, x) => a + Math.min(x.couverture.couvertCents, x.coutCents), 0);
  const aAmortir = t.filter((x) => x.couverture.amortiLe === null);
  const amortis = t.filter((x) => x.couverture.amortiLe !== null);

  const tableau = (liste: typeof t, vide: string) => (
    <Card className="p-0 overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Parfum</TableHead>
            <TableHead>Mise en place</TableHead>
            <TableHead className="text-right">Coût</TableHead>
            <TableHead className="min-w-48">Amortissement</TableHead>
            <TableHead className="w-24" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {liste.length === 0 && (
            <TableRow>
              <TableCell colSpan={5} className="text-muted-foreground">{vide}</TableCell>
            </TableRow>
          )}
          {liste.map((x) => (
            <TableRow key={x.id}>
              <TableCell>
                <span className="font-medium">{x.reference.libelle}</span> <span className="text-muted-foreground">· {x.format.libelle}</span>
                <div className="text-xs text-muted-foreground">
                  {x.emplacement ?? "Emplacement non précisé"}
                  {x.statut === "RETIRE" && <> · fini le {dateCourte(x.dateRetrait)}</>}
                </div>
                {(() => {
                  // Seules les décantes vendues sont décomptées ; les essais des clients ne se tracent pas.
                  const ml = preleves.get(x.id) ?? 0;
                  const volume = volumeTesteurMl(x.format);
                  if (!ml && x.statut !== "ACTIF") return null;
                  const reste = resteDecantableMl(volume, ml);
                  return (
                    <div className={reste === 0 && x.statut === "ACTIF" ? "text-xs font-medium text-destructive" : "text-xs text-muted-foreground"}>
                      {ml} ml vendus en décantes{volume ? ` sur ${volume} ml` : ""}
                      {x.statut === "ACTIF" && reste === 0 ? " · vide, à remplacer" : ""}
                    </div>
                  );
                })()}
              </TableCell>
              <TableCell className="text-sm">{dateCourte(x.dateMiseEnPlace)}</TableCell>
              <TableCell className="text-right tabular-nums">{euros(x.coutCents)}</TableCell>
              <TableCell>
                <Jauge couvertCents={x.couverture.couvertCents} totalCents={x.coutCents} libelle={`Amortissement du testeur ${x.reference.libelle}`} />
                {x.couverture.amortiLe && <p className="mt-1 text-xs text-muted-foreground">Amorti le {dateCourte(x.couverture.amortiLe)}</p>}
              </TableCell>
              <TableCell>
                <div className="flex items-center justify-end">
                {x.statut === "ACTIF" ? (
                  <RetirerTesteur espace={espace} id={x.id} libelle={x.reference.libelle} aujourdhui={auj} depuis={x.dateMiseEnPlace} vide={resteDecantableMl(volumeTesteurMl(x.format), preleves.get(x.id) ?? 0) === 0} />
                ) : <RemettreTesteur espace={espace} id={x.id} libelle={x.reference.libelle} />}
                  <ModifierTesteur espace={espace} aujourdhui={auj} t={{ id: x.id, libelle: x.reference.libelle, dateMiseEnPlace: x.dateMiseEnPlace, emplacement: x.emplacement, note: x.note, coutCents: x.coutCents }} />
                  <SupprimerTesteur espace={espace} id={x.id} libelle={x.reference.libelle} actif={x.statut === "ACTIF"} />
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );

  return (
    <div className="space-y-6">
      <EntetePage
        titre="Testeurs"
        description="Un testeur est une unité sortie du stock. Son coût est calculé automatiquement : prix d'achat pour la Parfumerie Mobile, coût de production du produit fini pour Maison Maya et Amari. Il est amorti par la marge des ventes de la même référence à partir de sa mise en place ; une fois couvert, il passe dans « Testeurs amortis »."
        actions={<NouveauTesteur espace={espace} options={options} aujourdhui={auj} />}
      />
      <div className="crm-kpi-grid">
        <Indicateur titre="Testeurs en place" vedette valeur={nombre(t.filter((x) => x.statut === "ACTIF").length)} detail={`${nombre(t.length)} au total, finis compris`} />
        <Indicateur titre="Coût des testeurs" valeur={euros(cout)} detail={`${euros(couvert)} déjà couverts par les ventes`} />
        <Indicateur titre="Reste à amortir" valeur={euros(cout - couvert)} detail={`${aAmortir.length} testeur(s) en cours · ${amortis.length} amorti(s)`} />
      </div>
      <Section titre="À amortir">{tableau(aAmortir, "Aucun testeur en cours d’amortissement.")}</Section>
      <Section titre="Testeurs amortis">{tableau(amortis, "Aucun testeur encore totalement amorti.")}</Section>
    </div>
  );
}
