'use client';

import { KANBAN_STAGES, type DealItem } from '../types';

interface SalesPipelineTabProps {
  deals: DealItem[];
  onMoveStage: (dealId: string, stage: string) => void;
}

export function SalesPipelineTab({ deals, onMoveStage }: SalesPipelineTabProps) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3 xl:grid-cols-5">
      {KANBAN_STAGES.map((stage) => {
        const stageDeals = deals.filter((d) => d.stage === stage.id);
        const stageTotal = stageDeals.reduce((sum, d) => sum + (d.valueAmount || 0), 0);
        return (
          <div
            key={stage.id}
            className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                {stage.label}
              </h3>
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold tabular-nums text-blue-700">
                {stageDeals.length}
              </span>
            </div>
            <div className="mb-3 text-[11px] font-semibold tabular-nums text-slate-500">
              Rp {stageTotal.toLocaleString('id-ID')}
            </div>
            <div className="space-y-3">
              {stageDeals.map((d) => (
                <div
                  key={d.id}
                  className="rounded-lg border border-slate-100 bg-slate-50 p-3"
                >
                  <div className="text-sm font-semibold text-slate-900">{d.title}</div>
                  <div className="text-xs text-slate-500">{d.contactName || d.contactPhone}</div>
                  <div className="mt-1 text-xs font-semibold tabular-nums text-emerald-700">
                    Rp {d.valueAmount.toLocaleString('id-ID')}
                  </div>
                  <select
                    value={d.stage}
                    onChange={(e) => onMoveStage(d.id, e.target.value)}
                    className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                  >
                    {KANBAN_STAGES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
