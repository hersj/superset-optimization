import type {
  AccessDashboard,
  AccessDataset,
  AccessOverview,
  AccessRlsRule,
  AccessRole,
  AccessUser,
} from './types';

export function splitChineseName(raw: string): {
  lastName: string;
  firstName: string;
} {
  const clean = (raw || '').trim();
  if (/^[\u4e00-\u9fff]{2,4}$/.test(clean)) {
    return { lastName: clean.slice(0, 1), firstName: clean.slice(1) };
  }
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return { lastName: parts[0], firstName: parts.slice(1).join(' ') };
  }
  return { lastName: clean, firstName: clean };
}

export function generateRandomPassword(length = 12): string {
  const chars =
    'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const arr = new Uint32Array(length);
  window.crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < arr.length; i += 1) {
    out += chars[arr[i] % chars.length];
  }
  return out;
}

export function getUserDisplayName(user: AccessUser): string {
  const full = `${user.last_name || ''}${user.first_name || ''}`.trim();
  return full || user.username;
}

export interface EffectiveDashboardAccess {
  dashboard: AccessDashboard;
  status: 'full' | 'partial' | 'none';
  grantedDatasets: number;
  totalDatasets: number;
  grantingRoles: string[];
}

export interface EffectiveUserPermissions {
  isAdmin: boolean;
  hasAllDataAccess: boolean;
  roles: AccessRole[];
  accessibleDatabaseIds: Set<number>;
  accessibleDatasetIds: Set<number>;
  accessibleDatasets: AccessDataset[];
  dashboardAccess: EffectiveDashboardAccess[];
  effectiveRls: AccessRlsRule[];
}

export function computeUserEffectivePermissions(
  user: AccessUser,
  overview: AccessOverview,
): EffectiveUserPermissions {
  const roleMap = new Map(overview.roles.map(r => [r.id, r]));
  const userRoles = user.role_ids
    .map(id => roleMap.get(id))
    .filter((r): r is AccessRole => Boolean(r));

  const isAdmin = userRoles.some(r => r.name === 'Admin');
  const hasAllDataAccess =
    isAdmin || userRoles.some(r => r.all_datasource_access);

  const accessibleDatabaseIds = new Set<number>();
  const accessibleDatasetIds = new Set<number>();
  const datasetGrantRoles = new Map<number, Set<string>>();

  if (hasAllDataAccess) {
    overview.databases.forEach(db => accessibleDatabaseIds.add(db.id));
    overview.datasets.forEach(ds => accessibleDatasetIds.add(ds.id));
  } else {
    userRoles.forEach(role => {
      role.database_ids.forEach(dbId => accessibleDatabaseIds.add(dbId));
      role.dataset_ids.forEach(dsId => {
        accessibleDatasetIds.add(dsId);
        if (!datasetGrantRoles.has(dsId)) {
          datasetGrantRoles.set(dsId, new Set());
        }
        datasetGrantRoles.get(dsId)!.add(role.name);
      });
    });

    overview.datasets.forEach(ds => {
      if (accessibleDatabaseIds.has(ds.database_id)) {
        accessibleDatasetIds.add(ds.id);
        userRoles.forEach(role => {
          if (role.database_ids.includes(ds.database_id)) {
            if (!datasetGrantRoles.has(ds.id)) {
              datasetGrantRoles.set(ds.id, new Set());
            }
            datasetGrantRoles.get(ds.id)!.add(`${role.name}(整库)`);
          }
        });
      }
    });
  }

  const accessibleDatasets = overview.datasets.filter(ds =>
    accessibleDatasetIds.has(ds.id),
  );

  const userRoleIdSet = new Set(user.role_ids);
  const dashboardAccess: EffectiveDashboardAccess[] = overview.dashboards.map(
    dash => {
      const total = dash.dataset_ids.length;
      if (hasAllDataAccess) {
        return {
          dashboard: dash,
          status: 'full',
          grantedDatasets: total,
          totalDatasets: total,
          grantingRoles: isAdmin ? ['Admin'] : ['全量数据权限'],
        };
      }
      if (
        overview.dashboard_rbac_enabled &&
        dash.role_ids.length > 0 &&
        !dash.role_ids.some(rid => userRoleIdSet.has(rid))
      ) {
        return {
          dashboard: dash,
          status: 'none',
          grantedDatasets: 0,
          totalDatasets: total,
          grantingRoles: [],
        };
      }
      let granted = 0;
      const roleSet = new Set<string>();
      dash.dataset_ids.forEach(dsId => {
        if (accessibleDatasetIds.has(dsId)) {
          granted += 1;
          datasetGrantRoles.get(dsId)?.forEach(rn => roleSet.add(rn));
        }
      });
      let status: 'full' | 'partial' | 'none' = 'none';
      if (total > 0 && granted === total) status = 'full';
      else if (granted > 0) status = 'partial';
      return {
        dashboard: dash,
        status,
        grantedDatasets: granted,
        totalDatasets: total,
        grantingRoles: Array.from(roleSet),
      };
    },
  );

  const effectiveRls = overview.rls.filter(rule => {
    if (rule.filter_type === 'Base') {
      return !rule.role_ids.some(rid => userRoleIdSet.has(rid));
    }
    return rule.role_ids.some(rid => userRoleIdSet.has(rid));
  });

  return {
    isAdmin,
    hasAllDataAccess,
    roles: userRoles,
    accessibleDatabaseIds,
    accessibleDatasetIds,
    accessibleDatasets,
    dashboardAccess,
    effectiveRls,
  };
}
