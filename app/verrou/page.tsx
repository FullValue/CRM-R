import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LockKeyholeIcon } from "lucide-react";
import { exigerUtilisateur } from "@/lib/auth/acces";
import { estDeverrouille, estZonePin, LISTE_ZONES_PIN, ZONES_PIN, type ZonePin } from "@/lib/auth/pin";
import { Logo } from "@/components/logo";
import { FormulairePin } from "./formulaire";

export const metadata: Metadata = { title: "Code PIN" };

/** Saisie du code PIN d'une partie du CRM (direction ou espace). */
export default async function PageVerrou({ searchParams }: { searchParams: Promise<{ zone?: string }> }) {
  const u = await exigerUtilisateur();
  if (u.role !== "ADMIN") redirect("/vendeur");
  const { zone } = await searchParams;
  if (!estZonePin(zone)) redirect("/tableau-de-bord");
  if (await estDeverrouille(zone, u.id)) redirect(ZONES_PIN[zone].accueil);
  // Autres parties accessibles à ce compte, pour changer de destination.
  const autres = LISTE_ZONES_PIN.filter((z): z is ZonePin => z !== zone && (z === "direction" || u.espaces.includes(z)));

  return (
    <main className="crm-auth">
      <div className="crm-login">
        <section className="crm-login-art" aria-label="CRM centralisé">
          <div className="crm-brand"><Logo />CRM centralisé</div>
        </section>
        <section className="crm-login-form" aria-labelledby="titre-verrou">
          <div>
            <h1 id="titre-verrou" className="flex items-center gap-2"><LockKeyholeIcon className="size-6" aria-hidden="true" />{ZONES_PIN[zone].nom}</h1>
            <p>Saisissez le code PIN de cette partie. Il sera redemandé si vous passez à une autre partie.</p>
          </div>
          <FormulairePin zone={zone} />
          {autres.length > 0 && (
            <nav aria-label="Autres parties" className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span>Aller plutôt vers :</span>
              {autres.map((z) => <Link key={z} href={ZONES_PIN[z].accueil} className="underline-offset-4 hover:underline">{ZONES_PIN[z].nom}</Link>)}
            </nav>
          )}
          <form action="/deconnexion" method="post">
            <button type="submit" className="text-sm text-muted-foreground underline-offset-4 hover:underline">Se déconnecter</button>
          </form>
        </section>
      </div>
    </main>
  );
}
