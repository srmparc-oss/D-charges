import React from 'react';
import { Archive, ClipboardCheck, Layers } from 'lucide-react';
import { Operation, PageKey } from '../types/models';
import { formatNumberFR } from '../utils/format';

interface DashboardPageProps {
  operations: Operation[];
  loading: boolean;
  onNavigate: (page: PageKey) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  operations,
  loading,
  onNavigate,
}) => {
  const totalOperations = operations.length;
  const activeOperations = operations.filter((op) => op.status === 'active').length;
  const closedOperations = operations.filter((op) => op.status === 'closed').length;

  const cards = [
    {
      label: 'Nombre total d’opérations',
      value: totalOperations,
      icon: Layers,
      accentClass: 'text-[#0F1E36] bg-slate-100',
      target: 'history' as PageKey,
    },
    {
      label: 'Nombre d’opérations en cours',
      value: activeOperations,
      icon: ClipboardCheck,
      accentClass: 'text-[#1D4ED8] bg-blue-50',
      target: 'history' as PageKey,
    },
    {
      label: 'Nombre d’opérations clôturées',
      value: closedOperations,
      icon: Archive,
      accentClass: 'text-emerald-700 bg-emerald-50',
      target: 'archives' as PageKey,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Tableau de bord
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Synthèse en temps réel des opérations de distribution enregistrées.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => onNavigate(card.target)}
              className="text-left bg-white border border-slate-200 rounded-xl p-6 hover:border-slate-300 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-4">
                <p className="text-sm font-medium text-slate-600">{card.label}</p>
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${card.accentClass}`}>
                  <Icon className="w-5 h-5" />
                </div>
              </div>
              <div className="mt-5">
                {loading ? (
                  <div className="h-10 w-20 bg-slate-100 rounded animate-pulse" />
                ) : (
                  <p className="text-4xl font-bold text-slate-900 font-mono tabular-nums tracking-tight">
                    {formatNumberFR(card.value)}
                  </p>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
