import Link from "next/link";
import type { Metadata } from "next";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { listeClients } from "@/lib/requetes/clients";
import { euros, nombre } from "@/lib/argent";
import { dateCourte } from "@/lib/dates";
import { EntetePage } from "@/components/entete-page";
import { NouveauClient } from "@/components/clients";
import { BarreFiltres } from "@/components/filtres";
import { Indicateur } from "@/components/indicateur";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "Clients" };

/** Fiches clients de l'espace : recherche par nom, téléphone ou e-mail. */
export default async function Clients({ params, searchParams }: { params: Promise<{ espace: string }>; searchParams: Promise<{ q?: string }> }) {
  const { espace: brut } = await params;
  const u = await exigerEspaceAdmin(brut);
  const { q } = await searchParams;
  const clients = await listeClients(u.espace, q);
  const actifs = clients.filter((c) => c.achats > 0);
  const fideles = actifs.filter((c) => c.achats >= 2).length;

  return (
    <div className="space-y-6">
      <EntetePage
        titre="Clients"
        description="Une fiche par client, créée à sa première vente et retrouvée ensuite en tapant son nom ou son téléphone dans « Nouvelle vente ». Les clients de passage n'ont pas de fiche."
        actions={<NouveauClient espace={u.espace} />}
      />
      <div className="crm-kpi-grid">
        <Indicateur titre="Clients" vedette valeur={nombre(clients.length)} detail={q ? `correspondant à « ${q} »` : "fiches enregistrées"} />
        <Indicateur titre="Clients fidèles" valeur={nombre(fideles)} detail="au moins deux achats" />
        <Indicateur titre="Panier moyen" valeur={euros(actifs.length ? Math.round(actifs.reduce((a, c) => a + c.totalCents, 0) / actifs.reduce((a, c) => a + c.achats, 0)) : 0)} detail="sur toutes les ventes des fiches" />
      </div>
      <BarreFiltres recherche={{ placeholder: "Nom, téléphone ou e-mail" }} />
      <Card className="overflow-hidden p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Client</TableHead>
              <TableHead className="text-right">Achats</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Dernier achat</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {clients.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="text-muted-foreground">{q ? `Aucune fiche ne correspond à « ${q} ».` : "Aucune fiche pour l'instant : elles se créent à chaque vente."}</TableCell>
              </TableRow>
            )}
            {clients.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <Link href={`/${u.espace}/clients/${c.id}`} className="font-medium hover:underline">{c.nom}</Link>
                  {(c.telephone || c.email) && <div className="text-xs text-muted-foreground">{[c.telephone, c.email].filter(Boolean).join(" · ")}</div>}
                </TableCell>
                <TableCell className="text-right tabular-nums">{c.achats}</TableCell>
                <TableCell className="text-right tabular-nums">{euros(c.totalCents)}</TableCell>
                <TableCell className="text-sm">{dateCourte(c.dernierAchat)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
