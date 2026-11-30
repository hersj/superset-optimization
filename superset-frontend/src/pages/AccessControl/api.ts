import { SupersetClient, getClientErrorObject } from '@superset-ui/core';
import type { AccessOverview, AccessUser, DataScopeMode } from './types';

export interface DataScopePayload {
  scope_mode: DataScopeMode;
  scope_values?: string[];
  is_active?: boolean;
  note?: string;
}

export async function extractApiError(err: unknown, fallback: string): Promise<string> {
  try {
    const parsed = await getClientErrorObject(err);
    if (parsed?.error) return String(parsed.error);
    if (parsed?.message) return String(parsed.message);
  } catch {
    // ignore parse failure
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export async function fetchAccessOverview(): Promise<AccessOverview> {
  const { json } = await SupersetClient.get({
    endpoint: '/access-control/api/overview',
  });
  return json as AccessOverview;
}

export async function createAccessUser(payload: {
  username: string;
  display_name: string;
  last_name: string;
  first_name: string;
  email: string;
  password: string;
  active: boolean;
  role_ids: number[];
  data_scope?: DataScopePayload;
}): Promise<{ ok: boolean; user: AccessUser }> {
  const { json } = await SupersetClient.post({
    endpoint: '/access-control/api/users',
    jsonPayload: payload,
  });
  return json as { ok: boolean; user: AccessUser };
}

export async function updateAccessUser(
  userId: number,
  payload: {
    role_ids?: number[];
    active?: boolean;
    first_name?: string;
    last_name?: string;
    email?: string;
    data_scope?: DataScopePayload;
  },
): Promise<{ ok: boolean; user: AccessUser }> {
  const { json } = await SupersetClient.request({
    endpoint: `/access-control/api/users/${userId}`,
    method: 'PATCH',
    jsonPayload: payload,
  });
  return json as { ok: boolean; user: AccessUser };
}

export async function resetAccessUserPassword(
  userId: number,
  password: string,
): Promise<{ ok: boolean; username: string }> {
  const { json } = await SupersetClient.post({
    endpoint: `/access-control/api/users/${userId}/reset-password`,
    jsonPayload: { password },
  });
  return json as { ok: boolean; username: string };
}

export async function createAccessRole(payload: {
  name: string;
  clone_from_role_id?: number | null;
}): Promise<{ ok: boolean; role: { id: number; name: string } }> {
  const { json } = await SupersetClient.post({
    endpoint: '/access-control/api/roles',
    jsonPayload: payload,
  });
  return json as { ok: boolean; role: { id: number; name: string } };
}

export async function updateAccessRole(
  roleId: number,
  payload: {
    name?: string;
    user_ids?: number[];
    database_ids?: number[];
    dataset_ids?: number[];
    dashboard_ids?: number[];
  },
): Promise<{ ok: boolean; role: { id: number; name: string } }> {
  const { json } = await SupersetClient.request({
    endpoint: `/access-control/api/roles/${roleId}`,
    method: 'PATCH',
    jsonPayload: payload,
  });
  return json as { ok: boolean; role: { id: number; name: string } };
}

export async function deleteAccessRole(
  roleId: number,
  force = false,
): Promise<{ ok: boolean }> {
  const { json } = await SupersetClient.delete({
    endpoint: `/access-control/api/roles/${roleId}${force ? '?force=1' : ''}`,
  });
  return json as { ok: boolean };
}

export async function createRlsRule(payload: {
  name: string;
  filter_type: string;
  group_key: string;
  clause: string;
  description: string;
  role_ids: number[];
  table_ids: number[];
}): Promise<{ ok: boolean; id: number }> {
  const { json } = await SupersetClient.post({
    endpoint: '/access-control/api/rls',
    jsonPayload: payload,
  });
  return json as { ok: boolean; id: number };
}

export async function updateRlsRule(
  rlsId: number,
  payload: {
    name?: string;
    filter_type?: string;
    group_key?: string;
    clause?: string;
    description?: string;
    role_ids?: number[];
    table_ids?: number[];
  },
): Promise<{ ok: boolean; id: number }> {
  const { json } = await SupersetClient.request({
    endpoint: `/access-control/api/rls/${rlsId}`,
    method: 'PATCH',
    jsonPayload: payload,
  });
  return json as { ok: boolean; id: number };
}

export async function deleteRlsRule(rlsId: number): Promise<{ ok: boolean }> {
  const { json } = await SupersetClient.delete({
    endpoint: `/access-control/api/rls/${rlsId}`,
  });
  return json as { ok: boolean };
}
