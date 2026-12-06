import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { CircleDollarSignIcon, MapPinIcon, PlusIcon, TruckIcon } from "lucide-react";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { euros, nombre, pourcent } from "@/lib/argent";
import { dateCourte, dateLongue, resoudrePeriode } from "@/lib/dates";
import { agregerVentes, unitesFlacons } from "@/lib/calcul/vente";
import { meilleuresJournees, meilleuresVentes } from "@/lib/calcul/classement";
import { filtreVentes, ventesDetaillees } from "@/lib/requetes/pm";
import { etatCamion } from "@/lib/requetes/camion";
import { couvertureEspace } from "@/lib/requetes/couverture";
import { WidgetAmortissements } from "@/components/amortissements";
import { CANAUX, ESPACE_AMORTISSEMENTS, ESPACES } from "@/lib/domaine";
import { AlerteCamion } from "@/components/camion/alerte-camion";
import { serieChiffreAffaires } from "@/lib/calcul/serie-ventes";
import { lireReglages } from "@/lib/reglages";
import { EntetePage, Section } from "@/components/entete-page";
import { BarreFiltres } from "@/components/filtres";
import { Indicateur } from "@/components/indicateur";
import { GraphiqueCAJour } from "@/components/graphiques";
import { BasculeUrl } from "@/components/bascule-url";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PLANIFICATION_LIVRAISONS } from "@/lib/mode";

export const metadata: Metadata = { title: "Tableau de bord" };

