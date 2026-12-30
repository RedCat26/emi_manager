import React, { useEffect, useState, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Eye,
  Pencil,
  Trash2,
  ArrowUpDown,
  MessageCircle,
  AlertCircle,
  RefreshCw,
  FileSpreadsheet,
  FileText,
  UserCheck,
  Shield,
} from 'lucide-react';
import api, { downloadReportFile, uploadCustomerDocument, getApiErrorMessage } from '../api/client';
import { formatCurrency, formatDateDMY, todayISO } from '../utils/format';
import StatusBadge from '../components/StatusBadge';
import Modal from '../components/Modal';
import ConfirmDialog from '../components/ConfirmDialog';
import Pagination from '../components/Pagination';
import CustomerDocumentsSection from '../components/CustomerDocumentsSection';
import EditCustomerDocumentsSection from '../components/EditCustomerDocumentsSection';
import BounceSchedulePreview from '../components/BounceSchedulePreview';
import { useToast } from '../context/ToastContext';

const RELATIONSHIPS = [
  'Father',
  'Mother',
  'Brother',
  'Sister',
  'Husband',
  'Wife',
  'Son',
  'Daughter',
  'Friend',
  'Relative',
  'Other',
];

const EMPTY_FORM = {
  loanId: '',
  fullName: '',
  phone: '',
  alternatePhone: '',
  address: '',
  notes: '',
  deviceName: '',
  imei: '',
  guarantorName: '',
  guarantorImeiNumber: '',
  guarantorPhoneNumber: '',
  guarantorDeviceName: '',
  guarantorRelationship: '',
  guarantorRelationshipOther: '',
  devicePrice: '',
  downPayment: '0',
  monthlyEmiAmount: '',
  startDate: todayISO(),
  durationMonths: '12',
  dueDay: String(new Date().getDate()),
  initialBounceAmount: '600',
  additionalBounceAmount: '0',
  bounceIntervalDays: '0',
  maximumBounceAmount: '600',
  partialPaymentPolicy: 'CHARGE_IF_UNPAID',
};

