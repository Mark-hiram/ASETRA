import React from 'react';
import { CheckCircle2, Clock } from 'lucide-react';
import type { PlannedModuleInfo } from '../shared/asetra';

interface PlannedModuleViewProps {
  moduleInfo: PlannedModuleInfo;
  onReturnDashboard: () => void;
}

export const PlannedModuleView: React.FC<PlannedModuleViewProps> = ({
  moduleInfo,
  onReturnDashboard,
}) => {
  return (
    <div className="max-w-3xl space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
          <Clock className="w-4 h-4" />
          <span>Planned Architecture · {moduleInfo.phase}</span>
        </div>
        <h1 className="mt-2 text-2xl font-bold text-[#0F1E36] tracking-tight">
          {moduleInfo.title}
        </h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">{moduleInfo.summary}</p>

        <div className="mt-6 pt-6 border-t border-slate-200">
          <h2 className="text-sm font-semibold text-[#0F1E36]">Planned Capabilities</h2>
          <ul className="mt-3 space-y-2.5 text-sm text-slate-700">
            {moduleInfo.capabilities.map((cap) => (
              <li key={cap} className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                <span>{cap}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-6 pt-6 border-t border-slate-200">
          <h2 className="text-sm font-semibold text-[#0F1E36]">
            Prepared PostgreSQL Entities (Tenant-Scoped)
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Every planned module connects directly to your existing{' '}
            <span className="font-mono text-slate-700">organisations</span>,{' '}
            <span className="font-mono text-slate-700">assets</span>, and{' '}
            <span className="font-mono text-slate-700">organisation_memberships</span> tables.
          </p>
          <div className="mt-3 flex flex-wrap gap-3 text-xs font-mono text-[#0F1E36]">
            {moduleInfo.dataEntities.map((entity) => (
              <span key={entity} className="px-2.5 py-1 bg-slate-100 border border-slate-200 rounded">
                {entity}
              </span>
            ))}
          </div>
        </div>

        <div className="mt-6 pt-6 border-t border-slate-200 flex items-center justify-between">
          <span className="text-xs text-slate-500">
            This module is not yet active in Phase 1.
          </span>
          <button
            type="button"
            onClick={onReturnDashboard}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded-md cursor-pointer"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    </div>
  );
};
