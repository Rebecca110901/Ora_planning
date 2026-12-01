/** Varianta nativă: notificările vin în etapa aplicației native (expo-notifications). */
import type { PlannedNotification } from '@/domain/notifications';

export type PushStatus = 'unsupported' | 'needs_install' | 'denied' | 'off' | 'on' | 'not_configured';
export function pushStatus(): PushStatus {
  return 'unsupported';
}
export async function registerServiceWorker() {}
export async function enablePush(): Promise<PushStatus> {
  return 'unsupported';
}
export async function disablePush() {}
export async function syncSchedule(_items: PlannedNotification[]): Promise<boolean> {
  return false;
}
export function pushEnabledLocally() {
  return false;
}