export default function CustomersPage() {
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 10, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortDir, setSortDir] = useState('desc');
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [fixedBounceAmount, setFixedBounceAmount] = useState(600);
  const [saving, setSaving] = useState(false);
  const [imeiWarning, setImeiWarning] = useState(null);
  const [loanIdWarning, setLoanIdWarning] = useState(null);
  const [stagedDocs, setStagedDocs] = useState({});
  const [docProgress, setDocProgress] = useState({});
  const [docUploaded, setDocUploaded] = useState({});
  const [editDocSummary, setEditDocSummary] = useState({ loaded: false, missingRequired: [], uploadedCount: 0 });
  const [showEditDocValidation, setShowEditDocValidation] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/customers', {
        params: {
          search: debouncedSearch,
          status: statusFilter,
          fromDate,
          toDate,
          sortBy,
          sortDir,
          page,
          limit: 10,
        },
      });
      setItems(res.data.data.items);
      setPagination(res.data.data.pagination);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to load customers'), 'error');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, fromDate, toDate, sortBy, sortDir, page, showToast]);

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers]);

  useEffect(() => {
    api
      .get('/bounces/settings')
      .then((res) => {
        const amt = Number(res.data?.data?.fixedBounceAmount);
        if (Number.isFinite(amt) && amt >= 0) setFixedBounceAmount(amt);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!modalOpen || !form.imei || form.imei.trim().length < 6) {
      setImeiWarning(null);
      return;
    }
    const timer = setTimeout(() => {
      api
        .get('/devices/check-imei', {
          params: { imei: form.imei.trim(), excludeDeviceId: editing?.device_id || undefined },
        })
        .then((res) => setImeiWarning(res.data.data.exists ? res.data.data.existing : null))
        .catch(() => setImeiWarning(null));
    }, 350);
    return () => clearTimeout(timer);
  }, [form.imei, modalOpen, editing]);

  useEffect(() => {
    if (!modalOpen || !form.loanId || form.loanId.trim().length < 2) {
      setLoanIdWarning(null);
      return;
    }
    const timer = setTimeout(() => {
      api
        .get('/customers/check-loan-id', {
          params: { loanId: form.loanId.trim(), excludeCustomerId: editing?.id || undefined },
        })
        .then((res) => setLoanIdWarning(res.data.data.exists ? res.data.data.existing : null))
        .catch(() => setLoanIdWarning(null));
    }, 350);
    return () => clearTimeout(timer);
  }, [form.loanId, modalOpen, editing]);

  const handleSort = (column) => {
    if (sortBy === column) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(column);
      setSortDir('asc');
    }
    setPage(1);
  };

  const remainingAmount = Math.max(0, Number(form.devicePrice || 0) - Number(form.downPayment || 0));
  const suggestedEmi =
    remainingAmount > 0 && Number(form.durationMonths) > 0
      ? (remainingAmount / Number(form.durationMonths)).toFixed(2)
      : '';

  const clearStagedDocs = () => {
    Object.values(stagedDocs).forEach((entry) => {
      if (entry?.previewUrl) URL.revokeObjectURL(entry.previewUrl);
    });
    setStagedDocs({});
    setDocProgress({});
    setDocUploaded({});
  };

  const openAddModal = () => {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      startDate: todayISO(),
      dueDay: String(new Date().getDate()),
      initialBounceAmount: String(fixedBounceAmount),
      additionalBounceAmount: '0',
      bounceIntervalDays: '0',
      maximumBounceAmount: String(fixedBounceAmount),
    });
    setImeiWarning(null);
    setLoanIdWarning(null);
    clearStagedDocs();
    setModalOpen(true);
  };

  const openEditModal = (row) => {
    setEditing(row);
    setForm({
      ...EMPTY_FORM,
      loanId: row.loan_id || '',
      fullName: row.full_name || '',
      phone: row.phone || '',
      alternatePhone: row.alternate_phone || '',
      address: row.address || '',
      notes: row.notes || '',
      deviceName: row.device_name || '',
      imei: row.imei || '',
      devicePrice: String(row.device_price || ''),
      guarantorName: row.guarantor_name || '',
      guarantorImeiNumber: row.guarantor_imei_number || '',
      guarantorPhoneNumber: row.guarantor_phone_number || '',
      guarantorDeviceName: row.guarantor_device_name || '',
      guarantorRelationship: row.guarantor_relationship || '',
      guarantorRelationshipOther: row.guarantor_relationship_other || '',
    });
    setImeiWarning(null);
    setLoanIdWarning(null);
    setEditDocSummary({ loaded: false, missingRequired: [], uploadedCount: 0 });
    setShowEditDocValidation(false);
    setModalOpen(true);
  };

  useEffect(() => {
    if (searchParams.get('add') === '1') {
      openAddModal();
      const next = new URLSearchParams(searchParams);
      next.delete('add');
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loanIdWarning) {
      showToast(`Loan ID "${form.loanId.trim()}" already exists. Please enter a unique Loan ID.`, 'error');
      return;
    }
    if (imeiWarning) {
      showToast('Duplicate Customer IMEI is not allowed. Please enter a unique IMEI.', 'error');
      return;
    }
    if (editing && editDocSummary.loaded && editDocSummary.missingRequired.length > 0) {
      setShowEditDocValidation(true);
      showToast(`Missing mandatory document(s): ${editDocSummary.missingRequired.join(', ')}`, 'error');
      return;
    }
    setSaving(true);
    try {
      const guarantorPayload = {
        guarantorName: form.guarantorName || null,
        guarantorImeiNumber: form.guarantorImeiNumber || null,
        guarantorPhoneNumber: form.guarantorPhoneNumber || null,
        guarantorDeviceName: form.guarantorDeviceName || null,
        guarantorRelationship: form.guarantorRelationship || null,
        guarantorRelationshipOther: form.guarantorRelationship === 'Other' ? form.guarantorRelationshipOther || null : null,
      };

      if (editing) {
        await api.put(`/customers/${editing.id}`, {
          loanId: form.loanId.trim(),
          fullName: form.fullName,
          phone: form.phone,
          alternatePhone: form.alternatePhone || null,
          address: form.address || null,
          notes: form.notes || null,
          deviceId: editing.device_id,
          deviceName: form.deviceName,
          imei: form.imei.trim(),
          devicePrice: form.devicePrice ? Number(form.devicePrice) : undefined,
          ...guarantorPayload,
        });
        showToast('Customer and guarantor details updated');
      } else {
        const createdRes = await api.post('/customers', {
          loanId: form.loanId.trim(),
          fullName: form.fullName,
          phone: form.phone,
          alternatePhone: form.alternatePhone || null,
          address: form.address || null,
          notes: form.notes || null,
          deviceName: form.deviceName,
          imei: form.imei.trim(),
          devicePrice: Number(form.devicePrice),
          downPayment: Number(form.downPayment || 0),
          monthlyEmiAmount: form.monthlyEmiAmount ? Number(form.monthlyEmiAmount) : undefined,
          startDate: form.startDate,
          durationMonths: Number(form.durationMonths),
          dueDay: Number(form.dueDay),
          initialBounceAmount: Number(form.initialBounceAmount || fixedBounceAmount),
          additionalBounceAmount: 0,
          bounceIntervalDays: 0,
          maximumBounceAmount: Number(form.initialBounceAmount || fixedBounceAmount),
          partialPaymentPolicy: form.partialPaymentPolicy,
          ...guarantorPayload,
        });
        const newCustomerId = createdRes.data.data.customerId;
        const newLoanId = createdRes.data.data.loanId;
        const docsToUpload = Object.entries(stagedDocs).filter(([, entry]) => entry?.file);

        let failedCount = 0;
        for (const [slotKey, entry] of docsToUpload) {
          try {
            await uploadCustomerDocument(newCustomerId, {
              file: entry.file,
              documentType: entry.slot.documentType,
              documentLabel: entry.slot.documentLabel,
              onProgress: (pct) => setDocProgress((prev) => ({ ...prev, [slotKey]: pct })),
            });
            setDocUploaded((prev) => ({ ...prev, [slotKey]: true }));
          } catch (docErr) {
            failedCount += 1;
            showToast(`Saved ${newLoanId}, but ${entry.slot.cardTitle} failed: ${getApiErrorMessage(docErr)}`, 'error');
          }
        }

        if (failedCount === 0) {
          showToast(
            docsToUpload.length > 0
              ? `Created Loan ${newLoanId} & uploaded ${docsToUpload.length} document(s)!`
              : `Created Customer with Loan ID ${newLoanId}`
          );
        }
        clearStagedDocs();
      }
      setModalOpen(false);
      fetchCustomers();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Unable to save customer'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/customers/${deleteTarget.id}`);
      showToast(`Deleted "${deleteTarget.full_name}" (${deleteTarget.loan_id})`);
      setDeleteTarget(null);
      fetchCustomers();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to delete customer'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = async (format) => {
    try {
      await downloadReportFile('customers', format);
      showToast(`Exported customers to ${format.toUpperCase()}`);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Export failed'), 'error');
    }
  };

  const SortHeader = ({ column, label, align = 'left' }) => (
    <th
      onClick={() => handleSort(column)}
      className={`px-3 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-600 cursor-pointer hover:bg-slate-100 select-none whitespace-nowrap ${
        align === 'right' ? 'text-right' : 'text-left'
      }`}
    >
      <span className={`inline-flex items-center gap-1 ${align === 'right' ? 'justify-end' : ''}`}>
        {label}
        <ArrowUpDown className={`w-3 h-3 ${sortBy === column ? 'text-brand-600' : 'text-slate-400'}`} />
      </span>
    </th>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            {searchParams.get('focus') === 'guarantor'
              ? 'Guarantor Details Directory'
              : searchParams.get('focus') === 'documents'
                ? 'Customer Documents Directory'
                : 'Customer List'}
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            {searchParams.get('focus') === 'guarantor'
              ? 'Search by Guarantor Name or Phone, or click View to edit Guarantor Information.'
              : searchParams.get('focus') === 'documents'
                ? 'Select any customer (click View) and open their Documents tab to upload Camera, Gallery, or PDF files.'
                : 'Unique manual Loan IDs, customer & guarantor records, bounce rules, and Excel/PDF exports.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
          </button>
          <button
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
          >
            <FileText className="w-3.5 h-3.5" /> PDF
          </button>
          <button
            onClick={openAddModal}
            className="inline-flex items-center gap-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold px-4 py-2 rounded-lg shadow-sm transition"
          >
            <Plus className="w-4 h-4" /> Add Customer
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-5 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Loan ID, Customer, Phone, Guarantor, IMEI..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>
        <div className="md:col-span-2">
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Status</option>
            <option value="Paid">Paid</option>
            <option value="Partial">Partial</option>
            <option value="Pending">Pending</option>
            <option value="Overdue">Overdue</option>
          </select>
        </div>
        <div className="md:col-span-2">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => { setFromDate(e.target.value); setPage(1); }}
            className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
            title="Created From Date"
          />
        </div>
        <div className="md:col-span-2">
          <input
            type="date"
            value={toDate}
            onChange={(e) => { setToDate(e.target.value); setPage(1); }}
            className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
            title="Created To Date"
          />
        </div>
        <div className="md:col-span-1 flex gap-1.5">
          <button
            onClick={() => {
              setSearch(''); setStatusFilter(''); setFromDate(''); setToDate(''); setPage(1);
            }}
            className="flex-1 px-2 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
            title="Reset Filters"
          >
            Clear
          </button>
          <button onClick={fetchCustomers} className="p-2 border border-slate-300 rounded-lg hover:bg-slate-50" title="Refresh">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 16-Column Customer Table (includes Total EMI Due, Total EMI Bounce, Total Outstanding) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <SortHeader column="loanId" label="Loan ID" />
                <SortHeader column="name" label="Customer Name" />
                <SortHeader column="phone" label="Phone Number" />
                <SortHeader column="imei" label="IMEI Number" />
                <SortHeader column="device" label="Device Name" />
                <SortHeader column="downPayment" label="Down Payment" align="right" />
                <SortHeader column="remainingAmount" label="Remaining Amount" align="right" />
                <SortHeader column="emiAmount" label="Monthly EMI Amount" align="right" />
                <SortHeader column="startDate" label="EMI Start Date" />
                <SortHeader column="durationMonths" label="EMI Duration" align="right" />
                <SortHeader column="nextDueDate" label="EMI Due Date" />
                <SortHeader column="totalEmiDue" label="Total EMI Due Amount" align="right" />
                <SortHeader column="totalBounce" label="Total EMI Bounce Amount" align="right" />
                <SortHeader column="totalOutstanding" label="Total Outstanding Amount" align="right" />
                <SortHeader column="status" label="Payment Status" />
                <th className="px-3 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-600 text-right whitespace-nowrap">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={16} className="px-4 py-12 text-center text-slate-500">Loading customers...</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={16} className="px-4 py-12 text-center text-slate-500">No customers found.</td></tr>
              ) : (
                items.map((row) => (
                  <tr key={row.id} className={`hover:bg-slate-50/80 transition ${row.payment_status === 'Overdue' ? 'bg-rose-50/20' : ''}`}>
                    <td className="px-3 py-3 font-mono text-xs font-semibold text-brand-700 whitespace-nowrap">
                      <Link to={`/customers/${row.id}`} className="hover:underline">{row.loan_id}</Link>
                    </td>
                    <td className="px-3 py-3 font-medium text-slate-900 whitespace-nowrap">
                      <Link to={`/customers/${row.id}`} className="hover:text-brand-600">{row.full_name}</Link>
                      {row.bounce_count >= 2 && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-100 text-rose-700">
                          {row.bounce_count}x
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-slate-600 whitespace-nowrap tabular-nums">{row.phone}</td>
                    <td className="px-3 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">{row.imei || '—'}</td>
                    <td className="px-3 py-3 text-slate-800 whitespace-nowrap">{row.device_name || '—'}</td>
                    <td className="px-3 py-3 text-right text-slate-700 whitespace-nowrap tabular-nums">
                      {formatCurrency(row.down_payment)}
                    </td>
                    <td className="px-3 py-3 text-right font-medium text-slate-900 whitespace-nowrap tabular-nums">
                      {formatCurrency(row.remaining_amount)}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold text-brand-700 whitespace-nowrap tabular-nums">
                      {formatCurrency(row.monthly_emi_amount)}
                    </td>
                    <td className="px-3 py-3 text-slate-700 whitespace-nowrap tabular-nums">
                      {formatDateDMY(row.start_date)}
                    </td>
                    <td className="px-3 py-3 text-right text-slate-700 whitespace-nowrap tabular-nums">
                      {row.duration_months ? `${row.duration_months} Mo` : '—'}
                    </td>
                    <td className="px-3 py-3 text-slate-700 whitespace-nowrap tabular-nums">
                      <div>{row.next_due_date ? formatDateDMY(row.next_due_date) : 'Completed'}</div>
                      {row.due_day && (
                        <div className="text-[10px] text-slate-400">Day {row.due_day} monthly</div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold text-amber-700 whitespace-nowrap tabular-nums">
                      {formatCurrency(row.total_emi_due_amount ?? row.total_emi_pending)}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold text-rose-700 whitespace-nowrap tabular-nums">
                      {formatCurrency(row.total_emi_bounce_amount ?? row.pending_bounce_amount)}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                      <span className={`inline-block font-bold px-2 py-0.5 rounded-md ${
                        Number(row.total_outstanding_amount ?? 0) > 0
                          ? 'bg-slate-900 text-white'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}>
                        {formatCurrency(row.total_outstanding_amount ?? (Number(row.total_emi_pending || 0) + Number(row.pending_bounce_amount || 0)))}
                      </span>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap"><StatusBadge status={row.payment_status} /></td>
                    <td className="px-3 py-3 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-0.5">
                        {row.whatsapp_url && (
                          <a href={row.whatsapp_url} target="_blank" rel="noreferrer" title="WhatsApp Reminder" className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50">
                            <MessageCircle className="w-4 h-4" />
                          </a>
                        )}
                        <Link to={`/customers/${row.id}`} title="View" className="p-1.5 rounded-lg text-brand-600 hover:bg-blue-50">
                          <Eye className="w-4 h-4" />
                        </Link>
                        <button onClick={() => openEditModal(row)} title="Edit" className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100">
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button onClick={() => setDeleteTarget(row)} title="Delete" className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          page={pagination.page}
          totalPages={pagination.totalPages}
          total={pagination.total}
          limit={pagination.limit}
          onPageChange={setPage}
        />
      </div>

      {/* Add / Edit Customer Modal — Organized into 3 Clear Sections */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Customer — ${editing.loan_id}` : 'Add New Customer'}
        subtitle={
          editing
            ? 'Update customer, guarantor, and encrypted KYC documents directly inside this modal.'
            : 'Fill in Loan & Customer Details, optional Guarantor Details, and EMI & Verification Documents.'
        }
        size="xl"
      >
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* SECTION A: Loan & Customer Details */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-brand-600" />
                Section A: Loan &amp; Customer Details
              </h4>
              <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 font-medium text-[11px] border border-amber-200">
                Manual Unique Loan ID
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Loan ID (Manual Entry) *</label>
                <input
                  type="text"
                  required
                  value={form.loanId}
                  onChange={(e) => setForm({ ...form, loanId: e.target.value })}
                  placeholder="e.g. LN-2026-001"
                  className={`w-full px-3 py-2 text-sm font-mono bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                    loanIdWarning
                      ? 'border-rose-400 focus:ring-rose-500'
                      : 'border-slate-300 focus:ring-brand-500'
                  }`}
                />
                {loanIdWarning && (
                  <p className="text-[11px] text-rose-600 mt-1">
                    Already assigned to <strong>{loanIdWarning.full_name}</strong> ({loanIdWarning.phone})
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Customer Name *</label>
                <input type="text" required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} placeholder="Full name" className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Customer Phone Number *</label>
                <input type="text" required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Primary phone" className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Device Name *</label>
                <input type="text" required value={form.deviceName} onChange={(e) => setForm({ ...form, deviceName: e.target.value })} placeholder="e.g. iPhone 15 Pro" className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Customer IMEI Number *</label>
                <input type="text" required value={form.imei} onChange={(e) => setForm({ ...form, imei: e.target.value })} placeholder="15-digit IMEI" className="w-full px-3 py-2 font-mono text-sm bg-white border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Alternate Phone (Optional)</label>
                <input type="text" value={form.alternatePhone} onChange={(e) => setForm({ ...form, alternatePhone: e.target.value })} placeholder="Alternate phone" className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg" />
              </div>
            </div>

            {imeiWarning && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <strong>Duplicate Customer IMEI blocked!</strong> Already registered to {imeiWarning.customer_name} ({imeiWarning.device_name}).
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Customer Address</label>
                <textarea rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Full address" className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
                <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Additional notes" className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg" />
              </div>
            </div>
          </div>

          {/* SECTION B: Guarantor Details (Optional) */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-800 flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-indigo-600" />
                Section B: Guarantor Details (Optional)
              </h4>
              <span className="text-[11px] text-indigo-600">Kept separate from customer details &amp; IMEI</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Guarantor Name</label>
                <input type="text" value={form.guarantorName} onChange={(e) => setForm({ ...form, guarantorName: e.target.value })} placeholder="Full name" className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Guarantor Phone Number</label>
                <input type="text" value={form.guarantorPhoneNumber} onChange={(e) => setForm({ ...form, guarantorPhoneNumber: e.target.value })} placeholder="Phone number" className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Guarantor Relationship</label>
                <select
                  value={form.guarantorRelationship}
                  onChange={(e) => setForm({ ...form, guarantorRelationship: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="">Select relationship...</option>
                  {RELATIONSHIPS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Guarantor Device Name</label>
                <input type="text" value={form.guarantorDeviceName} onChange={(e) => setForm({ ...form, guarantorDeviceName: e.target.value })} placeholder="Guarantor device model" className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Guarantor IMEI Number</label>
                <input type="text" value={form.guarantorImeiNumber} onChange={(e) => setForm({ ...form, guarantorImeiNumber: e.target.value })} placeholder="Guarantor device IMEI" className="w-full px-3 py-2 font-mono text-sm bg-white border border-slate-300 rounded-lg" />
              </div>
              {form.guarantorRelationship === 'Other' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Specify Relationship *</label>
                  <input
                    type="text"
                    required
                    value={form.guarantorRelationshipOther}
                    onChange={(e) => setForm({ ...form, guarantorRelationshipOther: e.target.value })}
                    placeholder="e.g. Colleague, Neighbor"
                    className="w-full px-3 py-2 text-sm bg-white border border-indigo-400 rounded-lg"
                  />
                </div>
              )}
            </div>
          </div>

          {/* SECTION C (Edit Mode): Customer & Guarantor Documents */}
          {editing && (
            <EditCustomerDocumentsSection
              customerId={editing.id}
              disabled={saving}
              showMissingError={showEditDocValidation}
              onDocsSummaryChange={setEditDocSummary}
            />
          )}

          {/* SECTION C (Create Mode): EMI & Documents */}
          {!editing && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Section C: EMI &amp; Documents
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Device Price (₹) *</label>
                  <input type="number" step="0.01" min="1" required value={form.devicePrice} onChange={(e) => setForm({ ...form, devicePrice: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Down Payment (₹)</label>
                  <input type="number" step="0.01" min="0" value={form.downPayment} onChange={(e) => setForm({ ...form, downPayment: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Remaining Amount (Auto)</label>
                  <div className="px-3 py-2 text-sm font-semibold bg-slate-50 border border-slate-200 rounded-lg text-slate-800 tabular-nums">
                    {formatCurrency(remainingAmount)}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">EMI Duration (Months) *</label>
                  <input type="number" min="1" max="120" required value={form.durationMonths} onChange={(e) => setForm({ ...form, durationMonths: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Monthly EMI Amount (₹){' '}
                    {suggestedEmi && (
                      <button type="button" onClick={() => setForm({ ...form, monthlyEmiAmount: suggestedEmi })} className="text-brand-600 hover:underline font-normal ml-1">
                        Use ₹{suggestedEmi}
                      </button>
                    )}
                  </label>
                  <input type="number" step="0.01" min="1" placeholder={suggestedEmi || 'Auto'} value={form.monthlyEmiAmount} onChange={(e) => setForm({ ...form, monthlyEmiAmount: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Start Date *</label>
                    <input type="date" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="w-full px-2 py-2 text-xs border border-slate-300 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Due Date *</label>
                    <input type="number" min="1" max="31" required value={form.dueDay} onChange={(e) => setForm({ ...form, dueDay: e.target.value })} className="w-full px-2 py-2 text-sm border border-slate-300 rounded-lg" />
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-dashed border-slate-200">
                <h5 className="text-[11px] font-bold uppercase tracking-wider text-rose-600 mb-2">
                  Fixed EMI Bounce Charge Policy
                </h5>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Fixed Bounce Charge per Overdue EMI (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={form.initialBounceAmount}
                      onChange={(e) => setForm({ ...form, initialBounceAmount: e.target.value, maximumBounceAmount: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex items-end">
                    <div className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                      Platform default configured by Super Admin: <strong className="text-rose-700">{formatCurrency(fixedBounceAmount)}</strong>
                    </div>
                  </div>
                </div>
                <BounceSchedulePreview
                  fixedBounceAmount={fixedBounceAmount}
                  initialBounceAmount={form.initialBounceAmount}
                />
              </div>

              <CustomerDocumentsSection
                stagedDocs={stagedDocs}
                onChangeStagedDocs={setStagedDocs}
                progressMap={docProgress}
                uploadedKeys={docUploaded}
                disabled={saving}
              />
            </div>
          )}

          <div className="sticky -bottom-5 -mx-6 px-6 py-3.5 bg-white/95 backdrop-blur-xs border-t border-slate-200 flex justify-end gap-3 z-10">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg bg-white hover:bg-slate-50">Cancel</button>
            <button type="submit" disabled={saving || Boolean(imeiWarning) || Boolean(loanIdWarning)} className="px-5 py-2 text-sm font-semibold text-white bg-brand-600 hover:bg-brand-700 rounded-lg disabled:opacity-60">
              {saving ? 'Saving...' : editing ? 'Update Customer' : 'Save Customer & Loan'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete Customer"
        message={
          deleteTarget
            ? `Permanently delete Loan ${deleteTarget.loan_id} (${deleteTarget.full_name}) and all linked devices, EMI schedules, payments, bounces, and encrypted documents?`
            : ''
        }
        confirmLabel="Delete Permanently"
      />
    </div>
  );
}
