import React, { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  UserPlus,
  Shield,
  CalendarClock,
  CreditCard,
  AlertOctagon,
  FolderLock,
  FileBarChart2,
  Bell,
  UserCog,
  Settings,
  LogOut,
  Menu,
  X,
  Wallet,
  BookOpen,
} from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, match: (p) => p === '/' },
  {
    to: '/customers',
    label: 'Customers',
    icon: Users,
    match: (p, s) => p.startsWith('/customers') && !s.includes('add=1') && !s.includes('focus=guarantor') && !s.includes('focus=documents'),
  },
  {
    to: '/customers?add=1',
    label: 'Add Customer',
    icon: UserPlus,
    match: (p, s) => p === '/customers' && s.includes('add=1'),
  },
  {
    to: '/customers?focus=guarantor',
    label: 'Guarantor Details',
    icon: Shield,
    match: (p, s) => p === '/customers' && s.includes('focus=guarantor'),
  },
  {
    to: '/emis',
    label: 'EMI Management',
    icon: CalendarClock,
    match: (p, s) => p === '/emis' && !s.includes('tab=payments'),
  },
  {
    to: '/emis?tab=payments',
    label: 'EMI Payments',
    icon: CreditCard,
    match: (p, s) => p === '/emis' && s.includes('tab=payments'),
  },
  {
    to: '/bounces',
    label: 'EMI Bounce Management',
    icon: AlertOctagon,
    match: (p) => p === '/bounces',
  },
  {
    to: '/customers?focus=documents',
    label: 'Documents',
    icon: FolderLock,
    match: (p, s) => p === '/customers' && s.includes('focus=documents'),
  },
  { to: '/reports', label: 'Reports', icon: FileBarChart2, match: (p) => p === '/reports' },
  { to: '/notifications', label: 'Notifications', icon: Bell, showBadge: true, match: (p) => p === '/notifications' },
  {
    to: '/settings?tab=users',
    label: 'User Management',
    icon: UserCog,
    match: (p, s) => p === '/settings' && s.includes('tab=users'),
  },
  {
    to: '/settings',
    label: 'Settings',
    icon: Settings,
    match: (p, s) => p === '/settings' && !s.includes('tab=users'),
  },
  {
    to: '/user-guide',
    label: 'User Manual & Help',
    icon: BookOpen,
    match: (p) => p === '/user-guide',
  },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [alertCount, setAlertCount] = useState(0);

  const toggleDrawer = () => {
    setIsDrawerOpen((prev) => !prev);
  };

  const closeDrawer = () => {
    setIsDrawerOpen(false);
  };

  useEffect(() => {
    let mounted = true;
    const fetchAlerts = () => {
      api
        .get('/notifications')
        .then((res) => {
          if (mounted) setAlertCount(res.data?.data?.counts?.totalAlerts || 0);
        })
        .catch(() => {});
    };
    fetchAlerts();
    const timer = setInterval(fetchAlerts, 60000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  // Close drawer with Escape key
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && isDrawerOpen) {
        setIsDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDrawerOpen]);

  const handleNavClick = () => {
    // Auto-close overlay drawer on mobile & tablet; keep desktop state consistent
    if (window.innerWidth < 1024) {
      setIsDrawerOpen(false);
    }
  };

  const handleLogout = async () => {
    setIsDrawerOpen(false);
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-slate-50 relative">
      {/* Semi-transparent overlay for mobile/tablet — closes drawer on outside click */}
      <div
        onClick={closeDrawer}
        aria-hidden="true"
        className={`fixed inset-0 z-30 bg-slate-900/50 backdrop-blur-[1px] lg:hidden transition-opacity duration-300 ease-in-out no-print ${
          isDrawerOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Collapsible Left Sidebar Drawer */}
      <aside
        aria-label="Primary Navigation"
        className={`fixed inset-y-0 left-0 z-40 w-[280px] max-w-[80vw] lg:w-[260px] bg-slate-900 text-slate-200 flex flex-col shadow-2xl border-r border-slate-800 transform transition-transform duration-300 ease-in-out no-print ${
          isDrawerOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Drawer Header with Logo, App Name & Close Icon */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-slate-800 shrink-0">
          <Link
            to="/"
            onClick={handleNavClick}
            className="flex items-center gap-2.5 min-w-0"
          >
            <div className="w-9 h-9 rounded-lg bg-brand-600 flex items-center justify-center shadow-sm shrink-0">
              <Wallet className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-white leading-tight text-sm truncate">
                {user?.tenant?.businessName || 'FinTrack EMI'}
              </div>
              <div className="text-[10px] text-slate-400 uppercase tracking-wider truncate">
                {user?.tenant?.businessCode || 'Business Console'}
              </div>
            </div>
          </Link>
          <button
            type="button"
            onClick={closeDrawer}
            aria-label="Close navigation drawer"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map(({ to, label, icon: Icon, showBadge, match }) => {
            const isActive = match(location.pathname, location.search);
            return (
              <Link
                key={to}
                to={to}
                onClick={handleNavClick}
                className={`flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors duration-150 ${
                  isActive
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </span>
                {showBadge && alertCount > 0 && (
                  <span className="px-2 py-0.5 text-[11px] font-semibold rounded-full bg-rose-500 text-white shrink-0">
                    {alertCount > 99 ? '99+' : alertCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* User Profile & Logout Footer */}
        <div className="p-3 border-t border-slate-800 shrink-0">
          <div className="flex items-center gap-3 px-2 py-2 mb-1">
            <div className="w-8 h-8 rounded-full bg-slate-700 text-white flex items-center justify-center text-xs font-bold uppercase shrink-0">
              {(user?.name || 'A')[0]}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white truncate">{user?.name || 'Admin'}</div>
              <div className="text-[11px] text-slate-400 truncate capitalize">{user?.role || 'admin'}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-rose-400 transition"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            Logout
          </button>
        </div>
      </aside>

      {/* Main Content Area — smoothly adjusts on desktop when drawer expands */}
      <div
        className={`min-h-screen flex flex-col min-w-0 transition-[padding] duration-300 ease-in-out ${
          isDrawerOpen ? 'lg:pl-[260px]' : 'lg:pl-0'
        }`}
      >
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between sticky top-0 z-20 no-print">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleDrawer}
              aria-label={isDrawerOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={isDrawerOpen}
              className="p-2 rounded-lg text-slate-700 hover:bg-slate-100 active:bg-slate-200 transition focus:outline-none focus:ring-2 focus:ring-brand-500"
            >
              <Menu className="w-5 h-5" />
            </button>

            <Link to="/" className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-brand-600 flex items-center justify-center shadow-xs lg:hidden">
                <Wallet className="w-4 h-4 text-white" />
              </div>
              <span className="text-sm font-bold text-slate-800 hidden sm:inline">FinTrack EMI</span>
              <span className="text-xs text-slate-400 hidden md:inline">• Device Financing &amp; EMI Control Center</span>
            </Link>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/notifications')}
              className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition"
              title="Notifications & Reminders"
            >
              <Bell className="w-5 h-5" />
              {alertCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {alertCount > 99 ? '99+' : alertCount}
                </span>
              )}
            </button>
            <div className="h-6 w-px bg-slate-200 hidden sm:block" />
            <div className="text-right hidden sm:block">
              <div className="text-xs font-semibold text-slate-800">{user?.name}</div>
              <div className="text-[11px] text-slate-500">
                {user?.tenant?.businessName || user?.username || user?.email}
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
