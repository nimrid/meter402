interface Meter402MarkProps {
  className?: string;
  size?: number;
}

/**
 * Meter402 brand mark:
 * Architectural "M" escrow cradle crossed by the double clearing rails of
 * Nigerian Naira (₦) and Stellar settlement, with an amber settlement node
 * in the central valley representing verified utility delivery.
 */
export function Meter402Mark({ className = 'h-9 w-9', size }: Meter402MarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 40 40"
      width={size}
      height={size}
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="m402-bg" x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0E7052" />
          <stop offset="100%" stopColor="#073F2E" />
        </linearGradient>
      </defs>

      {/* Deep emerald squircle container */}
      <rect width="40" height="40" rx="10.5" fill="url(#m402-bg)" />
      <rect
        x="0.5"
        y="0.5"
        width="39"
        height="39"
        rx="10"
        stroke="#F7F6F2"
        strokeOpacity="0.14"
        strokeWidth="1"
      />

      {/* Architectural M monogram (escrow cradle + meter legs) */}
      <path
        d="M10.5 29V11.5L20 21.25L29.5 11.5V29"
        stroke="#F7F6F2"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Double horizontal Naira (₦) / Stellar clearing rails */}
      <path
        d="M7.5 18.25H32.5"
        stroke="#F7F6F2"
        strokeOpacity="0.92"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M7.5 22.75H32.5"
        stroke="#F7F6F2"
        strokeOpacity="0.92"
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {/* Amber-gold settlement pulse node in the escrow valley */}
      <circle cx="20" cy="12.25" r="2.6" fill="#F2B84B" />
    </svg>
  );
}

interface Meter402BrandProps {
  size?: 'sm' | 'md';
}

export function Meter402Brand({ size = 'md' }: Meter402BrandProps) {
  const iconClass = size === 'sm' ? 'h-8 w-8' : 'h-9 w-9';
  return (
    <span className="inline-flex items-center gap-2.5">
      <Meter402Mark className={`${iconClass} shrink-0 shadow-sm rounded-[10.5px]`} />
      <span className="inline-flex items-baseline gap-0.5 leading-none">
        <span className="font-display text-[25px] tracking-tight text-[var(--ink)]">Meter</span>
        <span className="font-mono-tech text-[15px] font-bold tracking-tight text-[var(--emerald)]">
          402
        </span>
      </span>
    </span>
  );
}

