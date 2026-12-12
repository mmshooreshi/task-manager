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
    <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#101214]/95 backdrop-blur-md border-t border-[#22272b] px-3 pb-safe">
      <div className="flex items-center justify-between h-14 relative">
        <div className="flex items-center flex-1 justify-around">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = currentView === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => onSelectView(tab.id)}
                className={`flex flex-col items-center justify-center py-1 transition-colors relative min-w-[64px] ${
                  isActive ? 'text-cyan-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" />
                  {tab.badge !== undefined && (
                    <span className="absolute -top-1 -right-2 bg-cyan-500 text-slate-950 text-[9px] font-bold px-1 rounded-full min-w-3.5 h-3.5 flex items-center justify-center">
                      {tab.badge}
                    </span>
                  )}
                </div>
                <span className="text-[10px] mt-1 tracking-tight">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Floating Quick Add Button */}
        <button
          onClick={onOpenNewTask}
          className="w-11 h-11 rounded-full bg-cyan-600 hover:bg-cyan-500 text-white flex items-center justify-center shadow-lg shadow-cyan-950 active:scale-95 transition-transform shrink-0 ml-2"
          aria-label="New Issue"
        >
          <Plus className="w-5 h-5 stroke-[2.5]" />
        </button>
      </div>
    </nav>
  );
};
