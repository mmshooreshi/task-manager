import React, { useState } from 'react';
import { 
  DragDropContext, Droppable, Draggable, DropResult 
} from '@hello-pangea/dnd';
import { 
  Plus, MoreHorizontal, CheckSquare, Calendar, 
  ChevronsUp, ChevronUp, Minus, ChevronDown, Check, X
} from 'lucide-react';
import { Task, Project, TaskStatus, Priority, Subtask } from '../types';

interface KanbanBoardProps {
  tasks: Task[];
  projects: Project[];
  onTaskClick: (task: Task) => void;
  onOpenActions: (task: Task) => void;
  onQuickAdd: (title: string, status: TaskStatus) => void;
  onReorderOrMove: (taskId: number, newStatus: TaskStatus, newIndex: number) => void;
  onToggleTask: (taskId: number) => void;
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
}) => {
  const [addingToColumn, setAddingToColumn] = useState<TaskStatus | null>(null);
  const [quickTitle, setQuickTitle] = useState('');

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

  const renderPriorityIcon = (priority: Priority) => {
    switch (priority) {
      case 'urgent':
        return (
          <span title="Urgent">
            <ChevronsUp className="w-3.5 h-3.5 text-rose-500 stroke-[2.5]" />
          </span>
        );
      case 'high':
        return (
          <span title="High">
            <ChevronUp className="w-3.5 h-3.5 text-orange-400 stroke-[2.5]" />
          </span>
        );
      case 'medium':
        return (
          <span title="Medium">
            <Minus className="w-3.5 h-3.5 text-amber-400 stroke-[2.5]" />
          </span>
        );
      case 'low':
        return (
          <span title="Low">
            <ChevronDown className="w-3.5 h-3.5 text-slate-500 stroke-[2.5]" />
          </span>
        );
    }
  };


  return (
    <DragDropContext onDragEnd={handleDragEnd}>
      <div className="flex gap-3 overflow-x-auto pb-4 pt-1 px-1 snap-x snap-mandatory scrollbar-thin">
        {columns.map((col) => {
          const colTasks = tasks
            .filter((t) => t.status === col.id)
            .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));

          return (
            <div
              key={col.id}
              className="flex-1 min-w-[290px] sm:min-w-[310px] max-w-[340px] bg-[#101214] border border-[#22272b] rounded-2xl flex flex-col snap-start shrink-0 select-none shadow-lg"
            >
              {/* Trello / YouTrack Column Header */}
              <div className="px-3.5 py-3 flex items-center justify-between border-b border-[#22272b]">
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${col.accent}`} />
                  <h3 className="font-semibold text-xs tracking-wide text-slate-200 uppercase font-mono">
                    {col.title}
                  </h3>
                  <span className="text-[11px] font-bold text-slate-400 bg-[#161a1d] px-2 py-0.5 rounded-full border border-slate-800">
                    {colTasks.length}
                  </span>
                </div>

                <button
                  onClick={() => setAddingToColumn(col.id)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b] transition-colors"
                  title="Add card"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {/* Droppable Task List */}
              <Droppable droppableId={col.id}>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={`flex-1 p-2 space-y-2 overflow-y-auto max-h-[calc(100vh-230px)] min-h-[140px] transition-colors ${
                      snapshot.isDraggingOver ? 'bg-cyan-950/20 ring-1 ring-cyan-500/30 rounded-xl' : ''
                    }`}
                  >
                    {colTasks.map((task, index) => {
                      const project = projects.find((p) => p.id === task.project_id);
                      let subtasks: Subtask[] = [];
                      try {
                        if (task.subtasks_json) subtasks = JSON.parse(task.subtasks_json);
                      } catch {}
                      const completedCount = subtasks.filter((s) => s.is_completed).length;

                      return (
                        <Draggable
                          key={task.id}
                          draggableId={String(task.id)}
                          index={index}
                        >
                          {(dragProvided, dragSnapshot) => (
                            <div
                              ref={dragProvided.innerRef}
                              {...dragProvided.draggableProps}
                              {...dragProvided.dragHandleProps}
                              onClick={() => onTaskClick(task)}
                              className={`group relative bg-[#1c2127] hover:bg-[#22272b] border border-[#2d343b] hover:border-slate-600 rounded-xl p-3 cursor-grab active:cursor-grabbing transition-all ${
                                dragSnapshot.isDragging
                                  ? 'shadow-2xl ring-2 ring-cyan-500/80 rotate-1 scale-[1.02] z-50 bg-[#22272b]'
                                  : 'shadow-sm'
                              }`}
                            >
                              {/* Top row: YouTrack Key + Priority + Project Tag + 3 dots */}
                              <div className="flex items-center justify-between gap-1.5 mb-1.5 text-[11px]">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {renderPriorityIcon(task.priority)}
                                  <span className="font-mono text-cyan-400 font-bold tracking-tight">
                                    WAN-{task.id}
                                  </span>
                                  {project && (
                                    <span
                                      className="px-1.5 py-0.5 rounded text-[10px] font-medium truncate max-w-[90px]"
                                      style={{
                                        backgroundColor: `${project.color}25`,
                                        color: project.color,
                                      }}
                                    >
                                      {project.name}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenActions(task);
                                    }}
                                    className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-700/60"
                                    title="Options"
                                  >
                                    <MoreHorizontal className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Card Title */}
                              <p
                                className={`text-xs font-medium leading-snug break-words ${
                                  task.is_completed ? 'line-through text-slate-500' : 'text-slate-100'
                                }`}
                              >
                                {task.title}
                              </p>

                              {/* Description snippet if any */}
                              {task.description && (
                                <p className="text-[11px] text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                                  {task.description}
                                </p>
                              )}

                              {/* Checklist Progress Bar (Trello style) */}
                              {subtasks.length > 0 && (
                                <div className="mt-2.5">
                                  <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                                    <span className="flex items-center gap-1">
                                      <CheckSquare className="w-3 h-3 text-cyan-400" /> Checklist
                                    </span>
                                    <span>
                                      {completedCount}/{subtasks.length}
                                    </span>
                                  </div>
                                  <div className="w-full bg-[#101214] h-1.5 rounded-full overflow-hidden">
                                    <div
                                      className={`h-full transition-all duration-300 ${
                                        completedCount === subtasks.length
                                          ? 'bg-emerald-500'
                                          : 'bg-cyan-500'
                                      }`}
                                      style={{
                                        width: `${(completedCount / subtasks.length) * 100}%`,
                                      }}
                                    />
                                  </div>
                                </div>
                              )}

                              {/* Due Date & Quick Check Footer */}
                              <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-[#262c33] text-[10px]">
                                {task.due_date ? (
                                  <span className="flex items-center gap-1 text-slate-400">
                                    <Calendar className="w-3 h-3" />
                                    {task.due_date.split('T')[0]}
                                  </span>
                                ) : (
                                  <span />
                                )}

                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleTask(task.id);
                                  }}
                                  className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                                    task.is_completed
                                      ? 'bg-emerald-500 border-emerald-500 text-white'
                                      : 'border-slate-600 hover:border-cyan-400 bg-slate-900'
                                  }`}
                                  title={task.is_completed ? 'Mark incomplete' : 'Mark done'}
                                >
                                  {task.is_completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                                </button>
                              </div>
                            </div>
                          )}
                        </Draggable>
                      );
                    })}
                    {provided.placeholder}

                    {/* Inline Quick Add Input (Trello-style "+ Add a card") */}
                    {addingToColumn === col.id ? (
                      <div className="p-2 bg-[#1c2127] border border-[#2d343b] rounded-xl shadow-md space-y-2">
                        <textarea
                          autoFocus
                          rows={2}
                          placeholder="Enter a title for this card..."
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
                          className="w-full bg-[#101214] border border-slate-700/80 rounded-lg p-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-500 resize-none"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => handleQuickAddSubmit(col.id)}
                            className="bg-cyan-600 hover:bg-cyan-500 text-white font-medium text-xs px-3 py-1.5 rounded-lg shadow-sm"
                          >
                            Add Card
                          </button>
                          <button
                            onClick={() => setAddingToColumn(null)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-white"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        onClick={() => setAddingToColumn(col.id)}
                        className="w-full py-2 px-3 rounded-xl text-xs text-slate-400 hover:text-slate-200 hover:bg-[#161a1d] flex items-center gap-1.5 transition-colors font-medium text-left"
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
    </DragDropContext>
  );
};
