import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck, Lock, User, Eye, EyeOff, ArrowRight, AlertCircle, ArrowLeft, BookOpen } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getApiErrorMessage } from '../api/client';

export default function SuperAdminLoginPage() {
  const { loginSuperAdmin, isAuthenticated, isSuperAdmin } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isAuthenticated && isSuperAdmin) {
      navigate('/super-admin', { replace: true });
    }
  }, [isAuthenticated, isSuperAdmin, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await loginSuperAdmin(identifier.trim(), password);
      navigate('/super-admin', { replace: true });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Invalid Super Admin credentials'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-900 px-8 pt-8 pb-6 border-b border-slate-800 text-center">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center mb-3">
            <ShieldCheck className="w-8 h-8 text-indigo-300" />
          </div>
          <div className="text-[11px] font-bold uppercase tracking-widest text-indigo-300">
            Platform Owner Console
          </div>
          <h1 className="text-2xl font-bold text-white mt-1">Super Admin Login</h1>
          <p className="text-xs text-slate-400 mt-1.5">
            Restricted access for managing tenant accounts, subscriptions, and platform analytics.
          </p>
        </div>

        <div className="p-8">
          {error && (
            <div className="mb-5 flex items-start gap-2.5 rounded-lg bg-rose-950/60 border border-rose-500/40 text-rose-200 px-3.5 py-3 text-sm">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5 uppercase tracking-wide">
                Super Admin Username or Email
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Enter admin username or email"
                  autoComplete="username"
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-950 text-white border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5 uppercase tracking-wide">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter Super Admin password"
                  autoComplete="current-password"
                  className="w-full pl-10 pr-10 py-2.5 text-sm bg-slate-950 text-white border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 inline-flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 rounded-lg text-sm transition disabled:opacity-60 shadow-lg shadow-indigo-950/50"
            >
              {loading ? 'Verifying...' : 'Access Super Admin Dashboard'}
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition w-fit"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Business Login
            </Link>
            <Link
              to="/user-guide"
              className="inline-flex items-center gap-1.5 text-xs text-indigo-300 hover:text-indigo-200 transition w-fit"
            >
              <BookOpen className="w-3.5 h-3.5" /> User Manual &amp; Help
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
