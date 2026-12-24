import type { Metadata, Viewport } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { vueParJeton } from "@/lib/fidelite/public";
import { nombre } from "@/lib/argent";
import { dateCourte, dateParis } from "@/lib/dates";
import { GestesCarte } from "@/components/fidelite/gestes-carte";
import { IconeCadeau } from "@/components/fidelite/icones";
import "./carte.css";

export const metadata: Metadata = {
  title: { absolute: "Ma carte RDM" },
  description: "Tes points et tes cadeaux RDM Parfumerie.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  icons: { icon: "/fidelite/logo-wallet.png", apple: "/fidelite/logo-wallet.png" },
  appleWebApp: { capable: true, title: "Carte RDM", statusBarStyle: "default" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff", viewportFit: "cover" };

/** Carte du client : lien secret reçu par e-mail ou gardé dans le Wallet. Ne montre ni téléphone ni e-mail. */
export default async function PageCarte({ params }: { params: Promise<{ jeton: string }> }) {
  const c = await vueParJeton((await params).jeton);
  if (!c) notFound();
  const jeton = c.lien.split("/").pop()!;
  return (
    <main className="carte-rdm">
      <section className="carte-rdm-pass fid-client">
        <header>
          <Image src="/fidelite/logo-blanc.png" alt="RDM Parfumerie" width={955} height={508} priority />
          <p><strong>{nombre(c.points)}</strong>point{c.points > 1 ? "s" : ""}</p>
        </header>
        {/* Dessins produits par le CRM (lib/fidelite/bande.ts et objets.ts), sans texte saisi. */}
        <div className="carte-rdm-route" role="img" aria-label={`${nombre(c.points)} points sur la route des cadeaux`} dangerouslySetInnerHTML={{ __html: c.route }} />
        <h1>{c.prochain ? <><span>Prochain cadeau</span>{c.prochain.libelle}</> : <><span>{c.prenom}</span>Tous les cadeaux débloqués</>}</h1>
        {c.prochain && <p className="carte-rdm-reste">{c.prenom}, encore {nombre(c.prochain.manquants)} point{c.prochain.manquants > 1 ? "s" : ""}.</p>}
        <div className="carte-rdm-qr">
          {/* eslint-disable-next-line @next/next/no-img-element -- QR en data URI, rien à optimiser */}
          <img src={c.qr} alt={`QR code de ta carte ${c.numero}`} width={190} height={190} />
          <span>{c.numero}</span>
        </div>
      </section>
      {c.active && <a className="carte-rdm-site" href={c.site}>Voir mes points sur le site</a>}
      {!c.active && <p className="carte-rdm-note">Cette carte est bloquée. Écris-nous pour la réactiver.</p>}
      {c.cadeaux.map((g, i) => (
        <p key={i} className="carte-rdm-cadeau"><IconeCadeau icone={g.icone} /><span><b>{g.libelle}</b>Montre ta carte au fourgon pour le récupérer.</span></p>
      ))}
      <GestesCarte jeton={jeton} wallets={c.wallets} ajouter={c.ajouter} whatsapp={c.whatsapp} accordInitial={c.accordMessages}>
        {c.messages.length > 0 && (
          <section>
            <h2>Tes messages</h2>
            <ul className="carte-rdm-liste">{c.messages.map((m, i) => <li key={i}><div><b>{m.titre}</b><span>{m.message}</span></div></li>)}</ul>
          </section>
        )}
        <section>
          <h2>Tes cadeaux</h2>
          <ul className="carte-rdm-liste">
            {c.paliers.map((p) => (
              <li key={p.points} data-atteint={p.atteint || undefined}><i dangerouslySetInnerHTML={{ __html: p.dessin }} /><div><b>{p.libelle}</b>{p.description && <span>{p.description}</span>}</div><em>{nombre(p.points)} pts</em></li>
            ))}
          </ul>
        </section>
        {c.historique.length > 0 && (
          <section>
            <h2>Tes points</h2>
            <ul className="carte-rdm-liste">{c.historique.map((h, i) => <li key={i}><div><b>{h.libelle}</b><span>{dateCourte(dateParis(new Date(h.le)))}</span></div><em>{h.points > 0 ? "+" : ""}{nombre(h.points)}</em></li>)}</ul>
          </section>
        )}
      </GestesCarte>
    </main>
  );
}
