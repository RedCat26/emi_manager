import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Image as ImageIcon,
  FileText,
  CheckCircle2,
  Trash2,
  RefreshCw,
  CreditCard,
  UserSquare2,
  Users,
  FileSignature,
  ShieldCheck,
  AlertCircle,
  Eye,
  Download,
  ExternalLink,
  Shield,
  Lock,
} from 'lucide-react';
import api, {
  fetchCustomerDocumentBlob,
  uploadCustomerDocument,
  replaceCustomerDocument,
  getApiErrorMessage,
} from '../api/client';
import { formatDateDMY } from '../utils/format';
import { useToast } from '../context/ToastContext';
import CameraCaptureModal from './CameraCaptureModal';
import ConfirmDialog from './ConfirmDialog';
import Modal from './Modal';

export const MAX_DOC_BYTES = 10 * 1024 * 1024;

export const CUSTOMER_DOC_SLOTS = [
  {
    key: 'PAN_FRONT',
    documentType: 'PAN',
    documentLabel: 'Front',
    cardTitle: 'PAN Card',
    group: 'customer',
    required: true,
    facingMode: 'environment',
    icon: CreditCard,
  },
  {
    key: 'AADHAAR_FRONT',
    documentType: 'AADHAAR',
    documentLabel: 'Front',
    cardTitle: 'Aadhaar Card – Front',
    group: 'customer',
    required: true,
    facingMode: 'environment',
    icon: ShieldCheck,
  },
  {
    key: 'AADHAAR_BACK',
    documentType: 'AADHAAR',
    documentLabel: 'Back',
    cardTitle: 'Aadhaar Card – Back',
    group: 'customer',
    required: true,
    facingMode: 'environment',
    icon: ShieldCheck,
  },
  {
    key: 'CUSTOMER_PHOTO',
    documentType: 'CUSTOMER_PHOTO',
    documentLabel: 'Photo',
    cardTitle: 'Customer Photo',
    group: 'customer',
    required: true,
    facingMode: 'user',
    icon: UserSquare2,
  },
  {
    key: 'CHEQUE',
    documentType: 'CHEQUE',
    documentLabel: 'Cheque',
    cardTitle: 'Cheque',
    group: 'customer',
    required: false,
    facingMode: 'environment',
    icon: CreditCard,
  },
  {
    key: 'AGREEMENT',
    documentType: 'AGREEMENT',
    documentLabel: 'Signed Agreement',
    cardTitle: 'Agreement',
    group: 'customer',
    required: false,
    facingMode: 'environment',
    icon: FileSignature,
  },
];

export const GUARANTOR_DOC_SLOTS = [
  {
    key: 'GUARANTOR_PHOTO',
    documentType: 'GUARANTOR_PHOTO',
    documentLabel: 'Guarantor Photo',
    cardTitle: 'Guarantor Photo',
    group: 'guarantor',
    required: false,
    facingMode: 'user',
    icon: Users,
  },
  {
    key: 'GUARANTOR_PAN',
    documentType: 'GUARANTOR_PAN',
    documentLabel: 'Front',
    cardTitle: 'Guarantor PAN Card',
    group: 'guarantor',
    required: false,
    facingMode: 'environment',
    icon: CreditCard,
  },
  {
    key: 'GUARANTOR_AADHAAR_FRONT',
    documentType: 'GUARANTOR_AADHAAR',
    documentLabel: 'Front',
    cardTitle: 'Guarantor Aadhaar Card – Front',
    group: 'guarantor',
    required: false,
    facingMode: 'environment',
    icon: ShieldCheck,
  },
  {
    key: 'GUARANTOR_AADHAAR_BACK',
    documentType: 'GUARANTOR_AADHAAR',
    documentLabel: 'Back',
    cardTitle: 'Guarantor Aadhaar Card – Back',
    group: 'guarantor',
    required: false,
    facingMode: 'environment',
    icon: ShieldCheck,
  },
];

export const ALL_EDIT_DOC_SLOTS = [...CUSTOMER_DOC_SLOTS, ...GUARANTOR_DOC_SLOTS];

