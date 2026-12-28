import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

let isRefreshing = false;
let pendingQueue = [];

function processQueue(error, newToken = null) {
  pendingQueue.forEach((prom) => {
    if (error) prom.reject(error);
    else prom.resolve(newToken);
  });
  pendingQueue = [];
}

function clearAuthAndRedirect() {
  const wasSuperAdmin = (() => {
    try {
      const u = JSON.parse(localStorage.getItem('emi_user') || 'null');
      return u?.role === 'super_admin' || window.location.pathname.startsWith('/super-admin');
    } catch {
      return window.location.pathname.startsWith('/super-admin');
    }
  })();

  localStorage.removeItem('emi_token');
  localStorage.removeItem('emi_refresh_token');
  localStorage.removeItem('emi_user');

  const target = wasSuperAdmin ? '/super-admin/login' : '/login';
  if (!window.location.pathname.includes('/login')) {
    window.location.href = target;
  }
}

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('emi_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const status = error.response?.status;
    const code = error.response?.data?.code;
    const url = originalRequest?.url || '';

    // Never attempt refresh on login/refresh endpoints
    const isAuthEndpoint =
      url.includes('/auth/login') ||
      url.includes('/auth/refresh') ||
      url.includes('/super-admin/login');

    // If account was deactivated, blocked, archived, or expired — immediately clear session & show login
    if (
      status === 403 &&
      ['TENANT_INACTIVE', 'TENANT_BLOCKED', 'TENANT_ARCHIVED', 'TENANT_EXPIRED', 'ACCOUNT_DISABLED'].includes(code) &&
      !isAuthEndpoint
    ) {
      sessionStorage.setItem('emi_auth_notice', error.response?.data?.message || 'Account access restricted.');
      clearAuthAndRedirect();
      return Promise.reject(error);
    }

    // Attempt silent token refresh once on 401
    if (status === 401 && !isAuthEndpoint && !originalRequest?._retry) {
      const refreshToken = localStorage.getItem('emi_refresh_token');
      if (!refreshToken || code === 'SESSION_REVOKED') {
        clearAuthAndRedirect();
        return Promise.reject(error);
      }

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          pendingQueue.push({ resolve, reject });
        }).then((newToken) => {
          originalRequest.headers.Authorization = `Bearer ${newToken}`;
          return api(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const res = await axios.post(`${API_BASE_URL}/auth/refresh`, { refreshToken });
        const { token: nextToken, refreshToken: nextRefresh, user: nextUser } = res.data.data;
        localStorage.setItem('emi_token', nextToken);
        if (nextRefresh) localStorage.setItem('emi_refresh_token', nextRefresh);
        if (nextUser) localStorage.setItem('emi_user', JSON.stringify(nextUser));
        api.defaults.headers.common.Authorization = `Bearer ${nextToken}`;
        processQueue(null, nextToken);
        originalRequest.headers.Authorization = `Bearer ${nextToken}`;
        return api(originalRequest);
      } catch (refreshErr) {
        processQueue(refreshErr, null);
        clearAuthAndRedirect();
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export function getApiErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  const data = err?.response?.data;
  if (data?.details && Array.isArray(data.details) && data.details.length > 0) {
    return data.details.map((d) => `${d.field ? `${d.field}: ` : ''}${d.message}`).join(' | ');
  }
  return data?.message || err?.message || fallback;
}

export async function downloadReportFile(reportType, format, params = {}) {
  const response = await api.get(`/reports/${reportType}`, {
    params: { ...params, format },
    responseType: 'blob',
  });

  const ext = format === 'pdf' ? 'pdf' : 'xlsx';
  const contentDisposition = response.headers['content-disposition'] || '';
  const match = /filename="?([^"]+)"?/i.exec(contentDisposition);
  const filename = match ? match[1] : `${reportType}-${new Date().toISOString().slice(0, 10)}.${ext}`;

  const url = window.URL.createObjectURL(new Blob([response.data]));
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

export async function uploadCustomerDocument(customerId, { file, documentType, documentLabel, onProgress }) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('documentType', documentType);
  if (documentLabel) formData.append('documentLabel', documentLabel);

  const res = await api.post(`/customers/${customerId}/documents`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (evt) => {
      if (onProgress && evt.total) {
        onProgress(Math.round((evt.loaded * 100) / evt.total));
      }
    },
  });
  return res.data.data;
}

export async function replaceCustomerDocument(customerId, documentId, { file, documentType, documentLabel, onProgress }) {
  const formData = new FormData();
  if (file) formData.append('file', file);
  if (documentType) formData.append('documentType', documentType);
  if (documentLabel !== undefined) formData.append('documentLabel', documentLabel || '');

  const res = await api.put(`/customers/${customerId}/documents/${documentId}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (evt) => {
      if (onProgress && evt.total) {
        onProgress(Math.round((evt.loaded * 100) / evt.total));
      }
    },
  });
  return res.data.data;
}

export async function fetchCustomerDocumentBlob(customerId, documentId, { download = false } = {}) {
  const res = await api.get(`/customers/${customerId}/documents/${documentId}/file`, {
    params: download ? { download: 1 } : undefined,
    responseType: 'blob',
  });
  return res.data;
}

export default api;
