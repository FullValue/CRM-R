import { NextResponse } from "next/server";
import { offreLivraison } from "@/lib/requetes/creneaux";
import { PLANIFICATION_LIVRAISONS } from "@/lib/mode";

/**
 * Créneaux publics pour le bouton WhatsApp du site Shopify (LIV-01).
 * Aucune donnée personnelle : villes, dates et plages horaires uniquement.
 */
export async function GET() {
  if (!PLANIFICATION_LIVRAISONS) return NextResponse.json({ erreur: "Livraisons indisponibles." }, { status: 404 });
  const offre = await offreLivraison();
  return NextResponse.json(
    { villes: offre.villes, whatsapp: offre.numero ? offre.numero.replace(/[^\d]/g, "") : null },
    { headers: { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" } },
  );
}
