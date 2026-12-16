import React, { useState } from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal, X } from 'lucide-react';

export interface MobileNavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active?: boolean;
  onClick: () => void;
  highlight?: boolean;
}

export const MobileBottomNav: React.FC<{
  items: MobileNavItem[];
  dark?: boolean;
}> = ({ items, dark = false }) => {
  return (
    <nav
      aria-label="Primary mobile navigation"
      className={`lg:hidden fixed bottom-0 inset-x-0 z-30 border-t pb-safe no-print ${
        dark
          ? 'bg-[#081221]/95 border-slate-800 text-slate-200 backdrop-blur-xs'
          : 'bg-white/95 border-slate-200 text-slate-700 backdrop-blur-xs'
      }`}
    >
      <div className="h-14 flex items-stretch justify-around px-1">
        {items.map((item) => {
          const Icon = item.icon;
          const activeClass = dark
            ? item.active
              ? 'text-amber-300'
              : 'text-slate-300 hover:text-white'
            : item.active
            ? 'text-teal-700'
            : item.highlight
            ? 'text-[#0F1E36] font-semibold'
            : 'text-slate-600 hover:text-[#0F1E36]';

          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-current={item.active ? 'page' : undefined}
              className={`flex-1 min-w-[44px] min-h-[44px] flex flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium transition-colors cursor-pointer ${activeClass}`}
            >
              <span
                className={`inline-flex items-center justify-center rounded-md px-2 py-0.5 ${
                  item.highlight && !dark
                    ? 'bg-teal-600 text-white'
                    : item.active && dark
                    ? 'bg-amber-500/15'
                    : item.active && !dark
                    ? 'bg-teal-50'
                    : ''
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
              </span>
              <span className="truncate max-w-full leading-tight">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export const MobileFilterSheet: React.FC<{
  activeFilterCount?: number;
  onReset?: () => void;
  title?: string;
  dark?: boolean;
  children: React.ReactNode;
}> = ({ activeFilterCount = 0, onReset, title = 'Filter Records', dark = false, children }) => {
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* Desktop inline filters */}
      <div className="hidden md:flex md:flex-wrap md:items-center md:gap-2.5">{children}</div>

      {/* Mobile trigger button */}
      <div className="md:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold border rounded-md cursor-pointer ${
            dark
              ? 'text-slate-100 bg-[#081221] border-slate-700 hover:bg-[#102038]'
              : 'text-[#0F1E36] bg-white border-slate-300 hover:bg-slate-50'
          }`}
        >
          <SlidersHorizontal className={`w-4 h-4 ${dark ? 'text-amber-400' : 'text-teal-700'}`} />
          <span>Filters</span>
          {activeFilterCount > 0 && (
            <span
              className={`px-1.5 py-0.5 text-[10px] font-mono font-bold rounded ${
                dark ? 'bg-amber-400 text-[#060D1A]' : 'bg-teal-600 text-white'
              }`}
            >
              {activeFilterCount}
            </span>
          )}
        </button>
      </div>

      {/* Mobile Bottom Sheet */}
      {open && (
        <div
          className="fixed inset-0 z-50 md:hidden bg-slate-950/70 flex flex-col justify-end no-print"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <div className="flex-1" onClick={() => setOpen(false)} />
          <div
            className={`rounded-t-xl border-t max-h-[85dvh] flex flex-col pb-safe ${
              dark
                ? 'bg-[#0C182B] border-slate-700 text-slate-100'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div
              className={`px-4 py-3 border-b flex items-center justify-between shrink-0 ${
                dark ? 'border-slate-800 bg-[#081221]' : 'border-slate-200'
              }`}
            >
              <div
                className={`text-sm font-bold font-display ${
                  dark ? 'text-white' : 'text-[#0F1E36]'
                }`}
              >
                {title}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close filters"
                className={`min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-md cursor-pointer ${
                  dark ? 'text-slate-300 hover:text-white' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex flex-col gap-3 [&>select]:w-full [&>select]:min-h-[44px] [&>input]:w-full [&>input]:min-h-[44px]">
              {children}
            </div>
            <div
              className={`px-4 py-3 border-t flex items-center gap-2 shrink-0 ${
                dark ? 'border-slate-800 bg-[#081221]' : 'border-slate-200 bg-slate-50'
              }`}
            >
              {onReset && (
                <button
                  type="button"
                  onClick={() => {
                    onReset();
                  }}
                  className={`min-h-[44px] px-4 py-2 text-xs font-medium border rounded-md cursor-pointer ${
                    dark
                      ? 'text-slate-200 bg-[#0C182B] border-slate-700 hover:bg-slate-800'
                      : 'text-slate-700 bg-white border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Reset
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className={`flex-1 min-h-[44px] px-4 py-2 text-xs font-semibold rounded-md cursor-pointer ${
                  dark
                    ? 'bg-amber-400 hover:bg-amber-300 text-[#060D1A]'
                    : 'text-white bg-teal-600 hover:bg-teal-700'
                }`}
              >
                Apply Filters
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const ResponsiveModal: React.FC<{
  open?: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  dark?: boolean;
  children: React.ReactNode;
}> = ({
  open = true,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'sm:max-w-lg',
  dark = false,
  children,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 flex items-stretch sm:items-center justify-center sm:p-4 overflow-y-auto no-print"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`w-full min-h-[100dvh] sm:min-h-0 ${maxWidthClass} sm:max-h-[90dvh] flex flex-col sm:rounded-lg border overflow-hidden shadow-xl ${
          dark
            ? 'bg-[#0C182B] border-slate-700 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div
          className={`px-4 sm:px-6 py-3.5 border-b flex items-center justify-between gap-3 shrink-0 pt-safe ${
            dark ? 'border-slate-800 bg-[#081221]' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="min-w-0">
            <h2
              className={`text-base font-bold font-display truncate ${
                dark ? 'text-white' : 'text-[#0F1E36]'
              }`}
            >
              {title}
            </h2>
            {subtitle && (
              <p className={`text-xs mt-0.5 truncate ${dark ? 'text-slate-300' : 'text-slate-500'}`}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className={`min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-md shrink-0 cursor-pointer ${
              dark
                ? 'text-slate-300 hover:text-white hover:bg-white/10'
                : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-safe">{children}</div>
      </div>
    </div>
  );
};

export interface MobileCardDetailField {
  label: string;
  value: React.ReactNode;
}

export const MobileRecordCard: React.FC<{
  title: React.ReactNode;
  code?: React.ReactNode;
  subtitle?: React.ReactNode;
  badge?: React.ReactNode;
  summaryFields?: MobileCardDetailField[];
  detailFields?: MobileCardDetailField[];
  actions?: React.ReactNode;
  onTitleClick?: () => void;
  dark?: boolean;
}> = ({
  title,
  code,
  subtitle,
  badge,
  summaryFields = [],
  detailFields = [],
  actions,
  onTitleClick,
  dark = false,
}) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      className={`p-4 space-y-2.5 ${
        dark ? 'bg-[#0C182B] text-slate-100' : 'bg-white text-slate-900'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {code && (
            <div
              className={`text-[11px] font-mono tabular-nums truncate ${
                dark ? 'text-teal-300' : 'text-slate-500'
              }`}
            >
              {code}
            </div>
          )}
          {onTitleClick ? (
            <button
              type="button"
              onClick={onTitleClick}
              className={`text-left text-sm font-semibold hover:underline cursor-pointer break-words ${
                dark ? 'text-white' : 'text-[#0F1E36]'
              }`}
            >
              {title}
            </button>
          ) : (
            <div
              className={`text-sm font-semibold break-words ${
                dark ? 'text-white' : 'text-[#0F1E36]'
              }`}
            >
              {title}
            </div>
          )}
          {subtitle && (
            <div className={`text-xs mt-0.5 ${dark ? 'text-slate-300' : 'text-slate-600'}`}>
              {subtitle}
            </div>
          )}
        </div>
        {badge && <div className="shrink-0">{badge}</div>}
      </div>

      {summaryFields.length > 0 && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
          {summaryFields.map((field) => (
            <div key={field.label} className="min-w-0">
              <div className={`text-[10px] ${dark ? 'text-slate-400' : 'text-slate-500'}`}>
                {field.label}
              </div>
              <div className={`font-medium truncate ${dark ? 'text-slate-200' : 'text-slate-800'}`}>
                {field.value ?? '—'}
              </div>
            </div>
          ))}
        </div>
      )}

      {expanded && detailFields.length > 0 && (
        <div
          className={`pt-2 border-t grid grid-cols-2 gap-x-3 gap-y-2 text-xs ${
            dark ? 'border-slate-800' : 'border-slate-100'
          }`}
        >
          {detailFields.map((field) => (
            <div key={field.label} className="min-w-0">
              <div className={`text-[10px] ${dark ? 'text-slate-400' : 'text-slate-500'}`}>
                {field.label}
              </div>
              <div className={`break-words ${dark ? 'text-slate-200' : 'text-slate-800'}`}>
                {field.value ?? '—'}
              </div>
            </div>
          ))}
        </div>
      )}

      {(detailFields.length > 0 || actions) && (
        <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
          {detailFields.length > 0 ? (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className={`min-h-[44px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                dark
                  ? 'text-slate-200 border-slate-700 hover:bg-white/5'
                  : 'text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span>{expanded ? 'Hide details' : 'Details'}</span>
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          ) : (
            <span />
          )}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
    </div>
  );
};
