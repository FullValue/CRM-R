"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CopyIcon, KeyRoundIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { BoutonEnvoi, Formulaire } from "@/components/formulaire";
import { ChampCase, ChampSelect } from "@/components/champs";
import { BoutonAction } from "@/components/fidelite/gestes";
import { couperCleAction, creerCleAction } from "@/app/actions/agent";

/** Message à envoyer tel quel à Muse pour qu'il se branche. */
const message = (c: { adresse: string; jeton: string }) =>
  `Crée un connecteur personnalisé vers mon CRM. C'est un serveur MCP distant (HTTP streamable) : ${c.adresse}\nAuthentification : en-tête « Authorization: Bearer ${c.jeton} ». Range cette clé dans tes identifiants sécurisés et ne la répète jamais.\nSi tu ne peux pas envoyer d'en-tête, utilise cette adresse : ${c.adresse}?key=${c.jeton}\nQuand c'est branché, appelle tableau_de_bord et montre-moi le résultat. Respecte toujours les instructions du serveur : aucune écriture sans me montrer le récapitulatif et attendre mon « oui ».`;

export function CreerCle({ personnes }: { personnes: { id: string; nom: string }[] }) {
  const [ouvert, setOuvert] = useState(false);
  const [cle, setCle] = useState<{ nom: string; adresse: string; jeton: string } | null>(null);
  return (
    <Dialog open={ouvert} onOpenChange={(o) => { setOuvert(o); if (!o) setCle(null); }}>
      <DialogTrigger asChild><Button><KeyRoundIcon /> Connecter une Muse</Button></DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        {cle ? (
          <>
            <DialogHeader>
              <DialogTitle>{cle.nom} est prête</DialogTitle>
              <DialogDescription>Copiez ce message et envoyez-le à cette Muse. La clé ne sera plus jamais affichée ; elle donne accès à tout le CRM, ne la partagez à personne d&apos;autre.</DialogDescription>
            </DialogHeader>
            <pre className="max-h-64 overflow-auto rounded-xl bg-[var(--crm-fill)] p-3 text-xs break-all whitespace-pre-wrap">{message(cle)}</pre>
            <DialogFooter>
              <Button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(message(cle));
                    toast.success("Message copié.");
                  } catch {
                    toast.error("Copie impossible ici : sélectionnez le texte à la main.");
                  }
                }}
              >
                <CopyIcon /> Copier le message
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Connecter une Muse</DialogTitle>
              <DialogDescription>Une clé par personne. Si elle en avait déjà une, l&apos;ancienne est coupée.</DialogDescription>
            </DialogHeader>
            <Formulaire action={creerCleAction} className="space-y-4" surSucces={(r) => { if (r.ok && r.donnees) setCle(r.donnees); }}>
              <ChampSelect nom="titulaireId" libelle="À qui est cette Muse ?" options={personnes.map((p) => ({ valeur: p.id, libelle: p.nom }))} />
              <ChampCase nom="campagnes" libelle="Peut lancer des campagnes de fidélité" aide="Un message à tout un groupe de clients, une fois par jour au plus." />
              <DialogFooter><BoutonEnvoi>Créer la clé</BoutonEnvoi></DialogFooter>
            </Formulaire>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function CouperCle({ id, nom }: { id: string; nom: string }) {
  return (
    <BoutonAction variant="outline" size="sm" className="text-destructive" action={() => couperCleAction(id)} confirmer={{ titre: `Couper la clé de ${nom} ?`, texte: "Cette Muse perd aussitôt l'accès au CRM. Ce qu'elle a déjà enregistré reste.", bouton: "Couper la clé" }}>
      Couper
    </BoutonAction>
  );
}
