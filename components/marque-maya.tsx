/**
 * Monogramme « M » de Maison Maya (repris de maisonmayaparis.fr), redessiné
 * en vectoriel : deux arches concentriques par jambage, trait en currentColor
 * pour suivre la couleur de l'espace et le thème sombre.
 */
export function MarqueMaya({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="62 62 388 228" fill="none" stroke="currentColor" strokeLinecap="butt" className={className} aria-hidden="true" {...props} style={{ strokeWidth: 17, ...props.style }}>
      <path d="M80 80a190 190 0 0 1 190 190" />
      <path d="M88 270V135a135 135 0 0 1 135 135" />
      <path d="M432 80a190 190 0 0 0-176 118" />
      <path d="M424 270V135a135 135 0 0 0-135 135" />
    </svg>
  );
}
