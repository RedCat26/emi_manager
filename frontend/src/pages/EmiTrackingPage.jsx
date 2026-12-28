import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, CreditCard, Trash2, MessageCircle, RefreshCw } from 'lucide-react';
import api, { getApiErrorMessage } from '../api/client';
import { formatCurrency, formatDate, todayISO } from '../utils/format';
import StatusBadge from '../components/StatusBadge';
import Modal from '../components/Modal';
import ConfirmDialog from '../components/ConfirmDialog';
import Pagination from '../components/Pagination';
import { useToast } from '../context/ToastContext';

export default function EmiTrackingPage() {
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(searchParams.get('tab') === 'payments' ? 'payments' : 'installments');

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'payments' || t === 'accounts' || t === 'installments') {
      setTab(t);
      setPage(1);
    } else {
      setTab('installments');
      setPage(1);
    }
  }, [searchParams]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [page, setPage] = useState(1);

  const [installments, setInstallments] = useState([]);
  const [instSummary, setInstSummary] = useState(null);
  const [instPagination, setInstPagination] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });
  const [accounts, setAccounts] = useState([]);
  const [payments, setPayments] = useState([]);
  const [payPagination, setPayPagination] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  const [payModal, setPayModal] = useState(null);
  const [payForm, setPayForm] = useState({ amount: '', paymentDate: todayISO(), paymentMethod: 'UPI', transactionReference: '', notes: '' });
  const [savingPay, setSavingPay] = useState(false);
  const [reverseTarget, setReverseTarget] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'installments') {
        const res = await api.get('/emi', { params: { search: search.trim(), status: statusFilter, month: monthFilter, page, limit: 20 } });
        setInstallments(res.data.data.items);
        setInstSummary(res.data.data.summary);
        setInstPagination(res.data.data.pagination);
      } else if (tab === 'accounts') {
        const res = await api.get('/emi/accounts', { params: { search: search.trim(), status: statusFilter } });
        setAccounts(res.data.data);
      } else {
        const res = await api.get('/emi/payments', { params: { search: search.trim(), method: methodFilter, month: monthFilter, page, limit: 20 } });
        setPayments(res.data.data.items);
        setPayPagination(res.data.data.pagination);
      }
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to load EMI data'), 'error');
    } finally {
      setLoading(false);
    }
  }, [tab, search, statusFilter, monthFilter, methodFilter, page, showToast]);

  useEffect(() => { loadData(); }, [loadData]);

  const openPaymentModal = (item, isAccount = false) => {
    const defaultAmount = isAccount ? Number(item.monthly_emi_amount) : Number(item.remaining_amount);
    setPayModal({ item, isAccount });
    setPayForm({ amount: defaultAmount > 0 ? defaultAmount.toFixed(2) : '', paymentDate: todayISO(), paymentMethod: 'UPI', transactionReference: '', notes: '' });
  };

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    setSavingPay(true);
    try {
      const accountId = payModal.isAccount ? payModal.item.id : payModal.item.emi_account_id;
      await api.post(`/emi/${accountId}/payments`, {
        installmentId: payModal.isAccount ? null : payModal.item.id,
        amount: Number(payForm.amount),
        paymentDate: payForm.paymentDate,
        paymentMethod: payForm.paymentMethod,
        transactionReference: payForm.transactionReference || null,
        notes: payForm.notes || null,
      });
      showToast('EMI payment recorded successfully');
      setPayModal(null);
      loadData();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to record payment'), 'error');
    } finally {
      setSavingPay(false);
    }
  };

  const handleReversePayment = async () => {
    if (!reverseTarget) return;
    try {
      await api.delete(`/emi/payments/${reverseTarget.id}`);
      showToast('Payment reversed successfully');
      setReverseTarget(null);
      loadData();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to reverse payment'), 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">EMI Management</h2>
          <p className="text-sm text-slate-500 mt-0.5">Manage monthly installments, partial payments, overdue detection, and complete payment history.</p>
        </div>
        <button onClick={loadData} className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium bg-white border border-slate-300 rounded-lg hover:bg-slate-50">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {tab === 'installments' && instSummary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4"><div className="text-xs font-semibold uppercase text-slate-500">Scheduled Total</div><div className="text-xl font-bold mt-1 tabular-nums">{formatCurrency(instSummary.total_scheduled)}</div></div>
          <div className="bg-white border border-slate-200 rounded-xl p-4"><div className="text-xs font-semibold uppercase text-emerald-600">Total Collected</div><div className="text-xl font-bold text-emerald-700 mt-1 tabular-nums">{formatCurrency(instSummary.total_paid)}</div></div>
          <div className="bg-white border border-slate-200 rounded-xl p-4"><div className="text-xs font-semibold uppercase text-amber-600">Remaining Balance</div><div className="text-xl font-bold text-amber-700 mt-1 tabular-nums">{formatCurrency(instSummary.total_pending)}</div><div className="text-[11px] text-slate-400">{instSummary.remaining_count || 0} unpaid</div></div>
          <div className="bg-white border border-slate-200 rounded-xl p-4"><div className="text-xs font-semibold uppercase text-rose-600">Overdue Amount</div><div className="text-xl font-bold text-rose-700 mt-1 tabular-nums">{formatCurrency(instSummary.total_overdue)}</div></div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 border-b border-slate-200">
          <div className="flex gap-2">
            {[{ key: 'installments', label: 'Installments' }, { key: 'accounts', label: 'EMI Accounts' }, { key: 'payments', label: 'Payment History' }].map((t) => (
              <button key={t.key} onClick={() => { setTab(t.key); setStatusFilter(''); setPage(1); }} className={`px-3 py-3 text-sm font-medium border-b-2 transition ${tab === t.key ? 'border-brand-600 text-brand-600' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 py-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input type="text" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="ID, name, phone, IMEI..." className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-48" />
            </div>
            {tab !== 'payments' && (
              <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white">
                <option value="">All Status</option>
                {tab === 'installments' ? (
                  <><option value="Overdue">Overdue</option><option value="Partial">Partial</option><option value="Pending">Pending</option><option value="Paid">Paid</option></>
                ) : (
                  <><option value="Active">Active</option><option value="Completed">Completed</option></>
                )}
              </select>
            )}
            {tab === 'payments' && (
              <select value={methodFilter} onChange={(e) => { setMethodFilter(e.target.value); setPage(1); }} className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white">
                <option value="">All Methods</option><option>UPI</option><option>Cash</option><option>Bank Transfer</option><option>Card</option><option>Cheque</option>
              </select>
            )}
            {tab !== 'accounts' && <input type="month" value={monthFilter} onChange={(e) => { setMonthFilter(e.target.value); setPage(1); }} className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white" />}
          </div>
        </div>

        <div className="overflow-x-auto">
          {tab === 'installments' && (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left">Customer</th>
                  <th className="px-4 py-3 text-left">Device / IMEI</th>
                  <th className="px-4 py-3 text-left">Inst #</th>
                  <th className="px-4 py-3 text-left">Due Date</th>
                  <th className="px-4 py-3 text-right">EMI Amt</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Remaining</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-left">Payment / Ref</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-500">Loading...</td></tr> : installments.length === 0 ? <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-500">No installments found.</td></tr> : installments.map((inst) => (
                  <tr key={inst.id} className={inst.payment_status === 'Overdue' ? 'bg-rose-50/30' : 'hover:bg-slate-50'}>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Link to={`/customers/${inst.customer_id}`} className="font-medium text-slate-900 hover:text-brand-600">{inst.customer_name}</Link>
                      <div className="text-[11px] text-slate-500 font-mono">{inst.customer_code}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap"><div>{inst.device_name}</div><div className="font-mono text-[11px] text-slate-500">{inst.imei}</div></td>
                    <td className="px-4 py-3 whitespace-nowrap">#{inst.installment_number} / {inst.duration_months}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{formatDate(inst.due_date)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(inst.emi_amount)}</td>
                    <td className="px-4 py-3 text-right text-emerald-700 tabular-nums">{formatCurrency(inst.paid_amount)}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatCurrency(inst.remaining_amount)}</td>
                    <td className="px-4 py-3"><StatusBadge status={inst.payment_status} /></td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-600">
                      <div>{formatDate(inst.payment_date)}</div>
                      {inst.last_payment_method && <div className="text-slate-400">{inst.last_payment_method}{inst.last_transaction_reference ? ` • ${inst.last_transaction_reference}` : ''}</div>}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {inst.whatsapp_url && <a href={inst.whatsapp_url} target="_blank" rel="noreferrer" className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50"><MessageCircle className="w-4 h-4" /></a>}
                        {Number(inst.remaining_amount) > 0.01 && (
                          <button onClick={() => openPaymentModal(inst, false)} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-brand-600 hover:bg-brand-700 text-white">
                            <CreditCard className="w-3.5 h-3.5" /> Pay
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'accounts' && (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left">Account</th>
                  <th className="px-4 py-3 text-left">Customer</th>
                  <th className="px-4 py-3 text-left">Device / IMEI</th>
                  <th className="px-4 py-3 text-right">Monthly EMI</th>
                  <th className="px-4 py-3 text-right">Total Paid</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                  <th className="px-4 py-3 text-left">Next Due</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-500">Loading...</td></tr> : accounts.map((acc) => (
                  <tr key={acc.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-brand-700">{acc.account_code}</td>
                    <td className="px-4 py-3"><Link to={`/customers/${acc.customer_id}`} className="font-medium hover:text-brand-600">{acc.customer_name}</Link></td>
                    <td className="px-4 py-3"><div>{acc.device_name}</div><div className="font-mono text-[11px] text-slate-500">{acc.imei}</div></td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(acc.monthly_emi_amount)}</td>
                    <td className="px-4 py-3 text-right text-emerald-700 tabular-nums">{formatCurrency(acc.total_paid)}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatCurrency(acc.outstanding_balance)}</td>
                    <td className="px-4 py-3">{formatDate(acc.next_due_date)}</td>
                    <td className="px-4 py-3"><StatusBadge status={acc.status} /></td>
                    <td className="px-4 py-3 text-right">
                      {Number(acc.outstanding_balance) > 0.01 && (
                        <button onClick={() => openPaymentModal(acc, true)} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-brand-600 text-white hover:bg-brand-700">
                          <CreditCard className="w-3.5 h-3.5" /> Pay
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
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
                  <th className="px-4 py-3 text-left">Inst #</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-left">Method</th>
                  <th className="px-4 py-3 text-left">Transaction Ref</th>
                  <th className="px-4 py-3 text-left">Recorded By</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-500">Loading...</td></tr> : payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 whitespace-nowrap">{formatDate(p.payment_date)}</td>
                    <td className="px-4 py-3"><Link to={`/customers/${p.customer_id}`} className="font-medium hover:text-brand-600">{p.customer_name}</Link></td>
                    <td className="px-4 py-3"><div>{p.device_name}</div><div className="font-mono text-[11px] text-slate-500">{p.imei}</div></td>
                    <td className="px-4 py-3">#{p.installment_number}</td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700 tabular-nums">{formatCurrency(p.amount)}</td>
                    <td className="px-4 py-3">{p.payment_method}</td>
                    <td className="px-4 py-3 font-mono text-xs">{p.transaction_reference || '—'}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{p.recorded_by_name || '—'}</td>
                    <td className="px-4 py-3 text-right"><button onClick={() => setReverseTarget(p)} className="p-1.5 rounded text-rose-600 hover:bg-rose-50"><Trash2 className="w-4 h-4" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {tab === 'installments' && <Pagination {...instPagination} onPageChange={setPage} />}
        {tab === 'payments' && <Pagination {...payPagination} onPageChange={setPage} />}
      </div>

      <Modal open={Boolean(payModal)} onClose={() => setPayModal(null)} title="Record Regular EMI Payment" size="md">
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <p className="text-xs text-slate-600 bg-blue-50 border border-blue-100 rounded-lg p-3">
            Partial payments and automatic FIFO multi-installment allocation are executed inside a PostgreSQL transaction.
          </p>
          <div className="grid grid-cols-2 gap-4">
            <div><label className="block text-xs font-semibold mb-1">Amount (₹) *</label><input type="number" step="0.01" min="0.01" required value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Payment Date *</label><input type="date" required value={payForm.paymentDate} onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Payment Method</label><select value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"><option>UPI</option><option>Cash</option><option>Bank Transfer</option><option>Card</option><option>Cheque</option><option>Other</option></select></div>
            <div><label className="block text-xs font-semibold mb-1">Transaction Reference</label><input type="text" value={payForm.transactionReference} onChange={(e) => setPayForm({ ...payForm, transactionReference: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPayModal(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">Cancel</button>
            <button type="submit" disabled={savingPay} className="px-4 py-2 text-sm font-semibold bg-brand-600 text-white rounded-lg hover:bg-brand-700">{savingPay ? 'Recording...' : 'Record Payment'}</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog open={Boolean(reverseTarget)} onClose={() => setReverseTarget(null)} onConfirm={handleReversePayment} title="Reverse EMI Payment" message={reverseTarget ? `Reverse ${formatCurrency(reverseTarget.amount)} payment for ${reverseTarget.customer_name}?` : ''} confirmLabel="Reverse" />
    </div>
  );
}
