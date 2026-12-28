import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  Building2,
  CheckCircle2,
  PauseCircle,
  AlertTriangle,
  Users,
  IndianRupee,
  TrendingUp,
  Plus,
  Search,
  Eye,
  Pencil,
  KeyRound,
  Archive,
  Ban,
  PlayCircle,
  LogOut,
  RefreshCw,
  Copy,
  Check,
  Sparkles,
  FileClock,
  LayoutDashboard,
  Settings,
  BookOpen,
} from 'lucide-react';
import api, { getApiErrorMessage } from '../api/client';
import { formatCurrency, formatDateDMY, todayISO } from '../utils/format';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Modal from '../components/Modal';
import ConfirmDialog from '../components/ConfirmDialog';
import Pagination from '../components/Pagination';

function addYearsISO(years = 1) {
  const dt = new Date();
  dt.setUTCFullYear(dt.getUTCFullYear() + years);
  return dt.toISOString().slice(0, 10);
}

function generateStrongPassword(length = 12) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#$';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

const STATUS_BADGE_MAP = {
  Active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Inactive: 'bg-slate-100 text-slate-600 border-slate-200',
  Blocked: 'bg-rose-50 text-rose-700 border-rose-200',
  Expired: 'bg-amber-50 text-amber-800 border-amber-200',
  Archived: 'bg-purple-50 text-purple-700 border-purple-200',
};

const EMPTY_FORM = {
  businessName: '',
  ownerName: '',
  phone: '',
  email: '',
  address: '',
  username: '',
  password: '',
  confirmPassword: '',
  startDate: todayISO(),
  expiryDate: addYearsISO(1),
  accountStatus: 'Active',
  notes: '',
};

