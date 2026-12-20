export function DashboardKpiSkeleton() {
  return (
    <div className="space-y-4">
      {/* Filter bar skeleton */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center gap-2">
          <div className="h-8 w-52 animate-pulse rounded-lg bg-slate-100" />
          <div className="h-8 w-44 animate-pulse rounded-lg bg-slate-100" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-7 w-28 animate-pulse rounded-full bg-slate-100" />
          <div className="h-8 w-24 animate-pulse rounded-lg bg-slate-100" />
        </div>
      </div>

      {/* 6 KPI cards skeleton */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="h-4 w-1 animate-pulse rounded-r-full bg-slate-200" />
                <div className="h-3.5 w-28 animate-pulse rounded bg-slate-200" />
              </div>
              <div className="h-8 w-8 animate-pulse rounded-lg bg-slate-100" />
            </div>
            <div className="mt-3.5 flex items-baseline justify-between">
              <div className="h-7 w-24 animate-pulse rounded bg-slate-200" />
              <div className="h-5 w-14 animate-pulse rounded-full bg-slate-100" />
            </div>
            <div className="mt-2 h-3 w-44 animate-pulse rounded bg-slate-100" />
          </div>
        ))}
      </div>

      {/* AI Bot status strip skeleton */}
      <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white px-5 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center gap-3">
          <div className="h-4 w-32 animate-pulse rounded bg-slate-200" />
          <div className="h-5 w-20 animate-pulse rounded-full bg-slate-100" />
          <div className="h-5 w-20 animate-pulse rounded-full bg-slate-100" />
          <div className="h-5 w-20 animate-pulse rounded-full bg-slate-100" />
        </div>
        <div className="h-4 w-24 animate-pulse rounded bg-slate-100" />
      </div>
    </div>
  );
}

export function DashboardOperationalSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {[0, 1].map((col) => (
        <div
          key={col}
          className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-6"
        >
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
            <div className="space-y-1.5">
              <div className="h-4 w-40 animate-pulse rounded bg-slate-200" />
              <div className="h-3 w-52 animate-pulse rounded bg-slate-100" />
            </div>
            <div className="h-5 w-24 animate-pulse rounded-full bg-slate-100" />
          </div>
          <div className="divide-y divide-slate-100 p-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between py-3">
                <div className="flex items-center gap-3">
                  <div className="h-9 w-9 animate-pulse rounded-full bg-slate-100" />
                  <div className="space-y-1.5">
                    <div className="h-3.5 w-32 animate-pulse rounded bg-slate-200" />
                    <div className="h-3 w-24 animate-pulse rounded bg-slate-100" />
                  </div>
                </div>
                <div className="h-6 w-20 animate-pulse rounded-full bg-slate-100" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function DashboardAnalyticsSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-6">
          <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
            <div className="h-4 w-48 animate-pulse rounded bg-slate-200" />
          </div>
          <div className="flex h-56 items-end justify-between gap-3 p-5">
            {Array.from({ length: 7 }).map((_, idx) => (
              <div
                key={idx}
                className="flex-1 animate-pulse rounded-t bg-slate-100"
                style={{ height: `${30 + ((idx * 17) % 60)}%` }}
              />
            ))}
          </div>
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-3">
          <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
            <div className="h-4 w-36 animate-pulse rounded bg-slate-200" />
          </div>
          <div className="flex h-56 items-center justify-center p-5">
            <div className="h-36 w-36 animate-pulse rounded-full border-[14px] border-slate-100" />
          </div>
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-3">
          <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
            <div className="h-4 w-36 animate-pulse rounded bg-slate-200" />
          </div>
          <div className="space-y-3 p-5">
            <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
            <div className="h-9 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-9 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-9 animate-pulse rounded-lg bg-slate-100" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-4">
          <div className="mb-4 h-4 w-32 animate-pulse rounded bg-slate-200" />
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="h-12 animate-pulse rounded-lg bg-slate-100" />
            ))}
          </div>
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-8">
          <div className="border-b border-slate-100 px-6 py-4">
            <div className="h-4 w-44 animate-pulse rounded bg-slate-200" />
          </div>
          <div className="divide-y divide-slate-100 px-6 py-2">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between py-3.5">
                <div className="h-3.5 w-36 animate-pulse rounded bg-slate-200" />
                <div className="h-2 w-28 animate-pulse rounded-full bg-slate-100" />
                <div className="h-5 w-20 animate-pulse rounded-full bg-slate-100" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
