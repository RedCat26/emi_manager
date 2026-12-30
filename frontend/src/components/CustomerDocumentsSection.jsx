import React, { useRef, useState } from 'react';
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
  ExternalLink,
} from 'lucide-react';
import CameraCaptureModal from './CameraCaptureModal';
import Modal from './Modal';

export const MAX_DOC_BYTES = 10 * 1024 * 1024;

export const DOC_SLOTS = [
  {
    key: 'PAN_FRONT',
    documentType: 'PAN',
    documentLabel: 'Front',
    cardTitle: 'PAN Card',
    subtitle: 'Image (JPG/PNG) or PDF',
    facingMode: 'environment',
    icon: CreditCard,
  },
  {
    key: 'AADHAAR_FRONT',
    documentType: 'AADHAAR',
    documentLabel: 'Front',
    cardTitle: 'Aadhaar Card — Front',
    subtitle: 'Image (JPG/PNG) or PDF',
    facingMode: 'environment',
    icon: ShieldCheck,
  },
  {
    key: 'AADHAAR_BACK',
    documentType: 'AADHAAR',
    documentLabel: 'Back',
    cardTitle: 'Aadhaar Card — Back',
    subtitle: 'Image (JPG/PNG) or PDF',
    facingMode: 'environment',
    icon: ShieldCheck,
  },
  {
    key: 'CUSTOMER_PHOTO',
    documentType: 'CUSTOMER_PHOTO',
    documentLabel: 'Photo',
    cardTitle: 'Customer Photo',
    subtitle: 'Image (JPG/PNG) or PDF',
    facingMode: 'user',
    icon: UserSquare2,
  },
  {
    key: 'GUARANTOR_PHOTO',
    documentType: 'GUARANTOR_PHOTO',
    documentLabel: 'Guarantor Photo',
    cardTitle: 'Guarantor Photo',
    subtitle: 'Image (JPG/PNG) or PDF',
    facingMode: 'user',
    icon: Users,
  },
  {
    key: 'GUARANTOR_PAN',
    documentType: 'GUARANTOR_PAN',
    documentLabel: 'Front',
    cardTitle: 'Guarantor PAN Card',
    subtitle: 'Image (JPG/PNG) or PDF',
    facingMode: 'environment',
    icon: CreditCard,
  },
  {
    key: 'GUARANTOR_AADHAAR_FRONT',
    documentType: 'GUARANTOR_AADHAAR',
    documentLabel: 'Front',
    cardTitle: 'Guarantor Aadhaar — Front',
    subtitle: 'Image (JPG/PNG) or PDF',
    facingMode: 'environment',
    icon: ShieldCheck,
  },
  {
    key: 'GUARANTOR_AADHAAR_BACK',
    documentType: 'GUARANTOR_AADHAAR',
    documentLabel: 'Back',
    cardTitle: 'Guarantor Aadhaar — Back',
    subtitle: 'Image (JPG/PNG) or PDF',
    facingMode: 'environment',
    icon: ShieldCheck,
  },
  {
    key: 'CHEQUE',
    documentType: 'CHEQUE',
    documentLabel: 'Cheque',
    cardTitle: 'Cheque',
    subtitle: 'Image (JPG/PNG) or PDF',
    facingMode: 'environment',
    icon: CreditCard,
  },
  {
    key: 'AGREEMENT',
    documentType: 'AGREEMENT',
    documentLabel: 'Signed Agreement',
    cardTitle: 'Agreement',
    subtitle: 'Image (JPG/PNG) or PDF',
    facingMode: 'environment',
    icon: FileSignature,
  },
];

function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function validateClientFile(file, expectedKind = 'any') {
  if (!file) return 'No file selected.';
  if (file.size > MAX_DOC_BYTES) return 'File exceeds maximum allowed size of 10 MB.';

  const mime = String(file.type || '').toLowerCase();
  const ext = String(file.name || '').toLowerCase().split('.').pop();
  const isImage = mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/png' || ['jpg', 'jpeg', 'png'].includes(ext);
  const isPdf = mime === 'application/pdf' || ext === 'pdf';

  if (expectedKind === 'image' && !isImage) return 'Please select a JPG, JPEG, or PNG image from Gallery.';
  if (expectedKind === 'pdf' && !isPdf) return 'Please select a valid PDF document.';
  if (!isImage && !isPdf) return 'Only JPG, JPEG, PNG, and PDF files are supported.';
  return null;
}

