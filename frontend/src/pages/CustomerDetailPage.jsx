import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft, Phone, MapPin, Smartphone, CreditCard, Download, Printer, MessageCircle, Plus, Trash2, AlertOctagon, Settings2, Ban, Undo2, Shield, UserCheck, Pencil,
} from 'lucide-react';
import api, { downloadReportFile, getApiErrorMessage } from '../api/client';
import { formatCurrency, formatDate, formatDateDMY, todayISO } from '../utils/format';
import StatusBadge from '../components/StatusBadge';
import Modal from '../components/Modal';
import ConfirmDialog from '../components/ConfirmDialog';
import CustomerDocumentsTab from '../components/CustomerDocumentsTab';
import BounceSchedulePreview from '../components/BounceSchedulePreview';
import { useToast } from '../context/ToastContext';

const RELATIONSHIPS = [
  'Father', 'Mother', 'Brother', 'Sister', 'Husband', 'Wife', 'Son', 'Daughter', 'Friend', 'Relative', 'Other',
];

const TABS = [
  { key: 'customer', label: 'Customer Information' },
  { key: 'guarantor', label: 'Guarantor Information' },
  { key: 'emi', label: 'EMI Details' },
  { key: 'documents', label: 'Documents' },
  { key: 'payments', label: 'Payment History' },
  { key: 'bounces', label: 'Bounce History' },
];

