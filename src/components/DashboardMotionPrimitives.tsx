import React from 'react';
import { motion } from 'motion/react';
import {
  formatCounterValue,
  getEntranceTiming,
  shouldAnimateRow,
  useCountUp,
  useDashboardReducedMotion,
  useFlashOnChange,
  useIsMobileViewport,
  usePageVisible,
} from '../lib/dashboardMotion';

/* ----------------------------------------------------------------------------
 * AnimatedNumber — counts 0 -> exact value once on initial load (~800ms ease-out),
 * then flashes briefly with teal when refreshed data changes the value.
 * -------------------------------------------------------------------------- */
export const AnimatedNumber: React.FC<{
  value: number;
  counterKey: string;
  format?: (n: number) => string;
  loading?: boolean;
  durationMs?: number;
  flashTone?: 'teal' | 'amber';
  className?: string;
}> = ({
  value,
  counterKey,
  format,
  loading = false,
  durationMs = 800,
  flashTone = 'teal',
  className = '',
}) => {
  const animated = useCountUp(value, {
    key: counterKey,
    durationMs,
    enabled: !loading,
    isLoading: loading,
  });
  const flashing = useFlashOnChange(loading ? null : value, loading);

  const formatted = formatCounterValue(animated, value, format);
  const flashBg =
    flashTone === 'amber' ? 'bg-amber-400/20' : 'bg-teal-400/20';

  return (
    <span className={`relative inline-block ${className}`}>
      {flashing && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-x-1 -inset-y-0.5 rounded ${flashBg} asetra-flash-overlay`}
        />
      )}
      <span className="relative">{formatted}</span>
    </span>
  );
};

/* ----------------------------------------------------------------------------
 * DashboardEntranceCard — fade & rise with 60ms stagger, 300-400ms each.
 * Includes a subtle 150ms hover lift & glow using transform/opacity only.
 * -------------------------------------------------------------------------- */
export const DashboardEntranceCard: React.FC<{
  index: number;
  enabled: boolean;
  dark?: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ index, enabled, dark = false, className = '', children }) => {
  const prefersReducedMotion = useDashboardReducedMotion();
  const isMobile = useIsMobileViewport();
  const { stagger, duration } = getEntranceTiming(isMobile);

  const liftClass = prefersReducedMotion
    ? ''
    : dark
    ? 'transition-transform duration-150 ease-out hover:-translate-y-0.5 hover:border-teal-500/40'
    : 'transition-transform duration-150 ease-out hover:-translate-y-0.5 hover:border-teal-500/40 hover:shadow-sm';

  if (!enabled || prefersReducedMotion) {
    return <div className={`${liftClass} ${className}`}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration,
        delay: Math.min(index, 6) * stagger,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={`${liftClass} ${className}`}
    >
      {children}
    </motion.div>
  );
};

/* ----------------------------------------------------------------------------
 * DashboardEntranceSection — fades & rises headings and panels in order.
 * -------------------------------------------------------------------------- */
export const DashboardEntranceSection: React.FC<{
  index: number;
  enabled: boolean;
  className?: string;
  children: React.ReactNode;
  ariaLabelledBy?: string;
}> = ({ index, enabled, className = '', children, ariaLabelledBy }) => {
  const prefersReducedMotion = useDashboardReducedMotion();
  const isMobile = useIsMobileViewport();
  const { stagger, duration } = getEntranceTiming(isMobile);

  if (!enabled || prefersReducedMotion) {
    return (
      <section aria-labelledby={ariaLabelledBy} className={className}>
        {children}
      </section>
    );
  }

  return (
    <motion.section
      aria-labelledby={ariaLabelledBy}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration,
        delay: Math.min(index, 6) * stagger,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={className}
    >
      {children}
    </motion.section>
  );
};

/* ----------------------------------------------------------------------------
 * AnimatedListRow — fades in first 10 rows (6 on mobile) on first load only.
 * Later rows and later pages render immediately with zero animation overhead.
 * -------------------------------------------------------------------------- */
export const AnimatedListRow: React.FC<{
  index: number;
  enabled: boolean;
  page?: number;
  flashing?: boolean;
  as?: 'div' | 'tr';
  className?: string;
  children: React.ReactNode;
}> = ({
  index,
  enabled,
  page = 1,
  flashing = false,
  as = 'div',
  className = '',
  children,
}) => {
  const prefersReducedMotion = useDashboardReducedMotion();
  const isMobile = useIsMobileViewport();
  const animate = !prefersReducedMotion && shouldAnimateRow(index, { enabled, isMobile, page });
  const { duration } = getEntranceTiming(isMobile);
  const flashClass = flashing && !prefersReducedMotion ? 'bg-teal-500/15 transition-colors duration-700' : '';

  if (as === 'tr') {
    if (!animate) {
      return <tr className={`${className} ${flashClass}`}>{children}</tr>;
    }
    return (
      <motion.tr
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{
          duration: Math.min(duration, 0.28),
          delay: index * 0.03,
          ease: 'easeOut',
        }}
        className={`${className} ${flashClass}`}
      >
        {children}
      </motion.tr>
    );
  }

  if (!animate) {
    return <div className={`${className} ${flashClass}`}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: Math.min(duration, 0.28),
        delay: index * 0.03,
        ease: 'easeOut',
      }}
      className={`${className} ${flashClass}`}
    >
      {children}
    </motion.div>
  );
};

/* ----------------------------------------------------------------------------
 * SkeletonShimmer — layout-matched shimmer placeholder (pauses when tab hidden)
 * -------------------------------------------------------------------------- */
export const SkeletonShimmer: React.FC<{
  dark?: boolean;
  className?: string;
}> = ({ dark = false, className = '' }) => {
  const pageVisible = usePageVisible();
  const paused = !pageVisible;
  return (
    <div
      aria-hidden="true"
      className={`relative overflow-hidden rounded ${
        dark ? 'bg-[#081221] asetra-shimmer-dark' : 'bg-slate-200/70 asetra-shimmer'
      } ${paused ? 'asetra-motion-paused' : ''} ${className}`}
    />
  );
};

/* ----------------------------------------------------------------------------
 * LiveStatusDot — soft pulse for overdue/pending/failed, heartbeat for healthy.
 * Pauses when tab is hidden; completely still under prefers-reduced-motion.
 * -------------------------------------------------------------------------- */
export const LiveStatusDot: React.FC<{
  tone: 'emerald' | 'teal' | 'amber' | 'rose';
  mode?: 'pulse' | 'heartbeat';
  className?: string;
}> = ({ tone, mode = 'pulse', className = '' }) => {
  const prefersReducedMotion = useDashboardReducedMotion();
  const pageVisible = usePageVisible();

  const colorMap = {
    emerald: 'bg-emerald-400',
    teal: 'bg-teal-400',
    amber: 'bg-amber-400',
    rose: 'bg-rose-400',
  };

  const animClass = prefersReducedMotion
    ? ''
    : mode === 'heartbeat'
    ? 'asetra-heartbeat-dot'
    : 'asetra-pulse-dot';

  return (
    <span
      aria-hidden="true"
      data-motion-paused={!pageVisible ? 'true' : undefined}
      className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${colorMap[tone]} ${animClass} ${
        !pageVisible ? 'asetra-motion-paused' : ''
      } ${className}`}
    />
  );
};

