"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { deverrouiller } from "@/app/actions/pin";

export function FormulairePin({ zone }: { zone: string }) {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  const envoyer = (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    fd.set("pin", pin);
    demarrer(async () => {
      const r = await deverrouiller(zone, fd);
      if (r.ok && r.donnees) router.replace(r.donnees.accueil);
      else if (!r.ok) { setErreur(r.message); setPin(""); }
    });
  };

  return (
    <form onSubmit={envoyer} className="grid gap-3">
      <label htmlFor="pin" className="text-sm font-medium">Code PIN</label>
      <Input
        id="pin"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        autoFocus
        maxLength={8}
        value={pin}
        onChange={(e) => { setErreur(null); setPin(e.target.value.replace(/[^\d]/g, "")); }}
        aria-invalid={!!erreur || undefined}
        aria-describedby={erreur ? "pin-erreur" : undefined}
        className="h-12 text-center text-2xl tracking-[0.5em] tabular-nums"
      />
      {erreur && <p id="pin-erreur" role="alert" className="text-sm text-destructive">{erreur}</p>}
      <Button type="submit" size="lg" disabled={enCours || pin.length < 4}>
        {enCours && <Spinner />} Déverrouiller
      </Button>
    </form>
  );
}
