import React, { useState } from 'react';
import {
  Calendar, CalendarArrowUp, Check, FolderPlus, Inbox, MousePointerClick, Pencil, Plus, Trash2,
} from 'lucide-react';
import { PlanStatus, PrintPlanItem } from '../../types';
import { DateField } from '../DateField';
import { btnGhost, Modal } from './ui';
import { addDays, PLAN_STATUS_META, toIsoDate } from './plannerUtils';

const ALL_STATUSES: PlanStatus[] = ['planned', 'printing', 'printed', 'postponed', 'skipped'];

/** Touch-friendly bottom sheet for rescheduling, moving groups, and updating status in one tap. */
export const PlanMoveModal: React.FC<{
  item: PrintPlanItem | null;
  groups: { name: string; color: string }[];
  onClose: () => void;
  onScheduleDate: (item: PrintPlanItem, date: string | null) => void;
  onSetStatus: (item: PrintPlanItem, status: PlanStatus) => void;
  onMoveToGroup: (itemId: number, group: string) => void;
  onPickDayOnCalendar: (item: PrintPlanItem) => void;
  onEditFull: (item: PrintPlanItem) => void;
  onDelete: (item: PrintPlanItem) => void;
  onCreateGroup: (name: string) => void;
}> = ({
  item,
  groups,
  onClose,
  onScheduleDate,
  onSetStatus,
  onMoveToGroup,
  onPickDayOnCalendar,
  onEditFull,
  onDelete,
  onCreateGroup,
}) => {
  const [newGroupDraft, setNewGroupDraft] = useState('');
  const [addingGroup, setAddingGroup] = useState(false);

  if (!item) return null;

  const todayIso = toIsoDate(new Date());
  const tomorrowIso = addDays(todayIso, 1);
  const plus2Iso = addDays(todayIso, 2);
  const plus7Iso = addDays(todayIso, 7);
  const curGroup = item.group_name || 'General';

  const quickDates: { label: string; iso: string | null }[] = [
    { label: 'Today', iso: todayIso },
    { label: 'Tomorrow', iso: tomorrowIso },
    { label: '+2 days', iso: plus2Iso },
    { label: '+1 week', iso: plus7Iso },
    { label: 'Queue (Unscheduled)', iso: null },
  ];

  return (
    <Modal
      title={item.title}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between w-full gap-2">
          <button
            type="button"
            onClick={() => {
              const target = item;
              onClose();
              onDelete(target);
            }}
            className="inline-flex items-center gap-1.5 text-xs px-3 h-10 sm:h-8 rounded-lg text-rose-400 hover:bg-rose-950/30 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const target = item;
                onClose();
                onEditFull(target);
              }}
              className="inline-flex items-center gap-1.5 text-xs px-3 h-10 sm:h-8 rounded-lg bg-[#22272b] hover:bg-[#2d343b] text-slate-200 transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" /> Full edit
            </button>
            <button type="button" onClick={onClose} className={btnGhost}>
              Done
            </button>
          </div>
        </div>
      }
    >
      {/* Status */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Status</p>
        <div className="flex flex-wrap gap-1.5">
          {ALL_STATUSES.map((st) => {
            const meta = PLAN_STATUS_META[st];
            const active = item.status === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => onSetStatus(item, st)}
                className={`inline-flex items-center gap-1.5 px-3 h-9 sm:h-8 rounded-lg text-xs font-medium border transition-colors ${
                  active
                    ? `${meta.badge} ring-1 ring-current`
                    : 'bg-[#101214] border-[#22272b] text-slate-300 hover:border-slate-500'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${meta.dot}`} />
                {meta.label}
                {active && <Check className="w-3 h-3" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Reschedule / Move to Date */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Schedule Date
          </p>
          <button
            type="button"
            onClick={() => {
              const target = item;
              onClose();
              onPickDayOnCalendar(target);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-400 hover:text-accent-300 px-2.5 py-1 rounded-lg bg-accent-950/40 border border-accent-500/40"
          >
            <MousePointerClick className="w-3.5 h-3.5" /> Tap a day on calendar
          </button>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5">
          {quickDates.map((d) => {
            const active = (item.scheduled_date || null) === d.iso;
            const isQueue = d.iso === null;
            return (
              <button
                key={d.label}
                type="button"
                onClick={() => {
                  onScheduleDate(item, d.iso);
                  onClose();
                }}
                className={`inline-flex items-center justify-center gap-1.5 px-3 h-10 sm:h-8 rounded-lg text-xs font-medium border transition-colors ${
                  isQueue ? 'col-span-2 sm:col-span-1' : ''
                } ${
                  active
                    ? 'border-accent-500 bg-accent-950/40 text-white'
                    : 'bg-[#101214] border-[#22272b] text-slate-300 hover:border-slate-500'
                }`}
              >
                {isQueue ? (
                  <Inbox className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <Calendar className="w-3.5 h-3.5 text-accent-400" />
                )}
                {d.label}
              </button>
            );
          })}
        </div>

        <DateField
          value={item.scheduled_date || ''}
          presets={false}
          ariaLabel="Pick exact date"
          onChange={(iso) => {
            onScheduleDate(item, iso || null);
            onClose();
          }}
        />
      </div>

      {/* Group Switcher */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Group</p>
          {!addingGroup && (
            <button
              type="button"
              onClick={() => setAddingGroup(true)}
              className="inline-flex items-center gap-1 text-xs text-accent-400 hover:text-accent-300"
            >
              <FolderPlus className="w-3.5 h-3.5" /> New group
            </button>
          )}
        </div>

        {addingGroup && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = newGroupDraft.trim();
              if (!clean) return;
              onCreateGroup(clean);
              onMoveToGroup(item.id, clean);
              setNewGroupDraft('');
              setAddingGroup(false);
              onClose();
            }}
            className="flex gap-1.5"
          >
            <input
              autoFocus
              value={newGroupDraft}
              onChange={(e) => setNewGroupDraft(e.target.value)}
              placeholder="New group name…"
              className="flex-1 min-w-0 bg-[#101214] border border-accent-500/50 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              className="px-3 rounded-lg bg-accent-600 text-white text-xs font-semibold inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Move
            </button>
          </form>
        )}

        <div className="flex flex-wrap gap-1.5">
          {groups.map((g) => {
            const active = curGroup.toLowerCase() === g.name.toLowerCase();
            return (
              <button
                key={g.name}
                type="button"
                onClick={() => {
                  onMoveToGroup(item.id, g.name);
                  onClose();
                }}
                className={`inline-flex items-center gap-1.5 px-3 h-9 sm:h-8 rounded-lg text-xs font-medium border transition-colors ${
                  active
                    ? 'border-accent-500 bg-accent-950/40 text-white'
                    : 'bg-[#101214] border-[#22272b] text-slate-300 hover:border-slate-500'
                }`}
              >
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: g.color }} />
                <span>{g.name}</span>
                {active && <Check className="w-3 h-3 text-accent-400" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick postpone hint */}
      {item.scheduled_date && (
        <div className="pt-1 flex items-center gap-2 text-[11px] text-slate-500">
          <CalendarArrowUp className="w-3.5 h-3.5 text-purple-400 shrink-0" />
          <span>Currently scheduled for {item.scheduled_date}.</span>
        </div>
      )}
    </Modal>
  );
};
