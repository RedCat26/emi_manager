import React, { useEffect, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Eye,
  Users,
  CalendarCheck,
  Clock,
  AlertTriangle,
  AlertOctagon,
  Scale,
  Smartphone,
} from 'lucide-react';
import api, { downloadReportFile, getApiErrorMessage } from '../api/client';
import { currentMonthISO, formatCurrency } from '../utils/format';
import { useToast } from '../context/ToastContext';

const REPORT_DEFS = [
  {
    key: 'customers',
    title: 'All Customers',
    desc: 'Loan ID, customer phone, device model, IMEI (as text), guarantor details, and EMI terms.',
    icon: Users,
    accent: 'bg-blue-50 text-brand-600',
  },
  {
    key: 'monthly-collections',
    title: 'Monthly EMI Collection',
    desc: 'Regular EMI payments collected (excludes bounce charges) with payment method and transaction reference.',
    icon: CalendarCheck,
    accent: 'bg-emerald-50 text-emerald-600',
  },
  {
    key: 'pending-emi',
    title: 'Pending EMI',
    desc: 'All upcoming and partially paid installments with remaining balance due.',
    icon: Clock,
    accent: 'bg-amber-50 text-amber-600',
  },
  {
    key: 'overdue-emi',
    title: 'Overdue EMI',
    desc: 'Past-due unpaid installments including days overdue and exact pending balance.',
    icon: AlertTriangle,
    accent: 'bg-rose-50 text-rose-600',
  },
  {
    key: 'bounces',
    title: 'Bounce Report',
    desc: 'Complete bounce records with bounce amount, penalty, total charges, pending balance, and reason.',
    icon: AlertOctagon,
    accent: 'bg-orange-50 text-orange-600',
  },
  {
    key: 'customer-outstanding',
    title: 'Customer Outstanding Balance',
    desc: 'Consolidated view of EMI due, overdue, bounce due, and combined customer balance.',
    icon: Scale,
    accent: 'bg-indigo-50 text-indigo-600',
  },
  {
    key: 'device-sales',
    title: 'Device Sales Report',
    desc: 'All financed devices with sale date, Loan ID, IMEI, selling price, down payment, and financed amount.',
    icon: Smartphone,
    accent: 'bg-teal-50 text-teal-600',
  },
];

export default function ReportsPage() {
  const { showToast } = useToast();
  const [selectedMonth, setSelectedMonth] = useState(currentMonthISO());
  const [downloading, setDownloading] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const handleDownload = async (reportKey, format) => {
    const id = `${reportKey}-${format}`;
    setDownloading(id);
    try {
      const params = reportKey === 'monthly-collections' && selectedMonth ? { month: selectedMonth } : {};
      await downloadReportFile(reportKey, format, params);
      showToast(`Downloaded ${reportKey} (${format.toUpperCase()})`);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to download report'), 'error');
    } finally {
      setDownloading('');
    }
  };

  const handlePreview = async (reportKey) => {
    setPreviewLoading(true);
    try {
      const params = reportKey === 'monthly-collections' && selectedMonth ? { month: selectedMonth } : {};
      const res = await api.get(`/reports/${reportKey}`, { params });
      setPreview({ key: reportKey, ...res.data.data });
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to load report preview'), 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  useEffect(() => {
    handlePreview('customer-outstanding');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Reports Management</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Download all 7 live PostgreSQL reports in PDF or Excel (.xlsx). Phone &amp; IMEI numbers are exported strictly as text.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-semibold text-slate-600">Collection Month:</label>
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {REPORT_DEFS.map(({ key, title, desc, icon: Icon, accent }) => (
          <div
            key={key}
            className={`bg-white rounded-xl border p-5 shadow-xs flex flex-col justify-between transition ${
              preview?.key === key ? 'border-brand-500 ring-1 ring-brand-500' : 'border-slate-200'
            }`}
          >
            <div>
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${accent}`}>
                <Icon className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-slate-900 mt-3">{title}</h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">{desc}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-4 pt-3 border-t border-slate-100">
              <button
                onClick={() => handlePreview(key)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                <Eye className="w-3.5 h-3.5" /> View
              </button>
              <button
                onClick={() => handleDownload(key, 'pdf')}
                disabled={downloading === `${key}-pdf`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-60"
              >
                <FileText className="w-3.5 h-3.5" /> PDF
              </button>
              <button
                onClick={() => handleDownload(key, 'xlsx')}
                disabled={downloading === `${key}-xlsx`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">{preview?.title || 'Report Preview'}</h3>
            {preview?.subtitle && <p className="text-xs text-slate-500 mt-0.5">{preview.subtitle}</p>}
          </div>
          {preview && <span className="text-xs font-medium text-slate-500">{preview.rows.length} row(s)</span>}
        </div>

        <div className="overflow-x-auto max-h-[480px]">
          {previewLoading ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading preview...</div>
          ) : !preview || preview.rows.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">No records found.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600 sticky top-0">
                <tr>
                  {preview.columns.map((col) => (
                    <th key={col.key} className={`px-4 py-3 whitespace-nowrap ${col.isMoney ? 'text-right' : 'text-left'}`}>
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {preview.columns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-4 py-2.5 whitespace-nowrap ${
                          col.isMoney ? 'text-right tabular-nums' : col.isText ? 'font-mono text-xs' : ''
                        }`}
                      >
                        {col.isMoney ? formatCurrency(row[col.key]) : row[col.key] ?? '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
