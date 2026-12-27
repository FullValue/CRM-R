import { libellePaiement } from "@/lib/paiement";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeftIcon, MailIcon, PhoneIcon } from "lucide-react";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { ficheClient } from "@/lib/requetes/clients";
import { carteDuClient } from "@/lib/requetes/fidelite";
import { euros, nombre } from "@/lib/argent";
import { dateCourte } from "@/lib/dates";
import { EntetePage, Section } from "@/components/entete-page";
import { Indicateur } from "@/components/indicateur";
import { ModifierClient, SupprimerClient } from "@/components/clients";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Fiche client" };

/** Fiche client : coordonnées, habitudes d'achat et historique complet. */
export default async function FicheClient({ params }: { params: Promise<{ espace: string; id: string }> }) {
  const { espace: brut, id } = await params;
  const u = await exigerEspaceAdmin(brut);
  const c = await ficheClient(u.espace, id);
  if (!c) notFound();
  const carte = u.espace === "pm" ? await carteDuClient(c.id) : null;

  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href={`/${u.espace}/clients`}><ArrowLeftIcon /> Clients</Link>
      </Button>
      <EntetePage
        titre={c.nom}
        description={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {c.telephone && <a href={`tel:${c.telephone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1 hover:underline"><PhoneIcon className="size-3.5" aria-hidden="true" />{c.telephone}</a>}
            {c.email && <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 hover:underline"><MailIcon className="size-3.5" aria-hidden="true" />{c.email}</a>}
            {!c.telephone && !c.email && <span>Aucune coordonnée : complétez la fiche.</span>}
          </span>
        }
        actions={<><ModifierClient espace={u.espace} c={{ id: c.id, nom: c.nom, telephone: c.telephone, email: c.email, note: c.note }} /><SupprimerClient espace={u.espace} id={c.id} nom={c.nom} achats={c.ventes.length} /></>}
      />
      <div className="crm-kpi-grid">
        <Indicateur titre="Total dépensé" vedette valeur={euros(c.totalCents)} detail={`${nombre(c.achats)} achat${c.achats > 1 ? "s" : ""}`} />
        <Indicateur titre="Panier moyen" valeur={euros(c.panierMoyenCents)} />
        <Indicateur titre="Dernier achat" valeur={dateCourte(c.dernierAchat)} detail={c.premierAchat ? `Client depuis le ${dateCourte(c.premierAchat)}` : undefined} />
        {carte && <Indicateur titre="Carte de fidélité" valeur={`${nombre(carte.points)} points`} detail={carte.prochain ? `encore ${nombre(carte.prochain.manquants)} avant : ${carte.prochain.palier.libelle.toLowerCase()}` : undefined} lien={`/fidelite/cartes/${carte.id}`} />}
      </div>
      {(c.note || c.parfums.length > 0) && (
        <div className="grid gap-4 md:grid-cols-2">
          {c.parfums.length > 0 && (
            <Card className="p-4">
              <h2 className="mb-2 text-sm font-semibold">Parfums achetés</h2>
              <div className="flex flex-wrap gap-1.5">
                {c.parfums.map((p) => <Badge key={p.libelle} variant="secondary">{p.libelle}{p.fois > 1 ? ` × ${p.fois}` : ""}</Badge>)}
              </div>
            </Card>
          )}
          {c.note && (
            <Card className="p-4">
              <h2 className="mb-2 text-sm font-semibold">Note</h2>
              <p className="whitespace-pre-line text-sm text-muted-foreground">{c.note}</p>
            </Card>
          )}
        </div>
      )}
      <Section titre="Historique d'achat" description="Toutes les ventes rattachées à cette fiche, de la plus récente à la plus ancienne. Les ventes annulées sont listées mais hors des totaux.">
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>N°</TableHead>
                <TableHead>Articles</TableHead>
                <TableHead>Paiement</TableHead>
                <TableHead className="text-right">Montant</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {c.ventes.length === 0 && (
                <TableRow><TableCell colSpan={5} className="text-muted-foreground">Aucune vente rattachée.</TableCell></TableRow>
              )}
              {c.ventes.map((v) => (
                <TableRow key={v.id} className={v.statut === "ANNULEE" ? "opacity-60" : ""}>
                  <TableCell className="whitespace-nowrap">{dateCourte(v.dateVente)}</TableCell>
                  <TableCell>
                    <Link href={`/${v.activiteId}/ventes/${v.id}`} className="font-mono text-xs hover:underline">{v.numero}</Link>
                    {v.statut === "ANNULEE" && <Badge variant="destructive" className="ml-2">Annulée</Badge>}
                  </TableCell>
                  <TableCell className="text-sm">{v.lignes.map((l) => `${l.quantite} × ${l.referenceLibelle} ${l.formatLibelle}`).join(", ")}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{libellePaiement(v.moyenPaiement, v.reglements) ?? (v.regleeLe ? "—" : "À encaisser")}</TableCell>
                  <TableCell className="text-right tabular-nums">{euros(v.montantCents)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </Section>
    </div>
  );
}
