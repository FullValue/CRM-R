import Link from "next/link";
import type { Metadata } from "next";
import { ArrowUpRightIcon, FlaskConicalIcon, PlusIcon, ReceiptIcon, ShoppingBagIcon, TruckIcon } from "lucide-react";
import { exigerAdmin } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { euros, pourcent } from "@/lib/argent";
import { ajouterJours, aujourdhui, horodatage, jourMois, resoudrePeriode } from "@/lib/dates";
import { CANAUX, ESPACES, estEspace, type EspaceId } from "@/lib/domaine";
import { agregerVentes } from "@/lib/calcul/vente";
import { filtreVentes } from "@/lib/requetes/pm";
import { filtreDepenses } from "@/lib/requetes/amari";
import { lireReglages } from "@/lib/reglages";
import { EntetePage, Section } from "@/components/entete-page";
import { BarreFiltres } from "@/components/filtres";
import { Indicateur } from "@/components/indicateur";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CouleurEspace } from "@/components/palette-espace";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { WidgetStock, type ProduitStock } from "@/components/widget-stock";

export const metadata: Metadata = { title: "Vue d'ensemble" };

const ESPACES_NAV = {
  maya: { href: "/maya/catalogue", icone: FlaskConicalIcon },
  amari: { href: "/amari/finances", icone: ReceiptIcon },
  pm: { href: "/pm/tableau-de-bord", icone: ShoppingBagIcon },
};

const RACCOURCIS: Record<EspaceId, { titre: string; href: string }[]> = {
  maya: [
    { titre: "Ventes", href: "/maya/ventes" },
    { titre: "Séries de production", href: "/maya/lots" },
    { titre: "Testeurs", href: "/maya/testeurs" },
    { titre: "Coûts de revient", href: "/maya/couts" },
  ],
  amari: [
    { titre: "Ventes", href: "/amari/ventes" },
    { titre: "Amortissements", href: "/amari/amortissements" },
    { titre: "Séries de production", href: "/amari/lots" },
    { titre: "Dépenses", href: "/amari/depenses" },
  ],
  pm: [
    { titre: "Nouvelle vente", href: "/pm/ventes/nouvelle" },
    { titre: "Journal des ventes", href: "/pm/ventes" },
    { titre: "Commandes et lots", href: "/pm/lots" },
    { titre: "Testeurs", href: "/pm/testeurs" },
  ],
};

/**
 * Vue d'ensemble (PIL-01) : limitée aux espaces autorisés. Un indicateur sans
 * source affiche « Données indisponibles » et le total est signalé partiel.
 */
