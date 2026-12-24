import Link from "next/link";
import type { Metadata } from "next";
import { gererEnvoiAction, traiterFileAction } from "@/app/actions/fidelite";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { tableauNotifications } from "@/lib/requetes/fidelite";
import { CANAUX_MESSAGE, ESPACE_FIDELITE, estSegment, SEGMENTS, STATUTS_ENVOI } from "@/lib/fidelite/domaine";
import { horodatage } from "@/lib/dates";
import { EntetePage, Section } from "@/components/entete-page";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BoutonAction } from "@/components/fidelite/gestes";
import { Campagne, CarteScenario, DialogueScenario } from "@/components/fidelite/notifications";
import { Raccordements } from "@/components/fidelite/raccordements";

export const metadata: Metadata = { title: "Notifications" };

export default async function PageNotifications() {
  await exigerEspaceAdmin(ESPACE_FIDELITE);
  const t = await tableauNotifications();
  const sansPush = !t.raccordements.apple && !t.raccordements.google && !t.raccordements.email;
  return (
    <div className="space-y-8">
      <EntetePage titre="Notifications" description={sansPush ? "Pour l'instant, les messages s'affichent sur la carte du client. Ils arriveront sur son écran verrouillé une fois Apple et Google Wallet branchés." : "Les messages arrivent sur l'écran verrouillé du client et sur sa carte."} />
      <Raccordements r={t.raccordements} />
      <Section titre="Envoyer maintenant"><Campagne joignables={t.joignables} /></Section>
      <Section titre="Scénarios automatiques" description="Chaque scénario part tout seul après un événement du site ou du CRM." actions={<DialogueScenario />}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{t.scenarios.map((s) => <CarteScenario key={`${s.id}${s.actif}`} s={s} />)}</div>
      </Section>
      <Section titre="Messages à venir" actions={<BoutonAction variant="outline" size="sm" action={traiterFileAction}>Envoyer ce qui est dû</BoutonAction>}>
        <Card className="overflow-hidden p-0">
          <Table>
            <TableBody>
              {t.prevus.length === 0 && <TableRow><TableCell className="text-muted-foreground">Rien en attente.</TableCell></TableRow>}
              {t.prevus.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="whitespace-nowrap text-sm">{horodatage(e.prevuLe)}</TableCell>
                  <TableCell><Link href={`/fidelite/cartes/${e.carte.id}`} className="font-medium hover:underline">{e.carte.prenom} {e.carte.nom}</Link></TableCell>
                  <TableCell className="text-sm">{e.titre}</TableCell>
                  <TableCell className="text-right">
                    <BoutonAction variant="ghost" size="sm" action={gererEnvoiAction.bind(null, e.id, "envoyer")}>Envoyer</BoutonAction>
                    <BoutonAction variant="ghost" size="sm" action={gererEnvoiAction.bind(null, e.id, "annuler")}>Annuler</BoutonAction>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </Section>
      <Section titre="Historique">
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Client</TableHead><TableHead>Message</TableHead><TableHead>Reçu sur</TableHead></TableRow></TableHeader>
            <TableBody>
              {t.passes.length === 0 && <TableRow><TableCell colSpan={4} className="text-muted-foreground">Aucun message envoyé.</TableCell></TableRow>}
              {t.passes.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="whitespace-nowrap text-sm">{horodatage(e.envoyeLe ?? e.createdAt)}</TableCell>
                  <TableCell><Link href={`/fidelite/cartes/${e.carte.id}`} className="hover:underline">{e.carte.prenom} {e.carte.nom}</Link></TableCell>
                  <TableCell className="max-w-md whitespace-normal text-sm"><span className="font-medium">{e.titre}</span><p className="text-muted-foreground">{e.message}</p></TableCell>
                  <TableCell className="text-sm">{e.statut === "ENVOYE" ? (e.canaux ?? "").split(",").map((c) => CANAUX_MESSAGE[c] ?? c).join(", ") : <Badge variant="outline">{STATUTS_ENVOI[e.statut]}</Badge>}{e.erreur && <p className="text-xs text-destructive">{e.erreur}</p>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        {t.campagnes.length > 0 && <p className="text-sm text-muted-foreground">Dernier envoi groupé : « {t.campagnes[0].titre} », {estSegment(t.campagnes[0].segment) ? SEGMENTS[t.campagnes[0].segment].toLowerCase() : ""} ({t.campagnes[0].total}).</p>}
      </Section>
    </div>
  );
}
