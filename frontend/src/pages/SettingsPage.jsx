import React, { useEffect, useState } from 'react';
import { ShieldCheck, UserPlus, KeyRound, ScrollText } from 'lucide-react';
import api, { getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function SettingsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [users, setUsers] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '' });
  const [savingPw, setSavingPw] = useState(false);

  const [staffForm, setStaffForm] = useState({ name: '', email: '', password: '', role: 'staff' });
  const [savingStaff, setSavingStaff] = useState(false);

  const loadAdminData = () => {
    if (user?.role !== 'admin') return;
    api.get('/auth/users').then((res) => setUsers(res.data.data)).catch(() => {});
    api.get('/audit-logs?limit=25').then((res) => setAuditLogs(res.data.data.items)).catch(() => {});
  };

  useEffect(() => {
    loadAdminData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setSavingPw(true);
    try {
      await api.post('/auth/change-password', pwForm);
      showToast('Password updated successfully');
      setPwForm({ currentPassword: '', newPassword: '' });
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to change password'), 'error');
    } finally {
      setSavingPw(false);
    }
  };

  const handleAddUser = async (e) => {
    e.preventDefault();
    setSavingStaff(true);
    try {
      await api.post('/auth/register', staffForm);
      showToast(`Created ${staffForm.role} user: ${staffForm.email}`);
      setStaffForm({ name: '', email: '', password: '', role: 'staff' });
      loadAdminData();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to create user'), 'error');
    } finally {
      setSavingStaff(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Settings, Access &amp; Audit Logs</h2>
        <p className="text-sm text-slate-500 mt-0.5">Manage passwords, authorized users, and PostgreSQL audit logs.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center gap-2 mb-4">
            <KeyRound className="w-4 h-4 text-brand-600" />
            <h3 className="text-base font-semibold text-slate-900">Change Password</h3>
          </div>
          <form onSubmit={handlePasswordChange} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Current Password</label>
              <input type="password" required value={pwForm.currentPassword} onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">New Password (min 6 chars)</label>
              <input type="password" required minLength={6} value={pwForm.newPassword} onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <button type="submit" disabled={savingPw} className="px-4 py-2 text-sm font-semibold bg-brand-600 text-white rounded-lg hover:bg-brand-700 disabled:opacity-60">
              {savingPw ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        </div>

        {user?.role === 'admin' && (
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
            <div className="flex items-center gap-2 mb-4">
              <UserPlus className="w-4 h-4 text-brand-600" />
              <h3 className="text-base font-semibold text-slate-900">Add Admin / Staff User</h3>
            </div>
            <form onSubmit={handleAddUser} className="space-y-3">
              <input type="text" required placeholder="Full Name" value={staffForm.name} onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              <input type="email" required placeholder="Email address" value={staffForm.email} onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              <div className="grid grid-cols-2 gap-3">
                <input type="password" required minLength={6} placeholder="Password" value={staffForm.password} onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                <select value={staffForm.role} onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                  <option value="staff">Staff</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <button type="submit" disabled={savingStaff} className="px-4 py-2 text-sm font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-60">
                {savingStaff ? 'Creating...' : 'Create User'}
              </button>
            </form>
          </div>
        )}
      </div>

      {user?.role === 'admin' && (
        <>
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-semibold text-slate-900">Authorized Users ({users.length})</h3>
            </div>
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 text-left">Name</th>
                  <th className="px-4 py-2.5 text-left">Email</th>
                  <th className="px-4 py-2.5 text-left">Role</th>
                  <th className="px-4 py-2.5 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{u.name}</td>
                    <td className="px-4 py-2.5 text-slate-600">{u.email}</td>
                    <td className="px-4 py-2.5 capitalize">{u.role}</td>
                    <td className="px-4 py-2.5">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${u.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                        {u.isActive ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
              <ScrollText className="w-4 h-4 text-slate-700" />
              <h3 className="text-sm font-semibold text-slate-900">Recent Audit Logs</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Timestamp</th>
                    <th className="px-4 py-2.5 text-left">User</th>
                    <th className="px-4 py-2.5 text-left">Action</th>
                    <th className="px-4 py-2.5 text-left">Entity</th>
                    <th className="px-4 py-2.5 text-left">IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No audit entries yet.</td></tr>
                  ) : (
                    auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2 font-mono whitespace-nowrap">{new Date(log.createdAt).toLocaleString()}</td>
                        <td className="px-4 py-2">{log.user?.name || 'System'}</td>
                        <td className="px-4 py-2 font-semibold text-slate-800">{log.action}</td>
                        <td className="px-4 py-2">{log.entityType}</td>
                        <td className="px-4 py-2 font-mono text-slate-500">{log.ipAddress || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
