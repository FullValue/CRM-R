"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CameraOffIcon, KeyboardIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { lireNumero } from "@/lib/fidelite/parcours";

/**
 * Lecture du QR code d'une carte par la caméra du téléphone, ou saisie du
 * numéro. L'image reste sur l'appareil : elle n'est ni envoyée ni gardée.
 */
export function LecteurCarte({ onLu, enCours = false }: { onLu: (numero: string) => void; enCours?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [etat, setEtat] = useState<"demarre" | "lit" | "refus" | "absente">("demarre");
  const [saisie, setSaisie] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const dernier = useRef<{ texte: string; le: number }>({ texte: "", le: 0 });

  const recevoir = useEffectEvent((texte: string) => {
    if (enCours) return;
    // Le même code reste devant la caméra : on ne le relit pas en boucle.
    if (dernier.current.texte === texte && Date.now() - dernier.current.le < 3000) return;
    dernier.current = { texte, le: Date.now() };
    const numero = lireNumero(texte);
    if (!numero) return setErreur("Ce QR code n'est pas une carte RDM.");
    setErreur(null);
    navigator.vibrate?.(30);
    onLu(numero);
  });

  useEffect(() => {
    let fini = false;
    let flux: MediaStream | null = null;
    let minuterie = 0;
    async function demarrer() {
      if (!navigator.mediaDevices?.getUserMedia) return setEtat("absente");
      const lecteur = import("jsqr");
      try {
        flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
      } catch (e) {
        if (!fini) setEtat(e instanceof DOMException && e.name === "NotAllowedError" ? "refus" : "absente");
        return;
      }
      const v = video.current;
      if (fini || !v) return flux.getTracks().forEach((t) => t.stop());
      v.srcObject = flux;
      await v.play().catch(() => undefined);
      const { default: jsQR } = await lecteur;
      if (fini) return;
      setEtat("lit");
      const toile = document.createElement("canvas");
      const ctx = toile.getContext("2d", { willReadFrequently: true });
      const lire = () => {
        if (fini) return;
        if (ctx && v.videoWidth) {
          const k = Math.min(1, 640 / v.videoWidth);
          toile.width = Math.round(v.videoWidth * k);
          toile.height = Math.round(v.videoHeight * k);
          ctx.drawImage(v, 0, 0, toile.width, toile.height);
          const image = ctx.getImageData(0, 0, toile.width, toile.height);
          const r = jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
          if (r?.data) recevoir(r.data);
        }
        minuterie = window.setTimeout(lire, 140);
      };
      lire();
    }
    void demarrer();
    return () => {
      fini = true;
      window.clearTimeout(minuterie);
      flux?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="space-y-4">
      <div className="fid-camera" data-etat={etat}>
        <video ref={video} muted playsInline aria-label="Image de la caméra" />
        {etat === "lit" && <span className="fid-viseur" aria-hidden="true"><i /></span>}
        {etat === "demarre" && <p><Spinner /> Ouverture de la caméra…</p>}
        {(etat === "refus" || etat === "absente") && (
          <p>
            <CameraOffIcon aria-hidden="true" />
            {etat === "refus" ? "Caméra bloquée : autorise-la dans les réglages du navigateur, ou tape le numéro ci-dessous." : "Aucune caméra ici : tape le numéro de la carte ci-dessous."}
          </p>
        )}
        {enCours && <p className="fid-camera-attente"><Spinner /> Lecture de la carte…</p>}
      </div>
      {erreur && <p role="alert" className="text-center text-sm text-destructive">{erreur}</p>}
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          // Le formulaire de vente peut être autour : ne pas le valider.
          e.stopPropagation();
          const numero = lireNumero(saisie);
          if (!numero) return setErreur("Numéro incomplet. Il est écrit sous le QR code : RDM-XXXX-XXXX.");
          setErreur(null);
          onLu(numero);
        }}
      >
        <div className="relative flex-1">
          <KeyboardIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={saisie} onChange={(e) => setSaisie(e.target.value)} className="h-11 pl-9 font-mono uppercase" placeholder="RDM-XXXX-XXXX" aria-label="Numéro de la carte" autoComplete="off" autoCapitalize="characters" />
        </div>
        <Button type="submit" variant="outline" className="h-11" disabled={enCours || !saisie.trim()}>Valider</Button>
      </form>
    </div>
  );
}