/* ----------------------------------------------------------------------------
 * AnimatedProgressBar — smooth transform: scaleX fill (zero layout shift).
 * Near/over-limit bars pulse amber/red at most twice, then stay still.
 * -------------------------------------------------------------------------- */
export const AnimatedProgressBar: React.FC<{
  pct: number;
  tone: 'navy' | 'teal' | 'amber' | 'rose';
  limitAlert?: boolean;
  heightClass?: string;
  trackClass?: string;
}> = ({ pct, tone, limitAlert = false, heightClass = 'h-2', trackClass = 'bg-slate-100' }) => {
  const prefersReducedMotion = useDashboardReducedMotion();
  const clamped = Math.max(0, Math.min(100, pct));

  const fillMap = {
    navy: 'bg-[#0F1E36]',
    teal: 'bg-teal-400',
    amber: 'bg-amber-400',
    rose: 'bg-rose-500',
  };

  return (
    <div className={`${heightClass} w-full rounded-sm overflow-hidden ${trackClass}`}>
      <motion.div
        className={`h-full w-full origin-left ${fillMap[tone]} ${
          limitAlert && !prefersReducedMotion ? 'asetra-limit-pulse-twice' : ''
        }`}
        initial={prefersReducedMotion ? { scaleX: clamped / 100 } : { scaleX: 0 }}
        whileInView={{ scaleX: clamped / 100 }}
        viewport={{ once: true, amount: 0.2 }}
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : { duration: 0.65, ease: [0.22, 1, 0.36, 1] }
        }
      />
    </div>
  );
};

/* ----------------------------------------------------------------------------
 * HeaderCircuitBand — restrained animated grid & circuit line strictly behind
 * the Platform Console header band (never behind tables or numbers).
 * Off on <768px, reduced motion, and paused when tab is hidden.
 * -------------------------------------------------------------------------- */
export const HeaderCircuitBand: React.FC<{ className?: string }> = ({ className = '' }) => {
  const prefersReducedMotion = useDashboardReducedMotion();
  const isMobile = useIsMobileViewport();
  const pageVisible = usePageVisible();

  if (isMobile) return null;

  return (
    <div
      aria-hidden="true"
      data-motion-paused={!pageVisible ? 'true' : undefined}
      className={`pointer-events-none select-none hidden md:block absolute inset-0 overflow-hidden rounded-lg ${className}`}
    >
      <svg className="w-full h-full opacity-60" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="asetra-header-circuit-grid" width="28" height="28" patternUnits="userSpaceOnUse">
            <path d="M 28 0 L 0 0 0 28" fill="none" stroke="rgba(45, 212, 191, 0.08)" strokeWidth="0.75" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#asetra-header-circuit-grid)" />
      </svg>

      <svg
        viewBox="0 0 900 84"
        className="absolute inset-0 w-full h-full"
        preserveAspectRatio="xMidYMid slice"
      >
        <path
          d="M 0 22 H 260 L 286 48 H 610 L 638 22 H 900"
          fill="none"
          stroke="rgba(20, 184, 166, 0.16)"
          strokeWidth="1.25"
        />
        <circle cx="260" cy="22" r="2.2" fill="rgba(45, 212, 191, 0.35)" />
        <circle cx="610" cy="48" r="2.2" fill="rgba(34, 211, 238, 0.35)" />
      </svg>

      {!prefersReducedMotion && (
        <div
          className={`absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-teal-400/12 to-transparent asetra-circuit-beam ${
            !pageVisible ? 'asetra-motion-paused' : ''
          }`}
        />
      )}
    </div>
  );
};
