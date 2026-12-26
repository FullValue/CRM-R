import type { Metadata } from "next";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { euros, nombre } from "@/lib/argent";
import { aujourdhui, dateCourte } from "@/lib/dates";
import { ESPACES, TYPES_LOT, type TypeLot } from "@/lib/domaine";
import { EntetePage, Section } from "@/components/entete-page";
import { Indicateur } from "@/components/indicateur";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Jauge } from "@/components/jauge";
import { fraisAnnexes } from "@/lib/calcul/lots";
import { AnnulerLot, ModifierLot, NouveauLot, TransfertMarque } from "@/components/lots/formulaires";
import type { OptionFormat } from "@/components/lots/choix-format";

export const metadata: Metadata = { title: "Commandes et séries" };

export default async function Lots({ params }: { params: Promise<{ espace: string }> }) {
  const { espace: brut } = await params;
  const u = await exigerEspaceAdmin(brut);
  const espace = u.espace;
  const auj = aujourdhui();
  const marquesSources = espace === "pm" ? u.espaces.filter((e) => e !== "pm") : [];

  const [lots, formats, sources] = await Promise.all([
    prisma.lot.findMany({
      where: { activiteId: espace },
      include: { lignes: { include: { format: { include: { reference: true } } } } },
      orderBy: [{ dateLot: "desc" }, { createdAt: "desc" }],
      take: 200,
    }),
    prisma.format.findMany({ where: { activiteId: espace, etat: "ACTIF", reference: { etat: "ACTIF" } }, include: { reference: true }, orderBy: [{ reference: { libelle: "asc" } }, { contenanceMl: "asc" }] }),
    marquesSources.length
      ? prisma.format.findMany({ where: { activiteId: { in: marquesSources }, etat: "ACTIF", quantite: { gt: 0 } }, include: { reference: true }, orderBy: [{ reference: { libelle: "asc" } }] })
      : Promise.resolve([]),
  ]);

  const options: OptionFormat[] = formats.map((f) => ({ id: f.id, reference: f.reference.libelle, code: f.reference.code, format: f.libelle, groupe: f.reference.famille ?? undefined, detail: `stock ${f.quantite}` }));
  const optionsTransfert: OptionFormat[] = sources.map((f) => ({ id: `${f.activiteId}:${f.id}`, reference: f.reference.libelle, code: f.reference.code, format: f.libelle, groupe: ESPACES[f.activiteId as keyof typeof ESPACES]?.nom, detail: `stock ${f.quantite}` }));

  // Lot en cours d'écoulement par format : le plus ancien qui a encore des unités.
  const enCours = new Map<string, string>();
  for (const lot of [...lots].filter((l) => l.statut === "ACTIF").sort((a, b) => a.dateLot.localeCompare(b.dateLot) || a.createdAt.getTime() - b.createdAt.getTime())) {
    for (const l of lot.lignes) if (l.restant > 0 && !enCours.has(l.formatId)) enCours.set(l.formatId, l.id);
  }
  const actifs = lots.filter((l) => l.statut === "ACTIF");
  const lignesActives = actifs.flatMap((l) => l.lignes);
  const valeurRestante = lignesActives.reduce((a, l) => a + l.restant * l.coutUnitaireCents, 0);
  const unitesRestantes = lignesActives.reduce((a, l) => a + l.restant, 0);
  // Le coût unitaire inclut déjà la part des frais du lot.
  const investi = actifs.reduce((a, l) => a + l.lignes.reduce((s, x) => s + x.quantite * x.coutUnitaireCents, 0), 0);
  const production = espace !== "pm";

  return (
    <div className="space-y-6">
      <EntetePage
        titre={production ? "Séries de production" : "Commandes et lots"}
        description={
          production
            ? `Chaque série de ${ESPACES[espace].nom} : jus, flaconnage, étiquettes et frais de série donnent le coût de revient unitaire. Les ventes, testeurs et transferts puisent dans la série la plus ancienne (FIFO).`
            : "Chaque commande de produits finis forme un lot à son prix d'achat. Les ventes puisent dans le lot le plus ancien ; quand il est écoulé, le suivant prend le relais. Le lot d'origine de chaque vente est tracé."
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {optionsTransfert.length > 0 && <TransfertMarque options={optionsTransfert} aujourdhui={auj} />}
            <NouveauLot espace={espace} options={options} aujourdhui={auj} />
          </div>
        }
      />
      <div className="crm-kpi-grid">
        <Indicateur titre="Valeur du stock en lots" vedette valeur={euros(valeurRestante)} detail={`${nombre(unitesRestantes)} unité(s) restantes au coût de leur lot`} />
        <Indicateur titre={production ? "Coût des séries" : "Montant des commandes"} valeur={euros(investi)} detail={`${actifs.length} lot(s) actif(s), frais inclus`} />
        <Indicateur titre="Formats suivis par lot" valeur={nombre(new Set(lignesActives.map((l) => l.formatId)).size)} detail={`sur ${nombre(formats.length)} formats actifs · le reste est vendu au prix de touche`} definition="Un format sans lot (stock antérieur au suivi par lot) garde son prix de touche comme coût." />
      </div>

      {lots.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          Aucun lot enregistré. {production ? "Saisissez votre première série de production." : "Saisissez votre première commande : les prochaines ventes seront rattachées à ce lot."}
        </Card>
      ) : (
        <Section titre="Historique des lots">
          <div className="space-y-4">
            {lots.map((lot) => {
              const qte = lot.lignes.reduce((a, l) => a + l.quantite, 0);
              const sortis = lot.lignes.reduce((a, l) => a + l.quantite - l.restant, 0);
              const annulable = lot.statut === "ACTIF" && sortis === 0;
              return (
                <Card key={lot.id} className="gap-0 overflow-hidden p-0" data-annule={lot.statut === "ANNULE" || undefined}>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b p-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="tabular-nums">{lot.numero}</strong>
                        <Badge variant="outline">{TYPES_LOT[lot.type as TypeLot] ?? lot.type}</Badge>
                        {lot.statut === "ANNULE" && <Badge variant="destructive">Annulé</Badge>}
                        {lot.statut === "ACTIF" && sortis >= qte && <Badge variant="secondary">Écoulé</Badge>}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        Reçu le {dateCourte(lot.dateLot)}
                        {lot.fournisseur && <> · {lot.fournisseur}</>}
                        {lot.fraisCents > 0 && <> · frais {euros(lot.fraisCents)}</>}
                        {lot.note && <> · {lot.note}</>}
                      </p>
                    </div>
                    <div className="w-full min-w-40 sm:w-56">
                      <Jauge couvertCents={sortis} totalCents={qte} libelle={`Écoulement du lot ${lot.numero}`} compacte unites />
                      <p className="mt-1 text-xs text-muted-foreground tabular-nums">{nombre(sortis)} / {nombre(qte)} unité(s) sorties</p>
                    </div>
                    {lot.statut === "ACTIF" && (
                      <div className="flex items-center">
                        <ModifierLot
                          espace={espace}
                          options={options}
                          aujourdhui={auj}
                          lot={{
                            id: lot.id, numero: lot.numero, type: lot.type, dateLot: lot.dateLot, fournisseur: lot.fournisseur, fraisCents: lot.fraisCents, note: lot.note,
                            lignes: lot.lignes.map((l) => ({
                              id: l.id, formatId: l.formatId, libelle: `${l.format.reference.libelle} · ${l.format.libelle}`, quantite: l.quantite, sorties: l.quantite - l.restant,
                              coutAchatCents: l.coutAchatCents, coutJusCents: l.coutJusCents, coutFlaconnageCents: l.coutFlaconnageCents, coutAutresCents: l.coutAutresCents,
                              fraisAchatCents: l.fraisAchatCents, fraisJusCents: l.fraisJusCents, fraisFlaconnageCents: l.fraisFlaconnageCents, fraisAutresCents: l.fraisAutresCents,
                            })),
                          }}
                        />
                        {annulable && <AnnulerLot espace={espace} lotId={lot.id} numero={lot.numero} transfert={lot.type === "TRANSFERT"} />}
                      </div>
                    )}
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Parfum</TableHead>
                        <TableHead className="text-right">Reçu</TableHead>
                        <TableHead className="text-right">Restant</TableHead>
                        {production ? <TableHead className="text-right">Jus · flacon · autres</TableHead> : <TableHead className="text-right">Achat</TableHead>}
                        <TableHead className="text-right">Coût unitaire</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {lot.lignes.map((l) => (
                        <TableRow key={l.id}>
                          <TableCell>
                            <span className="font-medium">{l.format.reference.libelle}</span> <span className="text-muted-foreground">· {l.format.libelle}</span>
                            {enCours.get(l.formatId) === l.id && <Badge className="ml-2" variant="secondary">En cours d’écoulement</Badge>}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{l.quantite}</TableCell>
                          <TableCell className="text-right tabular-nums">{l.restant}</TableCell>
                          {production ? (
                            <TableCell className="text-right text-sm text-muted-foreground tabular-nums">
                              {lot.type === "TRANSFERT" ? "—" : `${euros(l.coutJusCents ?? 0)} · ${euros(l.coutFlaconnageCents ?? 0)} · ${euros(l.coutAutresCents ?? 0)}`}
                              <FraisAnnexes cents={fraisAnnexes(l)} />
                            </TableCell>
                          ) : (
                            <TableCell className="text-right tabular-nums">
                              {lot.type === "TRANSFERT" ? <span className="text-muted-foreground">coût de série</span> : euros(l.coutAchatCents)}
                              <FraisAnnexes cents={fraisAnnexes(l)} />
                            </TableCell>
                          )}
                          <TableCell className="text-right font-medium tabular-nums">{euros(l.coutUnitaireCents)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Card>
              );
            })}
          </div>
        </Section>
      )}
    </div>
  );
}

/** Frais annexes des postes d'une ligne, déjà inclus dans le coût unitaire. */
function FraisAnnexes({ cents }: { cents: number }) {
  if (cents <= 0) return null;
  return <span className="block text-xs text-muted-foreground">+ {euros(cents)} de frais annexes</span>;
}
