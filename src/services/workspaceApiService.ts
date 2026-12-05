import {
  ActivityLogEntry,
  AppSettings,
  BaleIncomingMessage,
  BaleSendHistoryEntry,
  BaleSubscriber,
  CustomerLead,
  FieldDefinition,
  FieldPreset,
  Machine,
  MaintenanceReminder,
  StatusDefinition,
} from '../types';
import { authFetch, parseApiJson } from './authService';

export interface WorkspaceBootstrapResponse {
  machines: Machine[];
  fields: FieldDefinition[];
  presets: FieldPreset[];
  statuses: StatusDefinition[];
  customers: CustomerLead[];
  reminders: MaintenanceReminder[];
  baleSubscribers: BaleSubscriber[];
  baleMessages: BaleIncomingMessage[];
  baleSendHistory: BaleSendHistoryEntry[];
  activityLog: ActivityLogEntry[];
  settings: AppSettings;
  syncedAt: string;
}

export async function fetchWorkspaceBootstrapApi(): Promise<WorkspaceBootstrapResponse> {
  const res = await authFetch('/api/workspace/bootstrap');
  return parseApiJson<WorkspaceBootstrapResponse>(res);
}

export async function syncFullSnapshotApi(snapshot: {
  machines?: Machine[];
  fields?: FieldDefinition[];
  presets?: FieldPreset[];
  statuses?: StatusDefinition[];
  customers?: CustomerLead[];
  reminders?: MaintenanceReminder[];
  baleSubscribers?: BaleSubscriber[];
  baleMessages?: BaleIncomingMessage[];
  baleSendHistory?: BaleSendHistoryEntry[];
  activityLog?: ActivityLogEntry[];
  settings?: AppSettings;
}): Promise<void> {
  const res = await authFetch('/api/workspace/sync-snapshot', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(snapshot),
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function createMachineApi(machine: Machine): Promise<Machine> {
  const res = await authFetch('/api/workspace/machines', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ machine }),
  });
  const data = await parseApiJson<{ ok: boolean; machine: Machine }>(res);
  return data.machine;
}

export async function updateMachineApi(machine: Machine): Promise<Machine> {
  const res = await authFetch(`/api/workspace/machines/${encodeURIComponent(machine.id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ machine }),
  });
  const data = await parseApiJson<{ ok: boolean; machine: Machine }>(res);
  return data.machine;
}

export async function deleteMachineApi(id: string): Promise<void> {
  const res = await authFetch(`/api/workspace/machines/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function createCustomerApi(customer: CustomerLead): Promise<void> {
  const res = await authFetch('/api/workspace/customers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customer }),
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function updateCustomerApi(customer: CustomerLead): Promise<void> {
  const res = await authFetch(`/api/workspace/customers/${encodeURIComponent(customer.id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customer }),
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function deleteCustomerApi(id: string): Promise<void> {
  const res = await authFetch(`/api/workspace/customers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function createReminderApi(reminder: MaintenanceReminder): Promise<void> {
  const res = await authFetch('/api/workspace/reminders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reminder }),
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function updateReminderApi(reminder: MaintenanceReminder): Promise<void> {
  const res = await authFetch(`/api/workspace/reminders/${encodeURIComponent(reminder.id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reminder }),
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function deleteReminderApi(id: string): Promise<void> {
  const res = await authFetch(`/api/workspace/reminders/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function upsertBaleSubscribersBatchApi(subscribers: BaleSubscriber[]): Promise<void> {
  if (subscribers.length === 0) return;
  const res = await authFetch('/api/workspace/bale-subscribers/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscribers }),
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function deleteBaleSubscriberApi(id: string): Promise<void> {
  const res = await authFetch(`/api/workspace/bale-subscribers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function upsertBaleMessagesBatchApi(messages: BaleIncomingMessage[]): Promise<void> {
  if (messages.length === 0) return;
  const res = await authFetch('/api/workspace/bale-messages/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages }),
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function deleteBaleMessageApi(id: string): Promise<void> {
  const res = await authFetch(`/api/workspace/bale-messages/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function createBaleSendHistoryApi(entry: BaleSendHistoryEntry): Promise<void> {
  const res = await authFetch('/api/workspace/bale-history', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entry }),
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function updateBaleSendHistoryApi(entry: BaleSendHistoryEntry): Promise<void> {
  const res = await authFetch(`/api/workspace/bale-history/${encodeURIComponent(entry.id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entry }),
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function deleteBaleSendHistoryApi(id: string): Promise<void> {
  const res = await authFetch(`/api/workspace/bale-history/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function updateWorkspaceSchemaApi(payload: {
  fields?: FieldDefinition[];
  presets?: FieldPreset[];
  statuses?: StatusDefinition[];
}): Promise<void> {
  const res = await authFetch('/api/workspace/schema', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function updateWorkspaceSettingsApi(settings: AppSettings): Promise<void> {
  const res = await authFetch('/api/workspace/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ settings }),
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function logActivityApi(entry: ActivityLogEntry): Promise<void> {
  const res = await authFetch('/api/workspace/activity', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entry }),
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function fetchPublicMachineApi(params: {
  share?: string | null;
  qr?: string | null;
}): Promise<{
  machine: Machine;
  fields: FieldDefinition[];
  statuses: StatusDefinition[];
  settings: AppSettings;
}> {
  const qs = new URLSearchParams();
  if (params.share) qs.set('share', params.share);
  if (params.qr) qs.set('qr', params.qr);
  const res = await fetch(`/api/public/machine?${qs.toString()}`);
  return parseApiJson<{
    machine: Machine;
    fields: FieldDefinition[];
    statuses: StatusDefinition[];
    settings: AppSettings;
  }>(res);
}

export function subscribeWorkspaceLiveStream(
  onChanged: (reason: string) => void,
  onRevoked: () => void
): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => undefined;
  }
  const es = new EventSource('/api/workspace/stream', { withCredentials: true });
  const handleChanged = (evt: MessageEvent<string>) => {
    try {
      const parsed = JSON.parse(evt.data) as { reason?: string };
      onChanged(parsed?.reason || 'updated');
    } catch {
      onChanged('updated');
    }
  };
  const handleRevoked = () => {
    onRevoked();
  };
  es.addEventListener('workspace_changed', handleChanged as EventListener);
  es.addEventListener('auth_revoked', handleRevoked as EventListener);
  return () => {
    es.removeEventListener('workspace_changed', handleChanged as EventListener);
    es.removeEventListener('auth_revoked', handleRevoked as EventListener);
    es.close();
  };
}
