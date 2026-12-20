import React, { useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert, XCircle } from 'lucide-react';
import {
  isUrgentStatusLabel,
  useDashboardReducedMotion,
  useIsMobileViewport,
} from '../../lib/dashboardMotion';
import { LiveStatusDot } from '../DashboardMotionPrimitives';
import type { PlatformGrowthPoint } from '../../types/client';

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || Number.isNaN(bytes)) return 'Unavailable';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m ${seconds % 60}s`;
}

export type Tone = 'teal' | 'emerald' | 'amber' | 'rose' | 'slate' | 'cyan';

export const StatusLabel: React.FC<{
  tone: Tone;
  label: string;
  icon?: 'ok' | 'warn' | 'bad' | 'info';
  pulseDot?: boolean;
  heartbeat?: boolean;
}> = ({ tone, label, icon, pulseDot, heartbeat }) => {
  const styles: Record<Tone, string> = {
    teal: 'bg-teal-500/10 text-teal-300 border-teal-500/30',
    cyan: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30',
    emerald: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
    amber: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
    rose: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
    slate: 'bg-slate-700/40 text-slate-300 border-slate-600/50',
  };

  const showPulse = Boolean(pulseDot) || isUrgentStatusLabel(label);
  const dotTone: 'emerald' | 'teal' | 'amber' | 'rose' =
    tone === 'rose'
      ? 'rose'
      : tone === 'amber'
      ? 'amber'
      : tone === 'teal' || tone === 'cyan'
      ? 'teal'
      : 'emerald';

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-medium whitespace-nowrap ${styles[tone]}`}
    >
      {heartbeat ? (
        <LiveStatusDot tone={dotTone} mode="heartbeat" />
      ) : showPulse ? (
        <LiveStatusDot tone={dotTone} mode="pulse" />
      ) : (
        <>
          {icon === 'ok' && <CheckCircle2 className="w-3 h-3 shrink-0" />}
          {icon === 'warn' && <AlertTriangle className="w-3 h-3 shrink-0" />}
          {icon === 'bad' && <XCircle className="w-3 h-3 shrink-0" />}
          {icon === 'info' && <Info className="w-3 h-3 shrink-0" />}
        </>
      )}
      <span>{label}</span>
    </span>
  );
};

export const QuotaMeter: React.FC<{
  label: string;
  used: number;
  limit: number | null;
}> = ({ label, used, limit }) => {
  const prefersReducedMotion = useDashboardReducedMotion();
  const ratio = limit && limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const isNearOrOver = limit != null && ratio >= 80;
  const barTone =
    limit == null
      ? 'bg-teal-400'
      : ratio >= 95
      ? 'bg-rose-500'
      : ratio >= 80
      ? 'bg-amber-400'
      : 'bg-teal-400';

  const targetScale = limit != null ? Math.max(ratio, used > 0 ? 4 : 0) / 100 : 1;

  return (
    <div>
      <div className="flex items-center justify-between text-[11px] mb-1">
        <span className="text-slate-400">{label}</span>
        <span className="font-mono tabular-nums text-slate-200">
          {used.toLocaleString()} / {limit != null ? limit.toLocaleString() : 'Unlimited'}
          {limit != null && <span className="text-slate-400 ml-1">({ratio}%)</span>}
        </span>
      </div>
      <div className="h-1.5 w-full rounded bg-[#060D1A] border border-slate-800 overflow-hidden">
        <motion.div
          className={`h-full w-full origin-left ${barTone} ${
            isNearOrOver && !prefersReducedMotion ? 'asetra-limit-pulse-twice' : ''
          }`}
          initial={
            prefersReducedMotion
              ? { scaleX: targetScale, opacity: limit == null ? 0.3 : 1 }
              : { scaleX: 0, opacity: limit == null ? 0.3 : 1 }
          }
          whileInView={{ scaleX: targetScale, opacity: limit == null ? 0.3 : 1 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.65, ease: [0.22, 1, 0.36, 1] }
          }
        />
      </div>
    </div>
  );
};

