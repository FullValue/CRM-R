import Link from "next/link";
import { ArrowUpRightIcon, BellRingIcon } from "lucide-react";
import type { ArticleCamion } from "@/lib/requetes/camion";

/**
 * Bandeau d'alerte : articles bientôt en rupture dans le camion alors que le
 * dépôt peut les fournir. Rien n'est affiché quand le camion est bien fourni.
 */
export function AlerteCamion({ alertes, max = 6 }: { alertes: ArticleCamion[]; max?: number }) {
  if (alertes.length === 0) return null;
  const tries = [...alertes].sort((a, b) => a.camion - b.camion || a.reference.localeCompare(b.reference, "fr"));
  return (
    <section className="crm-alerte-camion" aria-labelledby="titre-alerte-camion">
      <header>
        <span aria-hidden="true"><BellRingIcon /></span>
        <div>
          <h2 id="titre-alerte-camion">{alertes.length} parfum{alertes.length > 1 ? "s" : ""} à recharger dans le camion</h2>
          <p>Bientôt en rupture à bord, encore disponible{alertes.length > 1 ? "s" : ""} au dépôt.</p>
        </div>
        <Link href="/pm/camion" className="crm-alerte-camion-lien">Charger <ArrowUpRightIcon aria-hidden="true" /></Link>
      </header>
      <ul>
        {tries.slice(0, max).map((a) => (
          <li key={a.id} data-niveau={a.niveau}>
            <strong>{a.reference}</strong>
            <small>{a.format}</small>
            <span><b>{a.camion}</b> à bord · {a.depot} au dépôt</span>
          </li>
        ))}
        {tries.length > max && <li className="crm-alerte-camion-plus"><Link href="/pm/camion">+ {tries.length - max} autre(s)</Link></li>}
      </ul>
    </section>
  );
}
