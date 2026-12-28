import React from 'react';
import { formatCurrency, formatDate } from '../utils/format';

function addDaysISO(dateStr, days) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Number(days)));
  return dt.toISOString().slice(0, 10);
}

export default function BounceSchedulePreview({
  dueDate,
  initialBounceAmount = 100,
  additionalBounceAmount = 100,
  intervalDays = 15,
  maximumBounceAmount = '',
  periods = 4,
}) {
  const initAmt = Math.max(0, Number(initialBounceAmount || 0));
  const addAmt = Math.max(0, Number(additionalBounceAmount || 0));
  const interval = Math.max(1, Number(intervalDays || 15));
  const hasMax = maximumBounceAmount !== '' && maximumBounceAmount !== null && maximumBounceAmount !== undefined;
  const cap = hasMax ? Math.max(0, Number(maximumBounceAmount)) : null;

  const rows = [
    { period: 0, overdueDays: 0, date: dueDate, prev: 0, charge: 0, total: 0 },
  ];

  let running = 0;
  for (let p = 1; p <= periods; p += 1) {
    const raw = p === 1 ? initAmt : addAmt;
    let charge = raw;
    if (cap !== null) {
      charge = Math.min(charge, Math.max(0, cap - running));
    }
    charge = Math.round(charge * 100) / 100;
    const total = Math.round((running + charge) * 100) / 100;
    const overdueDays = p * interval;
    rows.push({
      period: p,
      overdueDays,
      date: addDaysISO(dueDate, overdueDays),
      prev: running,
      charge,
      total,
    });
    running = total;
  }

  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/70 overflow-hidden">
      <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 text-[11px] font-semibold text-slate-700 flex items-center justify-between">
        <span>Automatic Bounce Calculation Preview (per unpaid installment)</span>
        {cap !== null && <span className="text-brand-700">Capped at {formatCurrency(cap)}</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[11px]">
          <thead className="text-slate-500 border-b border-slate-200 bg-white">
            <tr>
              <th className="px-3 py-1.5 text-left">{dueDate ? 'Charge Date' : 'Stage'}</th>
              <th className="px-3 py-1.5 text-right">Overdue Days</th>
              <th className="px-3 py-1.5 text-right">Previous Amount</th>
              <th className="px-3 py-1.5 text-right">New Charge</th>
              <th className="px-3 py-1.5 text-right">Total Bounce</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {rows.map((r) => (
              <tr key={r.period} className={r.period === 0 ? 'text-slate-500' : ''}>
                <td className="px-3 py-1.5 whitespace-nowrap">
                  {r.date ? formatDate(r.date) : r.period === 0 ? 'Due Date' : `Interval #${r.period}`}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">{r.overdueDays}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{formatCurrency(r.prev)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums font-medium text-orange-700">{formatCurrency(r.charge)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums font-bold text-slate-900">{formatCurrency(r.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
