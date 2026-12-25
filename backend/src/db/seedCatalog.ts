import { prisma } from './prisma';

export const ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  ADMIN: 'ADMIN',
  SUPERVISOR: 'SUPERVISOR',
  EMPLOYEE: 'EMPLOYEE',
} as const;

export type RoleName = (typeof ROLES)[keyof typeof ROLES];

export const PERMISSION_CATALOG: Array<{ key: string; module: string; description: string }> = [
  // Users & RBAC
  { key: 'users.view', module: 'users', description: 'View user directory' },
  { key: 'users.create', module: 'users', description: 'Create new users' },
  { key: 'users.edit', module: 'users', description: 'Edit user profiles and assignments' },
  { key: 'users.delete', module: 'users', description: 'Deactivate or delete users' },
  { key: 'users.reset_password', module: 'users', description: 'Reset user passwords' },
  { key: 'users.manage_roles', module: 'users', description: 'Change user roles and admin permissions' },
  { key: 'admins.manage', module: 'users', description: 'Create and manage Administrator accounts' },
  { key: 'supervisors.manage_scopes', module: 'users', description: 'Configure supervisor monitoring scopes' },

  // Organization
  { key: 'org.view', module: 'organization', description: 'View departments, teams, and locations' },
  { key: 'org.manage', module: 'organization', description: 'Create and edit departments, teams, and locations' },
  { key: 'org.settings', module: 'organization', description: 'Modify organization branding and settings' },

  // Assets
  { key: 'assets.view', module: 'assets', description: 'View asset inventory' },
  { key: 'assets.create', module: 'assets', description: 'Add new assets' },
  { key: 'assets.edit', module: 'assets', description: 'Edit asset details and statuses' },
  { key: 'assets.delete', module: 'assets', description: 'Retire or delete assets' },
  { key: 'assets.categories_manage', module: 'assets', description: 'Manage asset categories' },
  { key: 'assets.assign', module: 'assets', description: 'Assign, reassign, and confirm asset handovers/returns' },
  { key: 'assets.maintenance', module: 'assets', description: 'Manage asset maintenance records' },

  // Requests
  { key: 'requests.view_own', module: 'requests', description: 'View own asset requests' },
  { key: 'requests.view_team', module: 'requests', description: 'View asset requests in monitoring scope' },
  { key: 'requests.view_all', module: 'requests', description: 'View all asset requests' },
  { key: 'requests.create', module: 'requests', description: 'Submit asset and reassignment requests' },
  { key: 'requests.approve_supervisor', module: 'requests', description: 'Approve or reject requests as Supervisor' },
  { key: 'requests.approve_admin', module: 'requests', description: 'Approve, reject, and fulfill requests as Admin' },

  // Monitoring & Deployments
  { key: 'deployments.view_own', module: 'deployments', description: 'View own deployment history' },
  { key: 'deployments.view_scope', module: 'deployments', description: 'Monitor deployments within assigned scope' },
  { key: 'deployments.view_all', module: 'deployments', description: 'View all asset deployments and histories' },

  // Messaging
  { key: 'messaging.use', module: 'messaging', description: 'Use internal messaging' },
  { key: 'messaging.manage_policy', module: 'messaging', description: 'Configure messaging permissions policy' },

  // Reports & Audit
  { key: 'reports.view', module: 'reports', description: 'View and export reports' },
  { key: 'audit.view', module: 'audit', description: 'View system audit logs' },

  // System
  { key: 'system.settings', module: 'system', description: 'Manage application configuration' },
  { key: 'system.backup', module: 'system', description: 'Create and manage database backups' },
  { key: 'system.retention', module: 'system', description: 'Manage data retention policies' },
];

