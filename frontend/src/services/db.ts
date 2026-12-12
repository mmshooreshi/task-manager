import { openDB, DBSchema } from 'idb';
import { Task, Project } from '../types';

interface WandosDB extends DBSchema {
  tasks: {
    key: number;
    value: Task;
  };
  projects: {
    key: number;
    value: Project;
  };
  sync_queue: {
    key: number;
    value: {
      action: 'create' | 'update' | 'delete';
      entity: 'task' | 'project';
      data: any;
      timestamp: number;
    };
    autoIncrement: true;
  };
}

const DB_NAME = 'wandos-tasks-db';
const DB_VERSION = 1;

export async function getDB() {
  return openDB<WandosDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('tasks')) {
        db.createObjectStore('tasks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('projects')) {
        db.createObjectStore('projects', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('sync_queue')) {
        db.createObjectStore('sync_queue', { autoIncrement: true });
      }
    },
  });
}

export async function saveLocalTasks(tasks: Task[]) {
  const db = await getDB();
  const tx = db.transaction('tasks', 'readwrite');
  await tx.objectStore('tasks').clear();
  for (const t of tasks) {
    await tx.objectStore('tasks').put(t);
  }
  await tx.done;
}

export async function getLocalTasks(): Promise<Task[]> {
  const db = await getDB();
  return db.getAll('tasks');
}

export async function saveLocalProjects(projects: Project[]) {
  const db = await getDB();
  const tx = db.transaction('projects', 'readwrite');
  await tx.objectStore('projects').clear();
  for (const p of projects) {
    await tx.objectStore('projects').put(p);
  }
  await tx.done;
}

export async function getLocalProjects(): Promise<Project[]> {
  const db = await getDB();
  return db.getAll('projects');
}

export async function enqueueOfflineAction(action: 'create' | 'update' | 'delete', entity: 'task' | 'project', data: any) {
  const db = await getDB();
  await db.add('sync_queue', {
    action,
    entity,
    data,
    timestamp: Date.now(),
  });
}

export async function getPendingSyncQueue() {
  const db = await getDB();
  return db.getAll('sync_queue');
}

export async function clearPendingSyncQueue() {
  const db = await getDB();
  await db.clear('sync_queue');
}

/** Wipe the offline cache (on sign-out, so the next person doesn't see it). */
export async function clearLocalData() {
  const db = await getDB();
  await Promise.all([db.clear('tasks'), db.clear('projects'), db.clear('sync_queue')]);
}
