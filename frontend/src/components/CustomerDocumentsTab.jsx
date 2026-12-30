import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Image as ImageIcon,
  FileText,
  Download,
  ExternalLink,
  Trash2,
  RefreshCw,
  CheckCircle2,
  Eye,
  Lock,
} from 'lucide-react';
import api, {
  fetchCustomerDocumentBlob,
  uploadCustomerDocument,
  replaceCustomerDocument,
  getApiErrorMessage,
} from '../api/client';
import { formatDate } from '../utils/format';
import { useToast } from '../context/ToastContext';
import Modal from './Modal';
import ConfirmDialog from './ConfirmDialog';
import CameraCaptureModal from './CameraCaptureModal';

const DOC_TYPE_META = {
  PAN: { label: 'PAN Card', badge: 'bg-blue-50 text-brand-700', facing: 'environment' },
  AADHAAR: { label: 'Aadhaar Card', badge: 'bg-indigo-50 text-indigo-700', facing: 'environment' },
  CUSTOMER_PHOTO: { label: 'Customer Photo', badge: 'bg-emerald-50 text-emerald-700', facing: 'user' },
  GUARANTOR_PHOTO: { label: 'Guarantor Photo', badge: 'bg-teal-50 text-teal-700', facing: 'user' },
  GUARANTOR_PAN: { label: 'Guarantor PAN', badge: 'bg-violet-50 text-violet-700', facing: 'environment' },
  GUARANTOR_AADHAAR: { label: 'Guarantor Aadhaar', badge: 'bg-purple-50 text-purple-700', facing: 'environment' },
  CHEQUE: { label: 'Cheque', badge: 'bg-amber-50 text-amber-700', facing: 'environment' },
  AGREEMENT: { label: 'Agreement', badge: 'bg-rose-50 text-rose-700', facing: 'environment' },
};