const ROLE_DEFAULT_PERMISSIONS: Record<RoleName, string[]> = {
  SUPER_ADMIN: PERMISSION_CATALOG.map((p) => p.key),
  ADMIN: [
    'users.view',
    'users.create',
    'users.edit',
    'users.delete',
    'users.reset_password',
    'supervisors.manage_scopes',
    'org.view',
    'org.manage',
    'org.settings',
    'assets.view',
    'assets.create',
    'assets.edit',
    'assets.delete',
    'assets.categories_manage',
    'assets.assign',
    'assets.maintenance',
    'requests.view_own',
    'requests.view_all',
    'requests.create',
    'requests.approve_supervisor',
    'requests.approve_admin',
    'deployments.view_own',
    'deployments.view_all',
    'messaging.use',
    'messaging.manage_policy',
    'reports.view',
    'audit.view',
    'system.settings',
    'system.backup',
  ],
  SUPERVISOR: [
    'users.view',
    'org.view',
    'assets.view',
    'requests.view_own',
    'requests.view_team',
    'requests.create',
    'requests.approve_supervisor',
    'deployments.view_own',
    'deployments.view_scope',
    'messaging.use',
    'reports.view',
  ],
  EMPLOYEE: [
    'org.view',
    'assets.view',
    'requests.view_own',
    'requests.create',
    'deployments.view_own',
    'messaging.use',
  ],
};

export const DEFAULT_APP_SETTINGS: Array<{ key: string; value: string; category: string; description: string }> = [
  // Branding & App
  { key: 'app_name', value: JSON.stringify('AssetFlow'), category: 'general', description: 'Application display name' },
  // Sessions
  { key: 'session_timeout_minutes', value: JSON.stringify(480), category: 'security', description: 'Session timeout in minutes' },
  { key: 'max_sessions_per_user', value: JSON.stringify(5), category: 'security', description: 'Maximum concurrent sessions per user' },
  // Workflow
  { key: 'require_supervisor_approval', value: JSON.stringify(true), category: 'workflow', description: 'Require supervisor approval before admin allocation' },
  { key: 'allow_direct_admin_when_no_supervisor', value: JSON.stringify(true), category: 'workflow', description: 'Route directly to Admin if employee has no supervisor' },
  { key: 'allow_reassignment_requests', value: JSON.stringify(true), category: 'workflow', description: 'Allow employees to request reassignment of deployed assets' },
  // Monitoring defaults
  { key: 'default_supervisor_monitoring_mode', value: JSON.stringify('RESTRICTED'), category: 'monitoring', description: 'Default visibility mode for new supervisors' },
  { key: 'show_holder_department_to_employees', value: JSON.stringify(true), category: 'monitoring', description: 'Show current holder department on deployed assets to employees' },
  // Messaging policy
  { key: 'msg_employee_to_employee', value: JSON.stringify(false), category: 'messaging', description: 'Allow employees to message other employees' },
  { key: 'msg_tl_to_tl', value: JSON.stringify(true), category: 'messaging', description: 'Allow supervisors/TLs to message other supervisors' },
  { key: 'msg_tl_to_admin', value: JSON.stringify(true), category: 'messaging', description: 'Allow supervisors/TLs to message Admins' },
  { key: 'msg_user_to_admin', value: JSON.stringify(true), category: 'messaging', description: 'Allow employees to message Admins' },
  { key: 'msg_user_to_tl', value: JSON.stringify(true), category: 'messaging', description: 'Allow employees to message their assigned Supervisor/TL' },
  { key: 'msg_group_conversations', value: JSON.stringify(true), category: 'messaging', description: 'Allow group conversations' },
  { key: 'msg_attachments_enabled', value: JSON.stringify(true), category: 'messaging', description: 'Allow file attachments in messages' },
  { key: 'msg_max_attachment_mb', value: JSON.stringify(10), category: 'messaging', description: 'Maximum chat attachment size in MB' },
  // Notifications
  { key: 'notif_on_request_events', value: JSON.stringify(true), category: 'notifications', description: 'Notify on request submit/approve/reject' },
  { key: 'notif_on_asset_events', value: JSON.stringify(true), category: 'notifications', description: 'Notify on assignment/reassignment/return/status changes' },
  { key: 'notif_on_chat_message', value: JSON.stringify(true), category: 'notifications', description: 'Notify on new chat messages' },
  // Retention & Backup
  { key: 'audit_retention_days', value: JSON.stringify(365), category: 'retention', description: 'Days to retain audit logs' },
  { key: 'notification_retention_days', value: JSON.stringify(90), category: 'retention', description: 'Days to retain read notifications' },
  { key: 'backup_retention_count', value: JSON.stringify(10), category: 'retention', description: 'Maximum number of backup files to retain' },
];

