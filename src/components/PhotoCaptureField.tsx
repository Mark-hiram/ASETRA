import React, { useId, useRef, useState } from 'react';
import { Camera, ExternalLink, Image as ImageIcon, Trash2, X } from 'lucide-react';
import { compressCameraPhoto, formatPhotoByteSize } from '../lib/photoCapture';
import { isInlineImageDataUrl, isSafeAssetPhotoValue, isSafeHttpUrl } from '../shared/asetra';

interface PhotoCaptureFieldProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  hint?: string;
  allowUrlInput?: boolean;
}

export const PhotoCaptureField: React.FC<PhotoCaptureFieldProps> = ({
  label = 'Evidence Photo (Optional)',
  value,
  onChange,
  disabled = false,
  hint,
  allowUrlInput = true,
}) => {
  const inputId = useId();
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [lastBytes, setLastBytes] = useState<number | null>(null);
  const [showUrlField, setShowUrlField] = useState(
    () => Boolean(value && isSafeHttpUrl(value))
  );

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPhotoError(null);
    setCompressing(true);
    try {
      const result = await compressCameraPhoto(file);
      setLastBytes(result.byteSize);
      setShowUrlField(false);
      onChange(result.dataUrl);
    } catch (err: unknown) {
      setPhotoError(
        err instanceof Error ? err.message : 'Unable to process selected photo.'
      );
    } finally {
      setCompressing(false);
    }
  };

  const hasValidPreview = Boolean(value && isSafeAssetPhotoValue(value) && value.trim().length > 0);
  const isInline = isInlineImageDataUrl(value);

  return (
    <div className="space-y-2">
      <label htmlFor={inputId} className="block text-xs font-semibold text-slate-700">
        {label}
      </label>

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        disabled={disabled || compressing}
        onChange={handleFilePicked}
        className="sr-only"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        disabled={disabled || compressing}
        onChange={handleFilePicked}
        className="sr-only"
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled || compressing}
          onClick={() => cameraInputRef.current?.click()}
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#172b4d] disabled:opacity-50 rounded-md cursor-pointer"
        >
          <Camera className="w-4 h-4" />
          <span>{compressing ? 'Processing…' : 'Take Photo'}</span>
        </button>

        <button
          type="button"
          disabled={disabled || compressing}
          onClick={() => galleryInputRef.current?.click()}
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer"
        >
          <ImageIcon className="w-4 h-4" />
          <span>Choose File</span>
        </button>

        {allowUrlInput && !isInline && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setShowUrlField((prev) => !prev)}
            className="min-h-[44px] inline-flex items-center justify-center px-2.5 py-2 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded-md cursor-pointer"
          >
            {showUrlField ? 'Hide URL' : 'Paste URL'}
          </button>
        )}
      </div>

      {showUrlField && !isInline && (
        <input
          id={inputId}
          type="url"
          disabled={disabled}
          value={value}
          onChange={(e) => {
            setLastBytes(null);
            onChange(e.target.value);
          }}
          placeholder="https://…"
          className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50"
        />
      )}

      {photoError && (
        <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
          {photoError}
        </div>
      )}

      {hasValidPreview && (
        <div className="flex items-center justify-between gap-3 p-2.5 bg-slate-50 border border-slate-200 rounded-md">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={value}
              alt="Attached photo preview"
              className="w-12 h-12 rounded object-cover border border-slate-200 bg-white shrink-0"
            />
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-800 truncate">
                {isInline ? 'Compressed camera photo attached' : 'Linked photo URL'}
              </div>
              <div className="text-[11px] text-slate-500">
                {lastBytes !== null
                  ? `Compressed (${formatPhotoByteSize(lastBytes)})`
                  : isInline
                    ? 'Ready for submission'
                    : value}
              </div>
            </div>
          </div>

          {!disabled && (
            <button
              type="button"
              onClick={() => {
                setLastBytes(null);
                setPhotoError(null);
                onChange('');
              }}
              aria-label="Remove attached photo"
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer shrink-0"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
};

export const PhotoEvidencePreview: React.FC<{
  photoUrl: string;
  label?: string;
}> = ({ photoUrl, label = 'Photo Evidence' }) => {
  const [expanded, setExpanded] = useState(false);

  if (!photoUrl || !isSafeAssetPhotoValue(photoUrl)) return null;
  const isHttp = isSafeHttpUrl(photoUrl);

  return (
    <div className="inline-flex flex-col gap-1.5">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="group relative rounded border border-slate-200 overflow-hidden bg-slate-100 cursor-pointer focus:outline-none focus:ring-2 focus:ring-teal-600"
          aria-label={`View ${label}`}
        >
          <img
            src={photoUrl}
            alt={label}
            className="w-16 h-16 object-cover group-hover:opacity-90 transition-opacity"
          />
        </button>
        <div className="flex flex-col gap-1 text-xs">
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="min-h-[36px] text-left font-medium text-teal-700 hover:underline cursor-pointer"
          >
            {label}
          </button>
          {isHttp && (
            <a
              href={photoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 hover:underline"
            >
              <ExternalLink className="w-3 h-3" />
              <span>Open original link</span>
            </a>
          )}
        </div>
      </div>

      {expanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={label}
          className="fixed inset-0 z-[70] bg-slate-900/80 flex items-center justify-center p-4"
          onClick={() => setExpanded(false)}
        >
          <div
            className="relative max-w-2xl w-full bg-white rounded-lg overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0F1E36]">{label}</span>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                aria-label="Close photo preview"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-slate-950 flex items-center justify-center max-h-[75dvh] overflow-auto">
              <img src={photoUrl} alt={label} className="max-w-full max-h-[75dvh] object-contain" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