export default async function TableauPM({
  params,
  searchParams,
}: {
  params: Promise<{ espace: string }>;
  searchParams: Promise<{ periode?: string; du?: string; au?: string; tri?: string; groupe?: string }>;
}) {
  const { espace } = await params;
  if (espace !== "pm") notFound();
  const u = await exigerEspaceAdmin(espace);
  const sp = await searchParams;
  const periode = resoudrePeriode(sp);
  // Investissements de la Parfumerie Mobile amortis par Amari : visibles ici
  // pour les comptes qui ont aussi accès à Amari (ACC-01).
  const voitInvestissements = u.espaces.includes(ESPACE_AMORTISSEMENTS);
  const [ventes, reglages, nbRefsActives, camion, investissements] = await Promise.all([
    ventesDetaillees(filtreVentes(periode)),
    lireReglages(),
    prisma.reference.count({ where: { activiteId: "pm", etat: "ACTIF" } }),
    etatCamion("pm"),
    voitInvestissements ? couvertureEspace(ESPACE_AMORTISSEMENTS) : null,
  ]);
  const ag = agregerVentes(ventes);
  const eligibles = ventes.filter((v) => v.statut !== "ANNULEE");
  const lignes = eligibles.flatMap((v) => v.lignes.map((l) => ({ ...l, venteStatut: v.statut, dateVente: v.dateVente })));
  const unites = lignes.reduce((a, l) => a + unitesFlacons(l), 0);
  const tri = sp.tri === "ca" ? "ca" : "unites";
  const groupe = sp.groupe === "format" ? "format" : "reference";
  const top = meilleuresVentes(lignes, groupe, tri).slice(0, 8);
  const journees = meilleuresJournees(ventes).slice(0, 5);
  const avecLivraison = eligibles.filter((v) => v.livraisonEtat !== "AUCUNE").length;
  const nonReglees = eligibles.filter((v) => !v.regleeLe);
  const aCompleter = eligibles.filter((v) => v.coutSource === "A_COMPLETER").length;
  const sansZone = eligibles.filter((v) => !v.zoneId).length;
  const canaux = [...new Set(eligibles.map((v) => v.canal))];
  const serie = serieChiffreAffaires(ventes, periode);
  const parametresPeriode = new URLSearchParams();
  if (periode.cle === "perso") {
    parametresPeriode.set("du", periode.debut);
    parametresPeriode.set("au", periode.fin);
  } else if (sp.periode) parametresPeriode.set("periode", periode.cle);
  const journal = (filtres: Record<string, string> = {}) => {
    const query = new URLSearchParams(parametresPeriode);
    for (const [cle, valeur] of Object.entries(filtres)) query.set(cle, valeur);
    return `/pm/ventes${query.size ? `?${query}` : ""}`;
  };
  const suivi = [
    ...(PLANIFICATION_LIVRAISONS ? [{ href: "/pm/livraisons", label: "Ventes avec livraison", detail: "Planifier et confirmer", valeur: avecLivraison, icone: TruckIcon }] : []),
    { href: journal({ etat: "NON_REGLEE" }), label: "Ventes non réglées", detail: `${euros(nonReglees.reduce((a, v) => a + v.montantCents, 0))} à encaisser`, valeur: nonReglees.length, icone: CircleDollarSignIcon },
    { href: journal({ zone: "aucune" }), label: "Ventes sans zone", detail: "Retrouver les ventes concernées", valeur: sansZone, icone: MapPinIcon },
  ];
  const livraisonsParDate = new Map<string, { numero: string; date: string | null; etat: string }[]>();
  for (const v of eligibles) {
    if (v.livraisonDate) livraisonsParDate.set(v.dateVente, [...(livraisonsParDate.get(v.dateVente) ?? []), { numero: v.numero, date: v.livraisonDate, etat: v.livraisonEtat }]);
  }
  const extrait = ventes.slice(0, 8);
  const plafond = top[0] ? (tri === "ca" ? top[0].caCents : top[0].unites) : 1;

  return (
    <div className="space-y-8">
      <EntetePage
        titre="Parfumerie Mobile"
        description={`Suivez vos ventes par date de vente. Montants ${reglages["vente.base_montants"]} · Canaux de la période : ${canaux.length ? canaux.map((c) => CANAUX[c as keyof typeof CANAUX] ?? c).join(", ") : "aucun"}.`}
        actions={
          <Button asChild>
            <Link href="/pm/ventes/nouvelle"><PlusIcon /> Nouvelle vente</Link>
          </Button>
        }
      />
      <BarreFiltres periode />
      <AlerteCamion alertes={camion.alertes} />

      <div className="crm-kpi-grid">
        <Indicateur titre="Chiffre d'affaires suivi" vedette valeur={euros(ag.caCents)} detail={`${ag.nbVentes} vente(s) · ${nombre(unites)} unité(s)`} definition="Somme des montants des ventes non annulées de la période, corrections comprises." lien={journal()} />
        <Indicateur
          titre="Marge brute estimée"
          valeur={ag.nbCoutConnu === 0 ? null : euros(ag.margeCents)}
          detail={`Taux ${pourcent(ag.tauxMarge)} sur ventes à coût connu`}
          definition="Somme des marges des ventes à coût connu. Le taux = marge ÷ CA de ces seules ventes."
          lien="/pm/rentabilite"
        />
        <Indicateur
          titre="Couverture des coûts"
          valeur={ag.couverture === null ? null : pourcent(ag.couverture, 0)}
          detail={`${ag.nbCoutConnu}/${ag.nbVentes} ventes · CA couvert ${euros(ag.caCouvertCents)}${aCompleter ? ` · ${aCompleter} à compléter` : ""}`}
          definition="Ventes éligibles à coût connu ÷ ventes éligibles."
          ton={ag.couverture !== null && ag.couverture < 0.8 ? "alerte" : undefined}
          lien={journal({ etat: "A_COMPLETER" })}
        />
        <Indicateur titre="Panier moyen" valeur={ag.nbVentes ? euros(Math.round(ag.caCents / ag.nbVentes)) : null} detail={`${nbRefsActives} références actives`} />
      </div>
      <div className="grid gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_minmax(245px,0.43fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Chiffre d’affaires par {serie.granularite === "mois" ? "mois" : "jour"}</CardTitle>
            <CardDescription>
              {periode.cle === "tout" ? "Tout l’historique" : `${dateCourte(periode.debut)} → ${dateCourte(periode.fin)}`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {serie.donnees.length ? <GraphiqueCAJour donnees={serie.donnees} parMois={serie.granularite === "mois"} /> : <p className="py-10 text-center text-sm text-muted-foreground">Aucune vente sur la période.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Suivi des ventes</CardTitle>
          </CardHeader>
          <CardContent className="crm-monitor">
            {suivi.map(({ href, label, detail, valeur, icone: Icone }) => (
              <Link key={href} href={href}>
                <i aria-hidden="true"><Icone /></i>
                <span><strong>{label}</strong><small>{detail}</small></span>
                <b>{valeur}</b>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Section
          titre="Meilleures ventes"
          description={`Classement par ${tri === "ca" ? "chiffre d'affaires" : "unités nettes vendues"}, regroupé par ${groupe === "format" ? "format" : "référence"}.`}
          actions={
            <div className="flex flex-wrap gap-2">
              <BasculeUrl nom="tri" libelle="Mode de classement" defaut="unites" options={[{ valeur: "unites", libelle: "Unités" }, { valeur: "ca", libelle: "CA" }]} />
              <BasculeUrl nom="groupe" libelle="Regroupement" defaut="reference" options={[{ valeur: "reference", libelle: "Référence" }, { valeur: "format", libelle: "Format" }]} />
            </div>
          }
        >
          <Card className="p-0 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8">#</TableHead>
                  <TableHead>Article</TableHead>
                  <TableHead className="w-1/3" />
                  <TableHead className="text-right">Unités</TableHead>
                  <TableHead className="text-right">CA</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {top.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-muted-foreground">
                      Aucune vente sur la période.
                    </TableCell>
                  </TableRow>
                )}
                {top.map((e, i) => (
                  <TableRow key={e.cle}>
                    <TableCell className="text-muted-foreground tabular-nums">{i + 1}</TableCell>
                    <TableCell>
                      <div className="font-medium">{e.libelle}</div>
                      <div className="text-xs text-muted-foreground">{e.detail}</div>
                    </TableCell>
                    <TableCell>
                      <div className="h-2 rounded-full bg-muted">
                        <div className="h-2 rounded-full bg-chart-1" style={{ width: `${Math.max(4, ((tri === "ca" ? e.caCents : e.unites) / plafond) * 100)}%` }} />
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{e.unites}</TableCell>
                    <TableCell className="text-right tabular-nums">{euros(e.caCents)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </Section>
        <Section titre="Meilleures journées" description={`Classement par CA suivi, regroupé par date de vente.${PLANIFICATION_LIVRAISONS ? " Les livraisons associées sont rappelées." : ""}`}>
          <Card className="p-0 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date de vente</TableHead>
                  <TableHead className="text-right">Ventes</TableHead>
                  <TableHead className="text-right">CA</TableHead>
                  {PLANIFICATION_LIVRAISONS && <TableHead>Livraisons associées</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {journees.map((j) => (
                  <TableRow key={j.date}>
                    <TableCell className="capitalize">
                      <Link className="hover:underline" href={`/pm/ventes?du=${j.date}&au=${j.date}`}>
                        {dateLongue(j.date)}
                      </Link>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{j.nbVentes}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{euros(j.caCents)}</TableCell>
                    {PLANIFICATION_LIVRAISONS && (
                    <TableCell className="text-sm">
                      {(livraisonsParDate.get(j.date) ?? []).map((l) => (
                        <div key={l.numero} className="text-muted-foreground">
                          {l.numero} → {dateCourte(l.date)}
                        </div>
                      ))}
                      {!livraisonsParDate.get(j.date) && <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </Section>
      </div>

      {investissements && investissements.amortissements.length > 0 && (
        <WidgetAmortissements c={investissements} espace={ESPACE_AMORTISSEMENTS} lien="/pm/amortissements" marque={ESPACES[ESPACE_AMORTISSEMENTS].nom} />
      )}

      <Section titre="Extrait du journal" actions={<Button variant="outline" size="sm" asChild><Link href={journal()}>Tout le journal</Link></Button>}>
        <Card className="p-0 overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>N°</TableHead>
                <TableHead>Articles</TableHead>
                <TableHead>Zone</TableHead>
                <TableHead>Vendeur</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {extrait.map((v) => (
                <TableRow key={v.id} className={v.statut === "ANNULEE" ? "opacity-60" : ""}>
                  <TableCell>{dateCourte(v.dateVente)}</TableCell>
                  <TableCell>
                    <Link href={`/pm/ventes/${v.id}`} className="font-mono text-xs hover:underline">
                      {v.numero}
                    </Link>
                    {v.statut === "ANNULEE" && <Badge variant="destructive" className="ml-2">Annulée</Badge>}
                  </TableCell>
                  <TableCell className="text-sm">{v.lignes.map((l) => `${l.quantite} × ${l.referenceLibelle} ${l.formatLibelle}`).join(", ")}</TableCell>
                  <TableCell className="text-sm">{v.zoneLibelle ?? "—"}</TableCell>
                  <TableCell className="text-sm">{v.vendeur.nom}</TableCell>
                  <TableCell className="text-right tabular-nums">{euros(v.montantCents)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        <p className="text-xs text-muted-foreground">Le nom des clients n&apos;apparaît que dans le journal détaillé et la fiche de vente.</p>
      </Section>
    </div>
  );
}
