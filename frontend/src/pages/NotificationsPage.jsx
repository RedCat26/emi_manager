import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  AlertTriangle,
  AlertOctagon,
  CalendarClock,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';
import api, { getApiErrorMessage } from '../api/client';
import { formatCurrency, formatDate } from '../utils/format';
import { useToast } from '../context/ToastContext';

function AlertSection({ title, icon: Icon, badgeClass, items, emptyText, renderMeta }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className={`p-1.5 rounded-lg ${badgeClass}`}>
            <Icon className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        </div>
        <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${badgeClass}`}>
          {items.length}
        </span>
      </div>

      {items.length === 0 ? (
        <div className="px-5 py-8 text-center text-sm text-slate-500">{emptyText}</div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((item) => (
            <li key={`${title}-${item.id}`} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/customers/${item.customer_id}`}
                    className="font-semibold text-slate-900 hover:text-brand-600 text-sm"
                  >
                    {item.customer_name}
                  </Link>
                  <span className="text-xs text-slate-500">({item.customer_phone})</span>
                </div>
                <div className="text-xs text-slate-600 mt-0.5">
                  {item.device_name} • IMEI: <span className="font-mono">{item.imei}</span>
                </div>
                <div className="text-xs mt-1">{renderMeta(item)}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {item.whatsapp_url && (
                  <a
                    href={item.whatsapp_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                  </a>
                )}
                <Link
                  to={`/customers/${item.customer_id}`}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100"
                >
                  Open
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function NotificationsPage() {
  const { showToast } = useToast();
  const [daysAhead, setDaysAhead] = useState(7);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/notifications?daysAhead=${daysAhead}`);
      setData(res.data.data);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to load notifications'), 'error');
    } finally {
      setLoading(false);
    }
  }, [daysAhead, showToast]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Notifications &amp; Reminders</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Live alerts for due-today, overdue, bounced, and upcoming EMI installments with one-click WhatsApp reminders.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={daysAhead}
            onChange={(e) => setDaysAhead(Number(e.target.value))}
            className="text-sm bg-white border border-slate-300 rounded-lg px-3 py-2"
          >
            <option value={3}>Upcoming: Next 3 days</option>
            <option value={7}>Upcoming: Next 7 days</option>
            <option value={14}>Upcoming: Next 14 days</option>
            <option value={30}>Upcoming: Next 30 days</option>
          </select>
          <button
            onClick={loadNotifications}
            className="inline-flex items-center gap-2 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="py-16 text-center text-sm text-slate-500">Loading alerts...</div>
      ) : data ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <AlertSection
            title="Overdue EMIs"
            icon={AlertTriangle}
            badgeClass="bg-rose-50 text-rose-700"
            items={data.overdue}
            emptyText="Great! No overdue installments."
            renderMeta={(item) => (
              <span className="text-rose-700 font-medium">
                Inst #{item.installment_number} • Due {formatDate(item.due_date)} ({item.days_overdue} day(s) late) • Pending{' '}
                {formatCurrency(item.remaining_amount)}
              </span>
            )}
          />

          <AlertSection
            title="Unpaid EMI Bounces"
            icon={AlertOctagon}
            badgeClass="bg-orange-50 text-orange-700"
            items={data.bounces}
            emptyText="No unpaid bounce alerts."
            renderMeta={(item) => (
              <span className="text-orange-700 font-medium">
                Bounced {formatDate(item.bounce_date)} • {item.bounce_reason} • Outstanding{' '}
                {formatCurrency(item.outstanding_amount)}
              </span>
            )}
          />

          <AlertSection
            title="Due Today"
            icon={Bell}
            badgeClass="bg-amber-50 text-amber-700"
            items={data.dueToday}
            emptyText="No installments due today."
            renderMeta={(item) => (
              <span className="text-amber-700 font-medium">
                Inst #{item.installment_number} • Due Today ({formatDate(item.due_date)}) • Amount{' '}
                {formatCurrency(item.remaining_amount)}
              </span>
            )}
          />

          <AlertSection
            title={`Upcoming Reminders (Next ${daysAhead} Days)`}
            icon={CalendarClock}
            badgeClass="bg-blue-50 text-brand-700"
            items={data.upcoming}
            emptyText={`No upcoming EMIs in the next ${daysAhead} days.`}
            renderMeta={(item) => (
              <span className="text-brand-700 font-medium">
                Inst #{item.installment_number} • Due in {item.days_until_due} day(s) ({formatDate(item.due_date)}) •{' '}
                {formatCurrency(item.remaining_amount)}
              </span>
            )}
          />
        </div>
      ) : null}
    </div>
  );
}
