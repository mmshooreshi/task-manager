import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DragDropContext, Droppable, Draggable, DropResult
} from '@hello-pangea/dnd';
import { Plus, X, ChevronLeft, ChevronRight } from 'lucide-react';
import { Task, Project, TaskStatus } from '../types';
import { TaskCard } from './TaskCard';

interface KanbanBoardProps {
  tasks: Task[];
  projects: Project[];
  onTaskClick: (task: Task) => void;
  onOpenActions: (task: Task) => void;
  onQuickAdd: (title: string, status: TaskStatus) => void;
  onReorderOrMove: (taskId: number, newStatus: TaskStatus, newIndex: number) => void;
  onToggleTask: (taskId: number) => void;
  canCreate?: boolean;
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
}) => {
  const [addingToColumn, setAddingToColumn] = useState<TaskStatus | null>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const scrollerRef = useRef<HTMLDivElement>(null);
  const colRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const updateScrollHints = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollHints();
    window.addEventListener('resize', updateScrollHints);
    return () => window.removeEventListener('resize', updateScrollHints);
  }, [updateScrollHints, tasks.length]);

  const scrollByAmount = (dx: number) => {
    scrollerRef.current?.scrollBy({ left: dx, behavior: 'smooth' });
  };

  const openQuickAddInCol = (id: TaskStatus) => {
    setAddingToColumn(id);
    setQuickTitle('');
    colRefs.current[id]?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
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

  const handleDragEnd = (result: DropResult) => {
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
    onReorderOrMove(taskId, newStatus, destination.index);
  };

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
    <DragDropContext onDragEnd={handleDragEnd}>
      {/* Mobile quick column jumper */}
      <div className="flex sm:hidden gap-1.5 overflow-x-auto scrollbar-none pb-2 -mx-3 px-3">
        {columns.map((col) => {
          const count = tasks.filter((t) => t.status === col.id).length;
          return (
            <button
              key={col.id}
              type="button"
              onClick={() => {
                const el = colRefs.current[col.id];
                if (el) el.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
              }}
              className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg text-xs border border-[#22272b] bg-[#161a1d] text-slate-300 whitespace-nowrap shrink-0"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${col.accent}`} />
              {col.title}
              <span className="text-slate-500 tabular-nums">{count}</span>
            </button>
          );
        })}
      </div>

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
        onScroll={updateScrollHints}
        onWheel={handleWheel}
        className="flex gap-3 overflow-x-auto pb-4 pt-1 px-1 snap-x snap-mandatory sm:snap-none scroll-px-1 overscroll-x-contain scrollbar-board"
      >
        {columns.map((col) => {
          const colTasks = tasks
            .filter((t) => t.status === col.id)
            .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));

          return (
            <div
              key={col.id}
              ref={(node) => { colRefs.current[col.id] = node; }}
              className="w-[86vw] max-w-[340px] sm:max-w-none sm:w-auto sm:flex-1 sm:min-w-[290px] xl:min-w-[310px] bg-[#101214] border border-[#22272b] rounded-2xl flex flex-col snap-start shrink-0 select-none"
            >
              {/* Trello / YouTrack Column Header */}
              <div className="px-3.5 py-3 flex items-center justify-between border-b border-[#22272b]">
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

              {/* Droppable Task List */}
              <Droppable droppableId={col.id}>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={`flex-1 p-2 space-y-2 overflow-y-auto max-h-[calc(100dvh-230px)] min-h-[140px] transition-colors ${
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
                          <div ref={dragProvided.innerRef} {...dragProvided.draggableProps} {...dragProvided.dragHandleProps}>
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
                        className="w-full py-2.5 sm:py-2 px-3 rounded-xl text-xs text-slate-400 hover:text-slate-200 hover:bg-[#161a1d] flex items-center gap-1.5 transition-colors font-medium text-left"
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
