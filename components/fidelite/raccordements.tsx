import { CheckIcon, CircleDashedIcon, TriangleAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

type R = { apple: boolean; google: boolean; email: boolean; bloque: boolean };

/** Ce qui est branché et ce qui manque pour que les messages arrivent sur le téléphone. */
export function Raccordements({ r, whatsapp, commandes }: { r: R; whatsapp?: boolean; commandes?: boolean }) {
  const liste = [
    { nom: "Page de la carte", ok: true },
    { nom: "Apple Wallet", ok: r.apple },
    { nom: "Google Wallet", ok: r.google },
    { nom: "E-mail", ok: r.email },
    ...(commandes === undefined ? [] : [{ nom: "Commandes du site", ok: commandes }]),
    ...(whatsapp === undefined ? [] : [{ nom: "Chaîne WhatsApp", ok: whatsapp }]),
  ];
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Raccordements">
      {liste.map((x) => (
        <li key={x.nom} className="inline-flex items-center gap-1.5 rounded-full bg-[var(--crm-carte)] px-3 py-1.5 text-sm shadow-[var(--crm-ombre)]">
          {x.ok ? <CheckIcon className="size-4 text-emerald-600" aria-hidden="true" /> : <CircleDashedIcon className="size-4 text-muted-foreground" aria-hidden="true" />}
          {x.nom}<span className="text-muted-foreground">{x.ok ? "branché" : "à brancher"}</span>
        </li>
      ))}
    </ul>
  );
}

export function AlerteAcces({ bloque }: { bloque: boolean }) {
  if (!bloque) return null;
  return (
    <Alert variant="destructive">
      <TriangleAlertIcon />
      <AlertTitle>Inscriptions fermées : le CRM est ouvert sans connexion</AlertTitle>
      <AlertDescription>Noms, téléphones et e-mails des clients seraient lisibles par n&apos;importe qui. Remets la connexion du CRM en service : les inscriptions du site s&apos;ouvriront aussitôt.</AlertDescription>
    </Alert>
  );
}
