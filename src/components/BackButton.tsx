import React from 'react';
import { ArrowLeft } from 'lucide-react';

interface BackButtonProps {
  onClick: () => void;
  label?: string;
  destinationHint?: string;
  variant?: 'light' | 'dark';
  className?: string;
}

export const BackButton: React.FC<BackButtonProps> = ({
  onClick,
  label = 'Back',
  destinationHint,
  variant = 'light',
  className = '',
}) => {
  const surfaceClasses =
    variant === 'dark'
      ? 'bg-[#0C182B] text-slate-100 border-slate-700 hover:bg-[#11223D] hover:border-teal-400/70 hover:text-teal-300 focus-visible:ring-teal-400'
      : 'bg-white text-[#0F1E36] border-slate-300 hover:bg-slate-50 hover:border-teal-600 hover:text-teal-700 focus-visible:ring-teal-600';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={destinationHint ? `${label} to ${destinationHint}` : label}
      title={destinationHint ? `${label} to ${destinationHint}` : label}
      className={`inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-[36px] min-w-[44px] px-3.5 py-2 text-xs sm:text-sm font-semibold border rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 no-print ${surfaceClasses} ${className}`}
    >
      <ArrowLeft className="w-4 h-4 shrink-0" />
      <span>{label}</span>
    </button>
  );
};
