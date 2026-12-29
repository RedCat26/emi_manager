import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  CreditCard,
  AlertOctagon,
  MessageCircle,
  RefreshCw,
  Play,
  Ban,
  Undo2,
} from 'lucide-react';
import api, { getApiErrorMessage } from '../api/client';
import { formatCurrency, formatDate, todayISO } from '../utils/format';
import StatusBadge from '../components/StatusBadge';
import Modal from '../components/Modal';
import ConfirmDialog from '../components/ConfirmDialog';
import Pagination from '../components/Pagination';
import { useToast } from '../context/ToastContext';

const EMPTY_BOUNCE = {
  emiAccountId: '',
  emiDueDate: todayISO(),
  bounceDate: todayISO(),
  bounceAmount: '600',
  penaltyAmount: '0',
  bounceReason: 'Fixed EMI bounce charge',
  status: 'Pending',
  notes: '',
};

export default function BouncesPage() {
  const { showToast } = useToast();
  const [tab, setTab] = useState('records'); // records | repeat | payments
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [page, setPage] = useState(1);
  const [runningAuto, setRunningAuto] = useState(false);
  const [actionTarget, setActionTarget] = useState(null); // { mode: 'waive' | 'reverse', row }
  const [actionReason, setActionReason] = useState('');

  const [bounces, setBounces] = useState([]);
  const [summary, setSummary] = useState(null);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });
  const [repeatCustomers, setRepeatCustomers] = useState([]);
  const [bouncePayments, setBouncePayments] = useState([]);
  const [emiAccounts, setEmiAccounts] = useState([]);
  const [fixedBounceAmount, setFixedBounceAmount] = useState(600);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_BOUNCE);
  const [saving, setSaving] = useState(false);

  const [payModal, setPayModal] = useState(null);
  const [payForm, setPayForm] = useState({
    amount: '',
    paymentDate: todayISO(),
    paymentMethod: 'UPI',
    transactionReference: '',
    notes: '',
  });
  const [savingPay, setSavingPay] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'records') {
        const res = await api.get('/bounces', {
          params: { search: search.trim(), status: statusFilter, source: sourceFilter, page, limit: 20 },
        });
        setBounces(res.data.data.items);
        setSummary(res.data.data.summary);
        setPagination(res.data.data.pagination);
      } else if (tab === 'repeat') {
        const res = await api.get('/bounces/repeat-customers');
        setRepeatCustomers(res.data.data);
      } else {
        const res = await api.get('/bounces/payments', { params: { search: search.trim() } });
        setBouncePayments(res.data.data);
      }
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to load bounce data'), 'error');
    } finally {
      setLoading(false);
    }
  }, [tab, search, statusFilter, sourceFilter, page, showToast]);

  useEffect(() => {
    api
      .get('/bounces/settings')
      .then((res) => {
        const amt = Number(res.data?.data?.fixedBounceAmount);
        if (Number.isFinite(amt) && amt >= 0) setFixedBounceAmount(amt);
      })
      .catch(() => { });
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openAddModal = async () => {
    try {
      const res = await api.get('/emi/accounts');
      setEmiAccounts(res.data.data);
    } catch {
      setEmiAccounts([]);
    }
    setEditing(null);
    setForm({
      ...EMPTY_BOUNCE,
      bounceAmount: String(fixedBounceAmount),
      bounceDate: todayISO(),
      emiDueDate: todayISO(),
    });
    setModalOpen(true);
  };

  const openEditModal = (row) => {
    setEditing(row);
    setForm({
      emiAccountId: String(row.emi_account_id),
      emiDueDate: String(row.emi_due_date).slice(0, 10),
      bounceDate: String(row.bounce_date).slice(0, 10),
      bounceAmount: String(row.bounce_amount),
      penaltyAmount: String(row.penalty_amount),
      bounceReason: row.bounce_reason,
      status: row.status,
      notes: row.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/bounces/${editing.id}`, {
          emiDueDate: form.emiDueDate,
          bounceDate: form.bounceDate,
          bounceAmount: Number(form.bounceAmount),
          penaltyAmount: Number(form.penaltyAmount || 0),
          bounceReason: form.bounceReason,
          status: form.status,
          notes: form.notes || null,
        });
        showToast('Bounce record updated');
      } else {
        await api.post('/bounces', {
          emiAccountId: form.emiAccountId,
          emiDueDate: form.emiDueDate,
          bounceDate: form.bounceDate,
          bounceAmount: Number(form.bounceAmount),
          penaltyAmount: Number(form.penaltyAmount || 0),
          bounceReason: form.bounceReason,
          status: form.status === 'Waived' ? 'Waived' : 'Pending',
          notes: form.notes || null,
        });
        showToast('EMI bounce recorded (kept separate from regular EMI totals)');
      }
      setModalOpen(false);
      loadData();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to save bounce record'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const openPayModal = (row) => {
    setPayModal(row);
    setPayForm({
      amount: Number(row.outstanding_amount || 0).toFixed(2),
      paymentDate: todayISO(),
      paymentMethod: 'UPI',
      transactionReference: '',
      notes: '',
    });
  };

  const handleBouncePayment = async (e) => {
    e.preventDefault();
    setSavingPay(true);
    try {
      await api.post(`/bounces/${payModal.id}/payments`, {
        amount: Number(payForm.amount),
        paymentDate: payForm.paymentDate,
        paymentMethod: payForm.paymentMethod,
        transactionReference: payForm.transactionReference || null,
        notes: payForm.notes || null,
      });
      showToast('Bounce recovery payment recorded separately from EMI collections');
      setPayModal(null);
      loadData();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to record bounce payment'), 'error');
    } finally {
      setSavingPay(false);
    }
  };

  const handleRunAutoCalc = async () => {
    setRunningAuto(true);
    try {
      const res = await api.post('/bounces/run-auto-calculation', {});
      showToast(res.data.message);
      loadData();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Auto-calculation failed'), 'error');
    } finally {
      setRunningAuto(false);
    }
  };

  const handleConfirmAction = async (e) => {
    e.preventDefault();
    if (!actionTarget) return;
    try {
      const endpoint = actionTarget.mode === 'waive' ? 'waive' : 'reverse';
      await api.post(`/bounces/${actionTarget.row.id}/${endpoint}`, { reason: actionReason });
      showToast(actionTarget.mode === 'waive' ? 'Bounce charge waived' : 'Bounce charge reversed');
      setActionTarget(null);
      setActionReason('');
      loadData();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Action failed'), 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/bounces/${deleteTarget.id}`);
      showToast('Bounce record deleted');
      setDeleteTarget(null);
      loadData();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to delete bounce'), 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">EMI Bounce Management</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Fixed bounce charge of <strong className="text-rose-700">{formatCurrency(fixedBounceAmount)}</strong> per overdue EMI installment — one charge per installment, no recurring increase.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={loadData}
            className="p-2 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={handleRunAutoCalc}
            disabled={runningAuto}
            className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold px-3.5 py-2.5 rounded-lg shadow-sm transition disabled:opacity-60"
            title="Idempotent cron check: adds overdue charges for completed intervals without duplicating"
          >
            <Play className="w-3.5 h-3.5" /> {runningAuto ? 'Running...' : 'Run Auto-Charge'}
          </button>
          <button
            onClick={openAddModal}
            className="inline-flex items-center gap-2 bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-sm transition"
          >
            <Plus className="w-4 h-4" /> Add Bounce Record
          </button>
        </div>
      </div>

      {/* Bounce KPI strip */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-semibold uppercase text-slate-500">Total Bounce Charges</div>
            <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">{formatCurrency(summary.total_bounce_amount)}</div>
            <div className="text-[11px] text-slate-400">Base {formatCurrency(summary.total_bounce_base)} + Penalty {formatCurrency(summary.total_penalty)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-semibold uppercase text-emerald-600">Bounce Collected</div>
            <div className="text-xl font-bold text-emerald-700 mt-1 tabular-nums">{formatCurrency(summary.total_bounce_paid)}</div>
            <div className="text-[11px] text-slate-400">Tracked separately from EMI</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-semibold uppercase text-rose-600">Unpaid Bounce Pending</div>
            <div className="text-xl font-bold text-rose-700 mt-1 tabular-nums">{formatCurrency(summary.total_bounce_pending)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-semibold uppercase text-slate-500">Waived Charges</div>
            <div className="text-xl font-bold text-slate-700 mt-1 tabular-nums">{formatCurrency(summary.total_bounce_waived)}</div>
            <div className="text-[11px] text-slate-400">{summary.total_bounces} total record(s)</div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 border-b border-slate-200">
          <div className="flex gap-2">
            {[
              { key: 'records', label: 'Bounce Records' },
              { key: 'repeat', label: 'Repeat Bounce Customers' },
              { key: 'payments', label: 'Bounce Payment History' },
            ].map((t) => (
              <button
                key={t.key}
                onClick={() => {
                  setTab(t.key);
                  setPage(1);
                }}
                className={`px-3 py-3 text-sm font-medium border-b-2 transition whitespace-nowrap ${tab === t.key
                  ? 'border-rose-600 text-rose-600'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab !== 'repeat' && (
            <div className="flex items-center gap-2 py-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Customer, IMEI, reason..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-52 focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>
              {tab === 'records' && (
                <>
                  <select
                    value={sourceFilter}
                    onChange={(e) => { setSourceFilter(e.target.value); setPage(1); }}
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">All Sources</option>
                    <option value="auto">Auto-Generated</option>
                    <option value="manual">Manual</option>
                  </select>
                  <select
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value);
                      setPage(1);
                    }}
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">All Status</option>
                    <option value="Pending">Pending</option>
                    <option value="Paid">Paid</option>
                    <option value="Waived">Waived</option>
                    <option value="Reversed">Reversed</option>
                  </select>
                </>
              )}
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          {tab === 'records' && (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left">Customer</th>
                  <th className="px-4 py-3 text-left">Device / IMEI</th>
                  <th className="px-4 py-3 text-left">Charge / Due Date</th>
                  <th className="px-4 py-3 text-right">Overdue Days</th>
                  <th className="px-4 py-3 text-right">Previous Amt</th>
                  <th className="px-4 py-3 text-right">New Charge</th>
                  <th className="px-4 py-3 text-right">Total Bounce</th>
                  <th className="px-4 py-3 text-right">Pending</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-500">Loading bounce records...</td></tr>
                ) : bounces.length === 0 ? (
                  <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-500">No bounce records found.</td></tr>
                ) : (
                  bounces.map((b) => (
                    <tr key={b.id} className={b.status === 'Pending' ? 'bg-rose-50/20 hover:bg-rose-50/40' : b.status === 'Reversed' ? 'opacity-60' : 'hover:bg-slate-50'}>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Link to={`/customers/${b.customer_id}`} className="font-medium text-slate-900 hover:text-brand-600">
                          {b.customer_name}
                        </Link>
                        {b.is_auto_generated && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-brand-700">Auto</span>
                        )}
                        {Number(b.customer_bounce_count) >= 2 && (
                          <span className="ml-1 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-100 text-rose-700">
                            {b.customer_bounce_count}x
                          </span>
                        )}
                        <div className="text-[11px] text-slate-500">{b.customer_phone}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div>{b.device_name}</div>
                        <div className="font-mono text-[11px] text-slate-500">{b.imei}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-xs">
                        <div className="font-medium text-slate-800">{formatDate(b.bounce_date)}</div>
                        <div className="text-slate-500">Due: {formatDate(b.emi_due_date)}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-rose-600 whitespace-nowrap">
                        {b.overdue_days > 0 ? `${b.overdue_days}d` : '—'}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600 tabular-nums whitespace-nowrap">
                        {formatCurrency(b.previous_bounce_amount)}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {formatCurrency(b.new_bounce_amount)}
                        {Number(b.penalty_amount) > 0 && (
                          <div className="text-[10px] text-slate-400">+{formatCurrency(b.penalty_amount)} pen.</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatCurrency(b.total_bounce_amount)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-rose-600 tabular-nums whitespace-nowrap">
                        {formatCurrency(b.outstanding_amount)}
                      </td>
                      <td className="px-4 py-3"><StatusBadge status={b.status} /></td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-0.5">
                          {b.whatsapp_url && (
                            <a href={b.whatsapp_url} target="_blank" rel="noreferrer" className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50" title="WhatsApp Reminder">
                              <MessageCircle className="w-4 h-4" />
                            </a>
                          )}
                          {b.status === 'Pending' && Number(b.outstanding_amount) > 0.01 && (
                            <button onClick={() => openPayModal(b)} className="p-1.5 rounded-lg text-brand-600 hover:bg-blue-50" title="Record Bounce Payment">
                              <CreditCard className="w-4 h-4" />
                            </button>
                          )}
                          {b.status === 'Pending' && (
                            <button onClick={() => { setActionTarget({ mode: 'waive', row: b }); setActionReason(''); }} className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50" title="Waive Charge">
                              <Ban className="w-4 h-4" />
                            </button>
                          )}
                          {b.status !== 'Reversed' && Number(b.paid_amount) === 0 && (
                            <button onClick={() => { setActionTarget({ mode: 'reverse', row: b }); setActionReason(''); }} className="p-1.5 rounded-lg text-purple-600 hover:bg-purple-50" title="Reverse Charge">
                              <Undo2 className="w-4 h-4" />
                            </button>
                          )}
                          {b.status !== 'Reversed' && (
                            <button onClick={() => openEditModal(b)} className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100" title="Edit">
                              <Pencil className="w-4 h-4" />
                            </button>
                          )}
                          <button onClick={() => setDeleteTarget(b)} className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50" title="Delete">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {tab === 'repeat' && (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left">Customer</th>
                  <th className="px-4 py-3 text-left">Phone</th>
                  <th className="px-4 py-3 text-center">Bounce Count</th>
                  <th className="px-4 py-3 text-left">Last Bounce</th>
                  <th className="px-4 py-3 text-right">Total Charges</th>
                  <th className="px-4 py-3 text-right">Total Paid</th>
                  <th className="px-4 py-3 text-right">Pending Due</th>
                  <th className="px-4 py-3 text-right">Follow-Up</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-500">Loading repeat bounce report...</td></tr>
                ) : repeatCustomers.length === 0 ? (
                  <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-500">No customers with repeated EMI bounces.</td></tr>
                ) : (
                  repeatCustomers.map((r) => (
                    <tr key={r.customer_id} className="hover:bg-rose-50/30">
                      <td className="px-4 py-3 font-medium">
                        <Link to={`/customers/${r.customer_id}`} className="text-slate-900 hover:text-brand-600">
                          {r.customer_name}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{r.customer_phone}</td>
                      <td className="px-4 py-3 text-center">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-xs font-bold">
                          <AlertOctagon className="w-3 h-3" /> {r.bounce_count} bounces
                        </span>
                      </td>
                      <td className="px-4 py-3">{formatDate(r.last_bounce_date)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(r.total_bounce_amount)}</td>
                      <td className="px-4 py-3 text-right text-emerald-700 tabular-nums">{formatCurrency(r.total_bounce_paid)}</td>
                      <td className="px-4 py-3 text-right font-bold text-rose-600 tabular-nums">{formatCurrency(r.total_bounce_pending)}</td>
                      <td className="px-4 py-3 text-right">
                        {r.whatsapp_url && (
                          <a href={r.whatsapp_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700">
                            <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                          </a>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {tab === 'payments' && (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left">Payment Date</th>
                  <th className="px-4 py-3 text-left">Customer</th>
                  <th className="px-4 py-3 text-left">Device / IMEI</th>
                  <th className="px-4 py-3 text-left">Bounce Reason</th>
                  <th className="px-4 py-3 text-right">Amount Paid</th>
                  <th className="px-4 py-3 text-left">Method</th>
                  <th className="px-4 py-3 text-left">Txn ID</th>
                  <th className="px-4 py-3 text-left">Recorded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-500">Loading bounce payments...</td></tr>
                ) : bouncePayments.length === 0 ? (
                  <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-500">No bounce recovery payments found.</td></tr>
                ) : (
                  bouncePayments.map((bp) => (
                    <tr key={bp.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 whitespace-nowrap">{formatDate(bp.payment_date)}</td>
                      <td className="px-4 py-3 font-medium">
                        <Link to={`/customers/${bp.customer_id}`} className="text-slate-900 hover:text-brand-600">
                          {bp.customer_name}
                        </Link>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div>{bp.device_name}</div>
                        <div className="font-mono text-[11px] text-slate-500">{bp.imei}</div>
                      </td>
                      <td className="px-4 py-3">{bp.bounce_reason}</td>
                      <td className="px-4 py-3 text-right font-semibold text-emerald-700 tabular-nums">{formatCurrency(bp.amount)}</td>
                      <td className="px-4 py-3">{bp.payment_method}</td>
                      <td className="px-4 py-3 font-mono text-xs">{bp.transaction_reference || '—'}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">{bp.recorded_by_name || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>

        {tab === 'records' && (
          <Pagination
            page={pagination.page}
            totalPages={pagination.totalPages}
            total={pagination.total}
            limit={pagination.limit}
            onPageChange={setPage}
          />
        )}
      </div>

      {/* Add/Edit Bounce Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit EMI Bounce Record' : 'Add EMI Bounce Record'}
        subtitle="Total Bounce Amount is automatically calculated as Bounce Amount + Penalty Amount."
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {!editing && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Customer / Device EMI Account *</label>
              <select
                required
                value={form.emiAccountId}
                onChange={(e) => setForm({ ...form, emiAccountId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Select EMI account...</option>
                {emiAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.customer_name} — {acc.device_name} (IMEI: {acc.imei})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">EMI Due Date *</label>
              <input type="date" required value={form.emiDueDate} onChange={(e) => setForm({ ...form, emiDueDate: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Bounce Date *</label>
              <input type="date" required value={form.bounceDate} onChange={(e) => setForm({ ...form, bounceDate: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Bounce Amount (₹) *</label>
              <input type="number" step="0.01" min="0.01" required value={form.bounceAmount} onChange={(e) => setForm({ ...form, bounceAmount: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Additional Penalty (₹)</label>
              <input type="number" step="0.01" min="0" value={form.penaltyAmount} onChange={(e) => setForm({ ...form, penaltyAmount: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-600">Total Bounce Amount (Auto)</span>
            <span className="text-sm font-bold text-rose-600 tabular-nums">
              {formatCurrency(Number(form.bounceAmount || 0) + Number(form.penaltyAmount || 0))}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Bounce Reason *</label>
              <input type="text" required value={form.bounceReason} onChange={(e) => setForm({ ...form, bounceReason: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                <option value="Pending">Pending</option>
                <option value="Waived">Waived</option>
                {editing && <option value="Paid">Paid (requires full payment)</option>}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
            <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-sm font-semibold bg-rose-600 text-white rounded-lg hover:bg-rose-700 disabled:opacity-60">
              {saving ? 'Saving...' : editing ? 'Update Bounce' : 'Create Bounce'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Record Bounce Payment Modal */}
      <Modal
        open={Boolean(payModal)}
        onClose={() => setPayModal(null)}
        title="Record Bounce Recovery Payment"
        subtitle={
          payModal
            ? `${payModal.customer_name} — Outstanding bounce balance: ${formatCurrency(payModal.outstanding_amount)}`
            : ''
        }
        size="md"
      >
        <form onSubmit={handleBouncePayment} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Amount (₹) *</label>
              <input type="number" step="0.01" min="0.01" required value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Date *</label>
              <input type="date" required value={payForm.paymentDate} onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Method</label>
              <select value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                <option>UPI</option>
                <option>Cash</option>
                <option>Bank Transfer</option>
                <option>Card</option>
                <option>Cheque</option>
                <option>Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Transaction Reference</label>
              <input type="text" value={payForm.transactionReference} onChange={(e) => setPayForm({ ...payForm, transactionReference: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPayModal(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">Cancel</button>
            <button type="submit" disabled={savingPay} className="px-4 py-2 text-sm font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-60">
              {savingPay ? 'Saving...' : 'Record Bounce Payment'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete Bounce Record"
        message={
          deleteTarget
            ? `Delete bounce record dated ${formatDate(deleteTarget.bounce_date)} for ${deleteTarget.customer_name}? Associated bounce payment history will also be removed.`
            : ''
        }
        confirmLabel="Delete Record"
      />

      {/* Waive / Reverse Bounce Modal with Audit Reason */}
      <Modal
        open={Boolean(actionTarget)}
        onClose={() => setActionTarget(null)}
        title={actionTarget?.mode === 'waive' ? 'Waive Bounce Charge' : 'Reverse Bounce Charge'}
        subtitle={
          actionTarget
            ? `${actionTarget.row.customer_name} • Charge Date: ${formatDate(actionTarget.row.bounce_date)} • Amount: ${formatCurrency(actionTarget.row.new_bounce_amount)}`
            : ''
        }
        size="sm"
      >
        <form onSubmit={handleConfirmAction} className="space-y-4">
          <p className="text-xs text-slate-600">
            {actionTarget?.mode === 'waive'
              ? 'Waiving keeps the record for history while setting remaining unpaid balance to ₹0. This action is recorded in audit logs.'
              : 'Reversing cancels this bounce charge so it is excluded from active totals while preserving full audit history.'}
          </p>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Reason (Audit Note)</label>
            <textarea
              rows={2}
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              placeholder="e.g. Goodwill waiver approved by manager"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setActionTarget(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">
              Cancel
            </button>
            <button
              type="submit"
              className={`px-4 py-2 text-sm font-semibold text-white rounded-lg ${actionTarget?.mode === 'waive' ? 'bg-amber-600 hover:bg-amber-700' : 'bg-purple-600 hover:bg-purple-700'
                }`}
            >
              {actionTarget?.mode === 'waive' ? 'Confirm Waive' : 'Confirm Reverse'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
