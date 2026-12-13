import React, { useState, useEffect, useCallback } from 'react';
import { 
  Plus, Calendar, Folder, CheckCircle2, 
  Layers, Search, SlidersHorizontal, Kanban, List 
} from 'lucide-react';
import { Task, Project, ViewType, TaskStatus, Subtask } from '../types';

import { api, getStoredToken } from '../services/api';
import { beginNetworkTask, readCache, writeCache } from '../services/cache';
import {
  getLocalTasks, saveLocalTasks, getLocalProjects, saveLocalProjects,
  enqueueOfflineAction, getPendingSyncQueue, clearPendingSyncQueue
} from '../services/db';
import { TasksToolbar } from '../components/TasksToolbar';
import { BottomNav } from '../components/BottomNav';
import { KanbanBoard } from '../components/KanbanBoard';
import { TaskItem } from '../components/TaskItem';
import { TaskModal } from '../components/TaskModal';
import { ProjectModal } from '../components/ProjectModal';
import { ActionSheet } from '../components/ActionSheet';
import { useApp } from '../context/AppContext';
import { useUndo } from '../context/UndoContext';
import { TaskDrawer } from '../components/TaskDrawer';
import { TeamPulse } from '../components/TeamPulse';
import { Spinner } from '../components/hub/ui';
import { assigneeIds } from '../lib/taskUtils';

