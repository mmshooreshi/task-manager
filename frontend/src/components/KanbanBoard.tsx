import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DragDropContext, Droppable, Draggable, DropResult
} from '@hello-pangea/dnd';
import { Plus, X, ChevronLeft, ChevronRight } from 'lucide-react';
import { Task, Project, TaskStatus } from '../types';
import { compareColumnTasks } from '../lib/taskUtils';
import { TaskCard } from './TaskCard';

interface KanbanBoardProps {
  tasks: Task[];
  projects: Project[];
  onTaskClick: (task: Task) => void;
  onOpenActions: (task: Task) => void;
  onQuickAdd: (title: string, status: TaskStatus) => void;
  onReorderOrMove: (taskId: number, newStatus: TaskStatus, newIndex: number, insertBeforeTaskId?: number | null) => void;
  onToggleTask: (taskId: number) => void;
  canCreate?: boolean;
  visibleStatuses?: TaskStatus[];
  showStatusBar?: boolean;
}

interface ColumnConfig {
  id: TaskStatus;
  title: string;
  accent: string;
}

const columns: ColumnConfig[] = [
  { id: 'backlog', title: 'Backlog', accent: 'bg-slate-500' },
  { id: 'todo', title: 'To Do', accent: 'bg-blue-500' },
  { id: 'in_progress', title: 'In Progress', accent: 'bg-amber-500' },
  { id: 'review', title: 'Review', accent: 'bg-purple-500' },
  { id: 'done', title: 'Done', accent: 'bg-emerald-500' },
];

