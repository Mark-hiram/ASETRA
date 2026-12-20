import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { useDashboardReducedMotion, useIsMobileViewport } from '../lib/dashboardMotion';

export interface CategoryChartItem {
  id: number;
  name: string;
  code: string;
  count: number;
  value: number;
}

export const CategoryBarChart: React.FC<{
  items: CategoryChartItem[];
  totalAssets: number;
  currency: string;
  formatMoney: (amount: number, currency: string) => string;
}> = ({ items, totalAssets, currency, formatMoney }) => {
  const prefersReducedMotion = useDashboardReducedMotion();
  const isMobile = useIsMobileViewport();
  const [hoveredId, setHoveredId] = useState<number | null>(null);

  return (
    <div className="space-y-4">
      {items.map((cat, idx) => {
        const pct = totalAssets > 0 ? Math.round((cat.count / totalAssets) * 100) : 0;
        const barFraction = Math.max(pct, cat.count > 0 ? 4 : 0) / 100;
        const isHovered = hoveredId === cat.id;
        const delay = prefersReducedMotion || idx >= (isMobile ? 6 : 10) ? 0 : idx * 0.05;

        return (
          <div
            key={cat.id}
            onMouseEnter={() => setHoveredId(cat.id)}
            onMouseLeave={() => setHoveredId(null)}
            className="relative rounded-md p-1.5 -mx-1.5 transition-transform duration-150 ease-out hover:-translate-y-0.5 hover:bg-slate-50/90"
          >
            <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
              <span className="font-medium text-slate-800 truncate">
                {cat.name}{' '}
                <span className="text-slate-400 font-mono">({cat.code})</span>
              </span>
              <span className="font-mono tabular-nums text-slate-700 shrink-0">
                {cat.count.toLocaleString('en-US')} · {pct}% · {formatMoney(cat.value, currency)}
              </span>
            </div>
            <div className="h-2.5 bg-slate-100 rounded-sm overflow-hidden">
              <motion.div
                className={`h-full w-full origin-left ${
                  isHovered ? 'bg-teal-600' : 'bg-[#0F1E36]'
                } transition-colors duration-150`}
                initial={prefersReducedMotion ? { scaleX: barFraction } : { scaleX: 0 }}
                whileInView={{ scaleX: barFraction }}
                viewport={{ once: true, amount: 0.25 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : {
                        duration: isMobile ? 0.4 : 0.6,
                        delay,
                        ease: [0.22, 1, 0.36, 1],
                      }
                }
              />
            </div>

            {isHovered && (
              <div
                role="tooltip"
                className="pointer-events-none hidden sm:block absolute -top-7 right-1 z-10 px-2.5 py-1 rounded bg-[#0F1E36] text-white text-[11px] font-mono tabular-nums shadow-md whitespace-nowrap"
              >
                {cat.name}: {cat.count.toLocaleString('en-US')} assets ({pct}%)
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

const STATUS_DONUT_COLORS = [
  '#0f766e', // teal-700
  '#0f1e36', // navy-900
  '#0284c7', // sky-600
  '#d97706', // amber-600
  '#dc2626', // red-600
  '#64748b', // slate-500
  '#0d9488', // teal-600
  '#475569', // slate-600
];

export const StatusDonutChart: React.FC<{
  entries: Array<[string, number]>;
  labelMap: Map<string, string>;
  total: number;
}> = ({ entries, labelMap, total }) => {
  const prefersReducedMotion = useDashboardReducedMotion();
  const isMobile = useIsMobileViewport();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const nonZero = useMemo(() => entries.filter(([, count]) => count > 0), [entries]);
  const denom = Math.max(
    1,
    total > 0 ? total : nonZero.reduce((sum, [, count]) => sum + count, 0)
  );

  const radius = 42;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(() => {
    let offset = 0;
    return nonZero.map(([key, count], idx) => {
      const fraction = count / denom;
      const length = fraction * circumference;
      const seg = {
        key,
        label: labelMap.get(key) || key,
        count,
        pct: Math.round(fraction * 100),
        color: STATUS_DONUT_COLORS[idx % STATUS_DONUT_COLORS.length],
        length,
        offset,
      };
      offset += length;
      return seg;
    });
  }, [nonZero, denom, circumference, labelMap]);

  const activeSeg = hoveredKey ? segments.find((s) => s.key === hoveredKey) : null;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-5">
      <div className="relative w-32 h-32 shrink-0 mx-auto sm:mx-0">
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" aria-label="Asset status distribution donut chart">
          <circle cx="50" cy="50" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="11" />
          {segments.map((seg, idx) => {
            const isHovered = hoveredKey === seg.key;
            const targetOffset = -seg.offset;
            return (
              <motion.circle
                key={seg.key}
                cx="50"
                cy="50"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={isHovered ? 13.5 : 11}
                strokeLinecap="butt"
                strokeDasharray={`${seg.length} ${circumference}`}
                initial={
                  prefersReducedMotion
                    ? { strokeDashoffset: targetOffset, opacity: 1 }
                    : { strokeDashoffset: circumference, opacity: 0.9 }
                }
                whileInView={{ strokeDashoffset: targetOffset, opacity: hoveredKey && !isHovered ? 0.55 : 1 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : {
                        duration: isMobile ? 0.45 : 0.7,
                        delay: idx * 0.06,
                        ease: [0.22, 1, 0.36, 1],
                      }
                }
                onMouseEnter={() => setHoveredKey(seg.key)}
                onMouseLeave={() => setHoveredKey(null)}
                className="cursor-pointer transition-[stroke-width] duration-150"
              />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <div className="text-lg font-bold font-mono tabular-nums text-[#0F1E36] leading-tight">
            {(activeSeg ? activeSeg.count : total).toLocaleString('en-US')}
          </div>
          <div className="text-[10px] font-medium text-slate-600 max-w-[74px] truncate">
            {activeSeg ? activeSeg.label : 'Total'}
          </div>
        </div>
      </div>

      <div className="flex-1 divide-y divide-slate-100 min-w-0">
        {entries.map(([status, count], idx) => {
          const label = labelMap.get(status) || status;
          const color = STATUS_DONUT_COLORS[idx % STATUS_DONUT_COLORS.length];
          const pct = denom > 0 ? Math.round((count / denom) * 100) : 0;
          const isHovered = hoveredKey === status;
          return (
            <div
              key={status}
              onMouseEnter={() => setHoveredKey(status)}
              onMouseLeave={() => setHoveredKey(null)}
              className={`py-2 px-1.5 -mx-1.5 rounded flex items-center justify-between gap-2 text-xs transition-colors duration-150 ${
                isHovered ? 'bg-slate-50' : ''
              }`}
            >
              <span className="flex items-center gap-2 text-slate-700 min-w-0">
                <span
                  aria-hidden="true"
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: color }}
                />
                <span className="truncate">{label}</span>
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#0F1E36] shrink-0">
                {count.toLocaleString('en-US')}{' '}
                <span className="font-normal text-slate-500">({pct}%)</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const AnimatedPlanDonut: React.FC<{
  planBreakdown: Record<string, number>;
  totalOrganisations: number;
}> = ({ planBreakdown, totalOrganisations }) => {
  const prefersReducedMotion = useDashboardReducedMotion();
  const isMobile = useIsMobileViewport();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const tiers = [
    { key: 'starter', label: 'Starter', color: '#94A3B8', dot: 'bg-slate-400' },
    { key: 'professional', label: 'Professional', color: '#14B8A6', dot: 'bg-teal-400' },
    { key: 'enterprise', label: 'Enterprise', color: '#22D3EE', dot: 'bg-cyan-400' },
  ];

  const denom = Math.max(1, totalOrganisations);
  const radius = 38;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(() => {
    let offset = 0;
    return tiers
      .map((tier) => {
        const count = planBreakdown[tier.key] || 0;
        const fraction = count / denom;
        const length = fraction * circumference;
        const seg = { ...tier, count, pct: Math.round(fraction * 100), length, offset };
        offset += length;
        return seg;
      })
      .filter((s) => s.count > 0);
  }, [planBreakdown, denom, circumference]);

  const activeSeg = hoveredKey ? segments.find((s) => s.key === hoveredKey) : null;

  return (
    <div className="flex items-center gap-4">
      <div className="relative w-24 h-24 shrink-0">
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" aria-label="Subscription plan distribution donut chart">
          <circle cx="50" cy="50" r={radius} fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth="11" />
          {segments.map((seg, idx) => {
            const isHovered = hoveredKey === seg.key;
            return (
              <motion.circle
                key={seg.key}
                cx="50"
                cy="50"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={isHovered ? 13 : 11}
                strokeDasharray={`${seg.length} ${circumference}`}
                initial={
                  prefersReducedMotion
                    ? { strokeDashoffset: -seg.offset, opacity: 1 }
                    : { strokeDashoffset: circumference, opacity: 0.9 }
                }
                whileInView={{ strokeDashoffset: -seg.offset, opacity: hoveredKey && !isHovered ? 0.55 : 1 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : {
                        duration: isMobile ? 0.45 : 0.7,
                        delay: idx * 0.08,
                        ease: [0.22, 1, 0.36, 1],
                      }
                }
                onMouseEnter={() => setHoveredKey(seg.key)}
                onMouseLeave={() => setHoveredKey(null)}
                className="cursor-pointer transition-[stroke-width] duration-150"
              />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <div className="text-sm font-bold font-mono tabular-nums text-white leading-tight">
            {(activeSeg ? activeSeg.count : totalOrganisations).toLocaleString('en-US')}
          </div>
          <div className="text-[10px] text-slate-300 truncate max-w-[60px]">
            {activeSeg ? activeSeg.label : 'Orgs'}
          </div>
        </div>
      </div>

      <div className="flex-1 space-y-2 text-xs min-w-0">
        {tiers.map((tier) => {
          const cnt = planBreakdown[tier.key] || 0;
          const pct = totalOrganisations > 0 ? Math.round((cnt / totalOrganisations) * 100) : 0;
          const isHovered = hoveredKey === tier.key;
          return (
            <div
              key={tier.key}
              onMouseEnter={() => setHoveredKey(tier.key)}
              onMouseLeave={() => setHoveredKey(null)}
              className={`flex items-center justify-between gap-2 px-1.5 py-0.5 -mx-1.5 rounded transition-colors duration-150 ${
                isHovered ? 'bg-white/5' : ''
              }`}
            >
              <span className="inline-flex items-center gap-2 text-slate-200">
                <span className={`w-2 h-2 rounded-sm ${tier.dot}`} />
                {tier.label}
              </span>
              <span className="font-mono tabular-nums text-slate-200">
                {cnt.toLocaleString('en-US')}{' '}
                <span className="text-slate-400">({pct}%)</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default CategoryBarChart;