export const TasksPage: React.FC<{ isOnline: boolean }> = ({ isOnline }) => {
  const { user, canEdit } = useApp();
  const { pushUndo } = useUndo();
  const [tasks, setTasks] = useState<Task[]>(() => readCache<Task[]>('tasks:list')?.data ?? []);
  const [projects, setProjects] = useState<Project[]>(() => readCache<Project[]>('tasks:projects')?.data ?? []);
  const [currentView, setCurrentView] = useState<ViewType>('board'); // Default Trello Board
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Modals & Action Sheet
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [actionSheetTask, setActionSheetTask] = useState<Task | null>(null);
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [previewTaskId, setPreviewTaskId] = useState<number | null>(null);
  const [personFilter, setPersonFilter] = useState<number | null>(null);
  const [defaultNewTaskStatus, setDefaultNewTaskStatus] = useState<TaskStatus>('todo');
  const [initialLoading, setInitialLoading] = useState(() => readCache<Task[]>('tasks:list') === undefined);
  const [pendingOps, setPendingOps] = useState(0);
  const syncInFlightRef = React.useRef(false);
  const lastSyncedAtRef = React.useRef(0);
  const wasOfflineRef = React.useRef(!isOnline);

  const labelMap: Record<TaskStatus, string> = {
    backlog: 'Backlog',
    todo: 'To Do',
    in_progress: 'In Progress',
    review: 'Review',
    done: 'Done',
  };
  const runBg = async (fn: () => Promise<void>) => {
    setPendingOps((n) => n + 1);
    try { await fn(); } finally { setPendingOps((n) => Math.max(0, n - 1)); }
  };


  // Offline Sync (coalesced so concurrent triggers never stack)
  const syncOfflineData = useCallback(async (force = false) => {
    if (!navigator.onLine || !getStoredToken()) return;
    if (syncInFlightRef.current) return;
    if (!force && Date.now() - lastSyncedAtRef.current < 20_000) return;
    syncInFlightRef.current = true;
    const endNet = beginNetworkTask({
      background: readCache<Task[]>('tasks:list') !== undefined,
      label: 'Syncing tasks…',
    });
    try {
      const queue = await getPendingSyncQueue();
      if (queue.length > 0) {
        const created: Partial<Task>[] = [];
        const updated: Array<{ id: number; [key: string]: any }> = [];
        const deleted: number[] = [];

        for (const item of queue) {
          if (item.entity === 'task') {
            if (item.action === 'create') created.push(item.data);
            if (item.action === 'update') updated.push(item.data);
            if (item.action === 'delete') deleted.push(item.data.id);
          }
        }

        const res = await api.batchSync({
          created_tasks: created,
          updated_tasks: updated,
          deleted_task_ids: deleted,
        });

        await clearPendingSyncQueue();
        setTasks(res.tasks);
        setProjects(res.projects);
        writeCache('tasks:list', res.tasks);
        writeCache('tasks:projects', res.projects);
        await saveLocalTasks(res.tasks);
        await saveLocalProjects(res.projects);
      } else {
        const [cloudTasks, cloudProjects] = await Promise.all([
          api.getTasks(),
          api.getProjects(),
        ]);
        setTasks(cloudTasks);
        setProjects(cloudProjects);
        writeCache('tasks:list', cloudTasks);
        writeCache('tasks:projects', cloudProjects);
        await saveLocalTasks(cloudTasks);
        await saveLocalProjects(cloudProjects);
      }
      lastSyncedAtRef.current = Date.now();
    } catch (err) {
      console.warn('Sync failed:', err);
    } finally {
      syncInFlightRef.current = false;
      endNet();
    }
  }, []);

  // Initial load
  useEffect(() => {
    const initApp = async () => {
      try {
        const cachedTasks = await getLocalTasks();
        const cachedProjects = await getLocalProjects();
        if (cachedTasks.length > 0) {
          setTasks(cachedTasks);
          setInitialLoading(false);
        }
        if (cachedProjects.length > 0) setProjects(cachedProjects);

        if (getStoredToken()) await syncOfflineData(false);
      } finally {
        setInitialLoading(false);
      }
    };
    initApp();
  }, [syncOfflineData]);

  // Re-sync when transitioning offline -> online, and every 2 minutes while active
  useEffect(() => {
    if (isOnline && wasOfflineRef.current) {
      syncOfflineData(true);
    }
    wasOfflineRef.current = !isOnline;
  }, [isOnline, syncOfflineData]);
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') syncOfflineData(true);
    }, 120_000);
    return () => window.clearInterval(t);
  }, [syncOfflineData]);

  // Handle Drag & Drop between Trello columns or reordering
  const handleReorderOrMove = async (
    taskId: number,
    newStatus: TaskStatus,
    newIndex: number
  ) => {
    const prevTask = tasks.find((t) => t.id === taskId);
    const updated = tasks.map((t) => {
      if (t.id === taskId) {
        return {
          ...t,
          status: newStatus,
          is_completed: newStatus === 'done',
          order_index: newIndex,
        };
      }
      return t;
    });

    setTasks(updated);
    writeCache('tasks:list', updated);
    await saveLocalTasks(updated);

    const updatePayload = {
      status: newStatus,
      is_completed: newStatus === 'done',
      order_index: newIndex,
    };

    if (navigator.onLine && getStoredToken()) {
      await runBg(async () => {
        try {
          await api.updateTask(taskId, updatePayload);
        } catch {
          await enqueueOfflineAction('update', 'task', { id: taskId, ...updatePayload });
        }
      });
    } else {
      await enqueueOfflineAction('update', 'task', { id: taskId, ...updatePayload });
    }

    if (prevTask) {
      const prevPayload = {
        status: prevTask.status,
        is_completed: prevTask.is_completed,
        order_index: prevTask.order_index ?? 0,
      };
      pushUndo({
        label:
          prevTask.status !== newStatus
            ? `Moved "${prevTask.title}" to ${labelMap[newStatus]}`
            : `Reordered "${prevTask.title}"`,
        undo: async () => {
          setTasks((cur) => {
            const next = cur.map((t) => (t.id === taskId ? { ...t, ...prevPayload } : t));
            writeCache('tasks:list', next);
            saveLocalTasks(next);
            return next;
          });
          if (navigator.onLine && getStoredToken()) {
            await api.updateTask(taskId, prevPayload);
          }
        },
      });
    }
  };

  // Toggle completion
  const handleToggleTask = async (taskId: number) => {
    const prevTask = tasks.find((t) => t.id === taskId);
    const nextState = !prevTask?.is_completed;
    const updated = tasks.map((t) => {
      if (t.id === taskId) {
        const nextCompleted = !t.is_completed;
        return {
          ...t,
          is_completed: nextCompleted,
          status: (nextCompleted ? 'done' : 'todo') as TaskStatus,
        };
      }
      return t;
    });
    setTasks(updated);
    writeCache('tasks:list', updated);
    await saveLocalTasks(updated);

    if (navigator.onLine && getStoredToken()) {
      try {
        await api.toggleTask(taskId);
      } catch {
        await enqueueOfflineAction('update', 'task', { id: taskId, is_completed: nextState });
      }
    } else {
      await enqueueOfflineAction('update', 'task', { id: taskId, is_completed: nextState });
    }

    if (prevTask) {
      const prevPayload = { status: prevTask.status, is_completed: prevTask.is_completed };
      pushUndo({
        label: nextState ? `Completed "${prevTask.title}"` : `Reopened "${prevTask.title}"`,
        undo: async () => {
          setTasks((cur) => {
            const next = cur.map((t) => (t.id === taskId ? { ...t, ...prevPayload } : t));
            writeCache('tasks:list', next);
            saveLocalTasks(next);
            return next;
          });
          if (navigator.onLine && getStoredToken()) {
            await api.updateTask(taskId, prevPayload);
          }
        },
      });
    }
  };

  // Move status via ActionSheet
  const handleMoveStatus = (taskId: number, newStatus: TaskStatus) => {
    handleReorderOrMove(taskId, newStatus, 0);
  };

  // Quick inline add in a Trello column
  const handleQuickAdd = async (title: string, status: TaskStatus) => {
    const tempId = Date.now();
    const newTask: Task = {
      id: tempId,
      title,
      priority: 'medium',
      status,
      is_completed: status === 'done',
      project_id: selectedProjectId,
      subtasks_json: '[]',
      created_at: new Date().toISOString(),
      order_index: 0,
      _is_local_only: true,
    };

    const updated = [newTask, ...tasks];
    setTasks(updated);
    writeCache('tasks:list', updated);
    await saveLocalTasks(updated);

    const payload: Partial<Task> = {
      title,
      priority: 'medium',
      status,
      project_id: selectedProjectId,
      order_index: 0,
    };

    let activeId = tempId;
    pushUndo({
      label: `Added "${title}" to ${labelMap[status]}`,
      undo: async () => {
        setTasks((cur) => {
          const next = cur.filter((t) => t.id !== activeId);
          saveLocalTasks(next);
          return next;
        });
        if (navigator.onLine && getStoredToken() && activeId !== tempId) {
          await api.deleteTask(activeId);
        }
      },
    });

    if (navigator.onLine && getStoredToken()) {
      await runBg(async () => {
        try {
          const created = await api.createTask(payload);
          activeId = created.id;
          setTasks((cur) => {
            const replaced = cur.map((t) => (t.id === tempId ? created : t));
            saveLocalTasks(replaced);
            return replaced;
          });
        } catch {
          await enqueueOfflineAction('create', 'task', payload);
        }
      });
    } else {
      await enqueueOfflineAction('create', 'task', payload);
    }
  };

  // Save or edit task
  const handleSaveTask = async (taskData: Partial<Task>) => {
    if (taskData.id) {
      const prevTask = tasks.find((t) => t.id === taskData.id);
      const updated = tasks.map((t) => (t.id === taskData.id ? { ...t, ...taskData } : t));
      setTasks(updated as Task[]);
      await saveLocalTasks(updated as Task[]);

      if (navigator.onLine && getStoredToken()) {
        await runBg(async () => {
          try {
            await api.updateTask(taskData.id!, taskData);
          } catch {
            await enqueueOfflineAction('update', 'task', taskData);
          }
        });
      } else {
        await enqueueOfflineAction('update', 'task', taskData);
      }

      if (prevTask) {
        pushUndo({
          label: `Updated "${taskData.title || prevTask.title}"`,
          undo: async () => {
            setTasks((cur) => {
              const next = cur.map((t) => (t.id === prevTask.id ? prevTask : t));
              saveLocalTasks(next);
              return next;
            });
            if (navigator.onLine && getStoredToken()) {
              await api.updateTask(prevTask.id, {
                title: prevTask.title,
                description: prevTask.description,
                priority: prevTask.priority,
                status: prevTask.status,
                is_completed: prevTask.is_completed,
                due_date: prevTask.due_date,
                tags: prevTask.tags,
                project_id: prevTask.project_id,
                subtasks_json: prevTask.subtasks_json,
              });
            }
          },
        });
      }
    } else {
      const tempId = Date.now();
      const newTask: Task = {
        id: tempId,
        title: taskData.title || '',
        description: taskData.description,
        priority: taskData.priority || 'medium',
        status: taskData.status || 'todo',
        is_completed: taskData.status === 'done',
        due_date: taskData.due_date,
        tags: taskData.tags,
        subtasks_json: taskData.subtasks_json || '[]',
        project_id: taskData.project_id || null,
        created_at: new Date().toISOString(),
        order_index: 0,
        _is_local_only: true,
      };

      const updated = [newTask, ...tasks];
      setTasks(updated);
      await saveLocalTasks(updated);

      let activeId = tempId;
      pushUndo({
        label: `Added "${newTask.title}" to ${labelMap[newTask.status]}`,
        undo: async () => {
          setTasks((cur) => {
            const next = cur.filter((t) => t.id !== activeId);
            saveLocalTasks(next);
            return next;
          });
          if (navigator.onLine && getStoredToken() && activeId !== tempId) {
            await api.deleteTask(activeId);
          }
        },
      });

      if (navigator.onLine && getStoredToken()) {
        await runBg(async () => {
          try {
            const created = await api.createTask(taskData);
            activeId = created.id;
            setTasks((cur) => {
              const replaced = cur.map((t) => (t.id === tempId ? created : t));
              saveLocalTasks(replaced);
              return replaced;
            });
          } catch {
            await enqueueOfflineAction('create', 'task', taskData);
          }
        });
      } else {
        await enqueueOfflineAction('create', 'task', taskData);
      }
    }
  };

  // Delete task
  const handleDeleteTask = async (taskId: number) => {
    const prevTask = tasks.find((t) => t.id === taskId);
    const updated = tasks.filter((t) => t.id !== taskId);
    setTasks(updated);
    writeCache('tasks:list', updated);
    await saveLocalTasks(updated);

    if (navigator.onLine && getStoredToken()) {
      await runBg(async () => {
        try {
          await api.deleteTask(taskId);
        } catch {
          await enqueueOfflineAction('delete', 'task', { id: taskId });
        }
      });
    } else {
      await enqueueOfflineAction('delete', 'task', { id: taskId });
    }

    if (prevTask) {
      pushUndo({
        label: `Deleted "${prevTask.title}"`,
        undo: async () => {
          if (navigator.onLine && getStoredToken()) {
            const restored = await api.createTask({
              title: prevTask.title,
              description: prevTask.description,
              priority: prevTask.priority,
              status: prevTask.status,
              due_date: prevTask.due_date,
              tags: prevTask.tags,
              subtasks_json: prevTask.subtasks_json,
              project_id: prevTask.project_id,
              assignee_ids: prevTask.assignee_ids,
              order_index: prevTask.order_index,
            });
            setTasks((cur) => {
              const next = [restored, ...cur];
              saveLocalTasks(next);
              return next;
            });
          } else {
            setTasks((cur) => {
              const next = [prevTask, ...cur];
              saveLocalTasks(next);
              return next;
            });
          }
        },
      });
    }
  };

  // Subtask checklist update
  const handleUpdateSubtasks = async (taskId: number, subtasks: Subtask[]) => {
    const updated = tasks.map((t) =>
      t.id === taskId ? { ...t, subtasks_json: JSON.stringify(subtasks) } : t
    );
    setTasks(updated);
    writeCache('tasks:list', updated);
    await saveLocalTasks(updated);

    const subtasks_json = JSON.stringify(subtasks);
    if (navigator.onLine && getStoredToken()) {
      try {
        await api.updateTask(taskId, { subtasks_json });
      } catch {
        await enqueueOfflineAction('update', 'task', { id: taskId, subtasks_json });
      }
    } else {
      await enqueueOfflineAction('update', 'task', { id: taskId, subtasks_json });
    }
  };

  // Filter tasks
  const todayStr = new Date().toISOString().split('T')[0];

  const filteredTasks = tasks.filter((task) => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchKey = `wan-${task.id}`.includes(q);
      const matchTitle = task.title.toLowerCase().includes(q);
      const matchDesc = task.description?.toLowerCase().includes(q);
      const matchTags = task.tags?.toLowerCase().includes(q);
      if (!matchKey && !matchTitle && !matchDesc && !matchTags) return false;
    }

    if (selectedProjectId !== null && task.project_id !== selectedProjectId) return false;
    if (personFilter !== null && !assigneeIds(task).includes(personFilter)) return false;

    if (currentView === 'mine') {
      return Boolean(user && (task.assignee_ids || []).includes(user.id));
    }

    if (currentView === 'today') {
      if (task.is_completed) return false;
      return !task.due_date || task.due_date.split('T')[0] <= todayStr;
    }

    return true;
  });

  const todayCount = tasks.filter(
    (t) => !t.is_completed && (!t.due_date || t.due_date.split('T')[0] <= todayStr)
  ).length;

  const activeProject = projects.find((p) => p.id === selectedProjectId) || null;

  return (
    <div className="flex-1 flex flex-col">
      {/* Main Board / List Workspace */}
      <main className="flex-1 w-full max-w-[1920px] mx-auto px-3 sm:px-6 pt-3 pb-20 sm:pb-3 flex flex-col">
        {pendingOps > 0 && (
          <div className="fixed bottom-20 sm:bottom-4 right-4 z-40 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#161a1d]/95 border border-[#2d343b] shadow-lg text-xs text-slate-200 anim-fade">
            <Spinner className="w-3.5 h-3.5 text-accent-400" />
            <span>Saving…</span>
          </div>
        )}
        <TasksToolbar
          currentView={currentView}
          onViewChange={setCurrentView}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          canCreate={canEdit}
          onOpenNewTask={() => {
            setEditingTask(null);
            setDefaultNewTaskStatus('todo');
            setIsTaskModalOpen(true);
          }}
        />
        <TeamPulse
          tasks={tasks}
          selected={personFilter}
          onSelect={setPersonFilter}
          onOpenTask={(t) => setPreviewTaskId(t.id)}
        />

        {/* Project Selector Bar & View Filter */}
        <div className="flex items-center justify-between gap-2 overflow-x-auto pb-2 scrollbar-none mb-2 -mx-3 px-3 sm:mx-0 sm:px-0">
          {/* Project Pills */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setSelectedProjectId(null)}
              className={`px-3 h-9 sm:h-7 rounded-lg text-[13px] sm:text-xs font-medium transition-colors ${
                selectedProjectId === null
                  ? 'bg-[#22272b] text-accent-400 border border-accent-500/50'
                  : 'bg-[#161a1d] border border-[#22272b] text-slate-400 hover:text-slate-200'
              }`}
            >
              All Projects ({tasks.length})
            </button>

            {projects.map((proj) => (
              <button
                key={proj.id}
                onClick={() =>
                  setSelectedProjectId(proj.id === selectedProjectId ? null : proj.id)
                }
                className={`flex items-center gap-1.5 px-3 h-9 sm:h-7 rounded-lg text-[13px] sm:text-xs font-medium border whitespace-nowrap transition-colors ${
                  selectedProjectId === proj.id
                    ? 'border-accent-500/60 bg-accent-950/30 text-white'
                    : 'border-[#22272b] bg-[#161a1d] text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: proj.color }} />
                <span>{proj.name}</span>
              </button>
            ))}

            <button
              onClick={() => setIsProjectModalOpen(true)}
              className="w-9 h-9 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg bg-[#161a1d] border border-[#22272b] text-slate-400 hover:text-white"
              title="Add Project"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* View Mode: Trello Kanban Board vs YouTrack List */}
        {initialLoading && tasks.length === 0 ? (
          <div className="flex gap-3 overflow-hidden pt-1 animate-pulse" aria-label="Loading tasks">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="w-[86vw] max-w-[340px] sm:max-w-none sm:flex-1 sm:min-w-[290px] bg-[#101214] border border-[#22272b] rounded-2xl p-3 space-y-2.5 shrink-0">
                <div className="h-4 w-24 rounded bg-[#1e2328]" />
                {Array.from({ length: 3 - (i % 2) }).map((__, j) => (
                  <div key={j} className="h-20 rounded-xl bg-[#161a1d] border border-[#22272b]" />
                ))}
              </div>
            ))}
          </div>
        ) : currentView === 'board' ? (
          <div className="flex-1 flex flex-col">
            <KanbanBoard
              tasks={filteredTasks}
              projects={projects}
              canCreate={canEdit}
              onTaskClick={(task) => setPreviewTaskId(task.id)}
              onOpenActions={(task) => setActionSheetTask(task)}
              onQuickAdd={handleQuickAdd}
              onReorderOrMove={handleReorderOrMove}
              onToggleTask={handleToggleTask}
            />
          </div>
        ) : (
          <div className="flex-1 space-y-2 max-w-4xl w-full mx-auto pt-2 pb-24 sm:pb-6">
            {filteredTasks.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-[#22272b] rounded-xl my-4">
                No issues match your current filters.
              </div>
            ) : (
              filteredTasks.map((task) => (
                <TaskItem
                  key={task.id}
                  task={task}
                  project={projects.find((p) => p.id === task.project_id)}
                  onToggle={handleToggleTask}
                  onEdit={(t) => setPreviewTaskId(t.id)}
                  onOpenActions={(t) => setActionSheetTask(t)}
                  onUpdateSubtasks={handleUpdateSubtasks}
                />
              ))
            )}
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <BottomNav
        currentView={currentView}
        onSelectView={setCurrentView}
        onOpenNewTask={() => {
          setEditingTask(null);
          setDefaultNewTaskStatus('todo');
          setIsTaskModalOpen(true);
        }}
        todayCount={todayCount}
      />

      <TaskDrawer
        task={tasks.find((t) => t.id === previewTaskId) || null}
        project={projects.find((p) => p.id === tasks.find((t) => t.id === previewTaskId)?.project_id)}
        onClose={() => setPreviewTaskId(null)}
        onEdit={(t) => {
          setPreviewTaskId(null);
          setEditingTask(t);
          setIsTaskModalOpen(true);
        }}
        onToggle={handleToggleTask}
        onMoveStatus={handleMoveStatus}
        onUpdateSubtasks={handleUpdateSubtasks}
        onTaskUpdated={async (t) => {
          const updated = tasks.map((x) => (x.id === t.id ? t : x));
          setTasks(updated);
          await saveLocalTasks(updated);
        }}
      />

      {/* Unclipped Action Sheet (fixes the triple dots dropdown bug!) */}
      <ActionSheet
        task={actionSheetTask}
        isOpen={Boolean(actionSheetTask)}
        onClose={() => setActionSheetTask(null)}
        onEdit={(t) => {
          setEditingTask(t);
          setIsTaskModalOpen(true);
        }}
        onDelete={handleDeleteTask}
        onToggleComplete={handleToggleTask}
        onMoveStatus={handleMoveStatus}
      />

      {/* Modals */}
      <TaskModal
        isOpen={isTaskModalOpen}
        onClose={() => {
          setIsTaskModalOpen(false);
          setEditingTask(null);
        }}
        onSave={handleSaveTask}
        onDelete={handleDeleteTask}
        initialTask={editingTask}
        projects={projects}
        defaultProjectId={selectedProjectId}
        defaultStatus={defaultNewTaskStatus}
      />

      <ProjectModal
        isOpen={isProjectModalOpen}
        onClose={() => setIsProjectModalOpen(false)}
        onSave={async (pData) => {
          if (navigator.onLine && getStoredToken()) {
            const newP = await api.createProject(pData);
            setProjects([...projects, newP]);
            await saveLocalProjects([...projects, newP]);
          } else {
            const localP: Project = {
              id: Date.now(),
              name: pData.name || 'New Project',
              color: pData.color || '#06b6d4',
              icon: 'folder',
            };
            setProjects([...projects, localP]);
            await saveLocalProjects([...projects, localP]);
          }
        }}
      />


    </div>
  );
};

