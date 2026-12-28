import React from 'react';
import { ShieldAlert, CheckCircle2 } from 'lucide-react';
import { formatCurrency } from '../utils/format';

export default function BounceSchedulePreview({
  fixedBounceAmount = 600,
  initialBounceAmount,
}) {
  const amt = Math.max(
    0,
    Number(initialBounceAmount !== undefined && initialBounceAmount !== '' ? initialBounceAmount : fixedBounceAmount)
  );

  return (
    <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50/50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-start gap-2.5">
        <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
          <ShieldAlert className="w-4 h-4" />
        </div>
        <div>
          <div className="text-xs font-bold text-rose-900">
            Fixed EMI Bounce Charge Policy: {formatCurrency(amt)} per overdue EMI
          </div>
          <p className="text-[11px] text-rose-800/80 mt-0.5">
            Charged once per unpaid overdue EMI installment. No 15-day recurring increase and no escalation by overdue days.
          </p>
        </div>
      </div>
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-rose-200 text-[11px] font-semibold text-emerald-700 shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5" /> Single charge / installment
      </div>
    </div>
  );
}