export const PlatformGrowthChart: React.FC<{ data: PlatformGrowthPoint[] }> = ({ data }) => {
  const prefersReducedMotion = useDashboardReducedMotion();
  const isMobile = useIsMobileViewport();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const points = data.length > 0 ? data : [];
  const maxVal = Math.max(
    1,
    ...points.flatMap((p) => [p.organisations, p.users, p.assets])
  );

  const width = 560;
  const height = 190;
  const padLeft = 36;
  const padRight = 18;
  const padTop = 16;
  const padBottom = 30;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const xFor = (idx: number) =>
    points.length <= 1 ? padLeft + chartW / 2 : padLeft + (idx / (points.length - 1)) * chartW;
  const yFor = (val: number) => padTop + chartH - (val / maxVal) * chartH;

  const toPath = (key: 'organisations' | 'users' | 'assets') =>
    points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xFor(idx).toFixed(1)} ${yFor(p[key]).toFixed(1)}`)
      .join(' ');

  const formatMonth = (ym: string) => {
    const [y, m] = ym.split('-').map(Number);
    if (!y || !m) return ym;
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, {
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC',
    });
  };

  const activePoint = hoveredIdx !== null ? points[hoveredIdx] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="w-2.5 h-0.5 bg-teal-400 inline-block" />
            Organisations
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="w-2.5 h-0.5 bg-cyan-400 inline-block" />
            Users
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="w-2.5 h-0.5 bg-slate-400 inline-block" />
            Assets
          </span>
        </div>
        {activePoint ? (
          <div className="font-mono tabular-nums text-[11px] text-cyan-300">
            {formatMonth(activePoint.month)} · {activePoint.organisations} orgs · {activePoint.users} users · {activePoint.assets} assets
          </div>
        ) : (
          <div className="text-[11px] text-slate-400">6-month new registrations</div>
        )}
      </div>

      {points.length === 0 ? (
        <div className="h-[190px] flex items-center justify-center text-xs text-slate-500">
          No historical registration records available.
        </div>
      ) : (
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-[190px] overflow-visible">
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padTop + chartH * (1 - t);
            const val = Math.round(maxVal * t);
            return (
              <g key={t}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="rgba(148,163,184,0.12)"
                  strokeDasharray="3 3"
                />
                <text
                  x={padLeft - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-500 text-[10px] font-mono tabular-nums"
                >
                  {val}
                </text>
              </g>
            );
          })}

          <motion.path
            d={toPath('assets')}
            fill="none"
            stroke="#94A3B8"
            strokeWidth="1.75"
            strokeDasharray="4 3"
            initial={prefersReducedMotion ? { opacity: 1 } : { pathLength: 0, opacity: 0.4 }}
            whileInView={{ pathLength: 1, opacity: 1 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: isMobile ? 0.5 : 0.85, delay: 0.12, ease: [0.22, 1, 0.36, 1] }
            }
          />
          <motion.path
            d={toPath('users')}
            fill="none"
            stroke="#22D3EE"
            strokeWidth="2"
            initial={prefersReducedMotion ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.5 }}
            whileInView={{ pathLength: 1, opacity: 1 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: isMobile ? 0.5 : 0.85, delay: 0.06, ease: [0.22, 1, 0.36, 1] }
            }
          />
          <motion.path
            d={toPath('organisations')}
            fill="none"
            stroke="#14B8A6"
            strokeWidth="2.25"
            initial={prefersReducedMotion ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.5 }}
            whileInView={{ pathLength: 1, opacity: 1 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: isMobile ? 0.5 : 0.85, ease: [0.22, 1, 0.36, 1] }
            }
          />

          {points.map((p, idx) => {
            const x = xFor(idx);
            return (
              <g
                key={p.month}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                <rect
                  x={x - 24}
                  y={padTop}
                  width={48}
                  height={chartH + 20}
                  fill="transparent"
                />
                {hoveredIdx === idx && (
                  <line
                    x1={x}
                    y1={padTop}
                    x2={x}
                    y2={padTop + chartH}
                    stroke="rgba(34,211,238,0.35)"
                  />
                )}
                <circle cx={x} cy={yFor(p.assets)} r={hoveredIdx === idx ? 4 : 2.5} fill="#94A3B8" />
                <circle cx={x} cy={yFor(p.users)} r={hoveredIdx === idx ? 4.5 : 3} fill="#22D3EE" />
                <circle cx={x} cy={yFor(p.organisations)} r={hoveredIdx === idx ? 4.5 : 3} fill="#14B8A6" />
                <text
                  x={x}
                  y={height - 8}
                  textAnchor="middle"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {formatMonth(p.month)}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
};

export const PlanDistributionVisual: React.FC<{
  planBreakdown: Record<string, number>;
  totalOrganisations: number;
}> = ({ planBreakdown, totalOrganisations }) => {
  const prefersReducedMotion = useDashboardReducedMotion();
  const isMobile = useIsMobileViewport();
  const tiers = [
    { key: 'starter', label: 'Starter', color: 'bg-slate-400', stroke: '#94A3B8' },
    { key: 'professional', label: 'Professional', color: 'bg-teal-400', stroke: '#14B8A6' },
    { key: 'enterprise', label: 'Enterprise', color: 'bg-cyan-400', stroke: '#22D3EE' },
  ];

  const denom = Math.max(1, totalOrganisations);

  return (
    <div className="space-y-4">
      <div className="h-3 w-full rounded bg-[#060D1A] border border-slate-800 overflow-hidden flex">
        {tiers.map((t, idx) => {
          const cnt = planBreakdown[t.key] || 0;
          const pct = (cnt / denom) * 100;
          if (pct <= 0) return null;
          return (
            <motion.div
              key={t.key}
              className={`${t.color} h-full origin-left hover:opacity-90 transition-opacity duration-150`}
              style={{ width: `${pct}%` }}
              initial={prefersReducedMotion ? { scaleX: 1 } : { scaleX: 0 }}
              whileInView={{ scaleX: 1 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : {
                      duration: isMobile ? 0.35 : 0.55,
                      delay: idx * 0.08,
                      ease: [0.22, 1, 0.36, 1],
                    }
              }
              title={`${t.label}: ${cnt}`}
            />
          );
        })}
      </div>

      <div className="space-y-2.5">
        {tiers.map((t) => {
          const cnt = planBreakdown[t.key] || 0;
          const pct = totalOrganisations > 0 ? Math.round((cnt / totalOrganisations) * 100) : 0;
          return (
            <div key={t.key} className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className={`w-2.5 h-2.5 rounded-sm ${t.color}`} />
                <span className="text-slate-200 font-medium">{t.label}</span>
              </div>
              <div className="font-mono tabular-nums text-slate-300">
                {cnt} <span className="text-slate-500">({pct}%)</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const EmptyStateRow: React.FC<{ message: string }> = ({ message }) => (
  <div className="py-10 px-4 text-center text-xs text-slate-400">{message}</div>
);

export const AccessRestrictedDark: React.FC = () => (
  <div className="min-h-screen bg-[#060D1A] text-slate-100 flex items-center justify-center p-6">
    <div className="bg-[#0C182B] border border-rose-500/30 rounded-lg p-7 max-w-md w-full text-center space-y-3">
      <ShieldAlert className="w-9 h-9 text-rose-400 mx-auto" />
      <h2 className="text-base font-bold text-white font-display">Access denied</h2>
    </div>
  </div>
);
