import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Camera, SwitchCamera, RotateCcw, Check, AlertCircle, Upload } from 'lucide-react';
import Modal from './Modal';

export default function CameraCaptureModal({
  open,
  onClose,
  onCapture,
  title = 'Capture Photo',
  defaultFacingMode = 'environment',
  suggestedFileName = 'camera-capture.jpg',
}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const nativeInputRef = useRef(null);

  const [facingMode, setFacingMode] = useState(defaultFacingMode);
  const [capturedUrl, setCapturedUrl] = useState(null);
  const [capturedFile, setCapturedFile] = useState(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode) => {
      stopStream();
      setError('');
      setStarting(true);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setStarting(false);
        setError('Live webcam preview is not supported in this browser or requires HTTPS. Use the button below to open your device camera or pick a photo.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        const msg =
          err?.name === 'NotAllowedError'
            ? 'Camera permission denied. Allow camera access in your browser settings, or use the native camera / gallery option below.'
            : err?.name === 'NotFoundError'
              ? 'No camera detected on this device. You can select an image from your files instead.'
              : `Could not open camera: ${err?.message || 'Unknown error'}`;
        setError(msg);
      } finally {
        setStarting(false);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (open) {
      setFacingMode(defaultFacingMode);
      setCapturedFile(null);
      setCapturedUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      startCamera(defaultFacingMode);
    } else {
      stopStream();
      setCapturedUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setCapturedFile(null);
      setError('');
    }
    return () => stopStream();
  }, [open, defaultFacingMode, startCamera, stopStream]);

  const handleSwitchCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    startCamera(next);
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) return;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const safeName = suggestedFileName.endsWith('.jpg') ? suggestedFileName : `${suggestedFileName}.jpg`;
        const file = new File([blob], safeName, { type: 'image/jpeg' });
        const previewUrl = URL.createObjectURL(blob);
        setCapturedFile(file);
        setCapturedUrl(previewUrl);
        stopStream();
      },
      'image/jpeg',
      0.92
    );
  };

  const handleRetake = () => {
    if (capturedUrl) URL.revokeObjectURL(capturedUrl);
    setCapturedUrl(null);
    setCapturedFile(null);
    startCamera(facingMode);
  };

  const handleConfirm = () => {
    if (!capturedFile) return;
    onCapture(capturedFile);
    onClose();
  };

  const handleNativeFile = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      onCapture(file);
      onClose();
    }
    e.target.value = '';
  };

  return (
    <Modal open={open} onClose={onClose} title={title} subtitle="Use front/rear camera or take a snapshot directly." size="md">
      <div className="space-y-4">
        <input
          ref={nativeInputRef}
          type="file"
          accept="image/jpeg,image/png"
          capture={facingMode}
          onChange={handleNativeFile}
          className="hidden"
        />

        {error ? (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-3">
            <div className="flex items-start gap-2.5 text-sm text-amber-800">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => nativeInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-brand-600 text-white hover:bg-brand-700"
            >
              <Upload className="w-4 h-4" /> Open Device Camera / Pick Image
            </button>
          </div>
        ) : capturedUrl ? (
          <div className="space-y-3">
            <div className="rounded-xl overflow-hidden bg-slate-900 border border-slate-200 flex items-center justify-center max-h-[380px]">
              <img src={capturedUrl} alt="Captured preview" className="w-full h-auto max-h-[380px] object-contain" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleRetake}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="w-4 h-4" /> Retake
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <Check className="w-4 h-4" /> Use Photo
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative rounded-xl overflow-hidden bg-slate-900 aspect-[4/3] flex items-center justify-center">
              <video ref={videoRef} playsInline muted autoPlay className="w-full h-full object-cover" />
              {starting && (
                <div className="absolute inset-0 bg-slate-900/70 flex items-center justify-center text-white text-sm">
                  Starting camera...
                </div>
              )}
              <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-medium bg-black/60 text-white">
                {facingMode === 'user' ? 'Front Camera' : 'Rear Camera'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleSwitchCamera}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                <SwitchCamera className="w-4 h-4" /> Switch Camera
              </button>
              <button
                type="button"
                onClick={handleCaptureFrame}
                disabled={starting}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-60"
              >
                <Camera className="w-4 h-4" /> Capture
              </button>
              <button
                type="button"
                onClick={() => nativeInputRef.current?.click()}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50"
              >
                Device App
              </button>
            </div>
          </div>
        )}

        <canvas ref={canvasRef} className="hidden" />
      </div>
    </Modal>
  );
}