export default function SuperAdminDashboardPage() {
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [tab, setTab] = useState('dashboard'); // dashboard | accounts | audit
  const [dashData, setDashData] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 15, totalPages: 1 });
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditPagination, setAuditPagination] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });
  const [fixedBounceInput, setFixedBounceInput] = useState('600');
  const [supportForm, setSupportForm] = useState({
    supportPhone: '',
    supportEmail: '',
    supportWhatsapp: '',
    supportHours: '',
    supportAddress: '',
    supportNote: '',
  });
  const [savingSettings, setSavingSettings] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [credentialsModal, setCredentialsModal] = useState(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const [viewTenant, setViewTenant] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [resetForm, setResetForm] = useState({ newPassword: '', confirmPassword: '' });
  const [statusConfirm, setStatusConfirm] = useState(null);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await api.get('/super-admin/dashboard');
      setDashData(res.data.data);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to load platform stats'), 'error');
    }
  }, [showToast]);

  const loadTenants = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/super-admin/tenants', {
        params: { search, status: statusFilter, page, limit: 15 },
      });
      setTenants(res.data.data.items);
      setPagination(res.data.data.pagination);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to load business accounts'), 'error');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, page, showToast]);

  const loadAuditLogs = useCallback(async () => {
    try {
      const res = await api.get('/super-admin/audit-logs', {
        params: { page: auditPage, limit: 20 },
      });
      setAuditLogs(res.data.data.items);
      setAuditPagination(res.data.data.pagination);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to load audit logs'), 'error');
    }
  }, [auditPage, showToast]);

  useEffect(() => {
    loadDashboard();
    loadTenants();
  }, [loadDashboard, loadTenants]);

  useEffect(() => {
    if (tab === 'audit') loadAuditLogs();
    if (tab === 'settings') {
      api
        .get('/super-admin/settings')
        .then((res) => {
          const d = res.data?.data || {};
          setFixedBounceInput(String(d.fixedBounceAmount ?? 600));
          setSupportForm({
            supportPhone: d.supportPhone || '',
            supportEmail: d.supportEmail || '',
            supportWhatsapp: d.supportWhatsapp || '',
            supportHours: d.supportHours || '',
            supportAddress: d.supportAddress || '',
            supportNote: d.supportNote || '',
          });
        })
        .catch(() => {});
    }
  }, [tab, loadAuditLogs]);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await api.put('/super-admin/settings', {
        fixedBounceAmount: Number(fixedBounceInput),
        ...supportForm,
      });
      showToast(res.data.message);
      setFixedBounceInput(String(res.data.data.fixedBounceAmount));
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to save platform settings'), 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/super-admin/login', { replace: true });
  };

  const openCreateModal = () => {
    setEditing(null);
    const autoPass = generateStrongPassword(10);
    setForm({
      ...EMPTY_FORM,
      startDate: todayISO(),
      expiryDate: addYearsISO(1),
      password: autoPass,
      confirmPassword: autoPass,
    });
    setFormModalOpen(true);
  };

  const openEditModal = (t) => {
    setEditing(t);
    setForm({
      ...EMPTY_FORM,
      businessName: t.business_name,
      ownerName: t.owner_name,
      phone: t.phone,
      email: t.email || '',
      address: t.address || '',
      username: t.username,
      startDate: t.start_date,
      expiryDate: t.expiry_date,
      accountStatus: t.account_status,
      notes: t.notes || '',
    });
    setFormModalOpen(true);
  };

  const handleGenerateUsername = () => {
    const slug = (form.businessName || 'business')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .slice(0, 12);
    const rand = String(Math.floor(100 + Math.random() * 900));
    setForm((prev) => ({ ...prev, username: `${slug || 'biz'}${rand}` }));
  };

  const handleGeneratePassword = () => {
    const p = generateStrongPassword(10);
    setForm((prev) => ({ ...prev, password: p, confirmPassword: p }));
  };

  const handleSubmitTenant = async (e) => {
    e.preventDefault();
    if (!editing && form.password !== form.confirmPassword) {
      showToast('Passwords do not match', 'error');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/super-admin/tenants/${editing.id}`, {
          businessName: form.businessName,
          ownerName: form.ownerName,
          phone: form.phone,
          email: form.email || null,
          address: form.address || null,
          username: form.username.trim(),
          startDate: form.startDate,
          expiryDate: form.expiryDate,
          accountStatus: form.accountStatus,
          notes: form.notes || null,
        });
        showToast('Business account updated');
      } else {
        const res = await api.post('/super-admin/tenants', {
          businessName: form.businessName,
          ownerName: form.ownerName,
          phone: form.phone,
          email: form.email || null,
          address: form.address || null,
          username: form.username.trim(),
          password: form.password,
          confirmPassword: form.confirmPassword,
          startDate: form.startDate,
          expiryDate: form.expiryDate,
          accountStatus: form.accountStatus,
          notes: form.notes || null,
        });
        setCredentialsModal({
          title: 'Business Account Created!',
          businessCode: res.data.data.business_code,
          businessName: res.data.data.business_name,
          username: res.data.data.username,
          password: form.password,
          loginUrl: `${window.location.origin}/login`,
        });
        showToast(`Created ${res.data.data.business_name} (${res.data.data.business_code})`);
      }
      setFormModalOpen(false);
      loadDashboard();
      loadTenants();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to save business account'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async () => {
    if (!statusConfirm) return;
    try {
      await api.post(`/super-admin/tenants/${statusConfirm.tenant.id}/status`, {
        status: statusConfirm.status,
      });
      showToast(`Account marked as ${statusConfirm.status}`);
      setStatusConfirm(null);
      loadDashboard();
      loadTenants();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Status update failed'), 'error');
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetForm.newPassword !== resetForm.confirmPassword) {
      showToast('Passwords do not match', 'error');
      return;
    }
    try {
      await api.post(`/super-admin/tenants/${resetTarget.id}/reset-password`, resetForm);
      setCredentialsModal({
        title: 'Password Reset Complete',
        businessCode: resetTarget.business_code,
        businessName: resetTarget.business_name,
        username: resetTarget.username,
        password: resetForm.newPassword,
        loginUrl: `${window.location.origin}/login`,
      });
      setResetTarget(null);
      showToast('Password reset and old sessions revoked');
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Password reset failed'), 'error');
    }
  };

  const openViewModal = async (t) => {
    try {
      const res = await api.get(`/super-admin/tenants/${t.id}`);
      setViewTenant(res.data.data);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to load details'), 'error');
    }
  };

  const copyCredentials = () => {
    if (!credentialsModal) return;
    const text = `FinTrack EMI Login Credentials\nBusiness: ${credentialsModal.businessName} (${credentialsModal.businessCode})\nLogin URL: ${credentialsModal.loginUrl}\nUsername: ${credentialsModal.username}\nPassword: ${credentialsModal.password}`;
    navigator.clipboard.writeText(text).then(() => {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    });
  };

  const s = dashData?.summary || {};

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="bg-slate-950 text-white border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-indigo-600 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm sm:text-base leading-tight truncate">
                FinTrack SaaS • Super Admin
              </div>
              <div className="text-[11px] text-indigo-300 truncate">Platform Owner Control Center</div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={() => navigate('/user-guide')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
              title="Open User Manual & Help"
            >
              <BookOpen className="w-4 h-4" />
              <span className="hidden sm:inline">User Guide</span>
            </button>
            <button
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">New Business Account</span>
            </button>
            <div className="hidden md:block text-right border-l border-slate-800 pl-3">
              <div className="text-xs font-semibold">{user?.name}</div>
              <div className="text-[11px] text-slate-400">{user?.username || user?.email}</div>
            </div>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white transition"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 flex gap-1 border-t border-slate-900 overflow-x-auto">
          {[
            { id: 'dashboard', label: 'Platform Overview', icon: LayoutDashboard },
            { id: 'accounts', label: 'Business Account Management', icon: Building2 },
            { id: 'settings', label: 'Platform Settings', icon: Settings },
            { id: 'audit', label: 'Super Admin Audit Logs', icon: FileClock },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 inline-flex items-center gap-2 whitespace-nowrap transition ${
                tab === id
                  ? 'border-indigo-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="flex-1 max-w-[1600px] w-full mx-auto p-4 sm:p-6 space-y-6">
        {/* 7 Summary Cards (always visible on Overview & Accounts) */}
        {(tab === 'dashboard' || tab === 'accounts') && (
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold uppercase">
                <span>Total Accounts</span>
                <Building2 className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="text-2xl font-bold text-slate-900 mt-1.5">{s.totalAccounts ?? 0}</div>
            </div>
            <div className="bg-white rounded-xl border border-emerald-200 p-4 shadow-xs">
              <div className="flex items-center justify-between text-emerald-700 text-[11px] font-semibold uppercase">
                <span>Active</span>
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div className="text-2xl font-bold text-emerald-800 mt-1.5">{s.activeAccounts ?? 0}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold uppercase">
                <span>Inactive</span>
                <PauseCircle className="w-4 h-4" />
              </div>
              <div className="text-2xl font-bold text-slate-700 mt-1.5">
                {(s.inactiveAccounts ?? 0) + (s.blockedAccounts ?? 0)}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-amber-200 p-4 shadow-xs">
              <div className="flex items-center justify-between text-amber-700 text-[11px] font-semibold uppercase">
                <span>Expired</span>
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="text-2xl font-bold text-amber-800 mt-1.5">{s.expiredAccounts ?? 0}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center justify-between text-blue-700 text-[11px] font-semibold uppercase">
                <span>All Customers</span>
                <Users className="w-4 h-4" />
              </div>
              <div className="text-2xl font-bold text-slate-900 mt-1.5">{s.totalCustomers ?? 0}</div>
            </div>
            <div className="bg-white rounded-xl border border-emerald-200 p-4 shadow-xs">
              <div className="flex items-center justify-between text-emerald-700 text-[11px] font-semibold uppercase">
                <span>EMI Collected</span>
                <TrendingUp className="w-4 h-4" />
              </div>
              <div className="text-lg font-bold text-emerald-800 mt-2 tabular-nums">
                {formatCurrency(s.totalEmiCollected ?? 0)}
              </div>
            </div>
            <div className="bg-slate-900 text-white rounded-xl p-4 shadow-xs">
              <div className="flex items-center justify-between text-slate-300 text-[11px] font-semibold uppercase">
                <span>Outstanding</span>
                <IndianRupee className="w-4 h-4 text-rose-400" />
              </div>
              <div className="text-lg font-bold mt-2 tabular-nums">
                {formatCurrency(s.totalOutstandingAmount ?? 0)}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Bounce due: {formatCurrency(s.totalBouncePending ?? 0)}
              </div>
            </div>
          </div>
        )}

        {/* Expiring soon alert banner */}
        {tab === 'dashboard' && dashData?.expiringSoon?.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-sm text-amber-900">
              <strong>{dashData.expiringSoon.length} business account(s) expiring within 30 days:</strong>{' '}
              {dashData.expiringSoon.map((a) => `${a.business_name} (${formatDateDMY(a.expiry_date)})`).join(', ')}
            </div>
          </div>
        )}

        {/* Business Accounts Table (shown on both Dashboard and Accounts tab) */}
        {(tab === 'dashboard' || tab === 'accounts') && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Business Accounts</h2>
                <p className="text-xs text-slate-500">
                  Each business account operates in its own isolated PostgreSQL tenant workspace.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                    placeholder="Search business, owner, username..."
                    className="pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                  className="px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">All Status</option>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                  <option value="Blocked">Blocked</option>
                  <option value="Expired">Expired</option>
                  <option value="Archived">Archived</option>
                </select>
                <button
                  onClick={() => { loadDashboard(); loadTenants(); }}
                  className="p-2 border border-slate-300 rounded-lg hover:bg-slate-50"
                  title="Refresh"
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3 whitespace-nowrap">Business ID</th>
                    <th className="px-4 py-3 whitespace-nowrap">Business Name</th>
                    <th className="px-4 py-3 whitespace-nowrap">Owner Name</th>
                    <th className="px-4 py-3 whitespace-nowrap">Phone Number</th>
                    <th className="px-4 py-3 whitespace-nowrap">Username</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Customers</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Outstanding</th>
                    <th className="px-4 py-3 whitespace-nowrap">Start Date</th>
                    <th className="px-4 py-3 whitespace-nowrap">Expiry Date</th>
                    <th className="px-4 py-3 whitespace-nowrap">Status</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr><td colSpan={11} className="px-4 py-10 text-center text-slate-500">Loading business accounts...</td></tr>
                  ) : tenants.length === 0 ? (
                    <tr><td colSpan={11} className="px-4 py-10 text-center text-slate-500">No business accounts found.</td></tr>
                  ) : (
                    tenants.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/80 transition">
                        <td className="px-4 py-3 font-mono text-xs font-bold text-indigo-700 whitespace-nowrap">{t.business_code}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">{t.business_name}</td>
                        <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{t.owner_name}</td>
                        <td className="px-4 py-3 text-slate-600 whitespace-nowrap tabular-nums">{t.phone}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-800 whitespace-nowrap">{t.username}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">{t.stats.customers_count}</td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                          {formatCurrency(t.stats.total_outstanding)}
                        </td>
                        <td className="px-4 py-3 text-slate-600 whitespace-nowrap tabular-nums">{formatDateDMY(t.start_date)}</td>
                        <td className={`px-4 py-3 whitespace-nowrap tabular-nums ${t.effective_status === 'Expired' ? 'text-rose-600 font-bold' : 'text-slate-600'}`}>
                          {formatDateDMY(t.expiry_date)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${STATUS_BADGE_MAP[t.effective_status] || STATUS_BADGE_MAP.Inactive}`}>
                            {t.effective_status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button onClick={() => openViewModal(t)} title="View Details" className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50">
                              <Eye className="w-4 h-4" />
                            </button>
                            <button onClick={() => openEditModal(t)} title="Edit" className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100">
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button onClick={() => { setResetTarget(t); const p = generateStrongPassword(10); setResetForm({ newPassword: p, confirmPassword: p }); }} title="Reset Password" className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50">
                              <KeyRound className="w-4 h-4" />
                            </button>
                            {t.account_status === 'Active' ? (
                              <button onClick={() => setStatusConfirm({ tenant: t, status: 'Inactive', title: 'Deactivate Business Account', msg: `Deactivate "${t.business_name}"? Users will be signed out immediately, and data is preserved.` })} title="Deactivate" className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100">
                                <PauseCircle className="w-4 h-4" />
                              </button>
                            ) : (
                              <button onClick={() => setStatusConfirm({ tenant: t, status: 'Active', title: 'Activate Business Account', msg: `Reactivate "${t.business_name}" so the business owner can sign in again?` })} title="Activate" className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50">
                                <PlayCircle className="w-4 h-4" />
                              </button>
                            )}
                            {t.account_status !== 'Blocked' && (
                              <button onClick={() => setStatusConfirm({ tenant: t, status: 'Blocked', title: 'Block Business Account', msg: `Block "${t.business_name}" immediately? Existing data will remain untouched.` })} title="Block" className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50">
                                <Ban className="w-4 h-4" />
                              </button>
                            )}
                            {t.account_status !== 'Archived' && (
                              <button onClick={() => setStatusConfirm({ tenant: t, status: 'Archived', title: 'Archive Business Account', msg: `Archive "${t.business_name}"? All records are preserved safely.` })} title="Archive" className="p-1.5 rounded-lg text-purple-600 hover:bg-purple-50">
                                <Archive className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} limit={pagination.limit} onPageChange={setPage} />
          </div>
        )}

        {/* Platform Settings Tab */}
        {tab === 'settings' && (
          <div className="max-w-2xl bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-5 border-b border-slate-200">
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Settings className="w-5 h-5 text-indigo-600" />
                Platform Settings &amp; Help/Support Contact Details
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Configure the global fixed EMI bounce charge and the support contact details shown inside the User Manual &amp; PDF Guide.
              </p>
            </div>
            <form onSubmit={handleSaveSettings} className="p-5 space-y-5">
              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                  Fixed EMI Bounce Charge (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100000"
                  required
                  value={fixedBounceInput}
                  onChange={(e) => setFixedBounceInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-base font-bold text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <p className="text-xs text-slate-500 mt-1.5">
                  Default is <strong>₹600.00</strong>. Only one bounce charge is generated per overdue installment (no 15-day recurring increases). Existing historical bounce records remain unchanged.
                </p>
              </div>

              <div className="border-t border-slate-200 pt-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-700">
                  Help &amp; Support Contacts (Displayed in User Manual)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Support Phone</label>
                    <input type="text" value={supportForm.supportPhone} onChange={(e) => setSupportForm({ ...supportForm, supportPhone: e.target.value })} placeholder="+91 98765 43210" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Support Email</label>
                    <input type="email" value={supportForm.supportEmail} onChange={(e) => setSupportForm({ ...supportForm, supportEmail: e.target.value })} placeholder="support@fintrack.local" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">WhatsApp Number</label>
                    <input type="text" value={supportForm.supportWhatsapp} onChange={(e) => setSupportForm({ ...supportForm, supportWhatsapp: e.target.value })} placeholder="+91 98765 43210" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Working Hours</label>
                    <input type="text" value={supportForm.supportHours} onChange={(e) => setSupportForm({ ...supportForm, supportHours: e.target.value })} placeholder="Mon-Sat, 9:30 AM - 6:30 PM IST" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Office Address</label>
                    <input type="text" value={supportForm.supportAddress} onChange={(e) => setSupportForm({ ...supportForm, supportAddress: e.target.value })} placeholder="Office address" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Support Note / Instructions</label>
                    <textarea rows={2} value={supportForm.supportNote} onChange={(e) => setSupportForm({ ...supportForm, supportNote: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg disabled:opacity-60"
              >
                {savingSettings ? 'Saving...' : 'Save Platform & Support Settings'}
              </button>
            </form>
          </div>
        )}

        {/* Super Admin Audit Logs Tab */}
        {tab === 'audit' && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200">
              <h2 className="text-lg font-bold text-slate-900">Super Admin Audit Logs</h2>
              <p className="text-xs text-slate-500">All tenant creation, status changes, password resets, and platform logins.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.length === 0 ? (
                    <tr><td colSpan={4} className="px-4 py-8 text-center text-slate-500">No audit entries yet.</td></tr>
                  ) : auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">{new Date(log.createdAt).toLocaleString()}</td>
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold text-indigo-700">{log.action}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-700">{log.user?.username || log.user?.email || 'system'}</td>
                      <td className="px-4 py-2.5 text-xs font-mono text-slate-600 max-w-md truncate">{log.details ? JSON.stringify(log.details) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={auditPagination.page} totalPages={auditPagination.totalPages} total={auditPagination.total} limit={auditPagination.limit} onPageChange={setAuditPage} />
          </div>
        )}
      </main>

      {/* Create / Edit Business Account Modal */}
      <Modal
        open={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        title={editing ? `Edit Business — ${editing.business_code}` : 'Create New Business Account'}
        subtitle="Each business gets a unique Tenant ID and completely isolated database workspace."
        size="lg"
      >
        <form onSubmit={handleSubmitTenant} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Business Name *</label>
              <input type="text" required value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} placeholder="e.g. Royal Mobile Finance" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Owner Name *</label>
              <input type="text" required value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} placeholder="Owner full name" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number *</label>
              <input type="text" required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91 98765 43210" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="owner@business.com" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Business Address</label>
              <textarea rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Full business address" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">Username / Login ID *</label>
                <button type="button" onClick={handleGenerateUsername} className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline">
                  <Sparkles className="w-3 h-3" /> Auto-Generate
                </button>
              </div>
              <input type="text" required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="e.g. business002" className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg" />
            </div>

            {!editing && (
              <>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700">Password *</label>
                    <button type="button" onClick={handleGeneratePassword} className="text-[11px] font-semibold text-indigo-600 hover:underline">
                      Generate
                    </button>
                  </div>
                  <input type="text" required minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Confirm Password *</label>
                  <input type="text" required minLength={6} value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg" />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Account Start Date *</label>
              <input type="date" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Account Expiry Date *</label>
              <input type="date" required value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Account Status</label>
              <select value={form.accountStatus} onChange={(e) => setForm({ ...form, accountStatus: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
                <option value="Blocked">Blocked</option>
                {editing && <option value="Archived">Archived</option>}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setFormModalOpen(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">Cancel</button>
            <button type="submit" disabled={saving} className="px-5 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-60">
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Business Account'}
            </button>
          </div>
        </form>
      </Modal>

      {/* One-time Credentials Copy Modal */}
      <Modal open={Boolean(credentialsModal)} onClose={() => setCredentialsModal(null)} title={credentialsModal?.title || 'Credentials'} size="sm">
        {credentialsModal && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600">
              Share these login details securely with the business owner. The password is stored hashed with bcrypt and cannot be viewed again.
            </p>
            <div className="rounded-xl bg-slate-900 text-slate-100 p-4 font-mono text-xs space-y-2">
              <div><span className="text-slate-400">Business:</span> {credentialsModal.businessName} ({credentialsModal.businessCode})</div>
              <div><span className="text-slate-400">Login URL:</span> {credentialsModal.loginUrl}</div>
              <div><span className="text-slate-400">Username:</span> <strong className="text-emerald-300">{credentialsModal.username}</strong></div>
              <div><span className="text-slate-400">Password:</span> <strong className="text-amber-300">{credentialsModal.password}</strong></div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={copyCredentials} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700">
                {copiedKey ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copiedKey ? 'Copied!' : 'Copy Credentials'}
              </button>
              <button onClick={() => setCredentialsModal(null)} className="px-4 py-2 text-xs border border-slate-300 rounded-lg">Done</button>
            </div>
          </div>
        )}
      </Modal>

      {/* View Business Account Details Modal */}
      <Modal open={Boolean(viewTenant)} onClose={() => setViewTenant(null)} title={viewTenant ? `${viewTenant.business_name} (${viewTenant.business_code})` : ''} size="lg">
        {viewTenant && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="bg-slate-50 rounded-lg p-3 border border-slate-200"><div className="text-[10px] uppercase font-semibold text-slate-500">Customers</div><div className="text-xl font-bold">{viewTenant.stats.customers_count}</div></div>
              <div className="bg-slate-50 rounded-lg p-3 border border-slate-200"><div className="text-[10px] uppercase font-semibold text-slate-500">Devices</div><div className="text-xl font-bold">{viewTenant.stats.devices_count}</div></div>
              <div className="bg-emerald-50 rounded-lg p-3 border border-emerald-200"><div className="text-[10px] uppercase font-semibold text-emerald-700">EMI Collected</div><div className="text-lg font-bold text-emerald-800 tabular-nums">{formatCurrency(viewTenant.stats.emi_collected)}</div></div>
              <div className="bg-amber-50 rounded-lg p-3 border border-amber-200"><div className="text-[10px] uppercase font-semibold text-amber-700">EMI Due</div><div className="text-lg font-bold text-amber-800 tabular-nums">{formatCurrency(viewTenant.stats.emi_due)}</div></div>
              <div className="bg-rose-50 rounded-lg p-3 border border-rose-200"><div className="text-[10px] uppercase font-semibold text-rose-700">Bounce Pending</div><div className="text-lg font-bold text-rose-800 tabular-nums">{formatCurrency(viewTenant.stats.bounce_pending)}</div></div>
              <div className="bg-slate-900 text-white rounded-lg p-3"><div className="text-[10px] uppercase font-semibold text-slate-300">Total Outstanding</div><div className="text-lg font-bold tabular-nums">{formatCurrency(viewTenant.stats.total_outstanding)}</div></div>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm bg-slate-50/70 rounded-xl border border-slate-200 p-4">
              <div><dt className="text-[11px] uppercase text-slate-400">Tenant ID</dt><dd className="font-mono text-xs">{viewTenant.id}</dd></div>
              <div><dt className="text-[11px] uppercase text-slate-400">Login Username</dt><dd className="font-mono font-bold text-indigo-700">{viewTenant.username}</dd></div>
              <div><dt className="text-[11px] uppercase text-slate-400">Owner</dt><dd>{viewTenant.owner_name}</dd></div>
              <div><dt className="text-[11px] uppercase text-slate-400">Phone</dt><dd>{viewTenant.phone}</dd></div>
              <div><dt className="text-[11px] uppercase text-slate-400">Email</dt><dd>{viewTenant.email || '—'}</dd></div>
              <div><dt className="text-[11px] uppercase text-slate-400">Status</dt><dd>{viewTenant.effective_status}</dd></div>
              <div><dt className="text-[11px] uppercase text-slate-400">Start Date</dt><dd>{formatDateDMY(viewTenant.start_date)}</dd></div>
              <div><dt className="text-[11px] uppercase text-slate-400">Expiry Date</dt><dd>{formatDateDMY(viewTenant.expiry_date)}</dd></div>
              <div className="col-span-2"><dt className="text-[11px] uppercase text-slate-400">Address</dt><dd>{viewTenant.address || '—'}</dd></div>
            </dl>
          </div>
        )}
      </Modal>

      {/* Reset Password Modal */}
      <Modal open={Boolean(resetTarget)} onClose={() => setResetTarget(null)} title={`Reset Password — ${resetTarget?.username || ''}`} subtitle="All active sessions for this business account will be signed out immediately." size="sm">
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1">New Password *</label>
            <input type="text" required minLength={6} value={resetForm.newPassword} onChange={(e) => setResetForm({ ...resetForm, newPassword: e.target.value })} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Confirm New Password *</label>
            <input type="text" required minLength={6} value={resetForm.confirmPassword} onChange={(e) => setResetForm({ ...resetForm, confirmPassword: e.target.value })} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setResetTarget(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-semibold bg-amber-600 text-white rounded-lg hover:bg-amber-700">Reset Password</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(statusConfirm)}
        onClose={() => setStatusConfirm(null)}
        onConfirm={handleStatusChange}
        title={statusConfirm?.title || 'Update Status'}
        message={statusConfirm?.msg || ''}
        confirmLabel={`Mark as ${statusConfirm?.status || ''}`}
      />
    </div>
  );
}