export default async function VueEnsemble({ searchParams }: { searchParams: Promise<{ periode?: string; du?: string; au?: string; activite?: string }> }) {
  const u = await exigerAdmin();
  const sp = await searchParams;
  const periode = resoudrePeriode(sp);
  const filtre = sp.activite && estEspace(sp.activite) && u.espaces.includes(sp.activite) ? [sp.activite] : u.espaces;
  const reglages = await lireReglages();

  const pm = filtre.includes("pm") ? agregerVentes(await prisma.vente.findMany({ where: filtreVentes(periode), select: { statut: true, montantCents: true, coutCents: true } })) : null;
  // Chiffre d'affaires de chaque marque, tous canaux (terrain, WhatsApp, Shopify, salons, revendeurs…).
  const ventesPeriode = await prisma.vente.findMany({
    where: { activiteId: { in: filtre }, statut: "CONFIRMEE", dateVente: { gte: periode.debut, lte: periode.fin } },
    select: { activiteId: true, canal: true, montantCents: true, coutCents: true },
  });
  const caParEspace = new Map<string, { ca: number; marge: number; nb: number; canaux: Map<string, number> }>();
  for (const v of ventesPeriode) {
    const e = caParEspace.get(v.activiteId) ?? { ca: 0, marge: 0, nb: 0, canaux: new Map<string, number>() };
    e.ca += v.montantCents;
    e.marge += v.coutCents === null ? 0 : v.montantCents - v.coutCents;
    e.nb += 1;
    e.canaux.set(v.canal, (e.canaux.get(v.canal) ?? 0) + v.montantCents);
    caParEspace.set(v.activiteId, e);
  }
  const caTotal = ventesPeriode.reduce((a, v) => a + v.montantCents, 0);
  const margeTotale = [...caParEspace.values()].reduce((a, e) => a + e.marge, 0);
  // Produits Maison Maya / Atelier Amari revendus par la Parfumerie Mobile (lots de transfert).
  const maisonParPm = filtre.includes("pm")
    ? await prisma.consommationLot.findMany({
        where: { ligneLot: { lot: { type: "TRANSFERT" } }, ligneVente: { vente: { activiteId: "pm", statut: "CONFIRMEE", dateVente: { gte: periode.debut, lte: periode.fin } } } },
        select: { quantite: true, ligneLot: { select: { lot: { select: { fournisseur: true } } } }, ligneVente: { select: { prixUnitaireCents: true } } },
      })
    : [];
  const maisonCents = maisonParPm.reduce((a, c) => a + c.quantite * (c.ligneVente?.prixUnitaireCents ?? 0), 0);
  const detailCanaux = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => `${CANAUX[c as keyof typeof CANAUX] ?? c} ${euros(v)}`).join(" · ");
  const lienVentes: Record<EspaceId, string> = { pm: "/pm/ventes", maya: "/maya/ventes", amari: "/amari/ventes" };
  const depensesAmari = filtre.includes("amari") ? await prisma.depense.aggregate({ where: filtreDepenses(periode), _sum: { montantCents: true }, _count: true }) : null;
  const refsActives = await prisma.reference.groupBy({ by: ["activiteId"], where: { activiteId: { in: filtre }, etat: "ACTIF" }, _count: true });
  const nbRefs = refsActives.reduce((a, r) => a + r._count, 0);
  const ruptures = await prisma.format.count({ where: { activiteId: { in: filtre }, etat: "ACTIF", quantite: { lte: 0 }, reference: { etat: "ACTIF" } } });
  const changements = await prisma.journalAudit.findMany({
    where: { activiteId: { in: filtre }, NOT: { action: { startsWith: "connexion." } } },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  const syncKO = await prisma.operationSync.count({ where: { statut: { in: ["ERREUR", "INCERTAIN"] }, format: { activiteId: { in: filtre } } } });
  // Widget de stock : tous les projets autorisés, indépendamment du filtre d'activité.
  const references = await prisma.reference.findMany({
    where: { activiteId: { in: u.espaces }, etat: "ACTIF" },
    include: { formats: { where: { etat: "ACTIF" }, orderBy: [{ contenanceMl: "asc" }, { libelle: "asc" }] } },
    orderBy: [{ libelle: "asc" }],
  });
  const produits: ProduitStock[] = references
    .filter((r) => r.formats.length > 0 && estEspace(r.activiteId))
    .map((r) => ({
      id: r.id,
      espace: r.activiteId as EspaceId,
      code: r.code,
      libelle: r.libelle,
      famille: r.famille,
      variantes: r.formats.map((f) => ({ id: f.id, libelle: f.libelle, sku: f.sku, quantite: f.quantite, prixCents: f.prixVenteCents })),
    }));
  const auj = aujourdhui();
  const livraisons = u.espaces.includes("pm")
    ? await prisma.vente.findMany({
        where: { activiteId: "pm", statut: "CONFIRMEE", livraisonEtat: { in: ["PREFERENCE", "CONFIRMEE"] }, livraisonDate: { gte: ajouterJours(auj, -14) } },
        select: { id: true, client: true, livraisonDate: true, livraisonCreneau: true, livraisonVille: true, livraisonEtat: true },
        orderBy: [{ livraisonDate: "asc" }, { livraisonCreneau: "asc" }],
        take: 100,
      })
    : null;
  const prochaine = livraisons?.find((l) => l.livraisonDate! >= auj);
  const action = u.espaces.includes("pm")
    ? { href: "/pm/ventes/nouvelle", libelle: "Nouvelle vente" }
    : u.espaces.includes("amari") ? { href: "/amari/depenses", libelle: "Voir les dépenses" }
    : null;

  return (
    <div className="space-y-8">
      <div className="crm-hero-app" data-titre-court="Accueil">
        <p>Bonjour {u.nom.split(" ")[0]}</p>
        <h1>Ravi de vous revoir.</h1>
        <nav className="crm-ronds" aria-label="Accès rapides">
          {u.espaces.includes("pm") && (
            <Link href="/pm/ventes/nouvelle" className="crm-rond" data-ajout>
              <span><PlusIcon aria-hidden="true" /></span>
              <strong>Vendre</strong>
              <small>Nouvelle</small>
            </Link>
          )}
          {u.espaces.map((espace) => {
            const { href, icone: Icone } = ESPACES_NAV[espace];
            return (
              <CouleurEspace key={espace} espace={espace} className="contents">
                <Link href={href} className="crm-rond">
                  <span><Icone aria-hidden="true" /></span>
                  <strong>{ESPACES[espace].court}</strong>
                  <small>{espace === "pm" ? "Ventes" : espace === "amari" ? "Finances" : "Catalogue"}</small>
                </Link>
              </CouleurEspace>
            );
          })}
          {u.espaces.includes("pm") && (
            <Link href="/tournee" className="crm-rond">
              <span><TruckIcon aria-hidden="true" /></span>
              <strong>Tournée</strong>
              <small>Livraisons</small>
            </Link>
          )}
        </nav>
      </div>
      <EntetePage
        className="crm-entete-bureau"
        titre="Vue d’ensemble"
        description={`Bonjour ${u.nom.split(" ")[0]}. Dates de référence : date de vente pour les ventes, date de rattachement pour les dépenses.`}
        actions={action && (
          <Button asChild><Link href={action.href}>{u.espaces.includes("pm") && <PlusIcon />}{action.libelle}</Link></Button>
        )}
      />
      <BarreFiltres
        periode
        selects={
          u.espaces.length > 1
            ? [{ nom: "activite", libelle: "Activité", options: [{ valeur: "tous", libelle: "Toutes mes activités" }, ...u.espaces.map((e) => ({ valeur: e, libelle: ESPACES[e].nom }))] }]
            : []
        }
      />
      <div className="crm-kpi-grid">
        <Indicateur
          titre="Chiffre d'affaires total"
          vedette
          valeur={euros(caTotal)}
          detail={`${ventesPeriode.length} vente(s) · ${filtre.map((e) => `${ESPACES[e].court} ${euros(caParEspace.get(e)?.ca ?? 0)}`).join(" · ")}`}
          definition="Somme des ventes confirmées de chaque marque sur la période, tous canaux confondus : terrain, WhatsApp, boutique, salons, revendeurs et commandes Shopify importées."
        />
        <Indicateur
          titre="Marge estimée"
          valeur={ventesPeriode.length ? euros(margeTotale) : null}
          detail={`Taux ${pourcent(caTotal ? margeTotale / caTotal : null)}${pm ? ` · coûts connus Parfumerie ${pourcent(pm.couverture, 0)}` : ""}`}
          definition="Prix de vente moins coût des lots (ou prix de touche) des ventes à coût connu, toutes marques. Les charges de structure et amortissements ne sont pas déduits."
          lien={pm ? "/pm/rentabilite" : undefined}
        />
        <Indicateur
          titre="Dépenses Atelier Amari"
          valeur={depensesAmari ? euros(depensesAmari._sum.montantCents ?? 0) : null}
          detail={depensesAmari ? `${depensesAmari._count} dépense(s) active(s)` : undefined}
          lien={depensesAmari ? "/amari/finances" : undefined}
        />
        <Indicateur
          titre="Références actives"
          valeur={nbRefs}
          detail={[...refsActives.map((r) => `${ESPACES[r.activiteId as EspaceId].court} ${r._count}`), ...(ruptures ? [`${ruptures} format(s) en rupture`] : [])].join(" · ")}
          definition="Références actives distinctes ; les formats d'une même référence ne gonflent pas le total."
        />
      </div>
      {filtre.length > 1 || filtre[0] !== "pm" ? (
        <div className="crm-kpi-grid">
          {filtre.map((e) => {
            const x = caParEspace.get(e);
            return (
              <CouleurEspace key={e} espace={e} className="contents">
                <Indicateur
                  titre={`CA ${ESPACES[e].nom}`}
                  valeur={euros(x?.ca ?? 0)}
                  detail={[
                    x ? `${x.nb} vente(s) · marge ${euros(x.marge)}` : "Aucune vente sur la période",
                    x ? detailCanaux(x.canaux) : "",
                    e === "pm" && maisonCents > 0 ? `dont ${euros(maisonCents)} de produits Maya / Amari` : "",
                  ].filter(Boolean).join(" · ")}
                  lien={lienVentes[e]}
                />
              </CouleurEspace>
            );
          })}
        </div>
      ) : null}
      <div className="crm-widgets">
        {u.espaces.length > 0 && <WidgetStock espaces={u.espaces} produits={produits} />}
        {livraisons && (
          <Link href="/tournee" className="crm-widget crm-widget-livraison">
            <header className="crm-widget-tete">
              <span className="crm-widget-icone"><TruckIcon aria-hidden="true" /></span>
              <div>
                <h2>Livraisons</h2>
                <p>Tournée et créneaux WhatsApp</p>
              </div>
              <span className="crm-widget-lien" aria-hidden="true"><ArrowUpRightIcon /></span>
            </header>
            <div className="crm-widget-chiffres">
              <div><strong>{livraisons.filter((l) => l.livraisonDate === auj).length}</strong><small>aujourd’hui</small></div>
              <div><strong>{livraisons.filter((l) => l.livraisonEtat === "PREFERENCE").length}</strong><small>à confirmer</small></div>
              <div data-ton={livraisons.some((l) => l.livraisonDate! < auj) ? "alerte" : undefined}><strong>{livraisons.filter((l) => l.livraisonDate! < auj).length}</strong><small>en retard</small></div>
            </div>
            <div className="crm-widget-prochaine">
              {prochaine ? (
                <>
                  <small>Prochaine livraison</small>
                  <strong>{prochaine.client || "Client"}</strong>
                  <span>{prochaine.livraisonDate === auj ? "Aujourd’hui" : jourMois(prochaine.livraisonDate!)} · {prochaine.livraisonCreneau ?? "journée"} · {prochaine.livraisonVille ?? "ville à préciser"}</span>
                </>
              ) : (
                <><small>Prochaine livraison</small><strong>Aucune planifiée</strong></>
              )}
            </div>
          </Link>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Chiffres d’affaires {reglages["vente.base_montants"]} à la date de vente, tous canaux : ventes saisies dans le CRM et commandes Shopify payées importées automatiquement. Une vente de produit Maya ou Amari par la Parfumerie Mobile compte dans le CA de la Parfumerie Mobile.
      </p>
      {syncKO > 0 && (
        <Alert variant="destructive">
          <AlertTitle>{syncKO} ajustement(s) Shopify en échec ou incertain(s)</AlertTitle>
          <AlertDescription>
            {u.gestionnaire ? <Link href="/admin/shopify" className="underline">Ouvrir les liaisons Shopify</Link> : "Signalez l’écart à votre administrateur."}
          </AlertDescription>
        </Alert>
      )}

      <Section titre="Mes espaces">
        {u.espaces.length === 0 ? <p className="text-sm text-muted-foreground">Aucun espace attribué. Contactez votre administrateur.</p> : (
          <div className="crm-activities">
            {u.espaces.map((espace) => {
              const { href, icone: Icone } = ESPACES_NAV[espace];
              return (
                <CouleurEspace key={espace} espace={espace} className="crm-activity">
                  <Link href={href} className="crm-activity-title">
                    <i aria-hidden="true"><Icone /></i>
                    <strong>{ESPACES[espace].nom}</strong>
                    <ArrowUpRightIcon aria-hidden="true" />
                  </Link>
                  <div className="crm-activity-actions">
                    {RACCOURCIS[espace].map((r) => <Link key={r.href} href={r.href}>{r.titre}</Link>)}
                  </div>
                </CouleurEspace>
              );
            })}
          </div>
        )}
      </Section>

      <Section titre="Derniers changements">
        <Card className="p-0 overflow-hidden">
          <Table>
            <TableBody>
              {changements.length === 0 && (
                <TableRow>
                  <TableCell className="text-muted-foreground">Aucun changement récent.</TableCell>
                </TableRow>
              )}
              {changements.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{horodatage(c.createdAt)}</TableCell>
                  <TableCell className="text-sm">
                    {c.resume}
                    {c.motif && <div className="text-xs text-muted-foreground">Motif : {c.motif}</div>}
                  </TableCell>
                  <TableCell className="text-right">
                    {c.activiteId && estEspace(c.activiteId) && <Badge variant="outline">{ESPACES[c.activiteId].court}</Badge>}
                    <div className="text-xs text-muted-foreground">{c.auteurNom}</div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </Section>
    </div>
  );
}
