import React from 'react';
import { Bell, Home, LayoutDashboard, User } from 'lucide-react';

export type BottomNavTab = 'home' | 'dashboard' | 'notifications' | 'profile';

interface FloatingBottomNavProps {
  activeTab: BottomNavTab;
  unreadNotificationsCount: number;
  onSelectTab: (tab: BottomNavTab) => void;
  hasDesktopSidebar?: boolean;
}

const NAV_ITEMS: Array<{
  id: BottomNavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'profile', label: 'Profile', icon: User },
];

export function FloatingBottomNav({
  activeTab,
  unreadNotificationsCount,
  onSelectTab,
  hasDesktopSidebar = false,
}: FloatingBottomNavProps) {
  return (
    <div
      className={`fixed inset-x-0 bottom-0 z-40 pointer-events-none px-3 sm:px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1 no-print ${
        hasDesktopSidebar ? 'lg:pl-64' : ''
      }`}
    >
      <nav
        aria-label="Primary Bottom Navigation"
        className="pointer-events-auto mx-auto w-full max-w-md sm:max-w-lg rounded-2xl bg-white/95 backdrop-blur-md border border-blue-200/80 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.24)] p-1.5"
      >
        <div className="grid grid-cols-4 gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isSelected = activeTab === item.id;
            const showBadge = item.id === 'notifications' && unreadNotificationsCount > 0;
            const badgeText =
              unreadNotificationsCount > 99 ? '99+' : String(unreadNotificationsCount);

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isSelected ? 'page' : undefined}
                aria-label={
                  showBadge
                    ? `${item.label} (${unreadNotificationsCount} unread)`
                    : item.label
                }
                className={`relative flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-xl transition-all duration-200 ease-out cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 ${
                  isSelected
                    ? 'bg-gradient-to-b from-blue-700 to-blue-800 text-white shadow-sm -translate-y-0.5'
                    : 'text-slate-600 hover:text-blue-900 hover:bg-blue-50/80 active:scale-95'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon
                    className={`w-5 h-5 transition-transform duration-200 ${
                      isSelected ? 'scale-105 stroke-[2.25]' : 'stroke-[1.9]'
                    }`}
                  />
                  {showBadge && (
                    <span
                      className={`absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full text-[10px] font-extrabold leading-none flex items-center justify-center tabular-nums shadow-xs ${
                        isSelected
                          ? 'bg-amber-400 text-slate-950 ring-2 ring-blue-700'
                          : 'bg-rose-600 text-white ring-2 ring-white'
                      }`}
                    >
                      {badgeText}
                    </span>
                  )}
                </span>
                <span
                  className={`text-[10.5px] sm:text-[11px] leading-tight tracking-tight truncate max-w-full transition-colors duration-200 ${
                    isSelected ? 'font-bold text-white' : 'font-semibold text-slate-600'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