function formatSize(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function CustomerDocumentsTab({ customerId }) {
  const { showToast } = useToast();
  const [docs, setDocs] = useState([]);
  const [previewUrls, setPreviewUrls] = useState({});
  const [loading, setLoading] = useState(true);
  const previewUrlsRef = useRef({});

  const [uploadType, setUploadType] = useState('AADHAAR');
  const [uploadLabel, setUploadLabel] = useState('Front');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploading, setUploading] = useState(false);

  const galleryInputRef = useRef(null);
  const pdfInputRef = useRef(null);
  const replaceGalleryRef = useRef(null);
  const replacePdfRef = useRef(null);
  const [replaceTarget, setReplaceTarget] = useState(null);
  const [cameraContext, setCameraContext] = useState(null);

  const [lightboxDoc, setLightboxDoc] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const revokeAllPreviews = useCallback(() => {
    Object.values(previewUrlsRef.current).forEach((u) => {
      if (u) URL.revokeObjectURL(u);
    });
    previewUrlsRef.current = {};
  }, []);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/customers/${customerId}/documents`);
      const list = res.data.data || [];
      setDocs(list);

      revokeAllPreviews();
      const urls = {};
      await Promise.all(
        list
          .filter((d) => d.mime_type.startsWith('image/'))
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
      showToast(getApiErrorMessage(err, 'Failed to load customer documents'), 'error');
    } finally {
      setLoading(false);
    }
  }, [customerId, showToast, revokeAllPreviews]);

  useEffect(() => {
    loadDocuments();
    return () => revokeAllPreviews();
  }, [loadDocuments, revokeAllPreviews]);

  const handleUploadNewFile = async (file) => {
    if (!file) return;
    setUploading(true);
    setUploadProgress(0);
    try {
      await uploadCustomerDocument(customerId, {
        file,
        documentType: uploadType,
        documentLabel: uploadLabel || null,
        onProgress: setUploadProgress,
      });
      showToast(`${DOC_TYPE_META[uploadType].label} uploaded and encrypted`);
      loadDocuments();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Upload failed'), 'error');
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleReplaceFile = async (doc, file) => {
    if (!doc || !file) return;
    setUploading(true);
    setUploadProgress(0);
    try {
      await replaceCustomerDocument(customerId, doc.id, {
        file,
        documentType: doc.document_type,
        documentLabel: doc.document_label,
        onProgress: setUploadProgress,
      });
      showToast('Document replaced successfully');
      setReplaceTarget(null);
      loadDocuments();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to replace document'), 'error');
    } finally {
      setUploading(false);
      setUploadProgress(0);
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
      showToast(getApiErrorMessage(err, 'Download failed'), 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/customers/${customerId}/documents/${deleteTarget.id}`);
      showToast('Document deleted securely');
      setDeleteTarget(null);
      loadDocuments();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to delete document'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const uploadedTypes = new Set(docs.map((d) => d.document_type));
  const currentMeta = DOC_TYPE_META[uploadType] || DOC_TYPE_META.AADHAAR;

  return (
    <div className="p-5 space-y-5">
      <input ref={galleryInputRef} type="file" accept="image/jpeg,image/png" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUploadNewFile(f); e.target.value = ''; }} className="hidden" />
      <input ref={pdfInputRef} type="file" accept="application/pdf" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUploadNewFile(f); e.target.value = ''; }} className="hidden" />
      <input ref={replaceGalleryRef} type="file" accept="image/jpeg,image/png" onChange={(e) => { const f = e.target.files?.[0]; if (f && replaceTarget) handleReplaceFile(replaceTarget, f); e.target.value = ''; }} className="hidden" />
      <input ref={replacePdfRef} type="file" accept="application/pdf" onChange={(e) => { const f = e.target.files?.[0]; if (f && replaceTarget) handleReplaceFile(replaceTarget, f); e.target.value = ''; }} className="hidden" />

      {/* Checklist + Upload Bar with [ Camera ] [ Gallery ] [ PDF ] */}
      <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <Lock className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              <strong>Encrypted Private Vault:</strong> Documents are encrypted at rest (AES-256-GCM) and require JWT authentication.
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(DOC_TYPE_META).map(([type, meta]) => {
              const has = uploadedTypes.has(type);
              return (
                <span key={type} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${has ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200/80 text-slate-500'}`}>
                  {has && <CheckCircle2 className="w-3 h-3" />}
                  {meta.label}
                </span>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end pt-3 border-t border-slate-200">
          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Document Type</label>
            <select
              value={uploadType}
              onChange={(e) => {
                const next = e.target.value;
                setUploadType(next);
                setUploadLabel(
                  next === 'AADHAAR' || next === 'PAN' || next === 'GUARANTOR_AADHAAR' || next === 'GUARANTOR_PAN'
                    ? 'Front'
                    : next === 'CUSTOMER_PHOTO'
                      ? 'Photo'
                      : next === 'GUARANTOR_PHOTO'
                        ? 'Guarantor Photo'
                        : ''
                );
              }}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="PAN">PAN Card</option>
              <option value="AADHAAR">Aadhaar Card</option>
              <option value="CUSTOMER_PHOTO">Customer Photo</option>
              <option value="GUARANTOR_PHOTO">Guarantor Photo</option>
              <option value="GUARANTOR_PAN">Guarantor PAN Card</option>
              <option value="GUARANTOR_AADHAAR">Guarantor Aadhaar Card</option>
              <option value="CHEQUE">Cheque</option>
              <option value="AGREEMENT">Agreement</option>
            </select>
          </div>
          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Label (Front / Back)</label>
            <input type="text" value={uploadLabel} onChange={(e) => setUploadLabel(e.target.value)} placeholder="Front / Back / Page 1" className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg" />
          </div>
          <div className="md:col-span-6 grid grid-cols-3 gap-2">
            <button type="button" disabled={uploading} onClick={() => setCameraContext({ mode: 'new' })} className="inline-flex items-center justify-center gap-1.5 px-2 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50">
              <Camera className="w-4 h-4" /> Camera
            </button>
            <button type="button" disabled={uploading} onClick={() => galleryInputRef.current?.click()} className="inline-flex items-center justify-center gap-1.5 px-2 py-2 text-xs font-semibold rounded-lg bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50">
              <ImageIcon className="w-4 h-4" /> Gallery
            </button>
            <button type="button" disabled={uploading} onClick={() => pdfInputRef.current?.click()} className="inline-flex items-center justify-center gap-1.5 px-2 py-2 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50">
              <FileText className="w-4 h-4" /> PDF
            </button>
          </div>
        </div>

        {uploading && (
          <div>
            <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden">
              <div className="h-full bg-brand-600 transition-all duration-150" style={{ width: `${uploadProgress}%` }} />
            </div>
            <div className="text-xs text-brand-700 mt-1 font-medium">Encrypting &amp; uploading... {uploadProgress}%</div>
          </div>
        )}
      </div>

      {/* Gallery */}
      {loading ? (
        <div className="py-12 text-center text-sm text-slate-500">Decrypting and loading documents...</div>
      ) : docs.length === 0 ? (
        <div className="py-12 text-center text-sm text-slate-500 border border-dashed border-slate-300 rounded-xl">
          <ImageIcon className="w-8 h-8 mx-auto text-slate-400 mb-2" />
          No documents uploaded yet. Use Camera, Gallery, or PDF above to upload.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {docs.map((doc) => {
            const meta = DOC_TYPE_META[doc.document_type] || DOC_TYPE_META.AGREEMENT;
            const isImage = doc.mime_type.startsWith('image/');
            const previewUrl = previewUrls[doc.id];

            return (
              <div key={doc.id} className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs flex flex-col">
                <div className="relative h-44 bg-slate-100 flex items-center justify-center border-b border-slate-100">
                  {isImage && previewUrl ? (
                    <img src={previewUrl} alt={doc.file_name} className="w-full h-full object-cover cursor-pointer" onClick={() => setLightboxDoc(doc)} />
                  ) : isImage ? (
                    <div className="text-xs text-slate-400">Preview unavailable</div>
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-slate-600 cursor-pointer" onClick={() => handleOpenPdf(doc)}>
                      <FileText className="w-12 h-12 text-rose-500" />
                      <span className="text-xs font-semibold">Click to Preview PDF</span>
                    </div>
                  )}

                  <span className={`absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold shadow-xs ${meta.badge}`}>
                    {meta.label}{doc.document_label ? ` • ${doc.document_label}` : ''}
                  </span>
                  <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-600 text-white shadow-xs">
                    <CheckCircle2 className="w-3 h-3" /> Verified
                  </span>
                </div>

                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 truncate" title={doc.file_name}>{doc.file_name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{formatSize(doc.file_size)} • Uploaded {formatDate(doc.uploaded_at)}</div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1 pt-2 border-t border-slate-100">
                    {isImage ? (
                      <button type="button" onClick={() => setLightboxDoc(doc)} className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50">
                        <Eye className="w-3.5 h-3.5" /> View
                      </button>
                    ) : (
                      <button type="button" onClick={() => handleOpenPdf(doc)} className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50">
                        <ExternalLink className="w-3.5 h-3.5" /> PDF
                      </button>
                    )}

                    <button type="button" onClick={() => handleDownload(doc)} className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100">
                      <Download className="w-3.5 h-3.5" /> Save
                    </button>
                    <button type="button" onClick={() => setCameraContext({ mode: 'replace', doc })} className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100" title="Replace via Camera">
                      <Camera className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => { setReplaceTarget(doc); setTimeout(() => replaceGalleryRef.current?.click(), 0); }} className="p-1.5 rounded-lg text-brand-700 hover:bg-blue-50" title="Replace via Gallery">
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => { setReplaceTarget(doc); setTimeout(() => replacePdfRef.current?.click(), 0); }} className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-50" title="Replace with PDF">
                      <FileText className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => setDeleteTarget(doc)} className="ml-auto p-1.5 rounded-lg text-rose-600 hover:bg-rose-50" title="Delete Document">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <CameraCaptureModal
        open={Boolean(cameraContext)}
        onClose={() => setCameraContext(null)}
        title={cameraContext?.mode === 'replace' ? `Replace — ${DOC_TYPE_META[cameraContext.doc.document_type]?.label}` : `Capture — ${currentMeta.label}`}
        defaultFacingMode={cameraContext?.mode === 'replace' ? DOC_TYPE_META[cameraContext.doc.document_type]?.facing || 'environment' : currentMeta.facing}
        suggestedFileName={cameraContext?.mode === 'replace' ? `${cameraContext.doc.document_type.toLowerCase()}-replaced.jpg` : `${uploadType.toLowerCase()}.jpg`}
        onCapture={(file) => {
          if (cameraContext?.mode === 'replace') handleReplaceFile(cameraContext.doc, file);
          else handleUploadNewFile(file);
        }}
      />

      <Modal
        open={Boolean(lightboxDoc)}
        onClose={() => setLightboxDoc(null)}
        title={lightboxDoc ? `${DOC_TYPE_META[lightboxDoc.document_type]?.label}${lightboxDoc.document_label ? ` (${lightboxDoc.document_label})` : ''}` : ''}
        subtitle={lightboxDoc ? `${lightboxDoc.file_name} • ${formatSize(lightboxDoc.file_size)}` : ''}
        size="xl"
      >
        {lightboxDoc && previewUrls[lightboxDoc.id] && (
          <div className="space-y-4">
            <div className="rounded-xl bg-slate-900 overflow-hidden flex items-center justify-center max-h-[65vh]">
              <img src={previewUrls[lightboxDoc.id]} alt={lightboxDoc.file_name} className="max-h-[65vh] w-auto object-contain" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => handleDownload(lightboxDoc)} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-brand-600 text-white hover:bg-brand-700">
                <Download className="w-4 h-4" /> Download Original
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete Document"
        message={deleteTarget ? `Permanently delete "${deleteTarget.file_name}" (${DOC_TYPE_META[deleteTarget.document_type]?.label})?` : ''}
        confirmLabel="Delete Permanently"
      />
    </div>
  );
}
