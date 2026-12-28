import React, { createContext, useContext, useEffect, useState } from 'react';
import api from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('emi_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem('emi_token'));
  const [loading, setLoading] = useState(Boolean(localStorage.getItem('emi_token')));

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    api
      .get('/auth/me')
      .then((res) => {
        setUser(res.data.data);
        localStorage.setItem('emi_user', JSON.stringify(res.data.data));
      })
      .catch(() => {
        localStorage.removeItem('emi_token');
        localStorage.removeItem('emi_refresh_token');
        localStorage.removeItem('emi_user');
        setToken(null);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, [token]);

  const persistSession = (nextToken, nextRefreshToken, nextUser) => {
    localStorage.setItem('emi_token', nextToken);
    if (nextRefreshToken) localStorage.setItem('emi_refresh_token', nextRefreshToken);
    localStorage.setItem('emi_user', JSON.stringify(nextUser));
    sessionStorage.removeItem('emi_auth_notice');
    setToken(nextToken);
    setUser(nextUser);
  };

  const login = async (identifier, password) => {
    const res = await api.post('/auth/login', { identifier, password });
    const { token: nextToken, refreshToken, user: nextUser } = res.data.data;
    persistSession(nextToken, refreshToken, nextUser);
    return nextUser;
  };

  const loginSuperAdmin = async (identifier, password) => {
    const res = await api.post('/super-admin/login', { identifier, password });
    const { token: nextToken, refreshToken, user: nextUser } = res.data.data;
    persistSession(nextToken, refreshToken, nextUser);
    return nextUser;
  };

  const logout = async () => {
    try {
      if (token) await api.post('/auth/logout');
    } catch {
      // Ignore logout network error on client cleanup
    }
    localStorage.removeItem('emi_token');
    localStorage.removeItem('emi_refresh_token');
    localStorage.removeItem('emi_user');
    setToken(null);
    setUser(null);
  };

  const isSuperAdmin = Boolean(token && user?.role === 'super_admin');
  const isBusinessUser = Boolean(token && user && user.role !== 'super_admin');

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        login,
        loginSuperAdmin,
        logout,
        isAuthenticated: Boolean(token && user),
        isSuperAdmin,
        isBusinessUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
