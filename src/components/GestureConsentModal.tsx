import React, { useEffect, useState } from 'react';
import { Camera, Hand, ShieldCheck, Sliders } from 'lucide-react';
import { ResponsiveModal } from './MobilePrimitives';
import type { GesturePrefs } from '../lib/gestureMenu';

interface GestureConsentModalProps {
  open: boolean;
  mode: 'consent' | 'settings';
  prefs: GesturePrefs;
  onClose: () => void;
  onSavePrefs: (nextPrefs: GesturePrefs, launchAfterSave?: boolean) => void;
}

export const GestureConsentModal: React.FC<GestureConsentModalProps> = ({
  open,
  mode,
  prefs,
  onClose,
  onSavePrefs,
}) => {
  const [enabled, setEnabled] = useState(prefs.enabled);
  const [smoothingAlpha, setSmoothingAlpha] = useState(prefs.smoothingAlpha);

  useEffect(() => {
    if (!open) return;
    setEnabled(mode === 'consent' ? true : prefs.enabled);
    setSmoothingAlpha(prefs.smoothingAlpha);
  }, [open, mode, prefs]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const isConsentFlow = mode === 'consent' || !prefs.consented;

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      title={isConsentFlow ? 'Enable Hand-Gesture Menu?' : 'Gesture Menu Preferences'}
      subtitle="100% browser-side hand tracking — no video leaves your device"
      maxWidthClass="sm:max-w-md"
    >
      <div className="space-y-4 text-sm text-slate-700">
        <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3.5 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0F1E36]">
            <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
            <span>On-Device Privacy Guarantee</span>
          </div>
          <ul className="text-xs text-slate-700 space-y-1.5 list-disc pl-4">
            <li>
              Hand tracking runs strictly inside your browser. No camera frames, photos, or hand landmarks are ever recorded, stored, or uploaded.
            </li>
            <li>
              Your camera stops immediately when you close the overlay, switch browser tabs, or sign out.
            </li>
            <li>
              Gesture shortcuts only navigate to permitted sections and never trigger deletes, approvals, or transfers.
            </li>
          </ul>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-xs text-slate-700">
          <div className="flex items-center gap-2 font-semibold text-[#0F1E36]">
            <Hand className="w-4 h-4 text-teal-700 shrink-0" />
            <span>How Controls Work</span>
          </div>
          <p className="leading-relaxed">
            Point with your index finger to move the glowing cursor. Hover over any section button and pinch your thumb and index finger together briefly until the confirmation ring completes. Keyboard (<strong>Q</strong> / <strong>Esc</strong>) and mouse always work.
          </p>
        </div>

        {!isConsentFlow && (
          <div className="space-y-3 pt-1">
            <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-[#0F1E36]">
                  Enable Gesture Menu on this device
                </div>
                <div className="text-[11px] text-slate-500">
                  Saved per signed-in user in local browser preferences
                </div>
              </div>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-5 w-5 accent-teal-600 cursor-pointer shrink-0"
              />
            </label>

            <div className="rounded-lg border border-slate-200 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#0F1E36] inline-flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-teal-700" />
                  Cursor Responsiveness
                </span>
                <span className="font-mono text-[11px] text-slate-600">
                  {smoothingAlpha <= 0.25
                    ? 'Smooth'
                    : smoothingAlpha >= 0.5
                    ? 'Fast'
                    : 'Balanced'}
                </span>
              </div>
              <input
                type="range"
                min={0.18}
                max={0.65}
                step={0.05}
                value={smoothingAlpha}
                onChange={(e) => setSmoothingAlpha(Number(e.target.value))}
                aria-label="Cursor Responsiveness"
                className="w-full accent-teal-600 cursor-pointer"
              />
            </div>
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-3 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          {isConsentFlow ? (
            <button
              type="button"
              onClick={() =>
                onSavePrefs(
                  {
                    consented: true,
                    enabled: true,
                    smoothingAlpha,
                  },
                  true
                )
              }
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span>Allow &amp; Open Gesture Menu</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() =>
                  onSavePrefs(
                    {
                      consented: true,
                      enabled,
                      smoothingAlpha,
                    },
                    false
                  )
                }
                className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-semibold text-[#0F1E36] bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md cursor-pointer"
              >
                Save Preferences
              </button>
              {enabled && (
                <button
                  type="button"
                  onClick={() =>
                    onSavePrefs(
                      {
                        consented: true,
                        enabled: true,
                        smoothingAlpha,
                      },
                      true
                    )
                  }
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
                >
                  <Camera className="w-4 h-4 shrink-0" />
                  <span>Save &amp; Launch</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </ResponsiveModal>
  );
};
