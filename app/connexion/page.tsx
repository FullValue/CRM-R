import { NomMarque } from "@/components/mot-marque";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { utilisateurCourant } from "@/lib/auth/acces";
import { ESPACES, LISTE_ESPACES } from "@/lib/domaine";
import { PALETTES_DEFAUT } from "@/lib/palettes";
import { Logo } from "@/components/logo";
import { codeProvisoire } from "@/lib/auth/code-provisoire";
import { FormulaireCode, FormulaireConnexion } from "./formulaire";

export const metadata: Metadata = { title: "Connexion" };

export default async function PageConnexion({ searchParams }: { searchParams: Promise<{ avec?: string }> }) {
  const u = await utilisateurCourant();
  if (u) redirect(u.role === "VENDEUR" ? "/vendeur" : "/tableau-de-bord");
  const acces = codeProvisoire();
  const parCode = acces !== null && (await searchParams).avec !== "mot-de-passe";
  return (
    <main className="crm-auth">
      <div className="crm-login">
        <section className="crm-login-art" aria-label="CRM centralisé">
          <div className="crm-brand"><Logo />CRM centralisé</div>
          <ul className="crm-login-brands">
            {LISTE_ESPACES.map((espace) => (
              <li key={espace}><i className="crm-palette-dot" data-palette={PALETTES_DEFAUT[espace]} aria-hidden="true" /><NomMarque nom={ESPACES[espace].nom} /></li>
            ))}
          </ul>
        </section>
        <section className="crm-login-form" aria-labelledby="titre-connexion">
          <div>
            <h1 id="titre-connexion">Connexion</h1>
            <p>{parCode ? `Entre ton code. Le mot de passe revient le ${acces.fin.toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Paris" })}.` : "Utilisez le compte fourni par votre administrateur."}</p>
          </div>
          {parCode ? <FormulaireCode /> : <FormulaireConnexion />}
          {acces && <Link href={parCode ? "/connexion?avec=mot-de-passe" : "/connexion"} className="text-sm underline underline-offset-4">{parCode ? "Entrer avec le mot de passe" : "Entrer avec le code"}</Link>}
        </section>
      </div>
    </main>
  );
}