function DocumentUploadCard({
  slot,
  entry,
  progress,
  uploaded,
  onSelectFile,
  onRemove,
  onOpenCamera,
  onViewImage,
  disabled,
}) {
  const galleryRef = useRef(null);
  const pdfRef = useRef(null);
  const Icon = slot.icon;
  const isPdf = Boolean(entry?.file && (entry.file.type === 'application/pdf' || entry.file.name.toLowerCase().endsWith('.pdf')));

  const handleOpenPdfPreview = () => {
    if (!entry?.file) return;
    const url = URL.createObjectURL(entry.file);
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  return (
    <div
      className={`rounded-xl border p-3.5 flex flex-col justify-between transition ${
        uploaded
          ? 'bg-emerald-50/40 border-emerald-300'
          : entry?.file
            ? 'bg-blue-50/30 border-brand-300'
            : entry?.error
              ? 'bg-rose-50/30 border-rose-300'
              : 'bg-slate-50/60 border-slate-200'
      }`}
    >
      <input
        ref={galleryRef}
        type="file"
        accept="image/jpeg,image/png"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onSelectFile(slot, f, 'image');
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
          if (f) onSelectFile(slot, f, 'pdf');
          e.target.value = '';
        }}
        className="hidden"
      />

      <div>
        <div className="flex items-start justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${uploaded ? 'bg-emerald-100 text-emerald-700' : 'bg-white border border-slate-200 text-slate-600'}`}>
              <Icon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">{slot.cardTitle}</div>
              <div className="text-[10px] text-slate-500">{slot.subtitle}</div>
            </div>
          </div>

          {uploaded ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700 shrink-0">
              <CheckCircle2 className="w-3 h-3" /> Uploaded
            </span>
          ) : entry?.file ? (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-100 text-brand-700 shrink-0">
              Ready
            </span>
          ) : (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-200/70 text-slate-600 shrink-0">
              Pending
            </span>
          )}
        </div>

        {/* Preview */}
        {entry?.previewUrl && !isPdf && (
          <div
            onClick={() => onViewImage(slot.cardTitle, entry.previewUrl)}
            className="mb-2 rounded-lg overflow-hidden border border-slate-200 bg-white h-28 flex items-center justify-center cursor-pointer"
          >
            <img src={entry.previewUrl} alt={slot.cardTitle} className="w-full h-full object-cover" />
          </div>
        )}
        {entry?.file && isPdf && (
          <div className="mb-2 rounded-lg border border-rose-200 bg-rose-50/40 px-3 py-3 flex items-center gap-2.5 text-slate-700">
            <FileText className="w-7 h-7 text-rose-600 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{entry.file.name}</div>
              <div className="text-[10px] text-slate-500">PDF Document • {formatBytes(entry.file.size)}</div>
            </div>
          </div>
        )}

        {entry?.file && !isPdf && (
          <div className="text-[10px] text-slate-500 truncate mb-2">
            {entry.file.name} ({formatBytes(entry.file.size)})
          </div>
        )}

        {entry?.error && (
          <div className="mb-2 flex items-start gap-1.5 text-[11px] text-rose-600">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{entry.error}</span>
          </div>
        )}

        {typeof progress === 'number' && progress > 0 && progress < 100 && (
          <div className="mb-2">
            <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
              <div className="h-full bg-brand-600 transition-all duration-150" style={{ width: `${progress}%` }} />
            </div>
            <div className="text-[10px] text-brand-700 mt-0.5 font-medium">Uploading {progress}%...</div>
          </div>
        )}
      </div>

      {/* Three Separate Buttons: [ Camera ] [ Gallery ] [ PDF ] */}
      <div className="space-y-1.5 pt-2 border-t border-slate-200/70">
        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onOpenCamera(slot)}
            className="inline-flex items-center justify-center gap-1 px-1.5 py-1.5 text-[10px] font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Camera className="w-3 h-3" /> Camera
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => galleryRef.current?.click()}
            className="inline-flex items-center justify-center gap-1 px-1.5 py-1.5 text-[10px] font-semibold rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            <ImageIcon className="w-3 h-3" /> Gallery
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => pdfRef.current?.click()}
            className="inline-flex items-center justify-center gap-1 px-1.5 py-1.5 text-[10px] font-semibold rounded-lg bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 disabled:opacity-50"
          >
            <FileText className="w-3 h-3" /> PDF
          </button>
        </div>

        {entry?.file && (
          <div className="flex items-center justify-between gap-1 pt-0.5">
            {isPdf ? (
              <button
                type="button"
                onClick={handleOpenPdfPreview}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[10px] font-semibold rounded bg-white border border-slate-200 text-brand-700 hover:bg-blue-50"
              >
                <ExternalLink className="w-3 h-3" /> View PDF
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onViewImage(slot.cardTitle, entry.previewUrl)}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[10px] font-semibold rounded bg-white border border-slate-200 text-brand-700 hover:bg-blue-50"
              >
                <Eye className="w-3 h-3" /> View
              </button>
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={() => (isPdf ? pdfRef.current?.click() : galleryRef.current?.click())}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[10px] font-semibold rounded bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
            >
              <RefreshCw className="w-3 h-3" /> Replace
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onRemove(slot.key)}
              className="inline-flex items-center justify-center px-2 py-1 text-[10px] font-semibold rounded bg-white border border-rose-200 text-rose-600 hover:bg-rose-50"
              title="Delete"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function CustomerDocumentsSection({
  stagedDocs,
  onChangeStagedDocs,
  progressMap = {},
  uploadedKeys = {},
  disabled = false,
}) {
  const [cameraSlot, setCameraSlot] = useState(null);
  const [previewModal, setPreviewModal] = useState(null);

  const handleSelectFile = (slot, file, kind = 'any') => {
    const error = validateClientFile(file, kind);
    if (error) {
      onChangeStagedDocs((prev) => ({
        ...prev,
        [slot.key]: { file: null, previewUrl: null, error, slot },
      }));
      return;
    }

    onChangeStagedDocs((prev) => {
      if (prev[slot.key]?.previewUrl) URL.revokeObjectURL(prev[slot.key].previewUrl);
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      return {
        ...prev,
        [slot.key]: {
          file,
          previewUrl: isPdf ? null : URL.createObjectURL(file),
          error: null,
          slot,
        },
      };
    });
  };

  const handleRemove = (slotKey) => {
    onChangeStagedDocs((prev) => {
      if (prev[slotKey]?.previewUrl) URL.revokeObjectURL(prev[slotKey].previewUrl);
      const next = { ...prev };
      delete next[slotKey];
      return next;
    });
  };

  const selectedCount = Object.values(stagedDocs).filter((d) => d?.file).length;

  return (
    <div className="border-t border-slate-200 pt-5 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Customer &amp; Guarantor Documents
          </h4>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Every card supports <strong>Camera</strong>, <strong>Gallery (JPG/PNG)</strong>, and <strong>PDF Upload</strong>. Stored encrypted (AES-256-GCM) in private storage.
          </p>
        </div>
        {selectedCount > 0 && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold">
            {selectedCount} file(s) attached
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {DOC_SLOTS.map((slot) => (
          <DocumentUploadCard
            key={slot.key}
            slot={slot}
            entry={stagedDocs[slot.key]}
            progress={progressMap[slot.key]}
            uploaded={Boolean(uploadedKeys[slot.key])}
            onSelectFile={handleSelectFile}
            onRemove={handleRemove}
            onOpenCamera={(s) => setCameraSlot(s)}
            onViewImage={(title, url) => setPreviewModal({ title, url })}
            disabled={disabled}
          />
        ))}
      </div>

      <CameraCaptureModal
        open={Boolean(cameraSlot)}
        onClose={() => setCameraSlot(null)}
        title={cameraSlot ? `Camera — ${cameraSlot.cardTitle}` : 'Camera'}
        defaultFacingMode={cameraSlot?.facingMode || 'environment'}
        suggestedFileName={cameraSlot ? `${cameraSlot.key.toLowerCase()}.jpg` : 'document.jpg'}
        onCapture={(file) => {
          if (cameraSlot) handleSelectFile(cameraSlot, file, 'image');
        }}
      />

      <Modal
        open={Boolean(previewModal)}
        onClose={() => setPreviewModal(null)}
        title={previewModal?.title || 'Preview'}
        size="lg"
      >
        {previewModal?.url && (
          <div className="rounded-xl overflow-hidden bg-slate-900 flex items-center justify-center max-h-[70vh]">
            <img src={previewModal.url} alt={previewModal.title} className="max-h-[70vh] w-auto object-contain" />
          </div>
        )}
      </Modal>
    </div>
  );
}