export function matchDocsToSlots(docs = []) {
  const map = {};
  const labelMatches = (docLabel, slotLabel) => {
    const a = String(docLabel || '').trim().toLowerCase();
    const b = String(slotLabel || '').trim().toLowerCase();
    if (!a || !b) return false;
    return a === b || a.includes(b);
  };

  for (const slot of ALL_EDIT_DOC_SLOTS) {
    const sameType = docs.filter((d) => d.document_type === slot.documentType);
    if (sameType.length === 0) continue;

    // For Aadhaar Front / Back, strictly prefer exact label match first
    if (slot.documentType === 'AADHAAR' || slot.documentType === 'GUARANTOR_AADHAAR') {
      const exact = sameType.find((d) => labelMatches(d.document_label, slot.documentLabel));
      if (exact) {
        map[slot.key] = exact;
      } else if (slot.documentLabel === 'Front' && !sameType.some((d) => labelMatches(d.document_label, 'Back'))) {
        // Fallback only for unlabeled single legacy Aadhaar upload
        map[slot.key] = sameType[0];
      }
      continue;
    }

    // For single-slot types (PAN, Photo, Cheque, Agreement, Guarantor Photo, Guarantor PAN)
    const exact = sameType.find((d) => labelMatches(d.document_label, slot.documentLabel));
    map[slot.key] = exact || sameType[0];
  }

  return map;
}

function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function validateFileClient(file, kind = 'any') {
  if (!file) return 'Please select a valid file.';
  if (file.size > MAX_DOC_BYTES) return 'File exceeds maximum size of 10 MB.';
  const mime = String(file.type || '').toLowerCase();
  const ext = String(file.name || '').toLowerCase().split('.').pop();
  const isImage = ['image/jpeg', 'image/jpg', 'image/png'].includes(mime) || ['jpg', 'jpeg', 'png'].includes(ext);
  const isPdf = mime === 'application/pdf' || ext === 'pdf';
  if (kind === 'image' && !isImage) return 'Please choose a JPG, JPEG, or PNG image.';
  if (kind === 'pdf' && !isPdf) return 'Please choose a valid PDF file.';
  if (!isImage && !isPdf) return 'Only JPG, JPEG, PNG, and PDF files are supported.';
  return null;
}

