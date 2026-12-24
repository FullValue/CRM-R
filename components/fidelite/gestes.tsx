"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CopyIcon } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { Resultat } from "@/lib/services/resultat";

/** Bouton qui lance une action serveur, avec confirmation si `confirmer` est donné. */
export function BoutonAction({ action, children, confirmer, redirection, ...props }: {
  action: () => Promise<Resultat>;
  confirmer?: { titre: string; texte: string; bouton: string };
  redirection?: string;
} & Omit<React.ComponentProps<typeof Button>, "onClick">) {
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  const lancer = () =>
    demarrer(async () => {
      const r = await action();
      if (!r.ok) return void toast.error(r.message);
      toast.success(r.message ?? "C'est fait.");
      if (redirection) router.push(redirection);
    });
  if (!confirmer) return <Button {...props} disabled={enCours || props.disabled} onClick={lancer}>{enCours && <Spinner />}{children}</Button>;
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild><Button {...props} disabled={enCours || props.disabled}>{enCours && <Spinner />}{children}</Button></AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{confirmer.titre}</AlertDialogTitle>
          <AlertDialogDescription>{confirmer.texte}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Annuler</AlertDialogCancel>
          <AlertDialogAction onClick={lancer}>{confirmer.bouton}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function CopierLien({ lien }: { lien: string }) {
  return (
    <Button
      variant="outline"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(lien);
          toast.success("Lien copié.");
        } catch {
          toast.error("Copie impossible ici. Ouvre la carte puis copie son adresse.");
        }
      }}
    >
      <CopyIcon /> Copier le lien
    </Button>
  );
}

/** Aperçu d'une notification telle qu'elle arrive sur l'écran verrouillé. */
export function ApercuNotif({ titre, message }: { titre: string; message: string }) {
  return (
    <div className="fid-notif">
      <i className="fid-notif-icone" aria-hidden="true" />
      <span><strong>{titre || "Titre"}</strong>{message || "Ton message apparaît ici."}</span>
    </div>
  );
}
