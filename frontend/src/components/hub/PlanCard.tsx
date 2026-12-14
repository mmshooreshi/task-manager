import React from 'react';
import {
  Check, Clock, ExternalLink, GripVertical, CalendarArrowUp, ArrowRightLeft, SkipForward, Trash2, StickyNote, CheckCircle2, AlertTriangle, Loader2, CircleDashed,
} from 'lucide-react';
import { PlanStatus, PrintLog, PrintPlanItem } from '../../types';
import { CachedImage } from '../CachedImage';
import { summarizePlanLogs } from '../../lib/printLinkUtils';
import { fmtDuration } from './PlanItemModal';
import { getGroupColor } from './plannerGroups';
import { PLAN_STATUS_META } from './plannerUtils';

export const PlanCard: React.FC<{
  item: PrintPlanItem;
  linkedLogs?: PrintLog[];
  compact?: boolean;
  onEdit: (item: PrintPlanItem) => void;
  onSetStatus: (item: PrintPlanItem, status: PlanStatus, postponedTo?: string | null) => void;
  onDelete: (item: PrintPlanItem) => void;
  onDragStart?: (e: React.DragEvent, item: PrintPlanItem) => void;
  onQuickTomorrow?: (item: PrintPlanItem) => void;
  onMove?: (item: PrintPlanItem) => void;
  onOpenLog?: (logId: number) => void;
}> = ({
  item,
  linkedLogs = [],
  compact = false,
  onEdit,
  onSetStatus,
  onDelete,
  onDragStart,
  onQuickTomorrow,
  onMove,
  onOpenLog,
}) => {
  const meta = PLAN_STATUS_META[item.status] || PLAN_STATUS_META.planned;
  const isDone = item.status === 'printed';
  const isSkipped = item.status === 'skipped';
  const ps = summarizePlanLogs(linkedLogs);

  return (
    <div
      draggable={Boolean(onDragStart)}
      onDragStart={(e) => onDragStart?.(e, item)}
      onClick={() => onEdit(item)}
      className={`group relative rounded-xl border transition-all cursor-pointer select-none ${
        isDone
          ? 'bg-[#121916] border-emerald-500/25 opacity-80 hover:opacity-100'
          : isSkipped
          ? 'bg-[#121417] border-[#22272b] opacity-55 hover:opacity-90'
          : 'bg-[#161a1d] border-[#262c32] hover:border-slate-500/80 shadow-sm'
      } ${compact ? 'p-1.5' : 'p-2.5'}`}
    >
      <div className="flex items-start gap-2">
        {/* Checkmark button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSetStatus(item, isDone ? 'planned' : 'printed');
          }}
          title={isDone ? 'Mark as Planned' : 'Mark as Printed'}
          aria-label={isDone ? 'Mark as Planned' : 'Mark as Printed'}
          className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
            isDone
              ? 'bg-emerald-500 border-emerald-400 text-white'
              : 'border-[#3a434d] bg-[#101214] text-transparent hover:border-emerald-400 hover:text-emerald-400/60'
          }`}
        >
          <Check className="w-3 h-3 stroke-[3]" />
        </button>

        {/* Thumbnail */}
        {item.image_url && (
          <CachedImage
            src={item.image_url}
            alt=""
            hideOnError
            className={`${
              compact ? 'w-8 h-8 rounded-md' : 'w-11 h-11 rounded-lg'
            } object-cover border border-[#2d343b] bg-[#101214] shrink-0`}
          />
        )}

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1">
            <p
              className={`font-medium leading-snug truncate ${
                compact ? 'text-[11px]' : 'text-xs'
              } ${isDone || isSkipped ? 'line-through text-slate-400' : 'text-slate-100'}`}
            >
              {item.title}
            </p>
            {onDragStart && !compact && (
              <GripVertical className="w-3 h-3 text-slate-600 opacity-0 group-hover:opacity-100 shrink-0 ml-auto cursor-grab" />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] text-slate-400">
            {item.group_name && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#101214] border border-[#22272b] text-slate-300 truncate max-w-[100px]">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: getGroupColor(item.group_name) }}
                />
                <span className="truncate">{item.group_name}</span>
              </span>
            )}
            {item.est_duration_min ? (
              <span className="inline-flex items-center gap-0.5 tabular-nums text-slate-300">
                <Clock className="w-2.5 h-2.5 text-slate-500" />
                {fmtDuration(item.est_duration_min)}
              </span>
            ) : null}
            {item.est_filament_g ? (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <span
                  className="w-2 h-2 rounded-full border border-white/20 shrink-0"
                  style={{ backgroundColor: item.color_hex || '#38bdf8' }}
                />
                {Math.round(item.est_filament_g)}g
              </span>
            ) : item.material ? (
              <span className="text-slate-400">{item.material}</span>
            ) : null}
            {item.notes && !compact && (
              <span className="inline-flex items-center text-slate-500" title={item.notes}>
                <StickyNote className="w-2.5 h-2.5" />
              </span>
            )}
            {item.source_url && !compact && (
              <a
                href={item.source_url}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="text-slate-500 hover:text-accent-400"
                title="Open source model link"
              >
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1 mt-1 text-[10px]">
            {ps.liveLog ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onOpenLog) onOpenLog(ps.liveLog!.id);
                  else onEdit(item);
                }}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-accent-950/40 border border-accent-500/40 text-accent-300 font-medium"
              >
                <Loader2 className="w-2.5 h-2.5 animate-spin" /> Printing
              </button>
            ) : ps.succeeded > 0 ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (ps.latestLog && onOpenLog) onOpenLog(ps.latestLog.id);
                  else onEdit(item);
                }}
                title="View linked print log(s)"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-950/40 border border-emerald-500/35 text-emerald-300 font-medium hover:border-emerald-400"
              >
                <CheckCircle2 className="w-2.5 h-2.5" />
                Printed{ps.succeeded > 1 ? ` ${ps.succeeded}×` : ''}
                {!compact && ps.lastPrintedLabel ? ` · ${ps.lastPrintedLabel}` : ''}
              </button>
            ) : ps.total > 0 ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (ps.latestLog && onOpenLog) onOpenLog(ps.latestLog.id);
                  else onEdit(item);
                }}
                title="View linked failed/partial print log(s)"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-950/35 border border-rose-500/35 text-rose-300 font-medium"
              >
                <AlertTriangle className="w-2.5 h-2.5" />
                {ps.failed > 0 ? `${ps.failed} failed` : `${ps.partial} partial`}
                {!compact && ps.lastPrintedLabel ? ` · ${ps.lastPrintedLabel}` : ''}
              </button>
            ) : !compact ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#101214] border border-[#22272b] text-slate-500">
                <CircleDashed className="w-2.5 h-2.5" /> Not printed
              </span>
            ) : null}

            {!compact && item.status !== 'planned' && item.status !== 'printed' && (
              <span className={`inline-block px-1.5 py-0.5 rounded border ${meta.badge}`}>
                {meta.label}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Quick Hover / Mobile Action Bar (always visible on touch devices) */}
      {!compact && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="flex items-center gap-1 mt-2 pt-1.5 border-t border-[#22272b]/80 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity"
        >
          {onMove && (
            <button
              type="button"
              onClick={() => onMove(item)}
              className="inline-flex items-center gap-1 text-[11px] sm:text-[10px] px-2 sm:px-1.5 py-1.5 sm:py-1 rounded-md bg-[#101214] hover:bg-[#22272b] text-accent-300 font-medium"
              title="Move date, group or status"
            >
              <ArrowRightLeft className="w-3 h-3" /> Move
            </button>
          )}
          {onQuickTomorrow && !isDone && (
            <button
              type="button"
              onClick={() => onQuickTomorrow(item)}
              className="inline-flex items-center gap-1 text-[11px] sm:text-[10px] px-2 sm:px-1.5 py-1.5 sm:py-1 rounded-md bg-[#101214] hover:bg-[#22272b] text-slate-300"
              title="Postpone to tomorrow"
            >
              <CalendarArrowUp className="w-3 h-3 text-purple-400" /> +1d
            </button>
          )}
          {!isSkipped && !isDone && (
            <button
              type="button"
              onClick={() => onSetStatus(item, 'skipped')}
              className="inline-flex items-center gap-1 text-[11px] sm:text-[10px] px-2 sm:px-1.5 py-1.5 sm:py-1 rounded-md bg-[#101214] hover:bg-[#22272b] text-slate-400 hover:text-slate-200"
              title="Skip this print"
            >
              <SkipForward className="w-3 h-3" /> Skip
            </button>
          )}
          <div className="flex-1" />
          <a
            href={`/prints?tab=planner&planId=${item.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="p-1.5 sm:p-1 rounded-md text-slate-500 hover:text-accent-300 hover:bg-[#22272b]"
            title="Open item in new tab"
            aria-label="Open item in new tab"
          >
            <ExternalLink className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
          </a>
          <button
            type="button"
            onClick={() => onDelete(item)}
            className="p-1.5 sm:p-1 rounded-md text-slate-500 hover:text-rose-400 hover:bg-rose-950/30"
            title="Remove"
            aria-label="Remove"
          >
            <Trash2 className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
          </button>
        </div>
      )}
    </div>
  );
};
