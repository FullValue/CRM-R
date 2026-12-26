import Link from "next/link";
import type { Metadata } from "next";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { ESPACES, SEUIL_STOCK_FAIBLE, TYPES_MOUVEMENT, type EspaceId } from "@/lib/domaine";
import { euros, nombre } from "@/lib/argent";
import { horodatage } from "@/lib/dates";
import { EntetePage, Section } from "@/components/entete-page";
import { BarreFiltres } from "@/components/filtres";
import { Indicateur } from "@/components/indicateur";
import { MouvementStock } from "@/components/catalogue/actions-fiche";
import { StockEditable } from "@/components/stock-editable";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Stock et mouvements" };

export default async function PageStock({ params, searchParams }: { params: Promise<{ espace: string }>; searchParams: Promise<{ q?: string; dispo?: string; type?: string }> }) {
  const { espace } = await params;
  const u = await exigerEspaceAdmin(espace);
  const sp = await searchParams;
  const pm = espace === "pm";
  const q = (sp.q ?? "").toLowerCase();

  const [formats, mouvements, aSynchroniser] = await Promise.all([prisma.format.findMany({
    where: { activiteId: espace, etat: "ACTIF", reference: { etat: "ACTIF" } },
    include: { reference: true },
    orderBy: [{ reference: { code: "asc" } }, { contenanceMl: "asc" }],
  }), prisma.mouvementStock.findMany({
    where: { format: { activiteId: espace }, ...(sp.type && sp.type !== "tous" ? { type: sp.type } : {}) },
    include: { format: { include: { reference: true } } },
    orderBy: { createdAt: "desc" },
    take: 40,
  }), prisma.operationSync.count({ where: { format: { activiteId: espace }, statut: { not: "OK" } } })]);
  const visibles = formats.filter(
    (f) =>
      (!q || f.sku.toLowerCase().includes(q) || f.reference.libelle.toLowerCase().includes(q)) &&
      (sp.dispo === "rupture" ? f.quantite <= 0 : sp.dispo === "faible" ? f.quantite > 0 && f.quantite <= SEUIL_STOCK_FAIBLE : true),
  );
  const unites = formats.reduce((a, f) => a + f.quantite, 0);
  const valeur = formats.reduce((a, f) => a + Math.max(0, f.quantite) * f.prixVenteCents, 0);

  return (
    <div className="space-y-8">
      <EntetePage titre={`Stock · ${ESPACES[espace as EspaceId].nom}`} description="Touchez un chiffre et tapez la quantité réelle : l'écart est enregistré et tracé. Les flèches ouvrent un ajout ou un retrait avec un motif." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Indicateur titre="Unités en stock" valeur={nombre(unites)} detail={`${formats.length} formats actifs`} />
        <Indicateur titre="Valeur au prix de vente" valeur={euros(valeur)} definition="Σ quantité disponible × prix de vente courant, formats actifs." />
        <Indicateur titre="Formats en rupture" valeur={formats.filter((f) => f.quantite <= 0).length} ton={formats.some((f) => f.quantite <= 0) ? "alerte" : undefined} lien={`/${espace}/stock?dispo=rupture`} />
        <Indicateur titre="Ajustements Shopify en attente" valeur={aSynchroniser} detail={u.gestionnaire ? "Stock à synchroniser" : "Stock à synchroniser · signalez-le à la direction"} lien={u.gestionnaire ? "/admin/shopify" : undefined} />
      </div>
      <Section titre="Stock par format">
        <BarreFiltres
          recherche={{ placeholder: "Référence ou SKU" }}
          selects={[{ nom: "dispo", libelle: "Disponibilité", options: [{ valeur: "tous", libelle: "Tous" }, { valeur: "faible", libelle: `Stock faible (≤ ${SEUIL_STOCK_FAIBLE})` }, { valeur: "rupture", libelle: "Rupture" }] }]}
        />
        <Card className="p-0 overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Référence</TableHead>
                <TableHead className="max-sm:hidden">Format</TableHead>
                <TableHead className="max-sm:hidden">SKU</TableHead>
                {pm && <TableHead className="text-right">Dépôt</TableHead>}
                {pm && <TableHead className="text-right">Camion</TableHead>}
                <TableHead className="text-right">{pm ? "Total" : "Disponible"}</TableHead>
                <TableHead>Dernière mise à jour</TableHead>
                <TableHead>Source</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibles.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="max-sm:whitespace-normal">
                    <Link className="hover:underline font-medium" href={`/${espace}/catalogue/${f.referenceId}`}>
                      {f.reference.libelle}
                    </Link>
                    <div className="text-xs text-muted-foreground sm:hidden">{f.libelle}</div>
                  </TableCell>
                  <TableCell className="max-sm:hidden">{f.libelle}</TableCell>
                  <TableCell className="font-mono text-xs max-sm:hidden">{f.sku}</TableCell>
                  {pm && <TableCell className="text-right"><StockEditable espace={espace} formatId={f.id} valeur={f.quantite - f.quantiteCamion} libelle={`${f.reference.libelle} ${f.libelle}`} /></TableCell>}
                  {pm && (
                    <TableCell className="text-right tabular-nums">
                      <StockEditable espace={espace} formatId={f.id} emplacement="CAMION" valeur={f.quantiteCamion} libelle={`${f.reference.libelle} ${f.libelle}`} alerte={f.quantiteCamion <= f.seuilCamion && f.quantite - f.quantiteCamion > 0 ? "faible" : undefined} />
                    </TableCell>
                  )}
                  <TableCell className="text-right tabular-nums">
                    {!pm ? <StockEditable espace={espace} formatId={f.id} valeur={f.quantite} libelle={`${f.reference.libelle} ${f.libelle}`} alerte={f.quantite <= 0 ? "rupture" : f.quantite <= SEUIL_STOCK_FAIBLE ? "faible" : undefined} /> : f.quantite <= 0 ? <Badge variant="destructive">{f.quantite}</Badge> : f.quantite <= SEUIL_STOCK_FAIBLE ? <Badge variant="outline">{f.quantite}</Badge> : f.quantite}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{horodatage(f.stockMajLe)}</TableCell>
                  <TableCell className="text-sm">{f.lienStatut === "LIE" ? "Shopify (emplacement validé)" : "CRM local"}</TableCell>
                  <TableCell>
                    <MouvementStock espace={espace} format={{ id: f.id, libelle: `${f.reference.libelle} ${f.libelle}`, quantite: f.quantite, quantiteCamion: f.quantiteCamion }} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </Section>
      <Section
        titre="Derniers mouvements"
        actions={
          <BarreFiltres
            selects={[
              {
                nom: "type",
                libelle: "Type",
                options: [{ valeur: "tous", libelle: "Tous les types" }, ...Object.entries(TYPES_MOUVEMENT).map(([v, l]) => ({ valeur: v, libelle: l }))],
              },
            ]}
          />
        }
      >
        <Card className="p-0 overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Article</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Quantité</TableHead>
                <TableHead className="text-right">Stock après</TableHead>
                <TableHead>Auteur</TableHead>
                <TableHead>Motif</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mouvements.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="whitespace-nowrap text-sm">{horodatage(m.createdAt)}</TableCell>
                  <TableCell className="text-sm">
                    {m.format.reference.libelle} · {m.format.libelle}
                  </TableCell>
                  <TableCell className="text-sm">
                    {TYPES_MOUVEMENT[m.type as keyof typeof TYPES_MOUVEMENT] ?? m.type}
                    {pm && m.emplacement && m.type !== "CHARGEMENT" && <span className="text-muted-foreground"> · {m.emplacement === "CAMION" ? "camion" : "dépôt"}</span>}
                  </TableCell>
                  <TableCell className={`text-right tabular-nums ${m.quantite < 0 ? "text-destructive" : "text-emerald-700"}`}>{m.quantite > 0 ? `+${m.quantite}` : m.quantite}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.stockApres}</TableCell>
                  <TableCell className="text-sm">{m.auteurNom}</TableCell>
                  <TableCell className="text-sm text-muted-foreground max-w-64 truncate">{m.motif}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </Section>
    </div>
  );
}
