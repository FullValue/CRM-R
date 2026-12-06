import { SEUIL_STOCK_FAIBLE } from "@/lib/domaine";
/** « 50 ml » reste « 50 ml » ; un format sans unité (« 50 ») prend « ml ». */
function libelleCourt(libelle: string) {
  const t = libelle.trim();
  return /^\d+([.,]\d+)?$/.test(t) ? `${t} ml` : t.replace(/\s*ml$/i, " ml");
}

/**
 * Stock en un coup d'œil : une barre par format, le nombre de pièces restantes
 * au-dessus et le format en dessous. La hauteur est relative au format le
 * mieux fourni ; la couleur signale la rupture (rouge) et le stock faible (orange).
 */
export function BarresStock({
  formats,
  seuilFaible = SEUIL_STOCK_FAIBLE,
  className,
}: {
  formats: { id: string; libelle: string; quantite: number }[];
  seuilFaible?: number;
  className?: string;
}) {
  if (formats.length === 0) return null;
  const max = Math.max(...formats.map((f) => f.quantite), 1);
  const resume = formats.map((f) => `${f.libelle} : ${Math.max(f.quantite, 0)}`).join(", ");
  return (
    <div className={`crm-barres-stock${className ? ` ${className}` : ""}`} role="img" aria-label={`Stock par format — ${resume}`}>
      {formats.map((f) => {
        const q = Math.max(f.quantite, 0);
        const niveau = q <= 0 ? "rupture" : q <= seuilFaible ? "faible" : "ok";
        return (
          <span key={f.id} data-niveau={niveau} style={{ "--h": q <= 0 ? 0 : Math.max(0.12, q / max) } as React.CSSProperties}>
            <b>{q}</b>
            <i aria-hidden="true" />
            <small title={f.libelle}>{libelleCourt(f.libelle)}</small>
          </span>
        );
      })}
    </div>
  );
}
