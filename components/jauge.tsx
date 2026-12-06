import { euros } from "@/lib/argent";
import { cn } from "@/lib/utils";

/** Jauge de remplissage d'un amortissement ou d'un testeur. */
/** `unites` : la jauge compte des unités (écoulement d'un lot), pas des euros. */
export function Jauge({ couvertCents, totalCents, libelle, compacte, unites, className }: { couvertCents: number; totalCents: number; libelle: string; compacte?: boolean; unites?: boolean; className?: string }) {
  const taux = totalCents > 0 ? Math.min(1, couvertCents / totalCents) : 1;
  const pct = Math.round(taux * 100);
  const plein = taux >= 1;
  return (
    <div className={cn("crm-jauge", className)} data-plein={plein || undefined} data-compacte={compacte || undefined}>
      <div
        className="crm-jauge-piste"
        role="meter"
        aria-label={libelle}
        aria-valuemin={0}
        aria-valuemax={totalCents}
        aria-valuenow={Math.min(couvertCents, totalCents)}
        aria-valuetext={unites ? `${pct} % : ${couvertCents} sur ${totalCents} unité(s)` : `${pct} % : ${euros(couvertCents)} sur ${euros(totalCents)}`}
      >
        <span style={{ width: `${pct}%` }} />
      </div>
      {!compacte && (
        <div className="crm-jauge-legende">
          <strong>{pct} %</strong>
          <span>
            {euros(Math.min(couvertCents, totalCents))} / {euros(totalCents)}
            {!plein && <> · reste {euros(totalCents - couvertCents)}</>}
          </span>
        </div>
      )}
    </div>
  );
}
