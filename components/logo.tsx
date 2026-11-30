import { cn } from "@/lib/utils";

/** Pictogramme du CRM : une goutte de parfum tracée comme un nœud de circuit. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("crm-logo", className)} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3.5c3 3.4 5 6.1 5 8.9a5 5 0 0 1-10 0c0-2.8 2-5.5 5-8.9Z" stroke="currentColor" strokeWidth="1.7" />
        <path d="M12 12.6v6.4M12 15.2l-2.4-1.6M12 15.2l2.4-1.6" stroke="currentColor" strokeWidth="1.4" opacity=".55" />
        <circle cx="12" cy="12.4" r="1.7" fill="var(--crm-bright)" />
      </svg>
    </span>
  );
}
