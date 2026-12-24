import type { Metadata } from "next";
import { retirerPalierAction } from "@/app/actions/fidelite";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { programmeFidelite } from "@/lib/fidelite/cartes";
import { etatCommandesSite } from "@/lib/fidelite/commandes-site";
import { etatRaccordements } from "@/lib/fidelite/config";
import { ESPACE_FIDELITE } from "@/lib/fidelite/domaine";
import { trier } from "@/lib/fidelite/parcours";
import { nombre } from "@/lib/argent";
import { EntetePage, Section } from "@/components/entete-page";
import { Card } from "@/components/ui/card";
import { EditerPalier } from "@/components/fidelite/cartes";
import { BoutonAction } from "@/components/fidelite/gestes";
import { IconeCadeau } from "@/components/fidelite/icones";
import { AlerteAcces, Raccordements } from "@/components/fidelite/raccordements";
import { ReglagesProgramme } from "@/components/fidelite/reglages";

export const metadata: Metadata = { title: "Points et cadeaux" };

export default async function PageReglages() {
  await exigerEspaceAdmin(ESPACE_FIDELITE);
  const p = await programmeFidelite();
  const r = etatRaccordements();
  const site = await etatCommandesSite();
  const paliers = trier(p.paliers.filter((x) => x.actif));
  return (
    <div className="space-y-8">
      <EntetePage titre="Points et cadeaux" description="Ce que gagne un client, et ce que le site affiche." />
      <AlerteAcces bloque={r.bloque} />
      <Section titre="Paliers" description={`Au dernier palier, le client repart pour un nouveau tour avec ses points en plus.`} actions={<EditerPalier />}>
        <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {paliers.map((x) => (
            <li key={x.id}>
              <Card className="h-full gap-3 p-5">
                <span className="crm-table-icon"><IconeCadeau icone={x.icone} /></span>
                <p className="text-3xl font-semibold tracking-tight tabular-nums">{nombre(x.points)} <span className="text-sm font-normal text-muted-foreground">points</span></p>
                <p className="font-medium">{x.libelle}</p>
                {x.description && <p className="text-sm text-muted-foreground">{x.description}</p>}
                <div className="mt-auto flex flex-wrap items-center gap-1">
                  <EditerPalier key={`${x.points}${x.libelle}${x.icone}${x.description}`} p={x} />
                  <BoutonAction variant="ghost" size="sm" action={retirerPalierAction.bind(null, x.id)} confirmer={{ titre: "Retirer ce palier ?", texte: "Il disparaît du site et des cartes. Les clients qui l'ont déjà gagné gardent leur cadeau.", bouton: "Retirer" }}>Retirer</BoutonAction>
                </div>
              </Card>
            </li>
          ))}
        </ol>
      </Section>
      <Section titre="Programme et site"><ReglagesProgramme key={p.updatedAt.toISOString()} p={p} /></Section>
      <Section titre="Raccordements" description="Les clés se posent dans les variables du serveur, jamais dans cet écran."><div className="space-y-3">
        <Raccordements r={r} commandes={!!site?.ok} whatsapp={!!p.lienWhatsapp} />
        {!site?.ok && <p className="max-w-prose text-sm text-muted-foreground">Commandes du site : l&apos;app Shopify « CRM RDM » doit avoir le droit <code>read_orders</code>. Dès qu&apos;il est accordé, les commandes déjà passées sont rattrapées et le panier affiche la carte.{site && ` Dernier essai : ${site.message}`}</p>}
        {site?.ok && site.message && <p className="text-sm text-muted-foreground">Commandes du site : {site.message}</p>}
      </div></Section>
    </div>
  );
}
