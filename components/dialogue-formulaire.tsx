"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Slot } from "radix-ui";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { BoutonEnvoi, Formulaire } from "@/components/formulaire";
import type { Resultat } from "@/lib/services/resultat";

/** Dialogue contenant un formulaire d'action serveur ; se ferme après succès. */
export function DialogueFormulaire<T>({
  declencheur,
  titre,
  description,
  action,
  children,
  libelleEnvoi = "Enregistrer",
  varianteEnvoi,
  redirection,
  large,
}: {
  declencheur: React.ReactNode;
  titre: string;
  description?: React.ReactNode;
  action: (fd: FormData) => Promise<Resultat<T>>;
  children: React.ReactNode;
  libelleEnvoi?: string;
  varianteEnvoi?: React.ComponentProps<typeof Button>["variant"];
  redirection?: (r: Resultat<T>) => string | null;
  large?: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  // Le dialogue n'est monté qu'au premier clic : un tableau de plusieurs
  // centaines de lignes n'hydrate pas autant de dialogues à l'ouverture.
  const [monte, setMonte] = useState(false);
  const router = useRouter();
  if (!monte) {
    return (
      <Slot.Root aria-haspopup="dialog" onClick={() => { setMonte(true); setOuvert(true); }}>
        {declencheur}
      </Slot.Root>
    );
  }
  return (
    <Dialog open={ouvert} onOpenChange={setOuvert}>
      <DialogTrigger asChild>{declencheur}</DialogTrigger>
      <DialogContent className={large ? "sm:max-w-2xl" : "sm:max-w-lg"} {...(!description && { "aria-describedby": undefined })}>
        <DialogHeader>
          <DialogTitle>{titre}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <Formulaire
          action={action}
          className="space-y-4"
          surSucces={(r) => {
            setOuvert(false);
            // L'action a déjà invalidé les écrans (revalidatePath) : sa réponse
            // contient la page à jour, inutile de la redemander au serveur.
            const cible = redirection?.(r);
            if (cible) router.push(cible);
          }}
        >
          <div className="max-h-[65vh] space-y-4 overflow-y-auto px-0.5">{children}</div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Annuler
              </Button>
            </DialogClose>
            <BoutonEnvoi variant={varianteEnvoi}>{libelleEnvoi}</BoutonEnvoi>
          </DialogFooter>
        </Formulaire>
      </DialogContent>
    </Dialog>
  );
}
