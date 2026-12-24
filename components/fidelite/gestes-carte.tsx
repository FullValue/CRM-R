"use client";

import { useState, useTransition } from "react";
import { MessageCircleIcon, WalletCardsIcon } from "lucide-react";

type Etat = "pret" | "demo" | "absent";
type Props = { jeton: string; wallets: { apple: Etat; google: Etat }; ajouter: { apple: string; google: string }; whatsapp: string | null; accordInitial: boolean; children: React.ReactNode };

/** Boutons de la page publique : Wallet, chaîne WhatsApp, choix de recevoir ou non les offres. */
export function GestesCarte({ jeton, wallets, ajouter, whatsapp, accordInitial, children }: Props) {
  const [accord, setAccord] = useState(accordInitial);
  const [note, setNote] = useState("");
  const [enCours, demarrer] = useTransition();
  const envoyer = (type: string, plus: Record<string, unknown> = {}) =>
    fetch("/api/public/fidelite/evenement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jeton, type, ...plus }), keepalive: true });

  const wallet = (type: "apple" | "google", nom: string) =>
    wallets[type] !== "absent" && (
      <a href={ajouter[type]} onClick={(e) => { if (wallets[type] === "demo") { e.preventDefault(); setNote(`Aperçu : la carte partira dans ${nom} dès que le compte sera raccordé.`); } }}>
        <WalletCardsIcon aria-hidden="true" />Ajouter à {nom}
      </a>
    );

  return (
    <>
      <div className="carte-rdm-actions">
        {wallet("apple", "Apple Wallet")}
        {wallet("google", "Google Wallet")}
        {whatsapp && <a data-whatsapp href={whatsapp} target="_blank" rel="noopener" onClick={() => void envoyer("whatsapp").catch(() => {})}><MessageCircleIcon aria-hidden="true" />Rejoindre la chaîne WhatsApp</a>}
      </div>
      {note && <p className="carte-rdm-note" role="status">{note}</p>}
      {children}
      <button
        type="button"
        className="carte-rdm-accord"
        disabled={enCours}
        onClick={() => demarrer(async () => {
          const r = await envoyer("messages", { accord: !accord }).catch(() => null);
          if (r?.ok) setAccord(!accord); else setNote("Ton choix n'a pas été enregistré. Réessaie dans un instant.");
        })}
      >
        {accord ? "Ne plus recevoir les offres" : "Recevoir les offres et nouveautés"}
      </button>
    </>
  );
}
