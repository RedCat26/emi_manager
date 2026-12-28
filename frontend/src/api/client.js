import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('emi_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && !window.location.pathname.includes('/login')) {
      localStorage.removeItem('emi_token');
      localStorage.removeItem('emi_user');
      window.location.href = '/login';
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
