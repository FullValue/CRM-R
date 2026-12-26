import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ESPACES, estEspaceDepenses } from "@/lib/domaine";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { bpVersPourcent, euros } from "@/lib/argent";
import { EntetePage, Section } from "@/components/entete-page";
import { EditerDetail, EditerParticipant, EditerPoste, SupprimerParametre } from "@/components/amari/parametres";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardAction } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = { title: "Postes et participants" };

/** Cumul par clé (poste, détail, participant…). */
function cumul<T>(lignes: T[], cle: (l: T) => string | null, montant: (l: T) => number) {
  const m = new Map<string, number>();
  for (const l of lignes) {
    const k = cle(l);
    if (k) m.set(k, (m.get(k) ?? 0) + montant(l));
  }
  return m;
}

export default async function Parametres({ params }: { params: Promise<{ espace: string }> }) {
  const { espace } = await params;
  if (!estEspaceDepenses(espace)) notFound();
  await exigerEspaceAdmin(espace);
  const [postes, participants, depenses, parts] = await Promise.all([
    prisma.poste.findMany({
      where: { activiteId: espace },
      include: { _count: { select: { depenses: true } }, details: { include: { parts: true }, orderBy: [{ actif: "desc" }, { libelle: "asc" }] } },
      orderBy: [{ actif: "desc" }, { libelle: "asc" }],
    }),
    prisma.participant.findMany({ where: { activiteId: espace }, orderBy: { nom: "asc" } }),
    prisma.depense.findMany({ where: { activiteId: espace, statut: "ACTIVE" }, select: { posteId: true, detailId: true, montantCents: true, _count: { select: { parts: true } } } }),
    prisma.partDepense.findMany({ where: { depense: { activiteId: espace, statut: "ACTIVE" } }, select: { participantId: true, montantCents: true, depense: { select: { posteId: true, detailId: true } } } }),
  ]);

  const sommeDefaut = participants.filter((p) => p.actif).reduce((a, p) => a + (p.partDefautBp ?? 0), 0);
  const parPoste = cumul(depenses, (d) => d.posteId, (d) => d.montantCents);
  const parDetail = cumul(depenses, (d) => d.detailId, (d) => d.montantCents);
  const nonRepartiParPoste = cumul(depenses.filter((d) => d._count.parts === 0), (d) => d.posteId, (d) => d.montantCents);
  const parParticipant = cumul(parts, (p) => p.participantId, (p) => p.montantCents);
  const parPosteParticipant = cumul(parts, (p) => `${p.depense.posteId}|${p.participantId}`, (p) => p.montantCents);
  const parDetailParticipant = cumul(parts, (p) => (p.depense.detailId ? `${p.depense.detailId}|${p.participantId}` : null), (p) => p.montantCents);
  const nom = new Map(participants.map((p) => [p.id, p.nom]));
  const refsParticipants = participants.map((p) => ({ id: p.id, nom: p.nom, partDefautBp: p.partDefautBp, actif: p.actif }));
  const refsPostes = postes.filter((p) => p.actif).map((p) => ({ id: p.id, libelle: p.libelle }));

  return (
    <div className="space-y-8">
      <EntetePage
        titre="Postes et participants"
        description={`Qui participe aux dépenses de ${ESPACES[espace].nom}, le détail de chaque poste (ex. le logiciel précis) avec la part de chacun, et ce que chacun a réellement dépensé.`}
      />

      <Card>
        <CardHeader>
          <CardTitle>Participants</CardTitle>
          <CardDescription>
            Parts par défaut des participants actifs : {bpVersPourcent(sommeDefaut)}
            {sommeDefaut !== 10000 && " (≠ 100 % : à compléter lors de la saisie)"}. Dépensé = total des parts sur les dépenses actives.
          </CardDescription>
          <CardAction>
            <EditerParticipant espace={espace} />
          </CardAction>
        </CardHeader>
        <CardContent>
          {participants.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun participant. Ajoutez les personnes qui partagent les dépenses.</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {participants.map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-3 rounded-xl border p-4">
                  <div className="min-w-0 space-y-1">
                    <p className="flex items-center gap-2 font-medium">
                      {p.nom}
                      {!p.actif && <Badge variant="outline">Inactif</Badge>}
                    </p>
                    <p className="text-sm text-muted-foreground">{p.partDefautBp !== null ? `Part par défaut ${bpVersPourcent(p.partDefautBp)}` : "Sans part par défaut"}</p>
                    <p className="text-sm">
                      Dépensé <strong className="tabular-nums">{euros(parParticipant.get(p.id) ?? 0)}</strong>
                    </p>
                  </div>
                  <div className="flex">
                    <EditerParticipant espace={espace} participant={p} />
                    <SupprimerParametre espace={espace} genre="participant" id={p.id} libelle={p.nom} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Section
        titre="Postes de dépense"
        description="Chaque poste se détaille (ex. Logiciels → Shopify, Canva) avec la part de chacun. Un poste ou un détail désactivé n'est plus proposé à la saisie."
        actions={<EditerPoste espace={espace} />}
      >
        <div className="grid gap-4 xl:grid-cols-2">
          {postes.map((poste) => {
            const repartis = participants.filter((p) => parPosteParticipant.has(`${poste.id}|${p.id}`));
            const nonReparti = nonRepartiParPoste.get(poste.id) ?? 0;
            return (
              <Card key={poste.id} className={poste.actif ? undefined : "opacity-70"}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    {poste.libelle}
                    {!poste.actif && <Badge variant="outline">Inactif</Badge>}
                  </CardTitle>
                  <CardDescription>
                    {poste._count.depenses} dépense(s) · <strong className="text-foreground tabular-nums">{euros(parPoste.get(poste.id) ?? 0)}</strong> dépensés
                  </CardDescription>
                  <CardAction className="flex items-center gap-1">
                    {poste.actif && <EditerDetail espace={espace} posteId={poste.id} postes={refsPostes} participants={refsParticipants} />}
                    <EditerPoste espace={espace} poste={poste} />
                    <SupprimerParametre espace={espace} genre="poste" id={poste.id} libelle={poste.libelle} />
                  </CardAction>
                </CardHeader>
                <CardContent className="space-y-4">
                  {(repartis.length > 0 || nonReparti > 0) && (
                    <div className="flex flex-wrap gap-2 text-sm">
                      {repartis.map((p) => (
                        <span key={p.id} className="rounded-full bg-muted px-3 py-1">
                          {p.nom} <strong className="tabular-nums">{euros(parPosteParticipant.get(`${poste.id}|${p.id}`) ?? 0)}</strong>
                        </span>
                      ))}
                      {nonReparti > 0 && (
                        <span className="rounded-full border px-3 py-1 text-muted-foreground">
                          Non réparti <strong className="tabular-nums text-foreground">{euros(nonReparti)}</strong>
                        </span>
                      )}
                    </div>
                  )}
                  {poste.details.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Pas encore de détail. {poste.actif && "« + Détail » pour préciser, par exemple, le nom du logiciel et la part de chacun."}</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Détail</TableHead>
                          <TableHead>Répartition</TableHead>
                          <TableHead className="text-right">Dépensé</TableHead>
                          <TableHead className="w-20" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {poste.details.map((d) => (
                          <TableRow key={d.id} className={d.actif ? undefined : "opacity-60"}>
                            <TableCell className="align-top">
                              <span className="font-medium">{d.libelle}</span>
                              {!d.actif && <Badge variant="outline" className="ml-2">Inactif</Badge>}
                              {d.note && <span className="block whitespace-normal text-xs text-muted-foreground">{d.note}</span>}
                            </TableCell>
                            <TableCell className="align-top whitespace-normal text-sm">
                              {d.parts.length ? d.parts.map((x) => `${nom.get(x.participantId) ?? "?"} ${bpVersPourcent(x.pourcentageBp)}`).join(" · ") : <span className="text-muted-foreground">Non partagé</span>}
                            </TableCell>
                            <TableCell className="align-top text-right tabular-nums">
                              {euros(parDetail.get(d.id) ?? 0)}
                              {participants
                                .filter((p) => parDetailParticipant.has(`${d.id}|${p.id}`))
                                .map((p) => (
                                  <span key={p.id} className="block text-xs text-muted-foreground">
                                    {p.nom} {euros(parDetailParticipant.get(`${d.id}|${p.id}`)!)}
                                  </span>
                                ))}
                            </TableCell>
                            <TableCell className="align-top">
                              <div className="flex justify-end">
                                <EditerDetail espace={espace} posteId={poste.id} postes={poste.actif ? refsPostes : [...refsPostes, { id: poste.id, libelle: poste.libelle }]} participants={refsParticipants} detail={d} />
                                <SupprimerParametre espace={espace} genre="detail" id={d.id} libelle={d.libelle} />
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </Section>
    </div>
  );
}
