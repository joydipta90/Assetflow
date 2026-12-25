import { prisma } from '../../db/prisma';

const SETTINGS_CACHE_TTL_MS = 10_000;
let cache: { data: Record<string, unknown>; expiresAt: number } | null = null;

export function invalidateSettingsCache(): void {
  cache = null;
}

function parseSettingValue(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export async function getAllSettings(): Promise<Record<string, unknown>> {
  if (cache && cache.expiresAt > Date.now()) {
    return cache.data;
  }
  const rows = await prisma.appSetting.findMany();
  const map: Record<string, unknown> = {};
  for (const row of rows) {
    map[row.key] = parseSettingValue(row.value);
  }
  cache = { data: map, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS };
  return map;
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const all = await getAllSettings();
  if (key in all && all[key] !== undefined && all[key] !== null) {
    return all[key] as T;
  }
  return fallback;
}

export async function updateSettings(
  updates: Record<string, unknown>,
  updatedById?: string
): Promise<Record<string, unknown>> {
  const entries = Object.entries(updates);
  await prisma.$transaction(
    entries.map(([key, value]) =>
      prisma.appSetting.upsert({
        where: { key },
        update: { value: JSON.stringify(value), updatedById },
        create: { key, value: JSON.stringify(value), category: 'general', updatedById },
      })
    )
  );
  invalidateSettingsCache();
  return getAllSettings();
}

export interface MessagingPolicy {
  employeeToEmployee: boolean;
  tlToTl: boolean;
  tlToAdmin: boolean;
  userToAdmin: boolean;
  userToTl: boolean;
  groupConversations: boolean;
  attachmentsEnabled: boolean;
  maxAttachmentMb: number;
}

export async function getMessagingPolicy(): Promise<MessagingPolicy> {
  const s = await getAllSettings();
  return {
    employeeToEmployee: Boolean(s.msg_employee_to_employee ?? false),
    tlToTl: Boolean(s.msg_tl_to_tl ?? true),
    tlToAdmin: Boolean(s.msg_tl_to_admin ?? true),
    userToAdmin: Boolean(s.msg_user_to_admin ?? true),
    userToTl: Boolean(s.msg_user_to_tl ?? true),
    groupConversations: Boolean(s.msg_group_conversations ?? true),
    attachmentsEnabled: Boolean(s.msg_attachments_enabled ?? true),
    maxAttachmentMb: Math.max(1, Number(s.msg_max_attachment_mb ?? 10)),
  };
}
