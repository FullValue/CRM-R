import type { Metadata } from "next";
import { exigerGestionnaire } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { horodatage } from "@/lib/dates";
import { nombre } from "@/lib/argent";
import { DOMAINE_COMPTES_AGENT } from "@/lib/agent/cles";
import { EntetePage, Section } from "@/components/entete-page";
import { BarreFiltres } from "@/components/filtres";
import { Indicateur } from "@/components/indicateur";
import { CouperCle, CreerCle } from "@/components/agent";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Muse" };

const STATUTS: Record<string, { libelle: string; ton: "secondary" | "outline" | "destructive" }> = {
  FAITE: { libelle: "Enregistrée", ton: "secondary" },
  A_CONFIRMER: { libelle: "En attente du « oui »", ton: "outline" },
  A_RECTIFIER: { libelle: "Rectification demandée", ton: "outline" },
  PERIMEE: { libelle: "Périmée, rien d'écrit", ton: "outline" },
  ABANDONNEE: { libelle: "Abandonnée", ton: "outline" },
  ECHEC: { libelle: "Refusée, rien d'écrit", ton: "destructive" },
};
const liste = (json: string | null): string[] => { try { const v: unknown = JSON.parse(json ?? "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };

/** Assistants branchés au CRM : leurs clés, et tout ce qu'ils ont demandé. */
export default async function PageMuse({ searchParams }: { searchParams: Promise<{ cle?: string; statut?: string }> }) {
  const u = await exigerGestionnaire();
  const sp = await searchParams;
  const il7 = new Date(new Date().getTime() - 7 * 86_400_000);
  const [cles, personnes, actions, faites] = await Promise.all([
    prisma.cleAgent.findMany({ include: { titulaire: { select: { nom: true, actif: true } }, compte: { select: { nom: true } } }, orderBy: [{ createdAt: "desc" }] }),
    prisma.utilisateur.findMany({ where: { actif: true, NOT: { email: { endsWith: DOMAINE_COMPTES_AGENT } } }, select: { id: true, nom: true }, orderBy: { nom: "asc" } }),
    prisma.actionAgent.findMany({
      where: { ...(sp.cle && sp.cle !== "tous" ? { cle: { compteId: sp.cle } } : {}), ...(sp.statut && sp.statut !== "tous" ? { statut: sp.statut } : {}) },
      include: { cle: { include: { compte: { select: { nom: true } } } } }, orderBy: { createdAt: "desc" }, take: 200,
    }),
    prisma.actionAgent.count({ where: { statut: "FAITE", createdAt: { gte: il7 } } }),
  ]);
  const actives = cles.filter((c) => !c.revoqueeLe && c.titulaire.actif);
  const comptes = [...new Map(cles.map((c) => [c.compteId, c.compte.nom])).entries()];
  return (
    <div className="space-y-8">
      <EntetePage titre="Muse" description="Les assistants branchés au CRM. Ils lisent tout sauf les comptes et les clés, avec les coordonnées des clients masquées en partie. Ils n'écrivent rien sans récapitulatif confirmé, et ne suppriment rien." actions={!u.parCode && <CreerCle personnes={personnes} />} />
      {u.parCode && (
        <Alert>
          <AlertTitle>Connexion par mot de passe nécessaire</AlertTitle>
          <AlertDescription>Vous êtes entré avec le code provisoire. Pour connecter une Muse, déconnectez-vous puis entrez avec votre mot de passe : une clé continue de fonctionner après la fin du code. Vous pouvez déjà couper une clé.</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Indicateur titre="Muse connectées" valeur={nombre(actives.length)} detail={actives.map((c) => c.compte.nom).join(", ") || "Aucune pour le moment"} vedette />
        <Indicateur titre="Enregistrements sur 7 jours" valeur={nombre(faites)} detail="Opérations confirmées" />
      </div>
      <Section titre="Clés">
        <Card className="p-0 overflow-hidden">
          <Table>
            <TableHeader><TableRow><TableHead>Muse</TableHead><TableHead>État</TableHead><TableHead>Droits</TableHead><TableHead>Dernière utilisation</TableHead><TableHead>Créée</TableHead><TableHead className="w-20" /></TableRow></TableHeader>
            <TableBody>
              {cles.length === 0 && <TableRow><TableCell colSpan={6} className="text-muted-foreground">Aucune clé. « Connecter une Muse » en crée une.</TableCell></TableRow>}
              {cles.map((c) => {
                const active = !c.revoqueeLe && c.titulaire.actif;
                return (
                  <TableRow key={c.id} className={active ? "" : "opacity-60"}>
                    <TableCell className="font-medium">{c.compte.nom}<div className="font-mono text-xs text-muted-foreground">…{c.apercu}</div></TableCell>
                    <TableCell>{active ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">{c.revoqueeLe ? `Coupée le ${horodatage(c.revoqueeLe)}` : "Compte désactivé"}</Badge>}</TableCell>
                    <TableCell className="text-sm">Lecture, écriture{c.campagnes ? ", campagnes" : ""}</TableCell>
                    <TableCell className="text-sm">{c.utiliseeLe ? horodatage(c.utiliseeLe) : "Jamais"}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{horodatage(c.createdAt)}, par {c.creePar}</TableCell>
                    <TableCell>{!c.revoqueeLe && <CouperCle id={c.id} nom={c.compte.nom} />}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      </Section>
      <Section titre="Ce que les Muse ont demandé" description="Chaque demande d'écriture, avec le récapitulatif montré à la personne. Les 200 plus récentes.">
        <BarreFiltres selects={[
          { nom: "cle", libelle: "Muse", options: [{ valeur: "tous", libelle: "Toutes les Muse" }, ...comptes.map(([valeur, libelle]) => ({ valeur, libelle }))] },
          { nom: "statut", libelle: "État", options: [{ valeur: "tous", libelle: "Tous les états" }, ...Object.entries(STATUTS).map(([valeur, s]) => ({ valeur, libelle: s.libelle }))] },
        ]} />
        <Card className="p-0 overflow-hidden">
          <Table>
            <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Demande</TableHead><TableHead>État</TableHead></TableRow></TableHeader>
            <TableBody>
              {actions.length === 0 && <TableRow><TableCell colSpan={3} className="text-muted-foreground">Aucune demande.</TableCell></TableRow>}
              {actions.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="align-top text-sm whitespace-nowrap">{horodatage(a.createdAt)}<div className="text-xs text-muted-foreground">{a.cle.compte.nom}</div></TableCell>
                  <TableCell className="align-top text-sm whitespace-normal">
                    <strong className="font-medium">{a.titre}</strong>
                    {a.resultat && <div>{a.resultat}</div>}
                    {a.erreur && <div className="text-destructive">{a.erreur}</div>}
                    {liste(a.alertes).map((x) => <div key={x} className="text-amber-700">Inhabituel : {x}</div>)}
                    <details className="mt-1 text-muted-foreground"><summary className="cursor-pointer">Récapitulatif</summary><ul className="mt-1 list-disc pl-5">{liste(a.recap).map((x, i) => <li key={i}>{x}</li>)}</ul></details>
                  </TableCell>
                  <TableCell className="align-top"><Badge variant={STATUTS[a.statut]?.ton ?? "outline"}>{a.statut === "A_CONFIRMER" && a.expireLe < new Date() ? "Sans réponse" : (STATUTS[a.statut]?.libelle ?? a.statut)}</Badge></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </Section>
    </div>
  );
}
