import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import SuperAdminLoginPage from './pages/SuperAdminLoginPage';
import SuperAdminDashboardPage from './pages/SuperAdminDashboardPage';
import DashboardPage from './pages/DashboardPage';
import CustomersPage from './pages/CustomersPage';
import CustomerDetailPage from './pages/CustomerDetailPage';
import EmiTrackingPage from './pages/EmiTrackingPage';
import BouncesPage from './pages/BouncesPage';
import ReportsPage from './pages/ReportsPage';
import NotificationsPage from './pages/NotificationsPage';
import SettingsPage from './pages/SettingsPage';
import UserGuidePage from './pages/UserGuidePage';

function LoadingScreen() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
      Checking session...
    </div>
  );
}

// Renders UserGuide inside Business Layout when signed in as business user, or standalone otherwise
function UserGuideRoute() {
  const { isAuthenticated, isSuperAdmin, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (isAuthenticated && !isSuperAdmin) return <Layout />;
  return <UserGuidePage />;
}
// Strictly allows ONLY authenticated Business Admin / Staff accounts (blocks Super Admin from tenant pages)
function BusinessRoute({ children }) {
  const { isAuthenticated, isSuperAdmin, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (isSuperAdmin) return <Navigate to="/super-admin" replace />;
  return children;
}

// Strictly allows ONLY authenticated Super Admin accounts (blocks business users from Super Admin panel)
function SuperAdminRoute({ children }) {
  const { isAuthenticated, isSuperAdmin, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!isAuthenticated) return <Navigate to="/super-admin/login" replace />;
  if (!isSuperAdmin) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Login Portals */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/super-admin/login" element={<SuperAdminLoginPage />} />

            {/* Accessible User Manual / Help & Support (standalone or inside Business Layout) */}
            <Route path="/user-guide" element={<UserGuideRoute />}>
              <Route index element={<UserGuidePage />} />
            </Route>

            {/* Dedicated Super Admin Platform Console */}
            <Route
              path="/super-admin"
              element={
                <SuperAdminRoute>
                  <SuperAdminDashboardPage />
                </SuperAdminRoute>
              }
            />

            {/* Tenant-Isolated Business Workspace */}
            <Route
              path="/"
              element={
                <BusinessRoute>
                  <Layout />
                </BusinessRoute>
              }
            >
              <Route index element={<DashboardPage />} />
              <Route path="customers" element={<CustomersPage />} />
              <Route path="customers/:id" element={<CustomerDetailPage />} />
              <Route path="emis" element={<EmiTrackingPage />} />
              <Route path="bounces" element={<BouncesPage />} />
              <Route path="reports" element={<ReportsPage />} />
              <Route path="notifications" element={<NotificationsPage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
