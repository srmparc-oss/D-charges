import React, { useState } from 'react';
import {
  Archive,
  ClipboardList,
  FileCheck2,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  X,
} from 'lucide-react';
import { AppSettings, PageKey } from '../types/models';
import { DEFAULT_COMPANY_LOGO, DEFAULT_COMPANY_NAME, formatDateFR } from '../utils/format';

interface LayoutProps {
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  userName: string;
  settings: AppSettings | null;
  onLogout: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  key: PageKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
  { key: 'operations', label: 'Opérations', icon: ClipboardList },
  { key: 'transactions', label: 'Transactions', icon: FileCheck2 },
  { key: 'history', label: 'Historique', icon: History },
  { key: 'archives', label: 'Archives', icon: Archive },
  { key: 'settings', label: 'Paramètres', icon: Settings },
];

export const Layout: React.FC<LayoutProps> = ({
  activePage,
  onNavigate,
  userName,
  settings,
  onLogout,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const todayLabel = formatDateFR(new Date());

  const effectiveLogo = settings?.logoUrl || DEFAULT_COMPANY_LOGO;
  const effectiveCompanyName =
    settings?.companyName && settings.companyName !== 'Ma Société'
      ? settings.companyName
      : DEFAULT_COMPANY_NAME;

  const renderLogo = () => (
    <img
      src={effectiveLogo}
      alt={effectiveCompanyName}
      referrerPolicy="no-referrer"
      className="h-11 w-auto max-w-[110px] object-contain rounded-md bg-white px-1.5 py-0.5 border border-slate-200 shrink-0"
    />
  );

  const navContent = (
    <nav className="flex-1 px-3 py-4 space-y-1">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = activePage === item.key;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => {
              onNavigate(item.key);
              setMobileOpen(false);
            }}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isActive
                ? 'bg-[#1D4ED8] text-white'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F7FA]">
      {/* Desktop Permanent Dark Blue Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-[#0F1E36] text-white border-r border-slate-800">
        <div className="px-5 py-4 border-b border-white/10 space-y-3">
          <div className="bg-white rounded-lg p-2 flex items-center justify-center">
            <img
              src={effectiveLogo}
              alt={effectiveCompanyName}
              referrerPolicy="no-referrer"
              className="h-20 w-auto max-w-full object-contain"
            />
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-300 truncate">
              {effectiveCompanyName}
            </p>
            <p className="text-sm font-bold tracking-tight text-white mt-0.5 truncate">
              GESTION DES DÉCHARGES
            </p>
          </div>
        </div>
        {navContent}
        <div className="px-5 py-4 border-t border-white/10 text-xs text-slate-400">
          <p className="truncate font-medium text-slate-200">{userName}</p>
          <p className="mt-0.5">Propriétaire unique</p>
        </div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#0F1E36] text-white flex flex-col z-10">
            <div className="px-5 py-4 border-b border-white/10 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold tracking-tight">GESTION DES DÉCHARGES</span>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  className="p-1 text-slate-300 hover:text-white"
                  aria-label="Fermer le menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="bg-white rounded-lg p-2 flex items-center justify-center">
                <img
                  src={effectiveLogo}
                  alt={effectiveCompanyName}
                  referrerPolicy="no-referrer"
                  className="h-16 w-auto max-w-full object-contain"
                />
              </div>
            </div>
            {navContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            {renderLogo()}
            <div className="min-w-0">
              <span className="text-sm sm:text-base font-bold text-[#0F1E36] tracking-tight whitespace-nowrap block truncate">
                GESTION DES DÉCHARGES
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 sm:gap-6 shrink-0">
            <div className="hidden md:flex items-center gap-3 text-xs text-slate-600">
              <span className="font-medium text-slate-900 truncate max-w-[180px]">{userName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-600">{todayLabel}</span>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Déconnexion</span>
            </button>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