export const KanbanBoard: React.FC<KanbanBoardProps> = ({
  tasks,
  projects,
  onTaskClick,
  onOpenActions,
  onQuickAdd,
  onReorderOrMove,
  onToggleTask,
  canCreate = true,
  visibleStatuses,
  showStatusBar = false,
}) => {
  const displayColumns = visibleStatuses?.length
    ? columns.filter((c) => visibleStatuses.includes(c.id))
    : columns;
  const [addingToColumn, setAddingToColumn] = useState<TaskStatus | null>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [activeCol, setActiveCol] = useState<TaskStatus>(displayColumns[0]?.id || 'backlog');
  const [isDraggingAny, setIsDraggingAny] = useState(false);
  const dragResetTimerRef = useRef<number | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const colRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const pillRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const scrollRafRef = useRef<number | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const syncMobileActiveCol = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || window.innerWidth >= 640) return;
    const center = el.scrollLeft + el.clientWidth / 2;
    let bestId: TaskStatus = 'backlog';
    let bestDist = Infinity;
    for (const c of columns) {
      const node = colRefs.current[c.id];
      if (!node) continue;
      const nodeCenter = node.offsetLeft + node.offsetWidth / 2;
      const d = Math.abs(nodeCenter - center);
      if (d < bestDist) {
        bestDist = d;
        bestId = c.id;
      }
    }
    setActiveCol((prev) => {
      if (prev !== bestId) {
        const pill = pillRefs.current[bestId];
        pill?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
      return bestId;
    });
  }, []);

  const handleBoardScroll = useCallback(() => {
    if (window.innerWidth < 640) {
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        syncMobileActiveCol();
      });
      return;
    }
    const el = scrollerRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, [syncMobileActiveCol]);

  const scrollToColumn = (id: TaskStatus) => {
    setActiveCol(id);
    const scroller = scrollerRef.current;
    const node = colRefs.current[id];
    if (!scroller || !node) return;
    const targetLeft = Math.max(0, node.offsetLeft - (scroller.clientWidth - node.offsetWidth) / 2);
    scroller.scrollTo({ left: targetLeft, behavior: 'smooth' });
  };

  useEffect(() => {
    if (window.innerWidth < 640) {
      syncMobileActiveCol();
      return () => {
        if (scrollRafRef.current !== null) window.cancelAnimationFrame(scrollRafRef.current);
      };
    }
    handleBoardScroll();
    window.addEventListener('resize', handleBoardScroll);
    return () => window.removeEventListener('resize', handleBoardScroll);
  }, [handleBoardScroll, syncMobileActiveCol, tasks.length]);

  const scrollByAmount = (dx: number) => {
    scrollerRef.current?.scrollBy({ left: dx, behavior: 'smooth' });
  };

  const openQuickAddInCol = (id: TaskStatus) => {
    setAddingToColumn(id);
    setQuickTitle('');
    scrollToColumn(id);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!el) return;
    // Allow Shift+Wheel anywhere, or convert vertical wheel to horizontal when hovering outside a vertically-scrollable column
    if (e.shiftKey && e.deltaY !== 0) {
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  };

  const handleDragStart = () => {
    if (dragResetTimerRef.current !== null) {
      window.clearTimeout(dragResetTimerRef.current);
      dragResetTimerRef.current = null;
    }
    setIsDraggingAny(true);
  };

  const handleDragEnd = (result: DropResult) => {
    dragResetTimerRef.current = window.setTimeout(() => {
      dragResetTimerRef.current = null;
      setIsDraggingAny(false);
    }, 240);
    const { destination, source, draggableId } = result;
    if (!destination) return;
    if (
      destination.droppableId === source.droppableId &&
      destination.index === source.index
    ) {
      return;
    }

    const taskId = Number(draggableId);
    const newStatus = destination.droppableId as TaskStatus;
    const destVisible = tasks
      .filter((t) => t.status === newStatus && t.id !== taskId)
      .sort(compareColumnTasks);
    const insertBeforeTaskId = destVisible[destination.index]?.id ?? null;
    onReorderOrMove(taskId, newStatus, destination.index, insertBeforeTaskId);
  };

  useEffect(() => () => {
    if (dragResetTimerRef.current !== null) window.clearTimeout(dragResetTimerRef.current);
  }, []);

  const handleQuickAddSubmit = (status: TaskStatus) => {
    if (!quickTitle.trim()) {
      setAddingToColumn(null);
      return;
    }
    onQuickAdd(quickTitle.trim(), status);
    setQuickTitle('');
    setAddingToColumn(null);
  };

  return (
    <DragDropContext
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      {/* Optional mobile quick column jumper (hidden by default to keep home clean) */}
      {showStatusBar && (
        <div className="shrink-0 flex sm:hidden gap-1.5 overflow-x-auto scrollbar-none -mx-3 px-3 pb-2 overscroll-x-contain">
          {displayColumns.map((col) => {
            const count = tasks.filter((t) => t.status === col.id).length;
            const isActive = activeCol === col.id;
            return (
              <button
                key={col.id}
                ref={(node) => { pillRefs.current[col.id] = node; }}
                type="button"
                onClick={() => scrollToColumn(col.id)}
                className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-full text-xs border whitespace-nowrap shrink-0 transition-colors ${
                  isActive
                    ? 'bg-[#22272b] border-accent-500/60 text-white font-semibold'
                    : 'border-[#22272b] bg-[#161a1d] text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${col.accent}`} />
                <span>{col.title}</span>
                <span className={`tabular-nums ${isActive ? 'text-slate-200' : 'text-slate-500'}`}>{count}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="relative flex-1 flex flex-col min-h-0">
        {canLeft && (
          <button
            type="button"
            onClick={() => scrollByAmount(-380)}
            aria-label="Scroll board left"
            className="hidden sm:flex absolute left-1 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#161a1d]/95 border border-[#3a434d] text-slate-200 hover:text-white hover:bg-[#22272b] items-center justify-center shadow-lg transition"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}
        {canRight && (
          <button
            type="button"
            onClick={() => scrollByAmount(380)}
            aria-label="Scroll board right"
            className="hidden sm:flex absolute right-1 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#161a1d]/95 border border-[#3a434d] text-slate-200 hover:text-white hover:bg-[#22272b] items-center justify-center shadow-lg transition"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

      <div
        ref={scrollerRef}
        onScroll={handleBoardScroll}
        onWheel={handleWheel}
        className={`relative flex-1 min-h-0 flex items-start gap-3 overflow-x-auto overflow-y-hidden pb-2 pt-1 -mx-3 px-[7vw] sm:-mx-6 sm:px-6 kanban-snap-track scrollbar-none sm:scrollbar-board ${
          isDraggingAny ? 'kanban-vsnap-dragging' : ''
        }`}
      >
        {displayColumns.map((col) => {
          const colTasks = tasks
            .filter((t) => t.status === col.id)
            .sort(compareColumnTasks);

          return (
            <div
              key={col.id}
              ref={(node) => { colRefs.current[col.id] = node; }}
              className={`kanban-snap-col max-h-full w-[86vw] max-w-[360px] sm:max-w-none sm:w-auto sm:flex-1 sm:min-w-[290px] xl:min-w-[310px] bg-[#101214] border rounded-2xl flex flex-col shrink-0 select-none transition-colors ${
                activeCol === col.id ? 'border-[#2d343b] sm:border-[#22272b]' : 'border-[#22272b]'
              }`}
            >
              {/* Trello / YouTrack Column Header */}
              <div className="shrink-0 px-3.5 py-3 flex items-center justify-between border-b border-[#22272b]">
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${col.accent}`} />
                  <h3 className="font-semibold text-[13px] text-slate-200">
                    {col.title}
                  </h3>
                  <span className="text-xs font-bold text-slate-400 bg-[#161a1d] px-2 py-0.5 rounded-full border border-[#22272b]">
                    {colTasks.length}
                  </span>
                </div>

                {canCreate && <button
                  type="button"
                  onClick={() => openQuickAddInCol(col.id)}
                  className="p-2.5 sm:p-2 -m-1 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b] transition-colors"
                  title="Add card"
                >
                  <Plus className="w-4 h-4" />
                </button>}
              </div>

              {/* Droppable Task List (compact to content height, snappy vertical focus scroll when overflowing) */}
              <Droppable droppableId={col.id}>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={`flex-1 min-h-[48px] p-2 pb-4 space-y-2 overflow-y-auto kanban-vsnap ${
                      isDraggingAny ? 'kanban-vsnap-dragging' : 'transition-colors'
                    } ${
                      snapshot.isDraggingOver ? 'bg-accent-950/20 ring-1 ring-accent-500/30 rounded-xl' : ''
                    }`}
                  >
                    {/* Inline Quick Add at TOP of column so it's never lost below the fold on mobile */}
                    {canCreate && addingToColumn === col.id && (
                      <div className="p-2.5 bg-[#1c2127] border border-accent-500/50 rounded-xl shadow-md space-y-2">
                        <textarea
                          autoFocus
                          rows={2}
                          placeholder={`Add to ${col.title}…`}
                          value={quickTitle}
                          onChange={(e) => setQuickTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              handleQuickAddSubmit(col.id);
                            } else if (e.key === 'Escape') {
                              setAddingToColumn(null);
                            }
                          }}
                          className="w-full bg-[#101214] border border-[#2d343b] rounded-lg p-2.5 sm:p-2 text-sm sm:text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-accent-500 resize-none"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleQuickAddSubmit(col.id)}
                            className="bg-accent-600 hover:bg-accent-500 text-white font-medium text-xs px-3.5 py-2 sm:py-1.5 rounded-lg shadow-sm"
                          >
                            Add Card
                          </button>
                          <button
                            type="button"
                            onClick={() => setAddingToColumn(null)}
                            className="p-2 sm:p-1.5 rounded-lg text-slate-400 hover:text-white"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}

                    {colTasks.map((task, index) => (
                      <Draggable key={task.id} draggableId={String(task.id)} index={index} isDragDisabled={task.can_edit === false}>
                        {(dragProvided, dragSnapshot) => (
                          <div
                            ref={dragProvided.innerRef}
                            {...dragProvided.draggableProps}
                            {...dragProvided.dragHandleProps}
                            className="kanban-snap-card"
                          >
                            <TaskCard
                              task={task}
                              project={projects.find((p) => p.id === task.project_id)}
                              isDragging={dragSnapshot.isDragging}
                              onOpen={() => onTaskClick(task)}
                              onOpenActions={() => onOpenActions(task)}
                              onToggle={() => onToggleTask(task.id)}
                            />
                          </div>
                        )}
                      </Draggable>
                    ))}
                    {provided.placeholder}

                    {canCreate && addingToColumn !== col.id && (
                      <button
                        type="button"
                        onClick={() => openQuickAddInCol(col.id)}
                        className="kanban-snap-end w-full py-2.5 sm:py-2 px-3 rounded-xl text-xs text-slate-400 hover:text-slate-200 hover:bg-[#161a1d] flex items-center gap-1.5 transition-colors font-medium text-left"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add a card</span>
                      </button>
                    )}
                  </div>
                )}
              </Droppable>
            </div>
          );
        })}
      </div>
      </div>
    </DragDropContext>
  );
};
