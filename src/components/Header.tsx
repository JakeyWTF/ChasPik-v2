import React, { useState } from 'react';
import { Settings, Store, Check, ChevronDown } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { User, LinkedPointAccount } from '../types';
import { triggerHaptic } from '../lib/telegram';
import { useLanguage } from '../contexts/LanguageContext';

interface HeaderProps {
  user: User | null;
  onlineCount?: number;
  onOpenRateSettings: () => void;
  isSuperadmin?: boolean;
  linkedAccounts?: LinkedPointAccount[];
  isAllPointsSelected?: boolean;
  isPointsModalOpen?: boolean;
  onOpenPointsModal?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  user,
  onlineCount = 1,
  onOpenRateSettings,
  isSuperadmin = false,
  linkedAccounts = [],
  isAllPointsSelected = false,
  isPointsModalOpen = false,
  onOpenPointsModal,
}) => {
  const { t } = useLanguage();
  const [copiedCode, setCopiedCode] = useState(false);

  const handleCopyCode = () => {
    if (!user?.workplace_code) return;
    triggerHaptic('light');
    navigator.clipboard.writeText(user.workplace_code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const pointsCount = linkedAccounts.length > 0 ? linkedAccounts.length : user?.workplace_code ? 1 : 0;
  const showAllPointsLabel = isAllPointsSelected && pointsCount > 1;
  const displayName = user?.workplace_name?.trim();
  const displayCode = user?.workplace_code?.trim();

  return (
    <header className="px-3 sm:px-4 pt-3 pb-2.5 flex items-center justify-between gap-1.5 border-b border-gray-100 dark:border-neutral-800 bg-white/90 dark:bg-neutral-900/90 backdrop-blur sticky top-0 z-30 transition-colors">
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
        <BrandLogo size="sm" />

        {user?.workplace_code && (
          isSuperadmin ? (
            <button
              onClick={handleCopyCode}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-full bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800/60 hover:bg-teal-100 transition cursor-pointer active:scale-95 flex-shrink-0"
              title={t.header.copyCodeTitle}
            >
              <Store className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span className="font-mono">{user.workplace_code}</span>
              {copiedCode && <Check className="w-3 h-3 text-emerald-600" />}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onOpenPointsModal?.();
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-full bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800/60 hover:bg-teal-100 dark:hover:bg-teal-900/50 transition cursor-pointer active:scale-95 min-w-0 max-w-[155px] sm:max-w-[195px]"
              title={t.header.switchOrConnectPointTitle}
            >
              <Store className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 flex-shrink-0" />
              {showAllPointsLabel ? (
                <>
                  <span className="truncate font-bold">{t.dashboard.allPointsLabel}</span>
                  <span className="px-1 rounded-full bg-teal-600 text-white text-[9px] font-bold leading-tight flex-shrink-0">
                    {pointsCount}
                  </span>
                </>
              ) : (
                <>
                  {displayName && displayName !== displayCode ? (
                    <>
                      <span className="truncate font-bold">{displayName}</span>
                      <span className="font-mono text-[10px] opacity-80 flex-shrink-0 hidden min-[390px]:inline">
                        {displayCode}
                      </span>
                    </>
                  ) : (
                    <span className="font-mono truncate">{displayCode}</span>
                  )}
                </>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 flex-shrink-0 transition-transform ${
                  isPointsModalOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          )
        )}
      </div>

      <div className="flex items-center gap-1.5 flex-shrink-0">
        {/* User profile & rate settings unified badge (hidden for superadmin in point viewing mode) */}
        {user && !isSuperadmin && (
          <button
            onClick={() => {
              triggerHaptic('light');
              onOpenRateSettings();
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold bg-gray-100 dark:bg-neutral-800 text-gray-700 dark:text-gray-200 rounded-xl hover:bg-gray-200 dark:hover:bg-neutral-700 transition cursor-pointer active:scale-95 max-w-[125px] sm:max-w-[165px]"
            title={`${t.header.profileSettingsHint} (${t.header.onlineShort}: ${onlineCount})`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="relative flex h-2 w-2 flex-shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span className="font-bold truncate">{user.name}</span>
              {user.role_title && (
                <span className="text-[10px] text-gray-400 font-normal hidden sm:inline truncate">({user.role_title})</span>
              )}
            </div>
            <Settings className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
          </button>
        )}
      </div>
    </header>
  );
};