function ExistingDocCard({
  slot,
  doc,
  previewUrl,
  progress,
  busy,
  error,
  showMissingError,
  onUploadOrReplace,
  onOpenCamera,
  onViewImage,
  onOpenPdf,
  onDownload,
  onRequestDelete,
  disabled,
}) {
  const galleryRef = useRef(null);
  const pdfRef = useRef(null);
  const Icon = slot.icon;
  const isPdf = Boolean(doc && doc.mime_type === 'application/pdf');
  const isMissingRequired = !doc && slot.required && showMissingError;
  const isGuarantor = slot.group === 'guarantor';

  const cardBorder = error || isMissingRequired
    ? 'bg-rose-50/40 border-rose-400 ring-1 ring-rose-300'
    : doc
      ? 'bg-emerald-50/30 border-emerald-300'
      : isGuarantor
        ? 'bg-white border-indigo-200/80'
        : 'bg-white border-slate-200';

  return (
    <div className={`rounded-xl border p-3.5 flex flex-col justify-between transition ${cardBorder}`}>
      <input
        ref={galleryRef}
        type="file"
        accept="image/jpeg,image/png"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadOrReplace(slot, f, doc, 'image');
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={pdfRef}
        type="file"
        accept="application/pdf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadOrReplace(slot, f, doc, 'pdf');
          e.target.value = '';
        }}
        className="hidden"
      />

      <div>
        {/* Card Header */}
        <div className="flex items-start justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                doc
                  ? 'bg-emerald-100 text-emerald-700'
                  : isGuarantor
                    ? 'bg-indigo-50 text-indigo-600'
                    : 'bg-slate-100 text-slate-600'
              }`}
            >
              <Icon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 leading-tight">
                {slot.cardTitle}
                {slot.required && <span className="text-rose-600 ml-0.5">*</span>}
              </div>
              <div className="text-[10px] text-slate-500">
                {slot.required ? 'Mandatory • JPG/PNG/PDF' : 'Optional • JPG/PNG/PDF'}
              </div>
            </div>
          </div>

          {doc ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700 shrink-0">
              <CheckCircle2 className="w-3 h-3" /> Uploaded
            </span>
          ) : (
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                isMissingRequired
                  ? 'bg-rose-100 text-rose-700'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              Not Uploaded
            </span>
          )}
        </div>

        {/* Existing Thumbnail or PDF Tile */}
        {doc && !isPdf && (
          <div
            onClick={() => previewUrl && onViewImage(slot.cardTitle, doc, previewUrl)}
            className="mb-2 rounded-lg overflow-hidden border border-slate-200 bg-slate-100 h-28 flex items-center justify-center cursor-pointer"
          >
            {previewUrl ? (
              <img src={previewUrl} alt={doc.file_name} className="w-full h-full object-cover" />
            ) : (
              <span className="text-[11px] text-slate-400">Loading preview...</span>
            )}
          </div>
        )}

        {doc && isPdf && (
          <button
            type="button"
            onClick={() => onOpenPdf(doc)}
            className="mb-2 w-full rounded-lg border border-rose-200 bg-rose-50/50 hover:bg-rose-50 px-3 py-3 flex items-center gap-2.5 text-left transition"
          >
            <FileText className="w-7 h-7 text-rose-600 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">{doc.file_name}</div>
              <div className="text-[10px] text-rose-700">Click to view PDF • {formatBytes(doc.file_size)}</div>
            </div>
          </button>
        )}

        {doc && (
          <div className="text-[10px] text-slate-500 truncate mb-2" title={doc.file_name}>
            {!isPdf && <span className="font-medium text-slate-700">{doc.file_name} • </span>}
            {formatBytes(doc.file_size)} • {formatDateDMY(doc.uploaded_at)}
          </div>
        )}

        {/* Validation / Upload Error */}
        {error && (
          <div className="mb-2 flex items-start gap-1.5 text-[11px] text-rose-700 font-medium">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
        {!error && isMissingRequired && (
          <div className="mb-2 flex items-start gap-1.5 text-[11px] text-rose-700 font-medium">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>Required — please upload {slot.cardTitle}.</span>
          </div>
        )}

        {/* Progress Bar */}
        {busy && (
          <div className="mb-2">
            <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-brand-600 transition-all duration-150"
                style={{ width: `${Math.max(10, progress || 0)}%` }}
              />
            </div>
            <div className="text-[10px] text-brand-700 mt-0.5 font-medium">
              {doc ? 'Replacing' : 'Uploading'}... {progress || 0}%
            </div>
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="space-y-1.5 pt-2 border-t border-slate-200/70">
        {/* Camera / Gallery / PDF Upload or Replace buttons */}
        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => onOpenCamera(slot, doc)}
            className="inline-flex items-center justify-center gap-1 px-1.5 py-1.5 text-[10px] font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
            title={doc ? 'Replace using Camera' : 'Capture using Camera'}
          >
            <Camera className="w-3 h-3" /> Camera
          </button>
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => galleryRef.current?.click()}
            className="inline-flex items-center justify-center gap-1 px-1.5 py-1.5 text-[10px] font-semibold rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            title={doc ? 'Replace from Gallery' : 'Choose from Gallery'}
          >
            <ImageIcon className="w-3 h-3" /> Gallery
          </button>
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => pdfRef.current?.click()}
            className="inline-flex items-center justify-center gap-1 px-1.5 py-1.5 text-[10px] font-semibold rounded-lg bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 disabled:opacity-50"
            title={doc ? 'Replace with PDF' : 'Upload PDF'}
          >
            <FileText className="w-3 h-3" /> PDF
          </button>
        </div>

        {/* View / Download / Replace / Delete row for existing document */}
        {doc && (
          <div className="grid grid-cols-4 gap-1 pt-0.5">
            {isPdf ? (
              <button
                type="button"
                onClick={() => onOpenPdf(doc)}
                className="inline-flex items-center justify-center gap-0.5 px-1 py-1 text-[10px] font-semibold rounded bg-white border border-slate-200 text-brand-700 hover:bg-blue-50"
                title="View PDF"
              >
                <ExternalLink className="w-3 h-3" /> View
              </button>
            ) : (
              <button
                type="button"
                disabled={!previewUrl}
                onClick={() => onViewImage(slot.cardTitle, doc, previewUrl)}
                className="inline-flex items-center justify-center gap-0.5 px-1 py-1 text-[10px] font-semibold rounded bg-white border border-slate-200 text-brand-700 hover:bg-blue-50 disabled:opacity-50"
                title="View Image"
              >
                <Eye className="w-3 h-3" /> View
              </button>
            )}
            <button
              type="button"
              onClick={() => onDownload(doc)}
              className="inline-flex items-center justify-center gap-0.5 px-1 py-1 text-[10px] font-semibold rounded bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100"
              title="Download"
            >
              <Download className="w-3 h-3" /> Save
            </button>
            <button
              type="button"
              disabled={disabled || busy}
              onClick={() => (isPdf ? pdfRef.current?.click() : galleryRef.current?.click())}
              className="inline-flex items-center justify-center gap-0.5 px-1 py-1 text-[10px] font-semibold rounded bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              title="Replace"
            >
              <RefreshCw className="w-3 h-3" /> Swap
            </button>
            <button
              type="button"
              disabled={disabled || busy}
              onClick={() => onRequestDelete(slot, doc)}
              className="inline-flex items-center justify-center gap-0.5 px-1 py-1 text-[10px] font-semibold rounded bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
              title="Delete Document"
            >
              <Trash2 className="w-3 h-3" /> Del
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function EditCustomerDocumentsSection({
  customerId,
  disabled = false,
  showMissingError = false,
  onDocsSummaryChange,
}) {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [slotDocs, setSlotDocs] = useState({});
  const [previewUrls, setPreviewUrls] = useState({});
  const previewUrlsRef = useRef({});
  const [busySlot, setBusySlot] = useState({});
  const [progressMap, setProgressMap] = useState({});
  const [errorMap, setErrorMap] = useState({});

  const [cameraCtx, setCameraCtx] = useState(null); // { slot, existingDoc }
  const [lightbox, setLightbox] = useState(null); // { title, doc, url }
  const [deleteCtx, setDeleteCtx] = useState(null); // { slot, doc }
  const [deleting, setDeleting] = useState(false);

  const revokeAll = useCallback(() => {
    Object.values(previewUrlsRef.current).forEach((u) => {
      if (u) URL.revokeObjectURL(u);
    });
    previewUrlsRef.current = {};
  }, []);

  const reportSummary = useCallback(
    (mapped) => {
      if (!onDocsSummaryChange) return;
      const missingRequired = CUSTOMER_DOC_SLOTS.filter((s) => s.required && !mapped[s.key]).map(
        (s) => s.cardTitle
      );
      onDocsSummaryChange({
        loaded: true,
        slotDocs: mapped,
        missingRequired,
        uploadedCount: Object.keys(mapped).length,
      });
    },
    [onDocsSummaryChange]
  );

  const loadDocuments = useCallback(async () => {
    if (!customerId) return;
    setLoading(true);
    try {
      const res = await api.get(`/customers/${customerId}/documents`);
      const list = res.data.data || [];
      const mapped = matchDocsToSlots(list);
      setSlotDocs(mapped);
      reportSummary(mapped);

      revokeAll();
      const urls = {};
      await Promise.all(
        Object.values(mapped)
          .filter((d) => d && d.mime_type.startsWith('image/'))
          .map(async (d) => {
            try {
              const blob = await fetchCustomerDocumentBlob(customerId, d.id);
              urls[d.id] = URL.createObjectURL(blob);
            } catch {
              urls[d.id] = null;
            }
          })
      );
      previewUrlsRef.current = urls;
      setPreviewUrls(urls);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to load existing documents'), 'error');
    } finally {
      setLoading(false);
    }
  }, [customerId, revokeAll, reportSummary, showToast]);

  useEffect(() => {
    loadDocuments();
    return () => revokeAll();
  }, [loadDocuments, revokeAll]);

  const handleUploadOrReplace = async (slot, file, existingDoc, kind = 'any') => {
    const clientErr = validateFileClient(file, kind);
    if (clientErr) {
      setErrorMap((prev) => ({ ...prev, [slot.key]: clientErr }));
      showToast(`${slot.cardTitle}: ${clientErr}`, 'error');
      return;
    }

    setErrorMap((prev) => {
      const next = { ...prev };
      delete next[slot.key];
      return next;
    });
    setBusySlot((prev) => ({ ...prev, [slot.key]: true }));
    setProgressMap((prev) => ({ ...prev, [slot.key]: 5 }));

    try {
      let saved;
      if (existingDoc?.id) {
        saved = await replaceCustomerDocument(customerId, existingDoc.id, {
          file,
          documentType: slot.documentType,
          documentLabel: slot.documentLabel,
          onProgress: (pct) => setProgressMap((prev) => ({ ...prev, [slot.key]: pct })),
        });
        showToast(`${slot.cardTitle} replaced successfully`);
      } else {
        saved = await uploadCustomerDocument(customerId, {
          file,
          documentType: slot.documentType,
          documentLabel: slot.documentLabel,
          onProgress: (pct) => setProgressMap((prev) => ({ ...prev, [slot.key]: pct })),
        });
        showToast(`${slot.cardTitle} uploaded securely`);
      }

      // Fetch authenticated preview thumbnail only for the updated image (keeps all other docs intact)
      if (saved.mime_type.startsWith('image/')) {
        try {
          const blob = await fetchCustomerDocumentBlob(customerId, saved.id);
          const nextUrl = URL.createObjectURL(blob);
          if (existingDoc?.id && previewUrlsRef.current[existingDoc.id]) {
            URL.revokeObjectURL(previewUrlsRef.current[existingDoc.id]);
          }
          previewUrlsRef.current = { ...previewUrlsRef.current, [saved.id]: nextUrl };
          setPreviewUrls((prev) => ({ ...prev, [saved.id]: nextUrl }));
        } catch {
          // preview fetch optional
        }
      }

      setSlotDocs((prev) => {
        const next = { ...prev, [slot.key]: saved };
        reportSummary(next);
        return next;
      });
    } catch (err) {
      const msg = getApiErrorMessage(err, `Failed to upload ${slot.cardTitle}`);
      setErrorMap((prev) => ({ ...prev, [slot.key]: msg }));
      showToast(msg, 'error');
    } finally {
      setBusySlot((prev) => ({ ...prev, [slot.key]: false }));
      setProgressMap((prev) => ({ ...prev, [slot.key]: 0 }));
    }
  };

  const handleOpenPdf = async (doc) => {
    try {
      const blob = await fetchCustomerDocumentBlob(customerId, doc.id);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Could not open PDF'), 'error');
    }
  };

  const handleDownload = async (doc) => {
    try {
      const blob = await fetchCustomerDocumentBlob(customerId, doc.id, { download: true });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.file_name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to download document'), 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteCtx) return;
    const { slot, doc } = deleteCtx;
    setDeleting(true);
    try {
      await api.delete(`/customers/${customerId}/documents/${doc.id}`);
      if (previewUrlsRef.current[doc.id]) {
        URL.revokeObjectURL(previewUrlsRef.current[doc.id]);
        delete previewUrlsRef.current[doc.id];
      }
      setPreviewUrls((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      setSlotDocs((prev) => {
        const next = { ...prev };
        delete next[slot.key];
        reportSummary(next);
        return next;
      });
      showToast(`${slot.cardTitle} deleted securely`);
      setDeleteCtx(null);
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to delete document'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const missingRequired = CUSTOMER_DOC_SLOTS.filter((s) => s.required && !slotDocs[s.key]);

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Section C: Customer Documents
          </h4>
          <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
            <Lock className="w-3 h-3 text-emerald-600 shrink-0" />
            Upload missing docs or replace existing ones directly. Changes save immediately against this customer (AES-256-GCM encrypted).
          </p>
        </div>
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold shrink-0">
          {CUSTOMER_DOC_SLOTS.filter((s) => Boolean(slotDocs[s.key])).length} / {CUSTOMER_DOC_SLOTS.length} Uploaded
        </span>
      </div>

      {/* Mandatory Document Validation Banner */}
      {!loading && missingRequired.length > 0 && showMissingError && (
        <div className="rounded-lg bg-rose-50 border border-rose-300 px-3.5 py-2.5 text-xs text-rose-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <div>
            <strong>Missing mandatory customer document(s):</strong>{' '}
            {missingRequired.map((s) => s.cardTitle).join(', ')}. Please upload them before saving.
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-10 text-center text-xs text-slate-500">
          Loading existing encrypted documents...
        </div>
      ) : (
        <>
          {/* Customer Documents Subsection */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h5 className="text-[11px] font-bold uppercase tracking-wider text-brand-700 flex items-center gap-1.5">
                <UserSquare2 className="w-3.5 h-3.5" /> Customer Documents (6)
              </h5>
              <span className="text-[10px] text-slate-500">
                * Mandatory KYC: PAN, Aadhaar Front, Aadhaar Back, Customer Photo
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {CUSTOMER_DOC_SLOTS.map((slot) => (
                <ExistingDocCard
                  key={slot.key}
                  slot={slot}
                  doc={slotDocs[slot.key] || null}
                  previewUrl={slotDocs[slot.key] ? previewUrls[slotDocs[slot.key].id] : null}
                  progress={progressMap[slot.key]}
                  busy={Boolean(busySlot[slot.key])}
                  error={errorMap[slot.key]}
                  showMissingError={showMissingError}
                  onUploadOrReplace={handleUploadOrReplace}
                  onOpenCamera={(s, d) => setCameraCtx({ slot: s, existingDoc: d || null })}
                  onViewImage={(title, doc, url) => setLightbox({ title, doc, url })}
                  onOpenPdf={handleOpenPdf}
                  onDownload={handleDownload}
                  onRequestDelete={(s, d) => setDeleteCtx({ slot: s, doc: d })}
                  disabled={disabled}
                />
              ))}
            </div>
          </div>

        </>
      )}

      <CameraCaptureModal
        open={Boolean(cameraCtx)}
        onClose={() => setCameraCtx(null)}
        title={
          cameraCtx
            ? `${cameraCtx.existingDoc ? 'Replace' : 'Capture'} — ${cameraCtx.slot.cardTitle}`
            : 'Camera'
        }
        defaultFacingMode={cameraCtx?.slot?.facingMode || 'environment'}
        suggestedFileName={cameraCtx ? `${cameraCtx.slot.key.toLowerCase()}.jpg` : 'document.jpg'}
        onCapture={(file) => {
          if (cameraCtx) handleUploadOrReplace(cameraCtx.slot, file, cameraCtx.existingDoc, 'image');
        }}
      />

      <Modal
        open={Boolean(lightbox)}
        onClose={() => setLightbox(null)}
        title={lightbox?.title || 'Document Preview'}
        subtitle={lightbox?.doc ? `${lightbox.doc.file_name} • ${formatBytes(lightbox.doc.file_size)}` : ''}
        size="xl"
      >
        {lightbox?.url && (
          <div className="space-y-4">
            <div className="rounded-xl bg-slate-900 overflow-hidden flex items-center justify-center max-h-[65vh]">
              <img src={lightbox.url} alt={lightbox.title} className="max-h-[65vh] w-auto object-contain" />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => handleDownload(lightbox.doc)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-brand-600 text-white hover:bg-brand-700"
              >
                <Download className="w-4 h-4" /> Download Original
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteCtx)}
        onClose={() => setDeleteCtx(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        title="Delete Document"
        message={
          deleteCtx
            ? `Permanently delete "${deleteCtx.doc.file_name}" (${deleteCtx.slot.cardTitle})? Other customer documents will not be affected.`
            : ''
        }
        confirmLabel="Delete Document"
      />
    </div>
  );
}
