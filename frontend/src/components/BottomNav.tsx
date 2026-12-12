import React from 'react';
import { Kanban, List, Calendar, Plus, UserCheck } from 'lucide-react';
import { ViewType } from '../types';

interface BottomNavProps {
  currentView: ViewType;
  onSelectView: (view: ViewType) => void;
  onOpenNewTask: () => void;
  todayCount: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  currentView,
  onSelectView,
  onOpenNewTask,
  todayCount,
}) => {
  const tabs = [
    { id: 'board' as ViewType, label: 'Board', icon: Kanban },
    { id: 'list' as ViewType, label: 'List', icon: List },
    { id: 'today' as ViewType, label: 'Today', icon: Calendar, badge: todayCount > 0 ? todayCount : undefined },
    { id: 'mine' as ViewType, label: 'Mine', icon: UserCheck },
  ];


  return (
    <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#101214] border-t border-[#22272b] px-2 pb-[env(safe-area-inset-bottom)]">
      <div className="flex items-center justify-between h-14 relative">
        <div className="flex items-center flex-1 justify-around">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = currentView === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => onSelectView(tab.id)}
                className={`flex-1 h-14 flex flex-col items-center justify-center transition-colors relative ${
                  isActive ? 'text-white' : 'text-slate-500 hover:text-slate-200'
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" />
                  {tab.badge !== undefined && (
                    <span className="absolute -top-1 -right-2 bg-accent-500 text-white text-[10px] leading-none font-semibold tabular-nums px-1 rounded-full min-w-4 h-4 ring-2 ring-[#101214] flex items-center justify-center">
                      {tab.badge}
                    </span>
                  )}
                </div>
                <span className="text-[11px] mt-1 font-medium">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Floating Quick Add Button */}
        <button
          onClick={onOpenNewTask}
          className="w-12 h-12 rounded-2xl bg-accent-600 hover:bg-accent-500 text-white flex items-center justify-center shadow-md shadow-black/40 active:scale-95 transition-transform shrink-0 ml-2"
          aria-label="New Issue"
        >
          <Plus className="w-5 h-5 stroke-[2.5]" />
        </button>
      </div>
    </nav>
  );
};
