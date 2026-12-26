import Link from "next/link";
import { PlusIcon } from "lucide-react";
import { prisma } from "@/lib/db";
import { euros } from "@/lib/argent";
import { aujourdhui, dateCourte, type Periode } from "@/lib/dates";
import { CANAUX, ESPACES, type EspaceId } from "@/lib/domaine";
import { EntetePage } from "@/components/entete-page";
import { BarreFiltres } from "@/components/filtres";
import { Indicateur } from "@/components/indicateur";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AnnulerVente, CorrigerVente, ModifierReglement, ReglerVente } from "@/components/vente/actions-vente";

/** Journal des ventes de Maison Maya ou d'Amari, tous canaux. */
export async function JournalMarque({ espace, periode }: { espace: EspaceId; periode: Periode }) {
  const ventes = await prisma.vente.findMany({
    where: { activiteId: espace, dateVente: { gte: periode.debut, lte: periode.fin } },
    include: { lignes: { include: { consommations: { include: { ligneLot: { include: { lot: true } } } } } } },
    orderBy: [{ dateVente: "desc" }, { saisieLe: "desc" }],
    take: 500,
  });
  const actives = ventes.filter((v) => v.statut === "CONFIRMEE");
  const ca = actives.reduce((a, v) => a + v.montantCents, 0);
  const marge = actives.reduce((a, v) => a + (v.coutCents === null ? 0 : v.montantCents - v.coutCents), 0);
  const parCanal = new Map<string, number>();
  for (const v of actives) parCanal.set(v.canal, (parCanal.get(v.canal) ?? 0) + v.montantCents);
  const auj = aujourdhui();

  return (
    <div className="space-y-6">
      <EntetePage
        titre={`Ventes ${ESPACES[espace].nom}`}
        description="Toutes les ventes de la marque : commandes Shopify importées et ventes saisies (boutique, salons, revendeurs…). Chaque article est rattaché à sa série de production."
        actions={<Button asChild><Link href={`/${espace}/ventes/nouvelle`}><PlusIcon /> Nouvelle vente</Link></Button>}
      />
      <BarreFiltres periode />
      <div className="crm-kpi-grid">
        <Indicateur titre="Chiffre d'affaires" vedette valeur={euros(ca)} detail={`${actives.length} vente(s) confirmée(s)`} />
        <Indicateur titre="Marge estimée" valeur={euros(marge)} detail="Prix − coût des séries" />
        <Indicateur titre="Canaux actifs" valeur={parCanal.size || null} detail={[...parCanal.entries()].sort((a, b) => b[1] - a[1]).map(([c, m]) => `${CANAUX[c as keyof typeof CANAUX] ?? c} ${euros(m)}`).join(" · ")} />
      </div>
      <Card className="p-0 overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Vente</TableHead>
              <TableHead>Client</TableHead>
              <TableHead>Articles et séries</TableHead>
              <TableHead>Canal</TableHead>
              <TableHead className="text-right">Montant</TableHead>
              <TableHead className="w-20" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {ventes.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground">Aucune vente sur la période.</TableCell>
              </TableRow>
            )}
            {ventes.map((v) => (
              <TableRow key={v.id} className={v.statut === "ANNULEE" ? "opacity-60" : undefined}>
                <TableCell className="whitespace-nowrap">
                  <Link href={`/${espace}/ventes/${v.id}`} className="font-medium tabular-nums hover:underline">{v.numero}</Link>
                  <div className="text-xs text-muted-foreground">{dateCourte(v.dateVente)}</div>
                </TableCell>
                <TableCell>
                  {v.client}
                  {v.statut === "ANNULEE" && <Badge variant="destructive" className="ml-2">Annulée</Badge>}
                  {!v.regleeLe && v.statut === "CONFIRMEE" && <Badge variant="outline" className="ml-2">Non réglée</Badge>}
                </TableCell>
                <TableCell className="text-sm">
                  {v.lignes.map((l) => (
                    <div key={l.id}>
                      {l.quantite} × {l.referenceLibelle} <span className="text-muted-foreground">{l.formatLibelle}</span>
                      {l.consommations.length > 0 && (
                        <span className="text-xs text-muted-foreground"> · {l.consommations.map((c) => `${c.ligneLot.lot.numero} (${c.quantite})`).join(", ")}</span>
                      )}
                    </div>
                  ))}
                </TableCell>
                <TableCell><Badge variant="secondary">{CANAUX[v.canal as keyof typeof CANAUX] ?? v.canal}</Badge></TableCell>
                <TableCell className="text-right tabular-nums">{euros(v.montantCents)}</TableCell>
                <TableCell>
                  {v.statut === "CONFIRMEE" && (
                    <div className="flex justify-end">
                      <CorrigerVente vente={v} zones={[]} aujourdhui={auj} espace={espace} compact />
                      {v.regleeLe
                        ? <ModifierReglement venteId={v.id} dateVente={v.dateVente} regleeLe={v.regleeLe} moyen={v.moyenPaiement} aujourdhui={auj} espace={espace} compact />
                        : <ReglerVente venteId={v.id} dateVente={v.dateVente} aujourdhui={auj} espace={espace} compact />}
                      <AnnulerVente venteId={v.id} reglee={!!v.regleeLe} montantCents={v.montantCents} espace={espace} compact />
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