export const DEFAULT_ASSET_CATEGORIES: Array<{ name: string; prefix: string; description: string }> = [
  { name: 'Desktop Computers', prefix: 'DT', description: 'Workstation and desktop PCs' },
  { name: 'Laptops', prefix: 'LT', description: 'Portable laptops and notebooks' },
  { name: 'Monitors', prefix: 'MN', description: 'External displays and monitors' },
  { name: 'Keyboards', prefix: 'KB', description: 'Wired and wireless keyboards' },
  { name: 'Mouse', prefix: 'MS', description: 'Pointing devices and trackpads' },
  { name: 'Headsets', prefix: 'HS', description: 'Audio headsets and conferencing gear' },
  { name: 'Mobile Phones', prefix: 'MP', description: 'Company smartphones and tablets' },
  { name: 'Network Equipment', prefix: 'NW', description: 'Switches, routers, access points, firewalls' },
  { name: 'Printers', prefix: 'PR', description: 'Printers, scanners, and MFPs' },
  { name: 'Storage Devices', prefix: 'ST', description: 'External SSDs, HDDs, and NAS drives' },
  { name: 'Other IT Equipment', prefix: 'OT', description: 'Accessories, docks, adapters, and miscellaneous gear' },
];

/**
 * Idempotently seeds ONLY system RBAC roles, permission catalog, and default app setting keys.
 * Never seeds users, assets, departments, or organization names.
 */
export async function seedSystemCatalog(): Promise<void> {
  const roleMeta: Array<{ name: RoleName; displayName: string; description: string }> = [
    { name: 'SUPER_ADMIN', displayName: 'Super Admin', description: 'Unrestricted platform administrator' },
    { name: 'ADMIN', displayName: 'Admin', description: 'Administrative access configurable by Super Admin' },
    { name: 'SUPERVISOR', displayName: 'Supervisor / TL', description: 'Team leader with scoped monitoring and approval rights' },
    { name: 'EMPLOYEE', displayName: 'Employee', description: 'Standard user portal for requesting and tracking assets' },
  ];

  // Upsert roles
  const roleMap = new Map<string, string>();
  for (const r of roleMeta) {
    const role = await prisma.role.upsert({
      where: { name: r.name },
      update: { displayName: r.displayName, description: r.description },
      create: { name: r.name, displayName: r.displayName, description: r.description, isSystem: true },
    });
    roleMap.set(r.name, role.id);
  }

  // Upsert permissions
  const permMap = new Map<string, string>();
  for (const p of PERMISSION_CATALOG) {
    const perm = await prisma.permission.upsert({
      where: { key: p.key },
      update: { module: p.module, description: p.description },
      create: p,
    });
    permMap.set(p.key, perm.id);
  }

  // Sync default role permissions without overwriting existing ones? Upsert safely!
  for (const [roleName, permKeys] of Object.entries(ROLE_DEFAULT_PERMISSIONS) as Array<[RoleName, string[]]>) {
    const roleId = roleMap.get(roleName)!;
    for (const key of permKeys) {
      const permissionId = permMap.get(key)!;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId, permissionId } },
        update: {},
        create: { roleId, permissionId },
      });
    }
  }

  // Seed default app settings if absent
  for (const s of DEFAULT_APP_SETTINGS) {
    await prisma.appSetting.upsert({
      where: { key: s.key },
      update: {},
      create: s,
    });
  }
}

export async function seedDefaultCategories(): Promise<void> {
  for (const cat of DEFAULT_ASSET_CATEGORIES) {
    await prisma.assetCategory.upsert({
      where: { prefix: cat.prefix },
      update: {},
      create: cat,
    });
  }
}
