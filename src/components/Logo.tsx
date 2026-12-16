export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden>
        <rect width="32" height="32" rx="8" fill="#ffffff" fillOpacity=".08" />
        <circle cx="14" cy="14" r="7" fill="none" stroke="#fff" strokeWidth="3" />
        <path d="M19 19l6 6" stroke="#ff5a36" strokeWidth="3.5" strokeLinecap="round" />
      </svg>
      <span className="font-display text-[19px] font-bold tracking-tight">StoreScope</span>
    </span>
  );
}
