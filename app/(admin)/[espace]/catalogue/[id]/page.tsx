import { NomMarque } from "@/components/mot-marque";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { euros, pourcent } from "@/lib/argent";
import { ajouterJours, aujourdhui, dateCourte, horodatage } from "@/lib/dates";
import { notes } from "@/lib/calcul/olfactif";
import { IntercalairesCommandes, type Commande } from "@/components/lots/intercalaires-commandes";
import { NouveauLot } from "@/components/lots/formulaires";
import type { OptionFormat } from "@/components/lots/choix-format";
import { Indicateur } from "@/components/indicateur";
import { estMarqueMaison, LIENS_SHOPIFY, SEUIL_STOCK_FAIBLE, TYPES_MOUVEMENT } from "@/lib/domaine";
import { valeurAuJour } from "@/lib/calcul/valeurAuJour";
import { coutsFormatsMaya } from "@/lib/requetes/maya";
import { EntetePage, Section } from "@/components/entete-page";
import { ArchiverReference, AjouterFormat, ModifierFormat, ModifierPrixTouche, ModifierReference, MouvementStock, NouveauPrixTouche, SupprimerFormat, SupprimerPrixTouche, SupprimerReference } from "@/components/catalogue/actions-fiche";
import { StockEditable } from "@/components/stock-editable";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { unitesFlacons } from "@/lib/calcul/vente";

export async function generateMetadata({ params }: { params: Promise<{ espace: string; id: string }> }): Promise<Metadata> {
  const { espace, id } = await params;
  const ref = await prisma.reference.findFirst({ where: { id, activiteId: espace }, select: { libelle: true, marque: true } });
  return { title: ref ? `${ref.libelle}${ref.marque ? ` · ${ref.marque}` : ""}` : "Fiche produit" };
}

