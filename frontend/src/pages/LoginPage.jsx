import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Wallet, Lock, User, Eye, EyeOff, ArrowRight, AlertCircle, ShieldCheck, BookOpen } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getApiErrorMessage } from '../api/client';

export default function LoginPage() {
  const { login, isAuthenticated, isSuperAdmin } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const notice = sessionStorage.getItem('emi_auth_notice');
    if (notice) {
      setError(notice);
      sessionStorage.removeItem('emi_auth_notice');
    }
    if (isAuthenticated) {
      navigate(isSuperAdmin ? '/super-admin' : '/', { replace: true });
    }
  }, [isAuthenticated, isSuperAdmin, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(identifier.trim(), password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Invalid username or password'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 bg-white rounded-2xl overflow-hidden shadow-2xl">
        {/* Left brand panel */}
        <div className="hidden md:flex flex-col justify-between bg-gradient-to-br from-slate-900 via-blue-950 to-brand-700 p-10 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur-sm flex items-center justify-center">
              <Wallet className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="text-lg font-bold tracking-tight">FinTrack EMI</div>
              <div className="text-xs text-blue-200">Multi-Tenant Financing Platform</div>
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="text-2xl font-bold leading-snug">
              Dedicated, private workspace for your finance business.
            </h2>
            <p className="text-sm text-blue-100/90 leading-relaxed">
              Every business account runs with strict tenant-level isolation—your customers,
              guarantors, EMI schedules, bounce charges, encrypted documents, and reports are
              100% private to your account.
            </p>
            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="bg-white/10 rounded-lg p-3">
                <div className="text-xs text-blue-200">Data Privacy</div>
                <div className="text-sm font-semibold mt-0.5">Strict Tenant Isolation</div>
              </div>
              <div className="bg-white/10 rounded-lg p-3">
                <div className="text-xs text-blue-200">Protection</div>
                <div className="text-sm font-semibold mt-0.5">JWT + bcrypt + AES-256</div>
              </div>
            </div>
          </div>

          <div className="text-xs text-blue-200/70">
            Business Portal • Encrypted PostgreSQL Storage
          </div>
        </div>

        {/* Right login form */}
        <div className="p-8 sm:p-10 flex flex-col justify-center">
          <div className="flex md:hidden items-center gap-2.5 mb-6">
            <div className="w-9 h-9 rounded-lg bg-brand-600 flex items-center justify-center">
              <Wallet className="w-5 h-5 text-white" />
            </div>
            <span className="text-lg font-bold text-slate-900">FinTrack EMI</span>
          </div>

          <div className="inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-full text-[11px] font-semibold bg-blue-50 text-brand-700 border border-blue-200 mb-3">
            Business Account Sign In
          </div>
          <h1 className="text-2xl font-bold text-slate-900">Welcome back</h1>
          <p className="text-sm text-slate-500 mt-1">
            Sign in with your Business Login ID (username) or email.
          </p>

          {error && (
            <div className="mt-5 flex items-start gap-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 px-3.5 py-3 text-sm">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Username / Login ID or Email
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="e.g. business001"
                  autoComplete="username"
                  className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className="w-full pl-10 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 inline-flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white font-semibold py-2.5 rounded-lg text-sm transition disabled:opacity-60 shadow-sm"
            >
              {loading ? 'Signing in...' : 'Sign In to Business Workspace'}
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-100 flex flex-col gap-3 text-xs text-slate-500">
            <div>
              Default migrated business account:
              <div className="mt-1 font-mono text-[11px] text-slate-700">
                business001 (or admin@emimanager.local) / Admin@123456
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Link
                to="/super-admin/login"
                className="inline-flex items-center gap-1.5 text-indigo-700 hover:text-indigo-900 font-semibold w-fit"
              >
                <ShieldCheck className="w-3.5 h-3.5" /> Super Admin Login →
              </Link>
              <Link
                to="/user-guide"
                className="inline-flex items-center gap-1.5 text-slate-600 hover:text-brand-700 font-semibold w-fit"
              >
                <BookOpen className="w-3.5 h-3.5" /> User Manual &amp; Help
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
