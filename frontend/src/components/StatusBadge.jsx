import React from 'react';

const STYLES = {
  Paid: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  Completed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  Active: 'bg-blue-50 text-blue-700 ring-blue-200',
  Pending: 'bg-amber-50 text-amber-700 ring-amber-200',
  Partial: 'bg-sky-50 text-sky-700 ring-sky-200',
  Overdue: 'bg-rose-50 text-rose-700 ring-rose-200',
  Waived: 'bg-slate-100 text-slate-600 ring-slate-200',
  Reversed: 'bg-purple-50 text-purple-700 ring-purple-200',
  Closed: 'bg-slate-100 text-slate-600 ring-slate-200',
};

export default function StatusBadge({ status, label }) {
  const cls = STYLES[status] || 'bg-slate-100 text-slate-700 ring-slate-200';
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ring-1 ring-inset ${cls}`}>
      {label || status || '—'}
    </span>
  );
}
