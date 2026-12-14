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
import { assigneeIds, compareColumnTasks } from '../lib/taskUtils';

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
  const [visibleCols, setVisibleCols] = useState<TaskStatus[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('wm_visible_cols') || 'null');
      if (Array.isArray(saved) && saved.length > 0) return saved;
    } catch {}
    return ['backlog', 'todo', 'in_progress', 'review', 'done'];
  });
  const [showStatusBar, setShowStatusBar] = useState<boolean>(() => {
    try {
      return localStorage.getItem('wm_show_status_bar') === '1';
    } catch {
      return false;
    }
  });
  const toggleVisibleCol = (col: TaskStatus) => {
    setVisibleCols((prev) => {
      const exists = prev.includes(col);
      if (exists && prev.length <= 1) return prev;
      const next = exists ? prev.filter((c) => c !== col) : (['backlog', 'todo', 'in_progress', 'review', 'done'] as TaskStatus[]).filter((c) => c === col || prev.includes(c));
      try { localStorage.setItem('wm_visible_cols', JSON.stringify(next)); } catch {}
      return next;
    });
  };
  const toggleStatusBar = () => {
    setShowStatusBar((prev) => {
      const next = !prev;
      try { localStorage.setItem('wm_show_status_bar', next ? '1' : '0'); } catch {}
      return next;
    });
  };
  const [pendingOps, setPendingOps] = useState(0);
  const pendingOpsRef = React.useRef(0);
  const localMutationSeqRef = React.useRef(0);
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
    pendingOpsRef.current += 1;
    setPendingOps((n) => n + 1);
    try {
      await fn();
    } finally {
      pendingOpsRef.current = Math.max(0, pendingOpsRef.current - 1);
      setPendingOps((n) => Math.max(0, n - 1));
    }
  };


  // Offline Sync (coalesced and guarded against racing with in-flight optimistic drags/mutations)
  const syncOfflineData = useCallback(async (force = false) => {
    if (!navigator.onLine || !getStoredToken()) return;
    if (syncInFlightRef.current || pendingOpsRef.current > 0) return;
    if (!force && Date.now() - lastSyncedAtRef.current < 20_000) return;
    syncInFlightRef.current = true;
    const startSeq = localMutationSeqRef.current;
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
        if (localMutationSeqRef.current === startSeq && pendingOpsRef.current === 0) {
          setTasks(res.tasks);
          setProjects(res.projects);
          writeCache('tasks:list', res.tasks, { fromFetch: true });
          writeCache('tasks:projects', res.projects, { fromFetch: true });
          await saveLocalTasks(res.tasks);
          await saveLocalProjects(res.projects);
        }
      } else {
        const [cloudTasks, cloudProjects] = await Promise.all([
          api.getTasks(),
          api.getProjects(),
        ]);
        // Never let an in-flight GET overwrite newer local card drags/edits
        if (localMutationSeqRef.current === startSeq && pendingOpsRef.current === 0) {
          setTasks(cloudTasks);
          setProjects(cloudProjects);
          writeCache('tasks:list', cloudTasks, { fromFetch: true });
          writeCache('tasks:projects', cloudProjects, { fromFetch: true });
          await saveLocalTasks(cloudTasks);
          await saveLocalProjects(cloudProjects);
        }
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
        const hasMemCache = readCache<Task[]>('tasks:list') !== undefined;
        if (!hasMemCache) {
          const [cachedTasks, cachedProjects] = await Promise.all([getLocalTasks(), getLocalProjects()]);
          if (localMutationSeqRef.current === 0) {
            if (cachedTasks.length > 0) {
              setTasks(cachedTasks);
              writeCache('tasks:list', cachedTasks, { fromFetch: true });
              setInitialLoading(false);
            }
            if (cachedProjects.length > 0) {
              setProjects(cachedProjects);
              writeCache('tasks:projects', cachedProjects, { fromFetch: true });
            }
          }
        }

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

  // Handle Drag & Drop between Trello columns or sequential column reordering
  const handleReorderOrMove = async (
    taskId: number,
    newStatus: TaskStatus,
    newIndex: number,
    insertBeforeTaskId?: number | null
  ) => {
    const prevTask = tasks.find((t) => t.id === taskId);
    if (!prevTask) return;
    const oldStatus = prevTask.status;

    const moved: Task = {
      ...prevTask,
      status: newStatus,
      is_completed: newStatus === 'done',
    };

    const destCol = tasks
      .filter((t) => t.status === newStatus && t.id !== taskId)
      .sort(compareColumnTasks);

    let insertAt = destCol.length;
    if (insertBeforeTaskId != null) {
      const idx = destCol.findIndex((t) => t.id === insertBeforeTaskId);
      insertAt = idx >= 0 ? idx : Math.min(newIndex, destCol.length);
    } else if (insertBeforeTaskId === undefined) {
      insertAt = Math.min(newIndex, destCol.length);
    }
    destCol.splice(insertAt, 0, moved);

    const patches = new Map<number, { status: TaskStatus; is_completed: boolean; order_index: number }>();
    destCol.forEach((t, i) => {
      const nextDone = newStatus === 'done';
      if (t.id === taskId || (t.order_index ?? 0) !== i || t.status !== newStatus || t.is_completed !== nextDone) {
        patches.set(t.id, { status: newStatus, is_completed: nextDone, order_index: i });
      }
    });

    if (oldStatus !== newStatus) {
      const srcCol = tasks
        .filter((t) => t.status === oldStatus && t.id !== taskId)
        .sort(compareColumnTasks);
      srcCol.forEach((t, i) => {
        if ((t.order_index ?? 0) !== i) {
          patches.set(t.id, { status: oldStatus, is_completed: oldStatus === 'done', order_index: i });
        }
      });
    }

    const changedItems = Array.from(patches.entries()).map(([id, p]) => ({ id, ...p }));
    if (changedItems.length === 0) return;

    const prevSnapshots = changedItems.map(({ id }) => {
      const orig = tasks.find((t) => t.id === id)!;
      return {
        id,
        status: orig.status,
        is_completed: orig.is_completed,
        order_index: orig.order_index ?? 0,
      };
    });

    localMutationSeqRef.current += 1;
    const updated = tasks.map((t) => {
      const p = patches.get(t.id);
      return p ? { ...t, ...p } : t;
    });

    setTasks(updated);
    writeCache('tasks:list', updated);
    await saveLocalTasks(updated);

    if (navigator.onLine && getStoredToken()) {
      await runBg(async () => {
        try {
          await api.reorderTasks(changedItems);
        } catch {
          for (const item of changedItems) {
            await enqueueOfflineAction('update', 'task', item);
          }
        }
      });
    } else {
      for (const item of changedItems) {
        await enqueueOfflineAction('update', 'task', item);
      }
    }

    pushUndo({
      label:
        prevTask.status !== newStatus
          ? `Moved "${prevTask.title}" to ${labelMap[newStatus]}`
          : `Reordered "${prevTask.title}"`,
      undo: async () => {
        const snapMap = new Map(prevSnapshots.map((s) => [s.id, s]));
        localMutationSeqRef.current += 1;
        setTasks((cur) => {
          const next = cur.map((t) => {
            const snap = snapMap.get(t.id);
            return snap ? { ...t, status: snap.status, is_completed: snap.is_completed, order_index: snap.order_index } : t;
          });
          writeCache('tasks:list', next);
          void saveLocalTasks(next);
          return next;
        });
        if (navigator.onLine && getStoredToken()) {
          await api.reorderTasks(prevSnapshots);
        }
      },
    });
  };

  // Toggle completion
  const handleToggleTask = async (taskId: number) => {
    localMutationSeqRef.current += 1;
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
    localMutationSeqRef.current += 1;
    const topOrder = Math.min(0, ...tasks.filter((t) => t.status === status).map((t) => t.order_index ?? 0)) - 1;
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
      order_index: topOrder,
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
      order_index: topOrder,
    };

    let activeId = tempId;
    pushUndo({
      label: `Added "${title}" to ${labelMap[status]}`,
      undo: async () => {
        localMutationSeqRef.current += 1;
        setTasks((cur) => {
          const next = cur.filter((t) => t.id !== activeId);
          writeCache('tasks:list', next);
          void saveLocalTasks(next);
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
            writeCache('tasks:list', replaced);
            void saveLocalTasks(replaced);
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
    localMutationSeqRef.current += 1;
    if (taskData.id) {
      const prevTask = tasks.find((t) => t.id === taskData.id);
      const updated = tasks.map((t) => (t.id === taskData.id ? { ...t, ...taskData } : t));
      setTasks(updated as Task[]);
      writeCache('tasks:list', updated as Task[]);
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
      const targetSt = taskData.status || 'todo';
      const topOrder = Math.min(0, ...tasks.filter((t) => t.status === targetSt).map((t) => t.order_index ?? 0)) - 1;
      const newTask: Task = {
        id: tempId,
        title: taskData.title || '',
        description: taskData.description,
        priority: taskData.priority || 'medium',
        status: targetSt,
        is_completed: targetSt === 'done',
        due_date: taskData.due_date,
        tags: taskData.tags,
        subtasks_json: taskData.subtasks_json || '[]',
        project_id: taskData.project_id || null,
        created_at: new Date().toISOString(),
        order_index: topOrder,
        _is_local_only: true,
      };

      const updated = [newTask, ...tasks];
      setTasks(updated);
      writeCache('tasks:list', updated);
      await saveLocalTasks(updated);

      let activeId = tempId;
      pushUndo({
        label: `Added "${newTask.title}" to ${labelMap[newTask.status]}`,
        undo: async () => {
          localMutationSeqRef.current += 1;
          setTasks((cur) => {
            const next = cur.filter((t) => t.id !== activeId);
            writeCache('tasks:list', next);
            void saveLocalTasks(next);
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
            const created = await api.createTask({ ...taskData, order_index: topOrder });
            activeId = created.id;
            setTasks((cur) => {
              const replaced = cur.map((t) => (t.id === tempId ? created : t));
              writeCache('tasks:list', replaced);
              void saveLocalTasks(replaced);
              return replaced;
            });
          } catch {
            await enqueueOfflineAction('create', 'task', { ...taskData, order_index: topOrder });
          }
        });
      } else {
        await enqueueOfflineAction('create', 'task', { ...taskData, order_index: topOrder });
      }
    }
  };

  // Delete task
  const handleDeleteTask = async (taskId: number) => {
    localMutationSeqRef.current += 1;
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
    localMutationSeqRef.current += 1;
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
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Main Board / List Workspace */}
      <main className="flex-1 min-h-0 w-full max-w-[1920px] mx-auto px-3 sm:px-6 pt-2 pb-[calc(3.8rem+env(safe-area-inset-bottom))] sm:pb-2 flex flex-col overflow-x-clip overflow-y-hidden">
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
          projects={projects}
          allTaskCount={tasks.length}
          selectedProjectId={selectedProjectId}
          onSelectProject={setSelectedProjectId}
          onNewProject={() => setIsProjectModalOpen(true)}
          visibleCols={visibleCols}
          onToggleCol={toggleVisibleCol}
          showStatusBar={showStatusBar}
          onToggleStatusBar={toggleStatusBar}
        />
        <TeamPulse
          tasks={tasks}
          selected={personFilter}
          onSelect={setPersonFilter}
          onOpenTask={(t) => setPreviewTaskId(t.id)}
        />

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
          <div className="flex-1 min-h-0 flex flex-col">
            <KanbanBoard
              tasks={filteredTasks}
              projects={projects}
              canCreate={canEdit}
              visibleStatuses={visibleCols}
              showStatusBar={showStatusBar}
              onTaskClick={(task) => setPreviewTaskId(task.id)}
              onOpenActions={(task) => setActionSheetTask(task)}
              onQuickAdd={handleQuickAdd}
              onReorderOrMove={handleReorderOrMove}
              onToggleTask={handleToggleTask}
            />
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto space-y-2 max-w-4xl w-full mx-auto pt-2 pb-6">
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