export default function CustomerDetailPage() {
  const { id } = useParams();
  const { showToast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('customer');

  const [payModal, setPayModal] = useState(null);
  const [payForm, setPayForm] = useState({ amount: '', paymentDate: todayISO(), paymentMethod: 'UPI', transactionReference: '', notes: '' });
  const [savingPay, setSavingPay] = useState(false);

  const [bounceModal, setBounceModal] = useState(false);
  const [bounceForm, setBounceForm] = useState({ emiAccountId: '', emiDueDate: todayISO(), bounceDate: todayISO(), bounceAmount: '500', penaltyAmount: '0', bounceReason: 'Insufficient Funds', notes: '' });

  const [deviceModal, setDeviceModal] = useState(false);
  const [deviceForm, setDeviceForm] = useState({ deviceName: '', imei: '', devicePrice: '', downPayment: '0', monthlyEmiAmount: '', startDate: todayISO(), durationMonths: '12', dueDay: String(new Date().getDate()), notes: '' });

  const [guarantorModal, setGuarantorModal] = useState(false);
  const [guarantorForm, setGuarantorForm] = useState({
    guarantorName: '',
    guarantorImeiNumber: '',
    guarantorPhoneNumber: '',
    guarantorDeviceName: '',
    guarantorRelationship: '',
    guarantorRelationshipOther: '',
  });

  const [reverseTarget, setReverseTarget] = useState(null);
  const [configModal, setConfigModal] = useState(null);
  const [configForm, setConfigForm] = useState({
    initialBounceAmount: '100',
    additionalBounceAmount: '100',
    bounceIntervalDays: '15',
    maximumBounceAmount: '',
    partialPaymentPolicy: 'CHARGE_IF_UNPAID',
  });
  const [bounceActionTarget, setBounceActionTarget] = useState(null);
  const [bounceActionReason, setBounceActionReason] = useState('');

  const loadCustomer = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/customers/${id}`);
      setData(res.data.data);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to load customer details'), 'error');
    } finally {
      setLoading(false);
    }
  }, [id, showToast]);

  useEffect(() => { loadCustomer(); }, [loadCustomer]);

  const openPayModal = (inst) => {
    const remaining = Math.max(0, Number(inst.emi_amount) - Number(inst.paid_amount));
    setPayModal({ installment: inst, emiAccountId: inst.emi_account_id });
    setPayForm({ amount: remaining.toFixed(2), paymentDate: todayISO(), paymentMethod: 'UPI', transactionReference: '', notes: '' });
  };

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    setSavingPay(true);
    try {
      await api.post(`/emi/${payModal.emiAccountId}/payments`, {
        installmentId: payModal.installment?.id || null,
        amount: Number(payForm.amount),
        paymentDate: payForm.paymentDate,
        paymentMethod: payForm.paymentMethod,
        transactionReference: payForm.transactionReference || null,
        notes: payForm.notes || null,
      });
      showToast('EMI payment recorded successfully');
      setPayModal(null);
      loadCustomer();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to record payment'), 'error');
    } finally {
      setSavingPay(false);
    }
  };

  const handleCreateBounce = async (e) => {
    e.preventDefault();
    try {
      await api.post('/bounces', {
        emiAccountId: bounceForm.emiAccountId,
        emiDueDate: bounceForm.emiDueDate,
        bounceDate: bounceForm.bounceDate,
        bounceAmount: Number(bounceForm.bounceAmount),
        penaltyAmount: Number(bounceForm.penaltyAmount || 0),
        bounceReason: bounceForm.bounceReason,
        notes: bounceForm.notes || null,
      });
      showToast('Bounce record added');
      setBounceModal(false);
      loadCustomer();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to add bounce'), 'error');
    }
  };

  const handleAddDeviceEmi = async (e) => {
    e.preventDefault();
    try {
      await api.post('/emi', {
        customerId: id,
        deviceName: deviceForm.deviceName,
        imei: deviceForm.imei.trim(),
        devicePrice: Number(deviceForm.devicePrice),
        downPayment: Number(deviceForm.downPayment || 0),
        monthlyEmiAmount: deviceForm.monthlyEmiAmount ? Number(deviceForm.monthlyEmiAmount) : undefined,
        startDate: deviceForm.startDate,
        durationMonths: Number(deviceForm.durationMonths),
        dueDay: Number(deviceForm.dueDay),
        notes: deviceForm.notes || null,
      });
      showToast('New device & EMI account created');
      setDeviceModal(false);
      loadCustomer();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to add device EMI'), 'error');
    }
  };

  const handleReversePayment = async () => {
    if (!reverseTarget) return;
    try {
      await api.delete(`/emi/payments/${reverseTarget.id}`);
      showToast('Payment reversed and balances recalculated');
      setReverseTarget(null);
      loadCustomer();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to reverse payment'), 'error');
    }
  };

  const openConfigModal = (acc) => {
    setConfigModal(acc);
    setConfigForm({
      initialBounceAmount: String(acc.initial_bounce_amount ?? 100),
      additionalBounceAmount: String(acc.additional_bounce_amount ?? 100),
      bounceIntervalDays: String(acc.bounce_interval_days ?? 15),
      maximumBounceAmount: acc.maximum_bounce_amount !== null && acc.maximum_bounce_amount !== undefined ? String(acc.maximum_bounce_amount) : '',
      partialPaymentPolicy: acc.partial_payment_policy || 'CHARGE_IF_UNPAID',
    });
  };

  const handleSaveBounceConfig = async (e) => {
    e.preventDefault();
    try {
      await api.put(`/emi/${configModal.id}/bounce-config`, {
        initialBounceAmount: Number(configForm.initialBounceAmount || 0),
        additionalBounceAmount: Number(configForm.additionalBounceAmount || 0),
        bounceIntervalDays: Number(configForm.bounceIntervalDays || 15),
        maximumBounceAmount: configForm.maximumBounceAmount !== '' ? Number(configForm.maximumBounceAmount) : null,
        partialPaymentPolicy: configForm.partialPaymentPolicy,
      });
      showToast('Bounce rules updated for future charges');
      setConfigModal(null);
      loadCustomer();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to update bounce rules'), 'error');
    }
  };

  const handleBounceAction = async (e) => {
    e.preventDefault();
    if (!bounceActionTarget) return;
    try {
      await api.post(`/bounces/${bounceActionTarget.row.id}/${bounceActionTarget.mode}`, { reason: bounceActionReason });
      showToast(bounceActionTarget.mode === 'waive' ? 'Bounce charge waived' : 'Bounce charge reversed');
      setBounceActionTarget(null);
      setBounceActionReason('');
      loadCustomer();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Action failed'), 'error');
    }
  };

  const openGuarantorModal = (cust) => {
    setGuarantorForm({
      guarantorName: cust.guarantor_name || '',
      guarantorImeiNumber: cust.guarantor_imei_number || '',
      guarantorPhoneNumber: cust.guarantor_phone_number || '',
      guarantorDeviceName: cust.guarantor_device_name || '',
      guarantorRelationship: cust.guarantor_relationship || '',
      guarantorRelationshipOther: cust.guarantor_relationship_other || '',
    });
    setGuarantorModal(true);
  };

  const handleSaveGuarantor = async (e) => {
    e.preventDefault();
    try {
      await api.put(`/customers/${id}/guarantor`, {
        guarantorName: guarantorForm.guarantorName || null,
        guarantorImeiNumber: guarantorForm.guarantorImeiNumber || null,
        guarantorPhoneNumber: guarantorForm.guarantorPhoneNumber || null,
        guarantorDeviceName: guarantorForm.guarantorDeviceName || null,
        guarantorRelationship: guarantorForm.guarantorRelationship || null,
        guarantorRelationshipOther: guarantorForm.guarantorRelationship === 'Other' ? guarantorForm.guarantorRelationshipOther || null : null,
      });
      showToast('Guarantor information updated');
      setGuarantorModal(false);
      loadCustomer();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to update guarantor details'), 'error');
    }
  };

  const handleExport = async (format) => {
    try {
      await downloadReportFile('customer-statement', format, { customerId: id });
      showToast(`Statement downloaded (${format.toUpperCase()})`);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Export failed'), 'error');
    }
  };

  if (loading) return <div className="py-16 text-center text-slate-500 text-sm">Loading customer details...</div>;
  if (!data) return <div className="py-16 text-center text-slate-600">Customer not found.</div>;

  const { customer, summary, emiAccounts, installments, emiPayments, bounces, bouncePayments } = data;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Link to="/customers" className="mt-1 p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 no-print">
            <ArrowLeft className="w-4 h-4 text-slate-600" />
          </Link>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-2xl font-bold text-slate-900">{customer.full_name}</h2>
              <span className="px-2.5 py-0.5 rounded bg-blue-50 text-brand-700 font-mono text-xs font-semibold border border-blue-200">
                Loan ID: {customer.loan_id}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-500 mt-1">
              <span className="inline-flex items-center gap-1.5"><Phone className="w-3.5 h-3.5" /> {customer.phone}{customer.alternate_phone ? ` / ${customer.alternate_phone}` : ''}</span>
              {customer.address && <span className="inline-flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5" /> {customer.address}</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 no-print">
          {customer.whatsapp_url && (
            <a href={customer.whatsapp_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700">
              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
            </a>
          )}
          <button onClick={() => handleExport('pdf')} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50"><Download className="w-3.5 h-3.5" /> PDF</button>
          <button onClick={() => handleExport('xlsx')} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50"><Download className="w-3.5 h-3.5" /> Excel</button>
          <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50"><Printer className="w-3.5 h-3.5" /> Print</button>
          <button onClick={() => setDeviceModal(true)} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-brand-600 text-white hover:bg-brand-700"><Plus className="w-3.5 h-3.5" /> Add Device EMI</button>
        </div>
      </div>

      {/* Customer Financial Summary — 3 Separate Prominent Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-amber-50/70 rounded-xl border border-amber-200 p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-amber-700">Total EMI Due</div>
            <div className="text-2xl font-extrabold text-amber-900 mt-1 tabular-nums">
              {formatCurrency(summary.totalEmiDueAmount ?? summary.totalEmiPending)}
            </div>
            <div className="text-xs text-amber-700/80 mt-1">
              {summary.remainingInstallments} unpaid/partial of {summary.totalInstallments} installments
            </div>
          </div>
          <div className="w-11 h-11 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-rose-50/70 rounded-xl border border-rose-200 p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-rose-700">Total Bounce Due</div>
            <div className="text-2xl font-extrabold text-rose-900 mt-1 tabular-nums">
              {formatCurrency(summary.totalUnpaidBounceAmount ?? summary.totalBouncePending)}
            </div>
            <div className="text-xs text-rose-700/80 mt-1">
              Excludes paid ({formatCurrency(summary.totalBouncePaid)}) &amp; waived ({formatCurrency(summary.totalBounceWaived || 0)})
            </div>
          </div>
          <div className="w-11 h-11 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
            <AlertOctagon className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-slate-900 text-white rounded-xl border border-slate-800 p-5 flex items-center justify-between gap-4 shadow-sm">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-300">Grand Total Outstanding</div>
            <div className="text-2xl font-extrabold text-white mt-1 tabular-nums">
              {formatCurrency(summary.totalOutstandingAmount ?? summary.combinedOutstanding)}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              EMI Due ({formatCurrency(summary.totalEmiDueAmount ?? summary.totalEmiPending)}) + Bounce Due ({formatCurrency(summary.totalUnpaidBounceAmount ?? summary.totalBouncePending)})
            </div>
          </div>
          <div className="w-11 h-11 rounded-xl bg-slate-800 text-emerald-400 flex items-center justify-center shrink-0 font-bold text-lg">
            ₹
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4"><div className="text-[11px] font-semibold uppercase text-slate-500">Total EMI Payable</div><div className="text-lg font-bold mt-1 tabular-nums">{formatCurrency(summary.totalEmiPayable)}</div></div>
        <div className="bg-white rounded-xl border border-slate-200 p-4"><div className="text-[11px] font-semibold uppercase text-emerald-600">Total EMI Paid</div><div className="text-lg font-bold text-emerald-700 mt-1 tabular-nums">{formatCurrency(summary.totalEmiPaid)}</div></div>
        <div className="bg-white rounded-xl border border-slate-200 p-4"><div className="text-[11px] font-semibold uppercase text-rose-600">Max Overdue Days</div><div className="text-lg font-bold text-rose-700 mt-1">{summary.maxOverdueDays || 0} days</div></div>
        <div className="bg-white rounded-xl border border-slate-200 p-4"><div className="text-[11px] font-semibold uppercase text-slate-500">Total Bounce Charged</div><div className="text-lg font-bold text-slate-900 mt-1 tabular-nums">{formatCurrency(summary.totalBounceAmount)}</div></div>
      </div>

      {/* 6 Separate Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="flex border-b border-slate-200 px-3 gap-1 overflow-x-auto no-print">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key)}
              className={`px-3.5 py-3 text-sm font-medium border-b-2 transition whitespace-nowrap ${
                activeTab === t.key
                  ? 'border-brand-600 text-brand-600'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {t.label}
              {t.key === 'payments' && emiPayments.length > 0 && <span className="ml-1.5 text-xs text-slate-400">({emiPayments.length})</span>}
              {t.key === 'bounces' && bounces.length > 0 && <span className="ml-1.5 text-xs text-rose-500">({bounces.length})</span>}
            </button>
          ))}
        </div>

        {/* Tab 1: Customer Information */}
        {activeTab === 'customer' && (
          <div className="p-6 space-y-5">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-brand-600" /> Customer Information
            </h3>
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-sm bg-slate-50/70 rounded-xl border border-slate-200 p-5">
              <div><dt className="text-[11px] font-semibold uppercase text-slate-400">Loan ID</dt><dd className="font-mono font-bold text-brand-700 mt-1">{customer.loan_id}</dd></div>
              <div><dt className="text-[11px] font-semibold uppercase text-slate-400">Customer Name</dt><dd className="font-semibold text-slate-900 mt-1">{customer.full_name}</dd></div>
              <div><dt className="text-[11px] font-semibold uppercase text-slate-400">Phone Number</dt><dd className="text-slate-800 mt-1 tabular-nums">{customer.phone}</dd></div>
              <div><dt className="text-[11px] font-semibold uppercase text-slate-400">Alternate Phone</dt><dd className="text-slate-700 mt-1 tabular-nums">{customer.alternate_phone || '—'}</dd></div>
              <div><dt className="text-[11px] font-semibold uppercase text-slate-400">Device Name</dt><dd className="text-slate-900 font-medium mt-1">{emiAccounts[0]?.device_name || '—'}</dd></div>
              <div><dt className="text-[11px] font-semibold uppercase text-slate-400">Customer IMEI Number</dt><dd className="font-mono text-slate-900 mt-1">{emiAccounts[0]?.imei || '—'}</dd></div>
              <div className="sm:col-span-2"><dt className="text-[11px] font-semibold uppercase text-slate-400">Customer Address</dt><dd className="text-slate-700 mt-1">{customer.address || '—'}</dd></div>
              <div><dt className="text-[11px] font-semibold uppercase text-slate-400">Created On</dt><dd className="text-slate-700 mt-1 tabular-nums">{formatDateDMY(customer.created_at)}</dd></div>
              {customer.notes && (
                <div className="sm:col-span-3 pt-3 border-t border-slate-200"><dt className="text-[11px] font-semibold uppercase text-slate-400">Notes</dt><dd className="text-slate-700 mt-1">{customer.notes}</dd></div>
              )}
            </dl>

            {/* Separate Guarantor Information section visible immediately on Customer Details */}
            <div className="pt-2 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-indigo-950 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-indigo-600" /> Guarantor Information
                </h3>
                <button
                  type="button"
                  onClick={() => openGuarantorModal(customer)}
                  className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200"
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit Guarantor
                </button>
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-3 gap-5 text-sm bg-indigo-50/40 rounded-xl border border-indigo-200 p-5">
                <div>
                  <dt className="text-[11px] font-semibold uppercase text-slate-500">Guarantor Name</dt>
                  <dd className="font-semibold text-slate-900 mt-1">{customer.guarantor_name || 'Not Provided'}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase text-slate-500">Guarantor Phone Number</dt>
                  <dd className="text-slate-800 mt-1 tabular-nums">{customer.guarantor_phone_number || 'Not Provided'}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase text-slate-500">Guarantor Relationship</dt>
                  <dd className="text-slate-900 font-medium mt-1">{customer.guarantor_relationship_display || 'Not Provided'}</dd>
                </div>
              </dl>
            </div>
          </div>
        )}

        {/* Tab 2: Guarantor Information */}
        {activeTab === 'guarantor' && (
          <div className="p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-indigo-950 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-indigo-600" /> Guarantor Information
                </h3>
                <button
                  type="button"
                  onClick={() => openGuarantorModal(customer)}
                  className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700"
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit Guarantor
                </button>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-sm bg-indigo-50/40 rounded-xl border border-indigo-200 p-5">
                <div>
                  <dt className="text-[11px] font-semibold uppercase text-slate-500">Guarantor Name</dt>
                  <dd className="font-semibold text-slate-900 mt-1">{customer.guarantor_name || 'Not Provided'}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase text-slate-500">Guarantor Phone Number</dt>
                  <dd className="text-slate-800 mt-1 tabular-nums">{customer.guarantor_phone_number || 'Not Provided'}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase text-slate-500">Guarantor Relationship</dt>
                  <dd className="text-slate-900 font-medium mt-1">{customer.guarantor_relationship_display || 'Not Provided'}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase text-slate-500">Guarantor Device Name</dt>
                  <dd className="text-slate-800 mt-1">{customer.guarantor_device_name || 'Not Provided'}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[11px] font-semibold uppercase text-slate-500">Guarantor IMEI Number</dt>
                  <dd className="font-mono text-slate-900 mt-1">{customer.guarantor_imei_number || 'Not Provided'}</dd>
                </div>
              </dl>
            </div>
          )}

        {/* Tab 3: EMI Details */}
        {activeTab === 'emi' && (
          <div className="p-5 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {emiAccounts.map((acc) => (
                <div key={acc.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-lg bg-blue-50 text-brand-600 flex items-center justify-center shrink-0"><Smartphone className="w-5 h-5" /></div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap"><span className="font-semibold text-slate-900">{acc.device_name}</span><span className="text-[11px] font-mono text-slate-500">{acc.account_code}</span><StatusBadge status={acc.status} /></div>
                      <div className="text-xs text-slate-500 mt-0.5">IMEI: <span className="font-mono text-slate-700">{acc.imei}</span></div>
                      <div className="text-xs text-slate-600 mt-2 flex flex-wrap gap-x-3 gap-y-1">
                        <span>Price: <strong>{formatCurrency(acc.device_price)}</strong></span>
                        <span>Down: <strong>{formatCurrency(acc.down_payment)}</strong></span>
                        <span>Remaining: <strong>{formatCurrency(acc.remaining_amount)}</strong></span>
                        <span>EMI: <strong>{formatCurrency(acc.monthly_emi_amount)}</strong> × {acc.duration_months}m (Due day {acc.due_day})</span>
                      </div>
                      <div className="text-[11px] text-rose-700 mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 bg-rose-50/70 px-2.5 py-1 rounded-lg border border-rose-100">
                        <span>Initial Bounce: <strong>{formatCurrency(acc.initial_bounce_amount)}</strong></span>
                        <span>Additional: <strong>{formatCurrency(acc.additional_bounce_amount)}</strong> / {acc.bounce_interval_days}d</span>
                        {acc.maximum_bounce_amount !== null && <span>Max Cap: <strong>{formatCurrency(acc.maximum_bounce_amount)}</strong></span>}
                      </div>
                    </div>
                  </div>
                  <div className="no-print flex flex-col gap-1.5 shrink-0">
                    <button onClick={() => openConfigModal(acc)} className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg"><Settings2 className="w-3.5 h-3.5" /> Rules</button>
                    <button onClick={() => { setBounceForm({ emiAccountId: acc.id, emiDueDate: todayISO(), bounceDate: todayISO(), bounceAmount: '500', penaltyAmount: '0', bounceReason: 'Insufficient Funds', notes: '' }); setBounceModal(true); }} className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg"><AlertOctagon className="w-3.5 h-3.5" /> Bounce</button>
                  </div>
                </div>
              ))}
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3 text-left">Inst #</th>
                    <th className="px-4 py-3 text-left">Device</th>
                    <th className="px-4 py-3 text-left">Due Date</th>
                    <th className="px-4 py-3 text-right">EMI Amount</th>
                    <th className="px-4 py-3 text-right">Paid</th>
                    <th className="px-4 py-3 text-right">EMI Due</th>
                    <th className="px-4 py-3 text-right">Bounce Due</th>
                    <th className="px-4 py-3 text-right">Total Due</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-left">Payment Date</th>
                    <th className="px-4 py-3 text-right no-print">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {installments.map((inst) => {
                    const balance = inst.remaining_amount !== undefined
                      ? Number(inst.remaining_amount)
                      : Math.max(0, Number(inst.emi_amount) - Number(inst.paid_amount));
                    const bounceDue = Number(inst.bounce_pending_amount || 0);
                    const totalDue = inst.total_due_amount !== undefined ? Number(inst.total_due_amount) : balance + bounceDue;
                    return (
                      <tr key={inst.id} className={inst.payment_status === 'Overdue' ? 'bg-rose-50/30' : ''}>
                        <td className="px-4 py-2.5 font-medium">#{inst.installment_number}</td>
                        <td className="px-4 py-2.5">{inst.device_name}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(inst.due_date)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatCurrency(inst.emi_amount)}</td>
                        <td className="px-4 py-2.5 text-right text-emerald-700 tabular-nums">{formatCurrency(inst.paid_amount)}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-amber-700 tabular-nums">{formatCurrency(balance)}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-rose-700 tabular-nums">{formatCurrency(bounceDue)}</td>
                        <td className="px-4 py-2.5 text-right font-bold text-slate-900 tabular-nums">{formatCurrency(totalDue)}</td>
                        <td className="px-4 py-2.5">
                          <StatusBadge status={inst.payment_status} />
                          {inst.overdue_days > 0 && <span className="ml-1.5 text-[11px] font-bold text-rose-600">{inst.overdue_days}d late</span>}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(inst.payment_date)}</td>
                        <td className="px-4 py-2.5 text-right no-print">
                          {balance > 0.01 ? (
                            <button onClick={() => openPayModal(inst)} className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-brand-600 text-white hover:bg-brand-700"><CreditCard className="w-3.5 h-3.5" /> Pay</button>
                          ) : <span className="text-xs text-emerald-600 font-medium">Settled</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 4: Documents */}
        {activeTab === 'documents' && <CustomerDocumentsTab customerId={id} />}

        {/* Tab 5: Payment History (EMI + Bounce recovery clearly separated) */}
        {activeTab === 'payments' && (
          <div className="p-5 space-y-6">
            <div>
              <h3 className="text-sm font-bold text-slate-900 mb-3">Regular EMI Payments ({emiPayments.length})</h3>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                    <tr>
                      <th className="px-4 py-3 text-left">Payment Date</th>
                      <th className="px-4 py-3 text-left">Device / Inst #</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3 text-left">Method</th>
                      <th className="px-4 py-3 text-left">Transaction Ref</th>
                      <th className="px-4 py-3 text-left">Recorded By</th>
                      <th className="px-4 py-3 text-right no-print">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {emiPayments.length === 0 ? <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">No EMI payments recorded yet.</td></tr> : emiPayments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5">{formatDate(p.payment_date)}</td>
                        <td className="px-4 py-2.5">{p.device_name} — #{p.installment_number}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">{formatCurrency(p.amount)}</td>
                        <td className="px-4 py-2.5">{p.payment_method}</td>
                        <td className="px-4 py-2.5 font-mono text-xs">{p.transaction_reference || '—'}</td>
                        <td className="px-4 py-2.5 text-slate-500">{p.recorded_by_name || '—'}</td>
                        <td className="px-4 py-2.5 text-right no-print"><button onClick={() => setReverseTarget(p)} className="p-1.5 rounded text-rose-600 hover:bg-rose-50"><Trash2 className="w-4 h-4" /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-bold text-slate-900 mb-3">Bounce Recovery Payments ({bouncePayments.length})</h3>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                    <tr>
                      <th className="px-4 py-3 text-left">Payment Date</th>
                      <th className="px-4 py-3 text-left">Bounce Reason</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3 text-left">Method</th>
                      <th className="px-4 py-3 text-left">Transaction Ref</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bouncePayments.length === 0 ? <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No bounce recovery payments recorded.</td></tr> : bouncePayments.map((bp) => (
                      <tr key={bp.id}>
                        <td className="px-4 py-2.5">{formatDate(bp.payment_date)}</td>
                        <td className="px-4 py-2.5">{bp.bounce_reason}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">{formatCurrency(bp.amount)}</td>
                        <td className="px-4 py-2.5">{bp.payment_method}</td>
                        <td className="px-4 py-2.5 font-mono text-xs">{bp.transaction_reference || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Tab 6: Bounce History */}
        {activeTab === 'bounces' && (
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Bounce &amp; Overdue Charge History</h3>
              {emiAccounts[0] && (
                <button
                  onClick={() => { setBounceForm({ emiAccountId: emiAccounts[0].id, emiDueDate: todayISO(), bounceDate: todayISO(), bounceAmount: '500', penaltyAmount: '0', bounceReason: 'Insufficient Funds', notes: '' }); setBounceModal(true); }}
                  className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700"
                >
                  <AlertOctagon className="w-3.5 h-3.5" /> Record Bounce
                </button>
              )}
            </div>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3 text-left">Bounce Date</th>
                    <th className="px-4 py-3 text-right">Overdue Days</th>
                    <th className="px-4 py-3 text-right">Previous Amount</th>
                    <th className="px-4 py-3 text-right">New Charge</th>
                    <th className="px-4 py-3 text-right">Total Bounce</th>
                    <th className="px-4 py-3 text-right">Paid</th>
                    <th className="px-4 py-3 text-right">Unpaid Due</th>
                    <th className="px-4 py-3 text-left">Reason / Type</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-right no-print">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bounces.length === 0 ? <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-500">No bounce records for this customer.</td></tr> : bounces.map((b) => (
                    <tr key={b.id} className={b.status === 'Reversed' ? 'opacity-60' : ''}>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{formatDate(b.bounce_date)}</div>
                        <div className="text-[11px] text-slate-400">Due: {formatDate(b.emi_due_date)}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-rose-600">{b.overdue_days > 0 ? `${b.overdue_days}d` : '—'}</td>
                      <td className="px-4 py-2.5 text-right text-slate-600 tabular-nums">{formatCurrency(b.previous_bounce_amount)}</td>
                      <td className="px-4 py-2.5 text-right font-medium text-orange-700 tabular-nums">{formatCurrency(b.new_bounce_amount)}</td>
                      <td className="px-4 py-2.5 text-right font-bold text-slate-900 tabular-nums">{formatCurrency(b.total_bounce_amount)}</td>
                      <td className="px-4 py-2.5 text-right text-emerald-700 tabular-nums">{formatCurrency(b.paid_amount)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-rose-700 tabular-nums">{formatCurrency(b.outstanding_amount)}</td>
                      <td className="px-4 py-2.5 text-xs">
                        {b.is_auto_generated && <span className="mr-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-brand-700">Auto</span>}
                        {b.bounce_reason}
                      </td>
                      <td className="px-4 py-2.5"><StatusBadge status={b.status} /></td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap no-print">
                        <div className="inline-flex items-center gap-1">
                          {b.status === 'Pending' && <button onClick={() => { setBounceActionTarget({ mode: 'waive', row: b }); setBounceActionReason(''); }} className="p-1.5 rounded text-amber-600 hover:bg-amber-50" title="Waive"><Ban className="w-3.5 h-3.5" /></button>}
                          {b.status !== 'Reversed' && Number(b.paid_amount) === 0 && <button onClick={() => { setBounceActionTarget({ mode: 'reverse', row: b }); setBounceActionReason(''); }} className="p-1.5 rounded text-purple-600 hover:bg-purple-50" title="Reverse"><Undo2 className="w-3.5 h-3.5" /></button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Record EMI Payment Modal */}
      <Modal open={Boolean(payModal)} onClose={() => setPayModal(null)} title={`Record EMI Payment — #${payModal?.installment?.installment_number || ''}`} size="md">
        <form onSubmit={handleRecordPayment} className="space-y-4">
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

      {/* Add Bounce Modal */}
      <Modal open={bounceModal} onClose={() => setBounceModal(false)} title="Record EMI Bounce" size="md">
        <form onSubmit={handleCreateBounce} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div><label className="block text-xs font-semibold mb-1">EMI Due Date *</label><input type="date" required value={bounceForm.emiDueDate} onChange={(e) => setBounceForm({ ...bounceForm, emiDueDate: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Bounce Date *</label><input type="date" required value={bounceForm.bounceDate} onChange={(e) => setBounceForm({ ...bounceForm, bounceDate: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Bounce Amount (₹) *</label><input type="number" step="0.01" min="0.01" required value={bounceForm.bounceAmount} onChange={(e) => setBounceForm({ ...bounceForm, bounceAmount: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Penalty Amount (₹)</label><input type="number" step="0.01" min="0" value={bounceForm.penaltyAmount} onChange={(e) => setBounceForm({ ...bounceForm, penaltyAmount: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
          </div>
          <div><label className="block text-xs font-semibold mb-1">Reason *</label><input type="text" required value={bounceForm.bounceReason} onChange={(e) => setBounceForm({ ...bounceForm, bounceReason: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBounceModal(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-semibold bg-rose-600 text-white rounded-lg">Save Bounce</button>
          </div>
        </form>
      </Modal>

      {/* Add Device EMI Modal */}
      <Modal open={deviceModal} onClose={() => setDeviceModal(false)} title="Add Device & EMI Account" size="lg">
        <form onSubmit={handleAddDeviceEmi} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label className="block text-xs font-semibold mb-1">Device Name *</label><input type="text" required value={deviceForm.deviceName} onChange={(e) => setDeviceForm({ ...deviceForm, deviceName: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Customer IMEI *</label><input type="text" required value={deviceForm.imei} onChange={(e) => setDeviceForm({ ...deviceForm, imei: e.target.value })} className="w-full px-3 py-2 font-mono text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Device Price (₹) *</label><input type="number" step="0.01" min="1" required value={deviceForm.devicePrice} onChange={(e) => setDeviceForm({ ...deviceForm, devicePrice: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Down Payment (₹)</label><input type="number" step="0.01" min="0" value={deviceForm.downPayment} onChange={(e) => setDeviceForm({ ...deviceForm, downPayment: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Duration (Months) *</label><input type="number" min="1" max="120" required value={deviceForm.durationMonths} onChange={(e) => setDeviceForm({ ...deviceForm, durationMonths: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Monthly EMI (₹)</label><input type="number" step="0.01" min="1" placeholder="Auto" value={deviceForm.monthlyEmiAmount} onChange={(e) => setDeviceForm({ ...deviceForm, monthlyEmiAmount: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Start Date *</label><input type="date" required value={deviceForm.startDate} onChange={(e) => setDeviceForm({ ...deviceForm, startDate: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Due Day (1–31) *</label><input type="number" min="1" max="31" required value={deviceForm.dueDay} onChange={(e) => setDeviceForm({ ...deviceForm, dueDay: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDeviceModal(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-semibold bg-brand-600 text-white rounded-lg">Create EMI Account</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog open={Boolean(reverseTarget)} onClose={() => setReverseTarget(null)} onConfirm={handleReversePayment} title="Reverse EMI Payment" message={reverseTarget ? `Reverse payment of ${formatCurrency(reverseTarget.amount)}?` : ''} confirmLabel="Reverse Payment" />

      {/* Edit Bounce Rules Modal */}
      <Modal open={Boolean(configModal)} onClose={() => setConfigModal(null)} title={`Edit Bounce Rules — ${configModal?.account_code || ''}`} subtitle="Changes apply strictly to future charges." size="lg">
        <form onSubmit={handleSaveBounceConfig} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div><label className="block text-[11px] font-semibold mb-1">Initial Bounce (₹)</label><input type="number" step="0.01" min="0" required value={configForm.initialBounceAmount} onChange={(e) => setConfigForm({ ...configForm, initialBounceAmount: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-[11px] font-semibold mb-1">Interval (Days)</label><input type="number" min="1" max="365" required value={configForm.bounceIntervalDays} onChange={(e) => setConfigForm({ ...configForm, bounceIntervalDays: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-[11px] font-semibold mb-1">Additional (₹)</label><input type="number" step="0.01" min="0" required value={configForm.additionalBounceAmount} onChange={(e) => setConfigForm({ ...configForm, additionalBounceAmount: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-[11px] font-semibold mb-1">Max Cap (₹)</label><input type="number" step="0.01" min="0" placeholder="Optional" value={configForm.maximumBounceAmount} onChange={(e) => setConfigForm({ ...configForm, maximumBounceAmount: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Partial Policy</label>
              <select value={configForm.partialPaymentPolicy} onChange={(e) => setConfigForm({ ...configForm, partialPaymentPolicy: e.target.value })} className="w-full px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white">
                <option value="CHARGE_IF_UNPAID">Charge if unpaid</option>
                <option value="SKIP_IF_PARTIAL">Skip if partial</option>
                <option value="PROPORTIONAL">Proportional</option>
              </select>
            </div>
          </div>
          <BounceSchedulePreview dueDate={configModal?.start_date} initialBounceAmount={configForm.initialBounceAmount} additionalBounceAmount={configForm.additionalBounceAmount} intervalDays={configForm.bounceIntervalDays} maximumBounceAmount={configForm.maximumBounceAmount} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfigModal(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-semibold bg-brand-600 text-white rounded-lg hover:bg-brand-700">Save Rules</button>
          </div>
        </form>
      </Modal>

      {/* Waive / Reverse Bounce Modal */}
      <Modal open={Boolean(bounceActionTarget)} onClose={() => setBounceActionTarget(null)} title={bounceActionTarget?.mode === 'waive' ? 'Waive Bounce Charge' : 'Reverse Bounce Charge'} size="sm">
        <form onSubmit={handleBounceAction} className="space-y-4">
          <textarea rows={2} value={bounceActionReason} onChange={(e) => setBounceActionReason(e.target.value)} placeholder="Audit reason..." className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBounceActionTarget(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">Cancel</button>
            <button type="submit" className={`px-4 py-2 text-sm font-semibold text-white rounded-lg ${bounceActionTarget?.mode === 'waive' ? 'bg-amber-600 hover:bg-amber-700' : 'bg-purple-600 hover:bg-purple-700'}`}>Confirm</button>
          </div>
        </form>
      </Modal>

      {/* Edit Guarantor Modal */}
      <Modal open={guarantorModal} onClose={() => setGuarantorModal(false)} title={`Edit Guarantor — ${customer.loan_id}`} subtitle="Guarantor details are kept completely separate from customer info." size="md">
        <form onSubmit={handleSaveGuarantor} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label className="block text-xs font-semibold mb-1">Guarantor Name</label><input type="text" value={guarantorForm.guarantorName} onChange={(e) => setGuarantorForm({ ...guarantorForm, guarantorName: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Guarantor Phone Number</label><input type="text" value={guarantorForm.guarantorPhoneNumber} onChange={(e) => setGuarantorForm({ ...guarantorForm, guarantorPhoneNumber: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Guarantor Device Name</label><input type="text" value={guarantorForm.guarantorDeviceName} onChange={(e) => setGuarantorForm({ ...guarantorForm, guarantorDeviceName: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></div>
            <div><label className="block text-xs font-semibold mb-1">Guarantor IMEI Number</label><input type="text" value={guarantorForm.guarantorImeiNumber} onChange={(e) => setGuarantorForm({ ...guarantorForm, guarantorImeiNumber: e.target.value })} className="w-full px-3 py-2 font-mono text-sm border border-slate-300 rounded-lg" /></div>
            <div className={guarantorForm.guarantorRelationship === 'Other' ? '' : 'sm:col-span-2'}>
              <label className="block text-xs font-semibold mb-1">Relationship</label>
              <select value={guarantorForm.guarantorRelationship} onChange={(e) => setGuarantorForm({ ...guarantorForm, guarantorRelationship: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                <option value="">Select relationship...</option>
                {RELATIONSHIPS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            {guarantorForm.guarantorRelationship === 'Other' && (
              <div><label className="block text-xs font-semibold mb-1">Specify Relationship *</label><input type="text" required value={guarantorForm.guarantorRelationshipOther} onChange={(e) => setGuarantorForm({ ...guarantorForm, guarantorRelationshipOther: e.target.value })} className="w-full px-3 py-2 text-sm border border-indigo-400 rounded-lg" /></div>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setGuarantorModal(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">Save Guarantor</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
