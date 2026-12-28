import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  Smartphone,
  FileSpreadsheet,
  CheckCircle2,
  Clock,
  AlertTriangle,
  AlertOctagon,
  TrendingDown,
  RefreshCw,
  ArrowUpRight,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import api, { getApiErrorMessage } from '../api/client';
import { formatCurrency } from '../utils/format';
import { useToast } from '../context/ToastContext';

function KpiCard({ title, value, subtitle, icon: Icon, accent, to }) {
  const card = (
    <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs hover:shadow-md transition flex flex-col justify-between h-full">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums truncate">{value}</div>
        </div>
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${accent}`}>
          <Icon className="w-5 h-5" />
        </div>
      </div>
      {subtitle && (
        <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-slate-100 text-xs text-slate-500">
          <span>{subtitle}</span>
          {to && <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />}
        </div>
      )}
    </div>
  );
  return to ? <Link to={to}>{card}</Link> : card;
}

export default function DashboardPage() {
  const { showToast } = useToast();
  const [stats, setStats] = useState(null);
  const [charts, setCharts] = useState(null);
  const [months, setMonths] = useState(6);
  const [overdueMinDays, setOverdueMinDays] = useState(15);
  const [overdueCustomers, setOverdueCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadOverdueBucket = async (minDays = overdueMinDays) => {
    try {
      const res = await api.get(`/dashboard/overdue-customers?minDays=${minDays}`);
      setOverdueCustomers(res.data.data || []);
    } catch {
      setOverdueCustomers([]);
    }
  };

  const loadData = async (range = months) => {
    setLoading(true);
    setError('');
    try {
      const [sumRes, chartRes, ovRes] = await Promise.all([
        api.get('/dashboard/statistics'),
        api.get(`/dashboard/monthly-collections?months=${range}`),
        api.get(`/dashboard/overdue-customers?minDays=${overdueMinDays}`),
      ]);
      setStats(sumRes.data.data);
      setCharts(chartRes.data.data);
      setOverdueCustomers(ovRes.data.data || []);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Unable to load dashboard statistics from PostgreSQL.');
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverdueBucket(overdueMinDays);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overdueMinDays]);

  useEffect(() => {
    loadData(months);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [months]);

  if (loading && !stats) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500 text-sm">
        <RefreshCw className="w-5 h-5 animate-spin mr-2" /> Loading dashboard metrics...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Admin Dashboard</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Live PostgreSQL analytics. Bounce charges and recovery payments are tracked separately from regular EMIs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={months}
            onChange={(e) => setMonths(Number(e.target.value))}
            className="text-sm bg-white border border-slate-300 rounded-lg px-3 py-2"
          >
            <option value={6}>Last 6 Months</option>
            <option value={12}>Last 12 Months</option>
          </select>
          <button
            onClick={() => loadData(months)}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-4 text-sm">{error}</div>
      )}

      {stats && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <KpiCard
              title="Total Customers"
              value={stats.totalCustomers}
              subtitle="Registered customer profiles"
              icon={Users}
              accent="bg-blue-50 text-brand-600"
              to="/customers"
            />
            <KpiCard
              title="Total Devices"
              value={stats.totalDevices}
              subtitle="Unique IMEI-registered devices"
              icon={Smartphone}
              accent="bg-indigo-50 text-indigo-600"
              to="/customers"
            />
            <KpiCard
              title="Total EMI Accounts"
              value={stats.totalEmiAccounts}
              subtitle={`${stats.paidInstallmentsCount} paid / ${stats.pendingInstallmentsCount + stats.overdueInstallmentsCount} open inst.`}
              icon={FileSpreadsheet}
              accent="bg-slate-100 text-slate-700"
              to="/emis"
            />
            <KpiCard
              title="Total EMI Collected"
              value={formatCurrency(stats.totalEmiCollected)}
              subtitle={`This month: ${formatCurrency(stats.currentMonthCollected)}`}
              icon={CheckCircle2}
              accent="bg-emerald-50 text-emerald-600"
              to="/emis"
            />
            <KpiCard
              title="Total Pending EMI"
              value={formatCurrency(stats.totalPendingEmi)}
              subtitle={`${stats.upcomingDue7dCount} due in next 7 days`}
              icon={Clock}
              accent="bg-amber-50 text-amber-600"
              to="/emis"
            />
            <KpiCard
              title="Total Overdue EMI"
              value={formatCurrency(stats.totalOverdueEmi)}
              subtitle={`${stats.overdueInstallmentsCount} overdue installment(s)`}
              icon={AlertTriangle}
              accent="bg-rose-50 text-rose-600"
              to="/notifications"
            />
            <KpiCard
              title="Total Bounce Amount"
              value={formatCurrency(stats.totalBounceAmount)}
              subtitle={`${stats.totalBounceCount} bounce(s) • Collected: ${formatCurrency(stats.totalBounceCollected)}`}
              icon={AlertOctagon}
              accent="bg-orange-50 text-orange-600"
              to="/bounces"
            />
            <KpiCard
              title="Total Pending Bounce Amount"
              value={formatCurrency(stats.totalPendingBounceAmount)}
              subtitle={`${stats.pendingBounceCount} unpaid • ${stats.repeatBounceCustomers} repeat customer(s)`}
              icon={TrendingDown}
              accent="bg-red-50 text-red-600"
              to="/bounces"
            />
          </div>

          {/* Overdue Aging Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase text-rose-700">Total Overdue Customers</div>
              <div className="text-2xl font-bold text-rose-900 mt-1">{stats.totalOverdueCustomers}</div>
              <div className="text-[11px] text-rose-600 mt-0.5">{stats.overdueInstallmentsCount} overdue installment(s)</div>
            </div>
            <div className="bg-orange-50/70 border border-orange-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase text-orange-700">Overdue &gt; 15 Days</div>
              <div className="text-2xl font-bold text-orange-900 mt-1">{stats.customersOverdue15Plus}</div>
              <div className="text-[11px] text-orange-600 mt-0.5">Eligible for initial bounce</div>
            </div>
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase text-amber-700">Overdue &gt; 30 Days</div>
              <div className="text-2xl font-bold text-amber-900 mt-1">{stats.customersOverdue30Plus}</div>
              <div className="text-[11px] text-amber-600 mt-0.5">Repeat interval charges active</div>
            </div>
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase text-emerald-700">Total Bounce Collected</div>
              <div className="text-2xl font-bold text-emerald-900 mt-1 tabular-nums">{formatCurrency(stats.totalBounceCollected)}</div>
              <div className="text-[11px] text-emerald-600 mt-0.5">Total charges: {formatCurrency(stats.totalBounceAmount)}</div>
            </div>
          </div>

          {/* Overdue Aging Filter Panel */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Overdue Customers by Aging</h3>
                <p className="text-xs text-slate-500">Filter customers exceeding bounce charge interval milestones</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { days: 15, label: '15 Days Overdue', count: stats.customersOverdue15Plus },
                  { days: 30, label: '30 Days Overdue', count: stats.customersOverdue30Plus },
                  { days: 45, label: '45 Days Overdue', count: stats.customersOverdue45Plus },
                  { days: 60, label: '60+ Days Overdue', count: stats.customersOverdue60Plus },
                ].map((b) => (
                  <button
                    key={b.days}
                    type="button"
                    onClick={() => setOverdueMinDays(b.days)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                      overdueMinDays === b.days
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {b.label} ({b.count})
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Customer</th>
                    <th className="px-4 py-2.5 text-left">Device / IMEI</th>
                    <th className="px-4 py-2.5 text-right">Max Overdue Days</th>
                    <th className="px-4 py-2.5 text-right">Late Inst.</th>
                    <th className="px-4 py-2.5 text-right">Pending EMI</th>
                    <th className="px-4 py-2.5 text-right">Pending Bounce</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overdueCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500 text-xs">
                        No customers overdue by {overdueMinDays}+ days.
                      </td>
                    </tr>
                  ) : (
                    overdueCustomers.map((c) => (
                      <tr key={c.customer_id} className="hover:bg-rose-50/30">
                        <td className="px-4 py-2.5">
                          <Link to={`/customers/${c.customer_id}`} className="font-semibold text-slate-900 hover:text-brand-600">
                            {c.customer_name}
                          </Link>
                          <div className="text-[11px] text-slate-500">{c.customer_code} • {c.phone}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div>{c.device_name}</div>
                          <div className="font-mono text-[11px] text-slate-500">{c.imei}</div>
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold text-rose-600">{c.max_overdue_days} days</td>
                        <td className="px-4 py-2.5 text-right">{c.overdue_installments}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatCurrency(c.pending_emi)}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-orange-700 tabular-nums">{formatCurrency(c.pending_bounce)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {charts && (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
                <div className="mb-4">
                  <h3 className="text-base font-semibold text-slate-900">Monthly EMI Collection</h3>
                  <p className="text-xs text-slate-500">Scheduled due vs actual regular EMI collections</p>
                </div>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={charts.monthlyEmiCollection}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748b' }} />
                      <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
                      <Tooltip formatter={(val) => formatCurrency(val)} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="expected" name="Expected Due" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="collected" name="Collected EMI" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
                <div className="mb-4">
                  <h3 className="text-base font-semibold text-slate-900">Monthly Bounce Report</h3>
                  <p className="text-xs text-slate-500">Total bounce charges vs unpaid bounce balance</p>
                </div>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={charts.monthlyBounceReport}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748b' }} />
                      <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
                      <Tooltip formatter={(val) => formatCurrency(val)} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Line type="monotone" dataKey="totalAmount" name="Total Bounce Charges" stroke="#f97316" strokeWidth={2.5} dot={{ r: 4 }} />
                      <Line type="monotone" dataKey="pendingAmount" name="Pending Bounce" stroke="#ef4444" strokeWidth={2.5} dot={{ r: 4 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
                <div className="mb-4">
                  <h3 className="text-base font-semibold text-slate-900">Paid vs Pending EMI</h3>
                  <p className="text-xs text-slate-500">Portfolio breakdown of scheduled EMI amounts</p>
                </div>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={charts.paidVsPending.filter((d) => d.value > 0)}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={65}
                        outerRadius={105}
                        paddingAngle={3}
                      >
                        {charts.paidVsPending
                          .filter((d) => d.value > 0)
                          .map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                      </Pie>
                      <Tooltip formatter={(val) => formatCurrency(val)} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
                <div className="mb-4">
                  <h3 className="text-base font-semibold text-slate-900">Monthly Revenue Statistics</h3>
                  <p className="text-xs text-slate-500">Financed device sales value vs total cash inflow (down payments + EMI)</p>
                </div>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={charts.monthlyRevenueStatistics}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748b' }} />
                      <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
                      <Tooltip formatter={(val) => formatCurrency(val)} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Area type="monotone" dataKey="deviceSales" name="Device Sales Value" stroke="#6366f1" fill="#e0e7ff" strokeWidth={2} />
                      <Area type="monotone" dataKey="cashInflow" name="Cash Inflow" stroke="#10b981" fill="#d1fae5" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {charts?.paymentMethodBreakdown?.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
              <h3 className="text-base font-semibold text-slate-900 mb-3">Regular EMI Collection by Payment Method</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {charts.paymentMethodBreakdown.map((m) => (
                  <div key={m.method} className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                    <div className="text-xs font-medium text-slate-500">{m.method}</div>
                    <div className="text-base font-bold text-slate-900 mt-1 tabular-nums">{formatCurrency(m.total)}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{m.count} txn(s)</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
