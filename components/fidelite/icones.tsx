import { DropletIcon, FlameIcon, GiftIcon, SparklesIcon, SprayCanIcon, type LucideIcon } from "lucide-react";
import type { IconePalier } from "@/lib/fidelite/domaine";
import { cn } from "@/lib/utils";

export const ICONES: Record<IconePalier, LucideIcon> = { HUILE: DropletIcon, CIRE: FlameIcon, FLACON: SprayCanIcon, MYSTERE: SparklesIcon, CADEAU: GiftIcon };

export function IconeCadeau({ icone, className }: { icone: string; className?: string }) {
  const I = ICONES[icone as IconePalier] ?? GiftIcon;
  return <I aria-hidden="true" className={className} />;
}

/** Avancée vers les cadeaux : un repère par palier, à parts égales pour rester lisible. */
export function JaugePaliers({ points, paliers, className }: { points: number; paliers: { id?: string; points: number; libelle: string; icone: string }[]; className?: string }) {
  if (!paliers.length) return null;
  const n = paliers.length;
  const i = paliers.findIndex((p) => p.points > points);
  const debut = i > 0 ? paliers[i - 1].points : 0;
  const part = i < 0 ? 1 : (i + (points - debut) / (paliers[i].points - debut)) / n;
  return (
    <div className={cn("fid-jauge", className)} style={{ "--part": part, "--n": n } as React.CSSProperties} role="img" aria-label={`${points} points sur ${paliers[n - 1].points}`}>
      <span className="fid-jauge-fil"><i /></span>
      <ol>
        {paliers.map((p) => (
          <li key={p.points} data-atteint={p.points <= points || undefined}>
            <span><IconeCadeau icone={p.icone} /></span>
            <strong>{p.points}</strong>
          </li>
        ))}
      </ol>
    </div>
  );
}
