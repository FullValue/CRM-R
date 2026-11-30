"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

/**
 * Lien qui précharge la page complète (données comprises) dès que l'intention
 * se manifeste : survol, focus clavier ou début de toucher. Le clic affiche
 * alors la page aussitôt, sans charger d'avance toutes les pages visibles
 * (ce qui saturerait la base à chaque ouverture du menu).
 */
export function LienRapide({ onMouseEnter, onFocus, onTouchStart, ...props }: ComponentProps<typeof Link>) {
  const [intention, setIntention] = useState(false);
  return (
    <Link
      {...props}
      prefetch={intention ? true : props.prefetch}
      onMouseEnter={(e) => { setIntention(true); onMouseEnter?.(e); }}
      onFocus={(e) => { setIntention(true); onFocus?.(e); }}
      onTouchStart={(e) => { setIntention(true); onTouchStart?.(e); }}
    />
  );
}
