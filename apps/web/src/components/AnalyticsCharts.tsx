'use client';

export function CardSectionHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-t-xl border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
      <div className="flex items-center gap-2.5">
        <span className="h-4 w-1 rounded-r-full bg-primary" />
        <div>
          <h3 className="font-heading text-sm font-semibold text-slate-900">{title}</h3>
          {subtitle && <p className="text-[11px] text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {right}
    </div>
  );
}

export function DotMatrixBarChart({
  items,
  heightDots = 7,
}: {
  items: Array<{ label: string; fullLabel?: string; value: number; highlight?: boolean }>;
  heightDots?: number;
}) {
  const maxVal = Math.max(1, ...items.map((i) => i.value));

  return (
    <div className="flex h-48 items-end justify-between gap-2 pt-4">
      {items.map((item, itemIdx) => {
        const activeDots =
          item.value === 0 ? 0 : Math.max(1, Math.round((item.value / maxVal) * heightDots));
        const tooltipAlignClass =
          items.length <= 1
            ? 'left-1/2 -translate-x-1/2'
            : itemIdx === 0
              ? 'left-0'
              : itemIdx === items.length - 1
                ? 'right-0'
                : 'left-1/2 -translate-x-1/2';
        return (
          <div
            key={`${item.label}-${itemIdx}`}
            className="group relative flex min-w-0 flex-1 flex-col items-center gap-1.5"
          >
            <div
              className={`pointer-events-none absolute bottom-full z-20 mb-1.5 hidden w-max max-w-[220px] rounded-lg border border-border bg-popover px-2.5 py-1.5 text-left text-[11px] text-popover-foreground shadow-md group-hover:block ${tooltipAlignClass}`}
            >
              <div className="break-words font-medium leading-snug">
                {item.fullLabel ?? item.label}
              </div>
              <div className="mt-0.5 font-semibold text-muted-foreground tabular-nums">
                {item.value.toLocaleString('id-ID')}
              </div>
            </div>
            <div className="flex flex-col-reverse gap-1">
              {Array.from({ length: heightDots }).map((_, dotIdx) => {
                const filled = dotIdx < activeDots;
                return (
                  <span
                    key={dotIdx}
                    className={`h-3 w-3 rounded-full transition-colors ${
                      filled
                        ? item.highlight
                          ? 'bg-primary'
                          : 'bg-sky-500/80 group-hover:bg-primary-hover'
                        : 'bg-slate-100'
                    }`}
                  />
                );
              })}
            </div>
            <span className="max-w-full truncate text-[10px] font-medium text-slate-500">
              {item.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function SegmentedDonutChart({
  totalLabel,
  totalValue,
  segments,
}: {
  totalLabel: string;
  totalValue: string | number;
  segments: Array<{ label: string; value: number; color: string; dotClass: string }>;
}) {
  const sum = Math.max(
    1,
    segments.reduce((acc, s) => acc + s.value, 0),
  );
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let offsetAcc = 0;

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative flex h-40 w-40 items-center justify-center">
        <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke="#F1F5F9"
            strokeWidth="16"
          />
          {segments.map((seg) => {
            const pct = seg.value / sum;
            const dash = pct * circumference;
            const strokeDasharray = `${Math.max(0, dash - 3)} ${circumference}`;
            const strokeDashoffset = -offsetAcc;
            offsetAcc += dash;
            if (seg.value <= 0) return null;
            return (
              <circle
                key={seg.label}
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth="16"
                strokeDasharray={strokeDasharray}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[11px] font-medium text-slate-500">{totalLabel}</span>
          <span className="font-heading text-lg font-bold text-slate-900 tabular-nums">
            {totalValue}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
        {segments.map((seg) => {
          const pct = Math.round((seg.value / sum) * 100);
          return (
            <div key={seg.label} className="flex items-center gap-1.5 text-slate-700">
              <span className={`h-2.5 w-2.5 rounded-sm ${seg.dotClass}`} />
              <span>{seg.label}</span>
              <span className="font-semibold text-slate-900 tabular-nums">{pct}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CompletionProgressPill({
  label,
  percentage,
  subtext,
}: {
  label: string;
  percentage: number;
  subtext: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(percentage)));
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <span className="font-heading text-3xl font-bold text-slate-900 tabular-nums">
          {clamped}%
        </span>
        <span className="text-xs font-medium text-slate-500">{label}</span>
      </div>
      <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-primary transition-all duration-300"
          style={{ width: `${clamped}%` }}
        />
      </div>
      <p className="text-xs text-slate-500">{subtext}</p>
    </div>
  );
}