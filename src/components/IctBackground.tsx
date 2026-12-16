import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Cpu, Database, QrCode, Server, ShieldCheck, Terminal } from 'lucide-react';

interface IctBackgroundProps {
  variant?: 'hero' | 'subtle';
  tone?: 'dark' | 'light';
  className?: string;
}

const DOMAIN_SNIPPETS = [
  { text: 'verifyIdToken(bearer, { checkRevoked: true })', top: '12%', left: '6%', desktopOnly: false },
  { text: 'tenantBoundary(organisationId).enforce()', top: '26%', right: '7%', desktopOnly: false },
  { text: 'asset.qrToken = crypto.randomUUID()', top: '68%', left: '8%', desktopOnly: true },
  { text: 'auditLog.appendInTx(tx, { actor, entityId })', top: '76%', right: '6%', desktopOnly: true },
  { text: 'maintenance.nextDueDate(schedule.interval)', top: '44%', left: '4%', desktopOnly: true },
  { text: 'custody.transfer.approve(req.userId !== requester)', top: '52%', right: '5%', desktopOnly: true },
];

export const IctBackground: React.FC<IctBackgroundProps> = ({
  variant = 'hero',
  tone = 'dark',
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [pageVisible, setPageVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      setPageVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  const animateActive = !prefersReducedMotion && pageVisible;

  if (variant === 'subtle') {
    const strokeColor = tone === 'light' ? 'rgba(15, 30, 54, 0.06)' : 'rgba(20, 184, 166, 0.075)';
    const nodeFill = tone === 'light' ? 'rgba(13, 148, 136, 0.08)' : 'rgba(45, 212, 191, 0.12)';
    const gridColor = tone === 'light' ? 'rgba(15, 30, 54, 0.035)' : 'rgba(148, 163, 184, 0.05)';

    return (
      <div
        aria-hidden="true"
        className={`pointer-events-none select-none absolute inset-0 overflow-hidden ${className}`}
      >
        <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">
          <defs>
            <pattern id={`asetra-subtle-grid-${tone}`} width="32" height="32" patternUnits="userSpaceOnUse">
              <path d="M 32 0 L 0 0 0 32" fill="none" stroke={gridColor} strokeWidth="0.75" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#asetra-subtle-grid-${tone})`} />
        </svg>

        <svg
          aria-hidden="true"
          viewBox="0 0 600 240"
          className="hidden md:block absolute inset-0 w-full h-full opacity-90"
          preserveAspectRatio="xMidYMid slice"
        >
          <path
            d="M 20 42 H 150 L 178 70 H 340 M 410 190 H 280 L 252 162 H 90"
            fill="none"
            stroke={strokeColor}
            strokeWidth="1.25"
          />
          <circle cx="150" cy="42" r="2.5" fill={nodeFill} />
          <circle cx="340" cy="70" r="2.5" fill={nodeFill} />
          <circle cx="280" cy="190" r="2.5" fill={nodeFill} />
          <circle cx="90" cy="162" r="2.5" fill={nodeFill} />
        </svg>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none absolute inset-0 overflow-hidden bg-gradient-to-br from-[#081221] via-[#0B182C] to-[#0F1E36] ${className}`}
    >
      {/* Subtle architectural radial lighting */}
      <div
        className="absolute -top-32 -left-24 w-[420px] h-[420px] rounded-full opacity-25"
        style={{
          background: 'radial-gradient(circle, rgba(20,184,166,0.22) 0%, rgba(8,18,33,0) 72%)',
        }}
      />
      <div
        className="hidden md:block absolute -bottom-40 -right-24 w-[520px] h-[520px] rounded-full opacity-20"
        style={{
          background: 'radial-gradient(circle, rgba(34,211,238,0.18) 0%, rgba(8,18,33,0) 70%)',
        }}
      />

      {/* Crisp SVG blueprint grid */}
      <svg className="absolute inset-0 w-full h-full" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="asetra-hero-grid" width="48" height="48" patternUnits="userSpaceOnUse">
            <path d="M 48 0 L 0 0 0 48" fill="none" stroke="rgba(148, 163, 184, 0.055)" strokeWidth="0.75" />
            <circle cx="48" cy="48" r="0.9" fill="rgba(20, 184, 166, 0.14)" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#asetra-hero-grid)" />
      </svg>

      {/* Circuit traces & telemetry nodes */}
      <svg
        viewBox="0 0 1440 900"
        className="absolute inset-0 w-full h-full"
        preserveAspectRatio="xMidYMid slice"
      >
        <g fill="none" strokeWidth="1.25">
          {/* Primary traces visible on all viewports */}
          <path
            d="M -20 180 H 220 L 268 228 H 430"
            stroke="rgba(20, 184, 166, 0.14)"
          />
          <path
            d="M 1460 720 H 1180 L 1132 672 H 960"
            stroke="rgba(34, 211, 238, 0.12)"
          />

          {/* Additional desktop circuit buses */}
          <g className="hidden md:inline">
            <path
              d="M 1020 -10 V 140 L 1068 188 H 1320"
              stroke="rgba(20, 184, 166, 0.11)"
            />
            <path
              d="M 110 920 V 740 L 158 692 H 370"
              stroke="rgba(148, 163, 184, 0.10)"
            />
            <path
              d="M 1180 280 H 1330 L 1365 315 V 470"
              stroke="rgba(20, 184, 166, 0.09)"
            />
            <path
              d="M 80 430 H 180 L 210 460 V 585"
              stroke="rgba(34, 211, 238, 0.09)"
            />
          </g>
        </g>

        {/* Circuit nodes */}
        {[
          { cx: 220, cy: 180, color: '#14b8a6', desktopOnly: false },
          { cx: 430, cy: 228, color: '#2dd4bf', desktopOnly: false },
          { cx: 1180, cy: 720, color: '#22d3ee', desktopOnly: false },
          { cx: 960, cy: 672, color: '#14b8a6', desktopOnly: false },
          { cx: 1068, cy: 188, color: '#14b8a6', desktopOnly: true },
          { cx: 1320, cy: 188, color: '#22d3ee', desktopOnly: true },
          { cx: 158, cy: 692, color: '#94a3b8', desktopOnly: true },
          { cx: 370, cy: 692, color: '#14b8a6', desktopOnly: true },
          { cx: 1365, cy: 470, color: '#14b8a6', desktopOnly: true },
          { cx: 210, cy: 585, color: '#22d3ee', desktopOnly: true },
        ].map((node, index) => (
          <g key={index} className={node.desktopOnly ? 'hidden md:inline' : undefined}>
            <circle cx={node.cx} cy={node.cy} r="5.5" fill={node.color} opacity="0.12" />
            <circle cx={node.cx} cy={node.cy} r="2.2" fill={node.color} opacity="0.52" />
          </g>
        ))}

        {/* Motion signal packets using transform + opacity only (desktop only) */}
        {animateActive && (
          <g className="hidden md:inline">
            <motion.circle
              r="3"
              fill="#2dd4bf"
              initial={{ opacity: 0, x: 40, y: 180 }}
              animate={{
                opacity: [0, 0.75, 0.75, 0],
                x: [40, 220, 268, 430],
                y: [180, 180, 228, 228],
              }}
              transition={{
                duration: 6.5,
                repeat: Infinity,
                repeatDelay: 2.5,
                ease: 'easeInOut',
              }}
            />
            <motion.circle
              className="hidden md:block"
              r="3"
              fill="#22d3ee"
              initial={{ opacity: 0, x: 1400, y: 720 }}
              animate={{
                opacity: [0, 0.65, 0.65, 0],
                x: [1400, 1180, 1132, 960],
                y: [720, 720, 672, 672],
              }}
              transition={{
                duration: 7.2,
                repeat: Infinity,
                repeatDelay: 3.1,
                ease: 'easeInOut',
              }}
            />
          </g>
        )}
      </svg>

      {/* Low-opacity domain code traces (desktop only so mobile copy stays unobstructed) */}
      <div className="hidden md:block absolute inset-0 font-mono text-[11px] tracking-tight text-teal-300/[0.08]">
        {DOMAIN_SNIPPETS.map((snippet, idx) => (
          <motion.div
            key={snippet.text}
            className="block absolute whitespace-nowrap"
            style={{
              top: snippet.top,
              left: snippet.left,
              right: snippet.right,
            }}
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
            animate={
              animateActive
                ? { opacity: [0.65, 1, 0.65], y: 0 }
                : { opacity: 0.85, y: 0 }
            }
            transition={{
              duration: 5 + idx,
              repeat: animateActive ? Infinity : 0,
              ease: 'easeInOut',
            }}
          >
            {snippet.text}
          </motion.div>
        ))}
      </div>

      {/* Subtle ICT and Asset glyphs */}
      <div className="hidden md:block">
        <Cpu className="absolute top-[16%] right-[16%] w-7 h-7 text-teal-400/[0.09]" strokeWidth={1.3} />
        <QrCode className="absolute bottom-[20%] left-[15%] w-7 h-7 text-cyan-300/[0.09]" strokeWidth={1.3} />
        <Server className="absolute top-[60%] right-[13%] w-7 h-7 text-slate-300/[0.08]" strokeWidth={1.3} />
        <Database className="absolute top-[33%] left-[11%] w-6 h-6 text-teal-300/[0.08]" strokeWidth={1.3} />
        <ShieldCheck className="absolute bottom-[14%] right-[24%] w-6 h-6 text-teal-400/[0.09]" strokeWidth={1.3} />
      </div>
    </div>
  );
};

export const IctTerminalLoader: React.FC<{
  variant?: 'dark' | 'light';
  label?: string;
  sublabel?: string;
}> = ({
  variant = 'light',
  label = 'Initializing ASETRA session',
  sublabel = 'Validating Firebase credentials and tenant boundaries…',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const isDark = variant === 'dark';

  return (
    <div
      className={`min-h-screen relative overflow-hidden flex items-center justify-center p-6 ${
        isDark ? 'bg-[#081221] text-white' : 'bg-slate-50 text-slate-900'
      }`}
    >
      {isDark && <IctBackground variant="hero" />}
      <div
        className={`relative z-10 max-w-sm w-full rounded-lg border p-6 shadow-sm ${
          isDark
            ? 'bg-[#0C182B]/90 border-slate-800 backdrop-blur-xs'
            : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex items-center gap-2.5 text-xs font-mono text-teal-500">
          <Terminal className="w-4 h-4 shrink-0" />
          <span className="font-semibold tracking-wide">ASETRA RUNTIME</span>
        </div>
        <div
          className={`mt-3 text-base font-bold font-display tracking-tight ${
            isDark ? 'text-white' : 'text-[#0F1E36]'
          }`}
        >
          {label}
        </div>
        <p className={`mt-1 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{sublabel}</p>

        <div
          className={`mt-4 h-1 w-full rounded overflow-hidden ${
            isDark ? 'bg-[#060D1A]' : 'bg-slate-100'
          }`}
        >
          {prefersReducedMotion ? (
            <div className="h-full w-2/3 bg-teal-500" />
          ) : (
            <motion.div
              className="h-full w-1/3 bg-teal-500 rounded"
              initial={{ x: '-100%' }}
              animate={{ x: '300%' }}
              transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export const IctTerminalEmptyState: React.FC<{
  title: string;
  description?: string;
  variant?: 'dark' | 'light';
  action?: React.ReactNode;
}> = ({ title, description, variant = 'dark', action }) => {
  const isDark = variant === 'dark';
  return (
    <div
      className={`rounded-lg border p-8 text-center space-y-2.5 ${
        isDark
          ? 'bg-[#0C182B] border-slate-800 text-slate-200'
          : 'bg-white border-slate-200 text-slate-800'
      }`}
    >
      <div
        className={`mx-auto w-9 h-9 rounded-md border flex items-center justify-center ${
          isDark
            ? 'bg-[#081221] border-slate-700 text-teal-400'
            : 'bg-slate-50 border-slate-200 text-teal-700'
        }`}
      >
        <Terminal className="w-4 h-4" />
      </div>
      <div className="text-sm font-semibold font-display">{title}</div>
      {description && (
        <p className={`text-xs max-w-md mx-auto ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          {description}
        </p>
      )}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
};
