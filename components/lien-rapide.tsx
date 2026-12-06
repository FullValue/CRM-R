"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ComponentProps } from "react";

/**
 * Lien qui précharge la page complète (données comprises) dès que l'intention
 * se manifeste : survol, focus clavier ou début de toucher. Le clic affiche
 * alors la page aussitôt, sans charger d'avance toutes les pages visibles
 * (ce qui saturerait la base à chaque ouverture du menu). Au survol, on attend
 * un court instant : balayer le menu de la souris ne lance aucun rendu.
 */
export function LienRapide({ onMouseEnter, onMouseLeave, onFocus, onTouchStart, ...props }: ComponentProps<typeof Link>) {
  const [intention, setIntention] = useState(false);
  const minuterie = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(minuterie.current), []);
  return (
    <Link
      {...props}
      prefetch={intention ? true : props.prefetch}
      onMouseEnter={(e) => {
        window.clearTimeout(minuterie.current);
        minuterie.current = window.setTimeout(() => setIntention(true), 80);
        onMouseEnter?.(e);
      }}
      onMouseLeave={(e) => { window.clearTimeout(minuterie.current); onMouseLeave?.(e); }}
      onFocus={(e) => { setIntention(true); onFocus?.(e); }}
      onTouchStart={(e) => { setIntention(true); onTouchStart?.(e); }}
    />
  );
}
