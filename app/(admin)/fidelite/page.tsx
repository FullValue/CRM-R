import Link from "next/link";
import type { Metadata } from "next";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { tableauFidelite } from "@/lib/requetes/fidelite";
import { ESPACE_FIDELITE } from "@/lib/fidelite/domaine";
import { afficherTelephone } from "@/lib/fidelite/parcours";
import { nombre } from "@/lib/argent";
import { dateCourte, dateParis } from "@/lib/dates";
import { EntetePage } from "@/components/entete-page";
import { BarreFiltres } from "@/components/filtres";
import { Indicateur } from "@/components/indicateur";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AjouterPoints, CreerCarte } from "@/components/fidelite/cartes";
import { AlerteAcces, Raccordements } from "@/components/fidelite/raccordements";

export const metadata: Metadata = { title: "Carte de fidélité" };

export default async function PageFidelite({ searchParams }: { searchParams: Promise<{ q?: string; etat?: string }> }) {
  await exigerEspaceAdmin(ESPACE_FIDELITE);
  const { q, etat } = await searchParams;
  const t = await tableauFidelite(q, etat);
  return (
    <div className="space-y-6">
      <EntetePage titre="Carte de fidélité" description="Les clients inscrits, leurs points et les cadeaux qui les attendent." actions={<CreerCarte />} />
      <AlerteAcces bloque={t.raccordements.bloque} />
      <div className="crm-kpi-grid">
        <Indicateur titre="Cartes" vedette valeur={nombre(t.total)} detail={`${nombre(t.nouvelles)} ces 30 derniers jours`} />
        <Indicateur titre="Points gagnés" valeur={nombre(t.points30)} detail="ces 30 derniers jours" />
        <Indicateur titre="Cadeaux à remettre" valeur={nombre(t.aRemettre)} detail="débloqués, pas encore donnés" lien="/fidelite?etat=cadeau" />
        <Indicateur titre="Cadeaux remis" valeur={nombre(t.cadeauxRemis)} detail="depuis le début" />
      </div>
      <Raccordements r={t.raccordements} whatsapp={!!t.programme.lienWhatsapp} />
      <BarreFiltres
        recherche={{ placeholder: "Nom, téléphone, e-mail ou numéro" }}
        selects={[{ nom: "etat", libelle: "Cartes", defaut: "toutes", options: [
          { valeur: "toutes", libelle: "Toutes les cartes" }, { valeur: "cadeau", libelle: "Cadeau à remettre" }, { valeur: "wallet", libelle: "Dans un Wallet" }, { valeur: "sans", libelle: "Sans point" },
        ] }]}
      />
      <Card className="overflow-hidden p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Client</TableHead>
              <TableHead>Coordonnées</TableHead>
              <TableHead className="text-right">Points</TableHead>
              <TableHead>Prochain cadeau</TableHead>
              <TableHead>Carte</TableHead>
              <TableHead>Inscription</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.lignes.length === 0 && (
              <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">{t.total ? "Aucune carte ne correspond." : "Aucune carte pour l'instant. Les inscriptions du site arrivent ici aussitôt."}</TableCell></TableRow>
            )}
            {t.lignes.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <Link href={`/fidelite/cartes/${c.id}`} className="font-medium hover:underline">{c.nom}</Link>
                  <div className="font-mono text-xs text-muted-foreground">{c.numero}</div>
                </TableCell>
                <TableCell className="text-sm">{afficherTelephone(c.telephone)}<div className="text-xs text-muted-foreground">{c.email}</div></TableCell>
                <TableCell className="font-semibold tabular-nums">
                  <div className="flex items-center justify-end gap-3">
                    <span className="text-right">{nombre(c.points)}{c.tour > 1 && <span className="block text-xs font-normal text-muted-foreground">tour {c.tour}</span>}</span>
                    <AjouterPoints compact id={c.id} nom={c.nom} solde={c.points} disabled={c.statut !== "ACTIVE"} />
                  </div>
                </TableCell>
                <TableCell className="text-sm">
                  {c.cadeaux.length > 0 ? <Badge>{c.cadeaux.length > 1 ? `${c.cadeaux.length} cadeaux à remettre` : c.cadeaux[0]}</Badge> : c.prochain ? <>{c.prochain.libelle}<div className="text-xs text-muted-foreground">encore {nombre(c.prochain.manquants)} points</div></> : "—"}
                </TableCell>
                <TableCell>
                  <span className="flex flex-wrap gap-1">
                    {c.statut !== "ACTIVE" && <Badge variant="destructive">Bloquée</Badge>}
                    <Badge variant="secondary">{c.wallet ? `${c.wallet} Wallet` : "Page web"}</Badge>
                    {c.whatsapp && <Badge variant="outline">WhatsApp</Badge>}
                  </span>
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm">{dateCourte(dateParis(c.creeeLe))}<div className="text-xs text-muted-foreground">{c.source === "SITE" ? "site" : "CRM"}</div></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