export default async function FicheReference({ params }: { params: Promise<{ espace: string; id: string }> }) {
  const { espace, id } = await params;
  await exigerEspaceAdmin(espace);
  // L'activité de la donnée est vérifiée : un lien direct vers une autre activité renvoie « introuvable » (ACC-01).
  const ref = await prisma.reference.findFirst({
    where: { id, activiteId: espace },
    include: { formats: { orderBy: { contenanceMl: "desc" } }, prixTouche: { orderBy: { dateEffet: "desc" }, include: { format: true } } },
  });
  if (!ref) notFound();
  const formatIds = ref.formats.map((f) => f.id);
  const depuis = ajouterJours(aujourdhui(), -89); // 90 jours, aujourd'hui compris
  const [mouvements, nbVentes, ventes90, lignesLot, testeurs, voisins, ventesFormats, lotsFormats] = await Promise.all([
    prisma.mouvementStock.findMany({ where: { formatId: { in: formatIds } }, orderBy: { createdAt: "desc" }, take: 25, include: { format: true } }),
    prisma.ligneVente.count({ where: { referenceId: ref.id } }),
    prisma.ligneVente.findMany({
      where: { referenceId: ref.id, vente: { statut: "CONFIRMEE", dateVente: { gte: depuis } } },
      select: { quantite: true, prixUnitaireCents: true, coutUnitaireCents: true, typeVente: true },
    }),
    prisma.ligneLot.findMany({
      where: { formatId: { in: formatIds }, lot: { statut: "ACTIF" } },
      include: { lot: true, format: true },
      orderBy: [{ lot: { dateLot: "desc" } }, { lot: { createdAt: "desc" } }],
      take: 300,
    }),
    prisma.testeur.findMany({ where: { referenceId: ref.id }, include: { format: true }, orderBy: { dateMiseEnPlace: "desc" } }),
    prisma.reference.findMany({ where: { activiteId: espace, etat: ref.etat }, select: { id: true, libelle: true }, orderBy: { libelle: "asc" } }),
    prisma.ligneVente.groupBy({ by: ["formatId"], where: { formatId: { in: formatIds } } }),
    prisma.ligneLot.groupBy({ by: ["formatId"], where: { formatId: { in: formatIds } } }),
  ]);
  // Un parfum de marque maison peut être vendu par la Parfumerie Mobile : le lien mène au journal de la bonne activité.
  const ventesLiees = new Map((await prisma.vente.findMany({ where: { id: { in: mouvements.flatMap((m) => m.venteId ?? []) } }, select: { id: true, activiteId: true } })).map((v) => [v.id, v.activiteId]));
  const rang = voisins.findIndex((v) => v.id === ref.id);
  const precedent = rang > 0 ? voisins[rang - 1] : null;
  const suivant = rang >= 0 && rang < voisins.length - 1 ? voisins[rang + 1] : null;
  const vendus = ventes90.reduce((a, l) => a + unitesFlacons(l), 0);
  const ca90 = ventes90.reduce((a, l) => a + l.quantite * l.prixUnitaireCents, 0);
  const marge90 = ventes90.reduce((a, l) => a + (l.coutUnitaireCents === null ? 0 : l.quantite * (l.prixUnitaireCents - l.coutUnitaireCents)), 0);
  const stockTotal = ref.formats.reduce((a, f) => a + Math.max(0, f.quantite), 0);
  const prix = ref.formats.filter((f) => f.etat === "ACTIF").map((f) => f.prixVenteCents);
  // Lot en cours d'écoulement par format : le plus ancien qui a encore des unités.
  const enCours = new Map<string, string>();
  for (const l of [...lignesLot].sort((a, b) => a.lot.dateLot.localeCompare(b.lot.dateLot) || a.lot.createdAt.getTime() - b.lot.createdAt.getTime())) if (l.restant > 0 && !enCours.has(l.formatId)) enCours.set(l.formatId, l.id);
  // Commandes (lots) du produit, de la plus récente à la plus ancienne, pour les intercalaires.
  const commandes: Commande[] = [];
  for (const l of lignesLot) {
    let c = commandes.find((x) => x.id === l.lotId);
    if (!c) {
      c = { id: l.lotId, numero: l.lot.numero, date: dateCourte(l.lot.dateLot), type: l.lot.type, fournisseur: l.lot.fournisseur, fraisCents: l.lot.fraisCents, note: l.lot.note, auteurNom: l.lot.auteurNom, lignes: [] };
      commandes.push(c);
    }
    c.lignes.push({
      id: l.id, format: l.format.libelle, formatId: l.formatId, quantite: l.quantite, restant: l.restant,
      coutUnitaireCents: l.coutUnitaireCents, coutAchatCents: l.coutAchatCents, coutJusCents: l.coutJusCents,
      coutFlaconnageCents: l.coutFlaconnageCents, coutAutresCents: l.coutAutresCents,
      fraisAchatCents: l.fraisAchatCents, fraisJusCents: l.fraisJusCents, fraisFlaconnageCents: l.fraisFlaconnageCents, fraisAutresCents: l.fraisAutresCents,
      prixVenteCents: l.format.prixVenteCents, enCours: enCours.get(l.formatId) === l.id,
    });
  }
  for (const c of commandes) c.lignes.sort((a, b) => b.prixVenteCents - a.prixVenteCents);
  const optionsCommande: OptionFormat[] = ref.formats.filter((f) => f.etat === "ACTIF").map((f) => ({ id: f.id, reference: ref.libelle, code: ref.code, format: f.libelle, detail: `stock ${f.quantite}` }));
  const pyramide = [
    { titre: "Notes de tête", sous: "Les premières minutes", liste: notes(ref.notesTete) },
    { titre: "Notes de cœur", sous: "Quelques heures", liste: notes(ref.notesCoeur) },
    { titre: "Notes de fond", sous: "Le sillage", liste: notes(ref.notesFond) },
  ];
  // Un produit qui a servi s'archive ; seul un produit sans historique peut être effacé.
  const formatsUtilises = new Set([...ventesFormats.map((v) => v.formatId), ...lotsFormats.map((l) => l.formatId), ...testeurs.map((t) => t.formatId)]);
  const supprimable = formatsUtilises.size === 0;
  const accords = notes(ref.accords);
  const aDesNotes = pyramide.some((e) => e.liste.length) || accords.length > 0;
  const maison = estMarqueMaison(espace);
  const coutsMaya = estMarqueMaison(espace) ? await coutsFormatsMaya(espace, [ref.id]) : [];
  const maintenant = new Date();
  const coutCourant = (formatId: string) => {
    const f = valeurAuJour(ref.prixTouche.filter((p) => p.formatId === formatId), maintenant);
    if (f) return { cents: f.coutCents, source: "Format" };
    const r = valeurAuJour(ref.prixTouche.filter((p) => p.formatId === null), maintenant);
    if (r) return { cents: r.coutCents, source: "Référence" };
    return null;
  };

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <nav className="crm-fiche-nav" aria-label="Navigation entre les fiches">
          <Button variant="ghost" size="sm" asChild className="-ml-2">
            <Link href={`/${espace}/catalogue`}>
              <ChevronLeftIcon /> Catalogue
            </Link>
          </Button>
          <span className="crm-fiche-nav-voisins">
            {precedent ? (
              <Link href={`/${espace}/catalogue/${precedent.id}`} aria-label={`Fiche précédente : ${precedent.libelle}`}><ChevronLeftIcon /><span>{precedent.libelle}</span></Link>
            ) : <span />}
            <small>{rang + 1} / {voisins.length}</small>
            {suivant ? (
              <Link href={`/${espace}/catalogue/${suivant.id}`} aria-label={`Fiche suivante : ${suivant.libelle}`}><span>{suivant.libelle}</span><ChevronRightIcon /></Link>
            ) : <span />}
          </span>
        </nav>
        <EntetePage
          titre={ref.libelle}
          description={
            <span className="flex flex-wrap items-center gap-2">
              {ref.marque && <strong className="text-foreground"><NomMarque nom={ref.marque} className="[--mot-h:11px]" /></strong>}
              {ref.famille && <Badge variant="secondary">{ref.famille}</Badge>}
              <span className="font-mono text-xs">{ref.code}</span>
              {ref.etat === "ARCHIVE" ? <Badge variant="outline">Archivée</Badge> : null}
            </span>
          }
          actions={
            <>
              <ModifierReference espace={espace} reference={ref} />
              <ArchiverReference espace={espace} id={ref.id} etat={ref.etat} nbVentes={nbVentes} />
              {supprimable && <SupprimerReference espace={espace} id={ref.id} libelle={ref.libelle} />}
            </>
          }
        />
      </div>

      <div className="crm-kpi-grid">
        <Indicateur titre="En stock" vedette valeur={stockTotal} detail={ref.formats.filter((f) => f.etat === "ACTIF").map((f) => `${f.libelle} : ${f.quantite}`).join(" · ") || "Aucun format"} />
        <Indicateur titre="Prix" valeur={prix.length ? (Math.min(...prix) === Math.max(...prix) ? euros(prix[0]) : `${euros(Math.min(...prix))} – ${euros(Math.max(...prix))}`) : null} detail={`${ref.formats.length} format(s)`} />
        <Indicateur titre="Pièces vendues (90 jours)" valeur={vendus} detail={ca90 ? `${euros(ca90)} de CA · marge ${euros(marge90)}` : "Aucune vente récente"} />
        <Indicateur titre="Testeurs en place" valeur={testeurs.filter((t) => t.statut === "ACTIF").length} detail={testeurs.length ? `${testeurs.length} au total` : "Aucun testeur"} lien={`/${espace}/testeurs`} />
      </div>

      <div>
        <Card className="crm-pyramide">
          <h2 className="crm-section-title">Pyramide olfactive</h2>
          {aDesNotes ? (
            <ol>
              {pyramide.map((e, i) =>
                e.liste.length ? (
                  <li key={e.titre} data-etage={i}>
                    <div><strong>{e.titre}</strong><small>{e.sous}</small></div>
                    <p>{e.liste.map((n) => <span key={n}>{n}</span>)}</p>
                  </li>
                ) : null,
              )}
              {accords.length > 0 && (
                <li data-etage="accords">
                  <div><strong>Accords</strong><small>Le caractère</small></div>
                  <p>{accords.map((n) => <span key={n}>{n}</span>)}</p>
                </li>
              )}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">Aucune note renseignée. Utilisez « Modifier la fiche » pour saisir les notes de tête, de cœur et de fond.</p>
          )}
          {ref.description && <p className="crm-fiche-description">{ref.description}</p>}
        </Card>
      </div>

      {ref.etat === "ARCHIVE" && (
        <Alert>
          <AlertTitle>Référence archivée</AlertTitle>
          <AlertDescription>Aucune nouvelle saisie n&apos;est possible. Les ventes et mouvements passés restent visibles.</AlertDescription>
        </Alert>
      )}

      <Section titre="Formats" description="Touchez un chiffre de stock et tapez la quantité réelle : l'écart est enregistré et tracé." actions={<AjouterFormat espace={espace} referenceId={ref.id} />}>
        <Card className="p-0 overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Format</TableHead>
                <TableHead className="max-sm:hidden">SKU</TableHead>
                <TableHead className="text-right">Prix de vente</TableHead>
                {espace === "pm" && <TableHead className="text-right">Prix de touche</TableHead>}
                <TableHead className="text-right">{espace === "pm" ? "Dépôt" : "Stock"}</TableHead>
                {espace === "pm" && <TableHead className="text-right">Camion</TableHead>}
                <TableHead>État</TableHead>
                <TableHead>Lien Shopify</TableHead>
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {ref.formats.map((f) => {
                const c = coutCourant(f.id);
                return (
                  <TableRow key={f.id}>
                    <TableCell className="font-medium">{f.libelle}</TableCell>
                    <TableCell className="font-mono text-xs max-sm:hidden">{f.sku}</TableCell>
                    <TableCell className="text-right tabular-nums">{euros(f.prixVenteCents)}</TableCell>
                    {espace === "pm" && (
                      <TableCell className="text-right tabular-nums">
                        {c ? (
                          <>
                            {euros(c.cents)} <span className="text-xs text-muted-foreground">({c.source})</span>
                          </>
                        ) : (
                          <Badge variant="outline" className="text-amber-700 border-amber-300">
                            Coût à compléter
                          </Badge>
                        )}
                      </TableCell>
                    )}
                    <TableCell className="text-right tabular-nums">
                      <StockEditable espace={espace} formatId={f.id} valeur={f.quantite - f.quantiteCamion} libelle={`${ref.libelle} ${f.libelle}`} alerte={f.quantite <= 0 ? "rupture" : f.quantite <= SEUIL_STOCK_FAIBLE ? "faible" : undefined} />
                      <div className="mt-1 text-xs text-muted-foreground">{horodatage(f.stockMajLe)}</div>
                    </TableCell>
                    {espace === "pm" && (
                      <TableCell className="text-right align-top tabular-nums">
                        <StockEditable espace={espace} formatId={f.id} emplacement="CAMION" valeur={f.quantiteCamion} libelle={`${ref.libelle} ${f.libelle}`} />
                      </TableCell>
                    )}
                    <TableCell>{f.etat === "ACTIF" ? <Badge variant="secondary">Actif</Badge> : <Badge variant="outline">Archivé</Badge>}</TableCell>
                    <TableCell className="text-sm">
                      <Badge variant={f.lienStatut === "LIE" ? "secondary" : f.lienStatut === "NON_LIE" ? "outline" : "destructive"}>{LIENS_SHOPIFY[f.lienStatut as keyof typeof LIENS_SHOPIFY]}</Badge>
                      {f.lienMessage && <div className="text-xs text-muted-foreground mt-1">{f.lienMessage}</div>}
                      {f.dernierEchangeLe && <div className="text-xs text-muted-foreground mt-1">Dernier échange : {horodatage(f.dernierEchangeLe)}</div>}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <MouvementStock espace={espace} format={f} />
                        <ModifierFormat espace={espace} format={f} />
                        {ref.formats.length > 1 && !formatsUtilises.has(f.id) && <SupprimerFormat espace={espace} format={f} />}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      </Section>

      <Section
        titre="Commandes"
        description={espace === "pm"
          ? "Chaque commande garde son prix d'achat : passez d'un intercalaire à l'autre pour comparer. Les ventes puisent dans la plus ancienne encore disponible."
          : "Chaque série garde ses coûts (jus, flaconnage, habillage) : passez d'un intercalaire à l'autre pour comparer. Les ventes puisent dans la plus ancienne encore disponible."}
        actions={
          <div className="flex flex-wrap gap-2">
            {ref.etat === "ACTIF" && optionsCommande.length > 0 && <NouveauLot espace={espace} options={optionsCommande} aujourdhui={aujourdhui()} />}
            <Button variant="outline" size="sm" asChild><Link href={`/${espace}/lots`}>Toutes les commandes</Link></Button>
          </div>
        }
      >
        {commandes.length === 0 ? (
          <Card className="p-6 text-sm text-muted-foreground">
            Aucune commande enregistrée pour ce produit : son stock est antérieur au suivi par commande. Ajoutez la prochaine avec « {espace === "pm" ? "Nouvelle commande" : "Nouvelle série"} » pour suivre ses prix.
          </Card>
        ) : (
          <IntercalairesCommandes key={commandes[0].id} commandes={commandes} />
        )}
      </Section>

      {testeurs.length > 0 && (
        <Section titre="Testeurs" actions={<Button variant="outline" size="sm" asChild><Link href={`/${espace}/testeurs`}>Gérer les testeurs</Link></Button>}>
          <Card className="p-0 overflow-hidden">
            <Table>
              <TableBody>
                {testeurs.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell>
                      {t.format.libelle} · {t.emplacement ?? "emplacement non précisé"}
                      <div className="text-xs text-muted-foreground">Depuis le {dateCourte(t.dateMiseEnPlace)}{t.statut === "RETIRE" ? ` · fini le ${dateCourte(t.dateRetrait)}` : ""}</div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{euros(t.coutCents)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </Section>
      )}

      {estMarqueMaison(espace) && (
        <Section titre="Coût de revient" description="Liquide × (1 + taux de perte) + conditionnement + façonnage amorti sur le lot de référence. Marge sur prix public ramené en HT (TVA 20 %).">
          <Card className="p-0 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Format</TableHead>
                  <TableHead className="text-right">Liquide</TableHead>
                  <TableHead className="text-right">Conditionnement</TableHead>
                  <TableHead className="text-right">Façonnage</TableHead>
                  <TableHead className="text-right">Coût complet</TableHead>
                  <TableHead className="text-right">Prix HT</TableHead>
                  <TableHead className="text-right">Marge</TableHead>
                  <TableHead className="text-right">Taux de marque</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {coutsMaya.map((c) => (
                  <TableRow key={c.formatId}>
                    <TableCell>
                      {c.libelle}
                      {c.manquants.length > 0 && <div className="text-xs text-destructive">Manque : {c.manquants.join(", ")}</div>}
                      {c.saisi && <div className="text-xs text-muted-foreground">Coût saisi directement</div>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{c.saisi ? "—" : euros(c.liquideCents)}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.saisi ? "—" : euros(c.conditionnementCents)}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.saisi ? "—" : euros(c.faconnageCents)}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{euros(c.completCents)}</TableCell>
                    <TableCell className="text-right tabular-nums">{euros(c.prixHTCents)}</TableCell>
                    <TableCell className="text-right tabular-nums">{euros(c.margeCents)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pourcent(c.tauxMarque)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </Section>
      )}

      {(espace === "pm" || estMarqueMaison(espace)) && (
        <Section
          titre={maison ? "Coûts de production saisis" : "Historique des prix de touche"}
          description={maison ? "Coût d'un flacon fini, HT. Il s'applique aux prochaines ventes tant que le détail (liquide, composants, façonnage) est incomplet ; celui du format passe avant celui du parfum." : "Le coût du format est prioritaire sur celui de la référence. Une nouvelle valeur s'applique aux prochaines ventes."}
          actions={<NouveauPrixTouche production={maison} espace={espace} referenceId={ref.id} formats={ref.formats.map((f) => ({ id: f.id, libelle: f.libelle }))} />}
        >
          <Card className="p-0 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Depuis le</TableHead>
                  <TableHead>Niveau</TableHead>
                  <TableHead className="text-right">Coût unitaire</TableHead>
                  <TableHead>Saisi par</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {ref.prixTouche.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-muted-foreground">
                      {maison ? "Aucun coût saisi directement." : "Aucun prix de touche : les ventes de cette référence sont en « coût à compléter » et exclues des agrégats de marge."}
                    </TableCell>
                  </TableRow>
                )}
                {ref.prixTouche.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{horodatage(p.dateEffet)}</TableCell>
                    <TableCell>{p.format ? `Format ${p.format.libelle}` : "Référence"}</TableCell>
                    <TableCell className="text-right tabular-nums">{euros(p.coutCents)}</TableCell>
                    <TableCell className="text-muted-foreground">{p.auteurNom}</TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <ModifierPrixTouche production={maison} espace={espace} prix={p} />
                        <SupprimerPrixTouche production={maison} espace={espace} prix={p} />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </Section>
      )}

      <Section titre="Derniers mouvements de stock" description="Type, quantité signée, stock après mouvement, origine, auteur et motif.">
        <Card className="p-0 overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Format</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Quantité</TableHead>
                <TableHead className="text-right">Stock après</TableHead>
                <TableHead>Origine</TableHead>
                <TableHead>Motif</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mouvements.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-muted-foreground">
                    Aucun mouvement.
                  </TableCell>
                </TableRow>
              )}
              {mouvements.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="whitespace-nowrap">{horodatage(m.createdAt)}</TableCell>
                  <TableCell>{m.format.libelle}</TableCell>
                  <TableCell>{TYPES_MOUVEMENT[m.type as keyof typeof TYPES_MOUVEMENT] ?? m.type}</TableCell>
                  <TableCell className={`text-right tabular-nums ${m.quantite < 0 ? "text-destructive" : "text-emerald-700"}`}>{m.quantite > 0 ? `+${m.quantite}` : m.quantite}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.stockApres}</TableCell>
                  <TableCell className="text-sm">
                    {m.origine} · {m.auteurNom}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {m.venteId && ventesLiees.has(m.venteId) ? (
                      <Link className="hover:underline" href={`/${ventesLiees.get(m.venteId)}/ventes/${m.venteId}`}>
                        {m.motif}
                      </Link>
                    ) : (
                      m.motif
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        <p className="text-xs text-muted-foreground">Référence créée le {dateCourte(ref.createdAt.toISOString().slice(0, 10))}.</p>
      </Section>
    </div>
  );
}
