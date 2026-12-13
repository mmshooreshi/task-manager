import { useEffect, useState } from 'react';
import { api } from '../services/api';

export interface PushPrefs {
  enabled: boolean;
  notifyPrintEvents: boolean;
  notifyEveryLayer: boolean;
  notifyTasks: boolean;
}

const STORAGE_KEY = 'wandos_push_prefs_v1';
const DEFAULT_PREFS: PushPrefs = {
  enabled: false,
  notifyPrintEvents: true,
  notifyEveryLayer: false,
  notifyTasks: true,
};

function loadPrefs(): PushPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

let statePrefs: PushPrefs = loadPrefs();
let activeEndpoint: string | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

function savePrefs(next: PushPrefs) {
  statePrefs = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {}
  emit();
}

export function getPushPrefs(): PushPrefs {
  return statePrefs;
}

export function hasWebPushEndpoint(): boolean {
  return Boolean(activeEndpoint);
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function showLocalNotification(title: string, body: string, tag = 'wandos-local'): Promise<boolean> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(title, {
          body,
          icon: '/icon.svg',
          badge: '/icon.svg',
          tag,
          renotify: true,
        } as NotificationOptions);
        return true;
      }
    }
    new Notification(title, { body, icon: '/icon.svg', tag });
    return true;
  } catch {
    return false;
  }
}

export async function syncExistingPushSubscription(): Promise<void> {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      activeEndpoint = sub.endpoint;
      if (!statePrefs.enabled) {
        savePrefs({ ...statePrefs, enabled: true });
      }
    }
  } catch {}
}

export async function enablePushNotifications(): Promise<{ ok: boolean; mode: 'webpush' | 'local' | 'blocked'; message?: string }> {
  if (typeof Notification === 'undefined') {
    return { ok: false, mode: 'blocked', message: 'Notifications are not supported in this browser.' };
  }
  const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (perm !== 'granted') {
    savePrefs({ ...statePrefs, enabled: false });
    return { ok: false, mode: 'blocked', message: 'Notification permission was denied.' };
  }

  // Try full background Web Push via Service Worker + VAPID
  try {
    if ('serviceWorker' in navigator && 'PushManager' in window) {
      const reg = await navigator.serviceWorker.ready;
      const { public_key } = await api.push.vapidKey();
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(public_key),
        });
      }
      const rawJson = sub.toJSON();
      if (rawJson.endpoint && rawJson.keys?.p256dh && rawJson.keys?.auth) {
        await api.push.subscribe({
          endpoint: rawJson.endpoint,
          keys: { p256dh: rawJson.keys.p256dh, auth: rawJson.keys.auth },
          notify_print_events: statePrefs.notifyPrintEvents,
          notify_every_layer: statePrefs.notifyEveryLayer,
          notify_tasks: statePrefs.notifyTasks,
        });
        activeEndpoint = rawJson.endpoint;
        savePrefs({ ...statePrefs, enabled: true });
        return { ok: true, mode: 'webpush' };
      }
    }
  } catch {
    // Fallback to foreground/SW local notifications (e.g. HTTP LAN origin)
  }

  savePrefs({ ...statePrefs, enabled: true });
  return { ok: true, mode: 'local', message: 'Enabled in foreground mode (HTTPS required for closed-app Web Push).' };
}

export async function disablePushNotifications(): Promise<void> {
  try {
    if ('serviceWorker' in navigator && 'PushManager' in window) {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const ep = sub.endpoint;
        await sub.unsubscribe().catch(() => {});
        await api.push.unsubscribe(ep).catch(() => {});
      }
    } else if (activeEndpoint) {
      await api.push.unsubscribe(activeEndpoint).catch(() => {});
    }
  } finally {
    activeEndpoint = null;
    savePrefs({ ...statePrefs, enabled: false });
  }
}

export async function updatePushPrefs(patch: Partial<Omit<PushPrefs, 'enabled'>>): Promise<void> {
  const next: PushPrefs = { ...statePrefs, ...patch };
  savePrefs(next);
  try {
    await api.push.updatePrefs({
      endpoint: activeEndpoint ?? undefined,
      notify_print_events: next.notifyPrintEvents,
      notify_every_layer: next.notifyEveryLayer,
      notify_tasks: next.notifyTasks,
    });
  } catch {}
}

export async function triggerTestPush(layer = false): Promise<{ sent: number; localShown: boolean; layer?: number }> {
  let sent = 0;
  let layerNum: number | undefined;
  try {
    if (layer) {
      const res = await api.push.testLayer();
      sent = res.sent;
      layerNum = res.layer;
    } else {
      const res = await api.push.test();
      sent = res.sent;
    }
  } catch {}

  let localShown = false;
  if (sent === 0) {
    const n = layerNum ?? Math.floor(Math.random() * 60) + 1;
    localShown = layer
      ? await showLocalNotification(`🧱 Layer ${n}/120 · Test Printer`, 'Test calibration cube · 220°C', `wandos-layer-test-${n}`)
      : await showLocalNotification('🔔 WANDOS Notifications Ready', 'Test notification delivered cleanly.', 'wandos-test');
  }
  return { sent, localShown, layer: layerNum };
}

export function usePushNotifications() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const fn = () => setTick((n) => n + 1);
    listeners.add(fn);
    void syncExistingPushSubscription();
    return () => {
      listeners.delete(fn);
    };
  }, []);

  return {
    prefs: statePrefs,
    hasEndpoint: Boolean(activeEndpoint),
    enable: enablePushNotifications,
    disable: disablePushNotifications,
    update: updatePushPrefs,
    test: triggerTestPush,
  };
}
