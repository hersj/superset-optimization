export interface RoleSummary {
  id: number;
  name: string;
}

export interface AccessUser {
  id: number;
  username: string;
  first_name: string;
  last_name: string;
  email: string;
  active: boolean;
  role_ids: number[];
  roles: RoleSummary[];
  login_count: number;
  last_login: string | null;
}

export interface AccessRole {
  id: number;
  name: string;
  is_system: boolean;
  user_ids: number[];
  database_ids: number[];
  dataset_ids: number[];
  dashboard_ids: number[];
  rls_ids: number[];
  all_datasource_access: boolean;
  perm_count: number;
}

export interface AccessDatabase {
  id: number;
  database_name: string;
  perm: string;
}

export interface AccessDataset {
  id: number;
  table_name: string;
  schema: string;
  database_id: number;
  database_name: string;
  perm: string;
}

export interface AccessDashboard {
  id: number;
  dashboard_title: string;
  slug: string;
  published: boolean;
  dataset_ids: number[];
  role_ids: number[];
}

export interface AccessRlsRule {
  id: number;
  name: string;
  description: string;
  filter_type: 'Regular' | 'Base' | string;
  group_key: string;
  clause: string;
  role_ids: number[];
  table_ids: number[];
}

export type DataScopeMode =
  | 'NONE'
  | 'ALL'
  | 'SHOP_STAFF'
  | 'DEPT'
  | 'ERP_LT'
  | 'SHOP_LIST';

export interface UserDataScope {
  username: string;
  scope_mode: Exclude<DataScopeMode, 'NONE'>;
  scope_values: string[];
  is_active: boolean;
  note: string;
  effective_count: number;
  updated_at: string | null;
}

export interface DataScopeShopOption {
  shop_id: string;
  shop_name: string;
  department_label: string;
}

export interface DataScopeOptions {
  departments: string[];
  shops: DataScopeShopOption[];
}

export interface AccessOverview {
  current_user_id: number;
  default_role: string;
  dashboard_rbac_enabled: boolean;
  users: AccessUser[];
  roles: AccessRole[];
  databases: AccessDatabase[];
  datasets: AccessDataset[];
  dashboards: AccessDashboard[];
  rls: AccessRlsRule[];
  data_scopes?: Record<string, UserDataScope>;
  data_scope_options?: DataScopeOptions;
}

export type AccessControlTab = 'users' | 'roles' | 'rls' | 'diagnostics';
