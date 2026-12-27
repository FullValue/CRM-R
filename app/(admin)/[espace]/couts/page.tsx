import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { euros, pourcent } from "@/lib/argent";
import { aujourdhui, dateCourte } from "@/lib/dates";
import { ESPACES, estMarqueMaison } from "@/lib/domaine";
import { valeurAuJour, valeurAuJourParGroupe } from "@/lib/calcul/valeurAuJour";
import { coutsFormatsMaya, registreMaya } from "@/lib/requetes/maya";
import { EntetePage, Section } from "@/components/entete-page";
import { Indicateur } from "@/components/indicateur";
import { CoutProduction } from "@/components/maya/couts-directs";
import { NouvelleValeur, SupprimerValeur, type Genre, type ValeurEditable } from "@/components/maya/registre";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = { title: "Coûts de revient" };

const SEUIL = 0.35;

/** Coûts de revient d'une marque maison : même écran pour Maison Maya et Amari. */
export default async function CoutsRevient({ params }: { params: Promise<{ espace: string }> }) {
  const { espace } = await params;
  if (!estMarqueMaison(espace)) notFound();
  await exigerEspaceAdmin(espace);
  const nom = ESPACES[espace].nom;
  const maintenant = new Date();
  const auj = aujourdhui();
  const [reg, lignes, parfums] = await Promise.all([
    registreMaya(espace),
    coutsFormatsMaya(espace, null, maintenant),
    prisma.reference.findMany({ where: { activiteId: espace, etat: "ACTIF" }, include: { prixLiquides: { orderBy: { dateEffet: "desc" } } }, orderBy: { code: "asc" } }),
  ]);
  const taux = valeurAuJour(reg.parametres.filter((p) => p.cle === "taux_perte"), maintenant);
  const contenances = [...new Set([...reg.composants.map((c) => c.contenanceMl), ...reg.faconnages.map((f) => f.contenanceMl)])].sort((a, b) => b - a);
  const valides = lignes.filter((l) => l.manquants.length === 0);
  const moyenne = (ml: number) => {
    const l = valides.filter((x) => x.contenanceMl === ml);
    return l.length ? Math.round(l.reduce((a, x) => a + x.completCents, 0) / l.length) : null;
  };
  // Formats sans calcul détaillé complet : leur coût se saisit directement.
  const directs = lignes.filter((l) => l.saisi || l.manquants.length > 0);
  const sousSeuil = valides.filter((l) => l.tauxMarque !== null && l.tauxMarque < SEUIL).length;
  const de = (d: Date) => dateCourte(d.toISOString().slice(0, 10));

  // Registre complet : valeurs appliquées, remplacées et à venir, chacune corrigeable.
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const saisie = (x: string) => x.replace(".", ",");
  const optionsParfums = parfums.map((p) => ({ id: p.id, libelle: p.libelle }));
  const appliquees = new Set<string>();
  const marquer = (x: { id: string } | null) => { if (x) appliquees.add(x.id); };
  marquer(taux);
  for (const p of parfums) marquer(valeurAuJour(p.prixLiquides, maintenant));
  for (const ml of contenances) {
    valeurAuJourParGroupe(reg.composants.filter((c) => c.contenanceMl === ml), maintenant, (c) => c.libelle).forEach(marquer);
    marquer(valeurAuJour(reg.faconnages.filter((f) => f.contenanceMl === ml), maintenant));
  }
  const registre: { genre: Genre; type: string; libelle: string; affichage: string; date: Date; v: ValeurEditable }[] = [
    ...reg.parametres.filter((p) => p.cle === "taux_perte").map((p) => ({ genre: "taux_perte" as const, type: "Taux de perte", libelle: "Taux de perte", affichage: pourcent(Number(p.valeur)), date: p.dateEffet, v: { id: p.id, dateEffet: iso(p.dateEffet), valeur: saisie(p.valeur) } })),
    ...parfums.flatMap((p) => p.prixLiquides.map((x) => ({ genre: "prix_liquide" as const, type: "Prix du liquide", libelle: p.libelle, affichage: `${saisie(x.prixLitreHT)} € /L`, date: x.dateEffet, v: { id: x.id, dateEffet: iso(x.dateEffet), valeur: saisie(x.prixLitreHT), referenceId: p.id } }))),
    ...reg.composants.map((c) => ({ genre: "composant" as const, type: "Composant", libelle: `${c.libelle} · ${c.contenanceMl} ml`, affichage: `${saisie(c.coutUnitHT)} €`, date: c.dateEffet, v: { id: c.id, dateEffet: iso(c.dateEffet), valeur: saisie(c.coutUnitHT), libelle: c.libelle, contenanceMl: String(c.contenanceMl), optionnel: c.optionnel } })),
    ...reg.faconnages.map((f) => ({ genre: "faconnage" as const, type: "Façonnage", libelle: `${f.contenanceMl} ml`, affichage: `${saisie(f.coutFixeSerie)} € / ${f.qteLotRef} + ${saisie(Number(f.coutVarUnitHT).toFixed(2))} €`, date: f.dateEffet, v: { id: f.id, dateEffet: iso(f.dateEffet), valeur: saisie(f.coutVarUnitHT), contenanceMl: String(f.contenanceMl), coutFixeSerie: saisie(f.coutFixeSerie), qteLotRef: String(f.qteLotRef) } })),
  ];

  return (
    <div className="space-y-8">
      <EntetePage
        titre={`Coûts de revient · ${nom}`}
        description={`${espace === "maya" ? "Moteur de calcul repris de Maya OS (valeurs du classeur, testées)" : `Même moteur de calcul que Maison Maya, avec les valeurs propres à ${nom}`} : coût du liquide avec taux de perte, conditionnement par contenance, façonnage amorti sur le lot. Toute valeur est historisée par date d'effet ; aucun arrondi intermédiaire.`}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicateur titre="Taux de perte appliqué" valeur={taux ? pourcent(Number(taux.valeur)) : null} detail={taux ? `Depuis le ${de(taux.dateEffet)}` : undefined} />
        {contenances.slice(0, 2).map((ml) => (
          <Indicateur key={ml} titre={`Coût complet moyen ${ml} ml`} valeur={moyenne(ml) === null ? null : euros(moyenne(ml))} detail="Repère d'affichage, jamais base de marge" />
        ))}
        <Indicateur titre={`Formats sous ${pourcent(SEUIL, 0)} de marque`} valeur={sousSeuil} ton={sousSeuil > 0 ? "alerte" : undefined} detail="Sur prix public ramené en HT" />
      </div>

      {directs.length > 0 && (
        <Section titre="Coût de production par format" description="Le plus simple : tapez ce que vous coûte un flacon fini, HT. Il sert à la marge des prochaines ventes, partout où le parfum est vendu. Si vous remplissez tout le détail plus bas (liquide, composants, façonnage), c'est le coût calculé qui s'applique.">
          <Card className="p-0 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Format</TableHead>
                  <TableHead className="text-right">Coût de production HT</TableHead>
                  <TableHead className="text-right max-sm:hidden">Marge HT</TableHead>
                  <TableHead className="text-right max-sm:hidden">Taux de marque</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {directs.map((l) => (
                  <TableRow key={l.formatId}>
                    <TableCell className="font-medium max-sm:whitespace-normal">{l.libelle}</TableCell>
                    <TableCell className="text-right"><CoutProduction espace={espace} formatId={l.formatId} libelle={l.libelle} valeurCents={l.coutSaisiCents} /></TableCell>
                    <TableCell className="text-right tabular-nums max-sm:hidden">{l.saisi && l.prixVenteCents > 0 ? euros(l.margeCents) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums max-sm:hidden">{l.saisi && l.prixVenteCents > 0 ? pourcent(l.tauxMarque) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </Section>
      )}

      <Section titre="Coût de revient et marge par format" description="Prix publics TTC ramenés en HT (TVA 20 %). Coût complet = liquide + conditionnement + façonnage.">
        <Card className="p-0 overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Format</TableHead>
                <TableHead className="text-right">Liquide</TableHead>
                <TableHead className="text-right">Cond.</TableHead>
                <TableHead className="text-right">Façonnage</TableHead>
                <TableHead className="text-right">Coût complet</TableHead>
                <TableHead className="text-right">Prix HT</TableHead>
                <TableHead className="text-right">Marge</TableHead>
                <TableHead className="text-right">Taux de marque</TableHead>
                <TableHead className="text-right">Coef.</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lignes.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} className="text-muted-foreground">Aucun format au catalogue {nom} pour le moment.</TableCell>
                </TableRow>
              )}
              {lignes.map((l) => (
                <TableRow key={l.formatId}>
                  <TableCell>
                    <span className="font-medium">{l.libelle}</span> <span className="text-xs text-muted-foreground font-mono">{l.sku}</span>
                    {l.manquants.length > 0 && <div className="text-xs text-destructive">Données indisponibles : {l.manquants.join(", ")}</div>}
                    {l.saisi && <div className="text-xs text-muted-foreground">Coût saisi directement</div>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{l.saisi ? "—" : euros(l.liquideCents)}</TableCell>
                  <TableCell className="text-right tabular-nums">{l.saisi ? "—" : euros(l.conditionnementCents)}</TableCell>
                  <TableCell className="text-right tabular-nums">{l.saisi ? "—" : euros(l.faconnageCents)}</TableCell>
                  <TableCell className="text-right tabular-nums font-medium">{euros(l.completCents)}</TableCell>
                  <TableCell className="text-right tabular-nums">{euros(l.prixHTCents)}</TableCell>
                  <TableCell className="text-right tabular-nums">{euros(l.margeCents)}</TableCell>
                  <TableCell className={`text-right tabular-nums ${l.tauxMarque !== null && l.tauxMarque < SEUIL ? "text-destructive font-medium" : ""}`}>{pourcent(l.tauxMarque)}</TableCell>
                  <TableCell className="text-right tabular-nums">{l.coefficient === null ? "—" : `${l.coefficient.toFixed(2).replace(".", ",")}×`}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </Section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Prix du liquide</CardTitle>
            <CardDescription>€ HT par litre, valeur applicable aujourd&apos;hui.</CardDescription>
            <CardAction>
              <NouvelleValeur espace={espace} genre="prix_liquide" aujourdhui={auj} parfums={optionsParfums} />
            </CardAction>
          </CardHeader>
          <CardContent>
            <Table>
              <TableBody>
                {parfums.map((p) => {
                  const v = valeurAuJour(p.prixLiquides, maintenant);
                  return (
                    <TableRow key={p.id}>
                      <TableCell>
                        <Link className="hover:underline" href={`/${espace}/catalogue/${p.id}`}>
                          {p.libelle}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{v ? `${euros(Math.round(Number(v.prixLitreHT) * 100))} /L` : <Badge variant="destructive">Manquant</Badge>}</TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground">{v ? `depuis le ${de(v.dateEffet)}` : ""}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Paramètres, composants et façonnage</CardTitle>
            <CardDescription>Valeurs applicables aujourd&apos;hui par contenance.</CardDescription>
            <CardAction className="flex flex-wrap gap-2">
              <NouvelleValeur espace={espace} genre="taux_perte" aujourdhui={auj} />
              <NouvelleValeur espace={espace} genre="composant" aujourdhui={auj} />
              <NouvelleValeur espace={espace} genre="faconnage" aujourdhui={auj} />
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-4">
            {contenances.length === 0 && <p className="text-sm text-muted-foreground">Aucune valeur enregistrée : ajoutez le taux de perte, les composants et le façonnage de {nom}.</p>}
            {contenances.map((ml) => {
              const comps = valeurAuJourParGroupe(reg.composants.filter((c) => c.contenanceMl === ml), maintenant, (c) => c.libelle);
              const fac = valeurAuJour(reg.faconnages.filter((f) => f.contenanceMl === ml), maintenant);
              return (
                <div key={ml} className="rounded-lg border">
                  <div className="border-b bg-muted/40 px-3 py-2 text-sm font-medium">{ml} ml</div>
                  <Table>
                    <TableBody>
                      {comps.map((c) => (
                        <TableRow key={c.id}>
                          <TableCell>
                            {c.libelle} {c.optionnel && <Badge variant="outline">Optionnel</Badge>}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{Number(c.coutUnitHT).toFixed(4).replace(".", ",")} €</TableCell>
                          <TableCell className="text-right text-xs text-muted-foreground">depuis le {de(c.dateEffet)}</TableCell>
                        </TableRow>
                      ))}
                      <TableRow className="bg-foreground text-background hover:bg-foreground">
                        <TableCell>Façonnage (coût de série)</TableCell>
                        <TableCell className="text-right tabular-nums">{fac ? `${Number(fac.coutFixeSerie).toFixed(2).replace(".", ",")} € / ${fac.qteLotRef} + ${Number(fac.coutVarUnitHT).toFixed(2).replace(".", ",")} €` : "Manquant"}</TableCell>
                        <TableCell className="text-right text-xs opacity-70">{fac ? `depuis le ${de(fac.dateEffet)}` : ""}</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      {registre.length > 0 && (
        <Section titre="Valeurs enregistrées" description="Tout ce qui a été saisi, y compris les anciennes valeurs et celles à venir. Corrigez ou supprimez une erreur de saisie ici.">
          <Card className="p-0 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type</TableHead>
                  <TableHead>Concerne</TableHead>
                  <TableHead className="text-right">Valeur HT</TableHead>
                  <TableHead>Depuis le</TableHead>
                  <TableHead>État</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {registre.map((r) => (
                  <TableRow key={r.v.id}>
                    <TableCell className="text-sm text-muted-foreground">{r.type}</TableCell>
                    <TableCell className="font-medium">{r.libelle}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.affichage}</TableCell>
                    <TableCell className="text-sm">{de(r.date)}</TableCell>
                    <TableCell>{appliquees.has(r.v.id) ? <Badge variant="secondary">Appliquée</Badge> : <Badge variant="outline">{r.date > maintenant ? "À venir" : "Remplacée"}</Badge>}</TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <NouvelleValeur espace={espace} genre={r.genre} aujourdhui={auj} parfums={optionsParfums} v={r.v} />
                        <SupprimerValeur espace={espace} genre={r.genre} id={r.v.id} libelle={`${r.type} ${r.libelle}`} />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </Section>
      )}
    </div>
  );
}
