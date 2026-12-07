import type {
  AccessDashboard,
  AccessDataset,
  AccessOverview,
  AccessRlsRule,
  AccessRole,
  AccessUser,
  UserDataScope,
} from './types';

export interface DataScopeBadge {
  label: string;
  color: string;
  detail: string;
}

export function formatDataScopeBadge(
  scope?: UserDataScope | null,
): DataScopeBadge {
  if (!scope || !scope.is_active) {
    return {
      label: '未授权（默认拒绝）',
      color: 'default',
      detail: '未配置销服数据范围，访问利润/BSR/BASE 看板将返回空集',
    };
  }
  switch (scope.scope_mode) {
    case 'ALL':
      return {
        label: '全公司 (ALL)',
        color: 'gold',
        detail: '可见全公司全部店铺与品线数据',
      };
    case 'SHOP_STAFF':
      return {
        label: `按 shop_staff (${scope.effective_count} 店)`,
        color: 'blue',
        detail: `沿用现有 shop_staff 店铺授权，当前生效 ${scope.effective_count} 家店铺`,
      };
    case 'DEPT': {
      const depts = scope.scope_values.join('、') || '未选部门';
      return {
        label: `按部门：${depts} (${scope.effective_count} 店)`,
        color: 'cyan',
        detail: `按部门映射展开：${depts}，当前生效 ${scope.effective_count} 家店铺`,
      };
    }
    case 'ERP_LT':
      return {
        label: `按 ERP 品线 (${scope.effective_count} 条)`,
        color: 'purple',
        detail: `按 asin_sku_mapping 负责人动态授权，当前生效 ${scope.effective_count} 条店铺品线`,
      };
    case 'SHOP_LIST':
      return {
        label: `指定店铺 (${scope.effective_count} 店)`,
        color: 'geekblue',
        detail: `手工白名单店铺，当前生效 ${scope.effective_count} 家店铺`,
      };
    default:
      return {
        label: scope.scope_mode,
        color: 'default',
        detail: '',
      };
  }
}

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

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback to execCommand below for restricted/non-HTTPS contexts
    }
  }
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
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
      if (overview.dashboard_rbac_enabled && dash.role_ids.length > 0) {
        const matchedRoles = dash.role_ids
          .filter(rid => userRoleIdSet.has(rid))
          .map(rid => roleMap.get(rid)?.name)
          .filter((name): name is string => Boolean(name));
        if (matchedRoles.length === 0) {
          return {
            dashboard: dash,
            status: 'none',
            grantedDatasets: 0,
            totalDatasets: total,
            grantingRoles: [],
          };
        }
        return {
          dashboard: dash,
          status: 'full',
          grantedDatasets: total,
          totalDatasets: total,
          grantingRoles: matchedRoles.map(rn => `${rn}（看板包）`),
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
