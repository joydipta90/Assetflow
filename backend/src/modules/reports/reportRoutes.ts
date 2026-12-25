import { Router } from 'express';
import ExcelJS from 'exceljs';
import { prisma } from '../../db/prisma';
import { asyncHandler } from '../../middleware/errorHandler';
import { requireAuth, requirePermission, requireSetupComplete } from '../../middleware/auth';
import { calculateDuration } from '../../utils/duration';
import { buildDeploymentScopeWhere, buildUserScopeWhere, isAdminOrSuper } from '../../services/scopeService';
import { AppError } from '../../utils/errors';

const router = Router();
router.use(requireSetupComplete, requireAuth);

// ---- Role-aware Dashboard Metrics ----
router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const isAdmin = isAdminOrSuper(user);
    const isSup = user.roleName === 'SUPERVISOR';

    const [assetStatusRows, totalAssets, categoryBreakdown] = await Promise.all([
      prisma.asset.groupBy({ by: ['status'], _count: { id: true } }),
      prisma.asset.count(),
      prisma.assetCategory.findMany({
        select: { id: true, name: true, prefix: true, _count: { select: { assets: true } } },
        orderBy: { name: 'asc' },
      }),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const row of assetStatusRows) {
      statusCounts[row.status] = row._count.id;
    }

    if (isAdmin) {
      const [
        totalUsers,
        totalSupervisors,
        pendingAssetRequests,
        pendingReassignments,
        recentlyAddedAssets,
        recentlyAssigned,
        recentActivities,
        departments,
      ] = await Promise.all([
        prisma.user.count({ where: { isActive: true } }),
        prisma.user.count({ where: { isActive: true, role: { name: 'SUPERVISOR' } } }),
        prisma.assetRequest.count({
          where: {
            type: 'NEW_ASSET',
            status: { in: ['SUBMITTED', 'PENDING_SUPERVISOR_APPROVAL', 'SUPERVISOR_APPROVED', 'PENDING_ADMIN_APPROVAL', 'ALLOCATION_IN_PROGRESS'] },
          },
        }),
        prisma.assetRequest.count({
          where: {
            type: 'REASSIGNMENT',
            status: { in: ['SUBMITTED', 'PENDING_SUPERVISOR_APPROVAL', 'SUPERVISOR_APPROVED', 'PENDING_ADMIN_APPROVAL', 'ALLOCATION_IN_PROGRESS'] },
          },
        }),
        prisma.asset.findMany({
          orderBy: { createdAt: 'desc' },
          take: 5,
          include: { category: { select: { name: true } } },
        }),
        prisma.assetAssignment.findMany({
          orderBy: { deployedAt: 'desc' },
          take: 5,
          include: {
            asset: { select: { id: true, assetCode: true, name: true } },
            employee: { select: { id: true, fullName: true } },
          },
        }),
        prisma.auditLog.findMany({
          orderBy: { createdAt: 'desc' },
          take: 8,
          include: { actor: { select: { id: true, fullName: true } } },
        }),
        prisma.department.findMany({
          select: { name: true, _count: { select: { assets: true, users: true } } },
          orderBy: { name: 'asc' },
        }),
      ]);

      res.json({
        role: user.roleName,
        stats: {
          totalUsers,
          totalSupervisors,
          totalAssets,
          availableAssets: statusCounts.AVAILABLE || 0,
          assignedAssets: statusCounts.ASSIGNED || 0,
          reservedAssets: statusCounts.RESERVED || 0,
          underMaintenance: statusCounts.UNDER_MAINTENANCE || 0,
          damagedAssets: statusCounts.DAMAGED || 0,
          retiredAssets: statusCounts.RETIRED || 0,
          pendingAssetRequests,
          pendingReassignments,
        },
        charts: {
          statusDistribution: Object.entries(statusCounts).map(([status, count]) => ({ status, count })),
          categoryDistribution: categoryBreakdown.map((c) => ({ name: c.name, count: c._count.assets })),
          departmentDistribution: departments.map((d) => ({ name: d.name, assets: d._count.assets, users: d._count.users })),
        },
        recentlyAddedAssets,
        recentlyAssigned: recentlyAssigned.map((a) => ({ ...a, duration: calculateDuration(a.deployedAt, a.returnedAt) })),
        recentActivities,
      });
      return;
    }

    if (isSup) {
      const userScope = buildUserScopeWhere(user);
      const depScope = buildDeploymentScopeWhere(user);
      const [teamCount, scopedDeployments, pendingApprovals, myAssets] = await Promise.all([
        prisma.user.count({ where: { AND: [userScope, { isActive: true }] } }),
        prisma.assetAssignment.findMany({
          where: { AND: [depScope, { status: { in: ['ACTIVE', 'PENDING_RETURN'] } }] },
          take: 8,
          orderBy: { deployedAt: 'desc' },
          include: {
            asset: { select: { id: true, assetCode: true, name: true, category: { select: { name: true } } } },
            employee: { select: { id: true, fullName: true } },
          },
        }),
        prisma.assetRequest.count({
          where: {
            status: 'PENDING_SUPERVISOR_APPROVAL',
            ...(user.monitoringMode === 'GLOBAL' ? {} : { supervisorId: user.id }),
          },
        }),
        prisma.asset.count({ where: { currentAssignedUserId: user.id } }),
      ]);

      res.json({
        role: user.roleName,
        monitoringMode: user.monitoringMode,
        stats: {
          teamMembers: teamCount,
          totalAssets,
          availableAssets: statusCounts.AVAILABLE || 0,
          assignedAssets: statusCounts.ASSIGNED || 0,
          pendingApprovals,
          myAssets,
        },
        charts: {
          statusDistribution: Object.entries(statusCounts).map(([status, count]) => ({ status, count })),
          categoryDistribution: categoryBreakdown.map((c) => ({ name: c.name, count: c._count.assets })),
        },
        recentDeployments: scopedDeployments.map((d) => ({ ...d, duration: calculateDuration(d.deployedAt) })),
      });
      return;
    }

    // Employee dashboard
    const [myAssets, myOpenRequests, myRecentRequests] = await Promise.all([
      prisma.asset.findMany({
        where: { currentAssignedUserId: user.id },
        include: {
          category: { select: { name: true } },
          assignments: {
            where: { status: { in: ['ACTIVE', 'PENDING_RETURN'] } },
            take: 1,
          },
        },
      }),
      prisma.assetRequest.count({
        where: {
          requesterId: user.id,
          status: { in: ['SUBMITTED', 'PENDING_SUPERVISOR_APPROVAL', 'SUPERVISOR_APPROVED', 'PENDING_ADMIN_APPROVAL', 'ALLOCATION_IN_PROGRESS'] },
        },
      }),
      prisma.assetRequest.findMany({
        where: { requesterId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 5,
        include: { asset: { select: { id: true, assetCode: true, name: true } } },
      }),
    ]);

    res.json({
      role: user.roleName,
      stats: {
        myAssetsCount: myAssets.length,
        availableAssets: statusCounts.AVAILABLE || 0,
        openRequests: myOpenRequests,
        totalAssets,
      },
      myAssets: myAssets.map((a) => ({
        ...a,
        duration: a.assignments[0] ? calculateDuration(a.assignments[0].deployedAt) : null,
      })),
      myRecentRequests,
    });
  })
);

// ---- Reports Data ----
router.get(
  '/data/:type',
  requirePermission('reports.view'),
  asyncHandler(async (req, res) => {
    const type = req.params.type;
    const rows = await buildReportRows(type, req.user!);
    res.json({ type, columns: rows.columns, rows: rows.data });
  })
);

// ---- Export CSV or Excel ----
router.get(
  '/export/:type',
  requirePermission('reports.view'),
  asyncHandler(async (req, res) => {
    const type = req.params.type;
    const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
    const { columns, data, title } = await buildReportRows(type, req.user!);

    const filename = `assetflow-${type}-${new Date().toISOString().slice(0, 10)}.${format}`;

    if (format === 'xlsx') {
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'AssetFlow';
      workbook.created = new Date();
      const sheet = workbook.addWorksheet(title.slice(0, 31));
      sheet.columns = columns.map((c) => ({ header: c.label, key: c.key, width: c.width || 22 }));
      sheet.getRow(1).font = { bold: true };
      for (const row of data) {
        sheet.addRow(row);
      }

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      await workbook.xlsx.write(res);
      res.end();
      return;
    }

    // CSV export with formula-injection protection
    const escapeCsv = (val: unknown): string => {
      let s = val === null || val === undefined ? '' : String(val);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const header = columns.map((c) => escapeCsv(c.label)).join(',');
    const lines = data.map((r) => columns.map((c) => escapeCsv((r as Record<string, unknown>)[c.key])).join(','));
    const csv = [header, ...lines].join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  })
);

async function buildReportRows(
  type: string,
  user: Express.Request['user']
): Promise<{
  title: string;
  columns: Array<{ key: string; label: string; width?: number }>;
  data: Array<Record<string, unknown>>;
}> {
  if (!user) throw AppError.unauthorized();

  switch (type) {
    case 'inventory': {
      const assets = await prisma.asset.findMany({
        include: {
          category: true,
          location: true,
          department: true,
          currentAssignedUser: { select: { fullName: true, employeeId: true } },
        },
        orderBy: { assetCode: 'asc' },
      });
      return {
        title: 'Asset Inventory',
        columns: [
          { key: 'assetCode', label: 'Asset ID', width: 14 },
          { key: 'name', label: 'Asset Name', width: 26 },
          { key: 'category', label: 'Category', width: 20 },
          { key: 'brand', label: 'Brand', width: 16 },
          { key: 'model', label: 'Model', width: 18 },
          { key: 'serialNumber', label: 'Serial Number', width: 20 },
          { key: 'status', label: 'Status', width: 18 },
          { key: 'condition', label: 'Condition', width: 14 },
          { key: 'location', label: 'Location', width: 18 },
          { key: 'department', label: 'Department', width: 18 },
          { key: 'assignedTo', label: 'Assigned Employee', width: 24 },
          { key: 'createdAt', label: 'Added Date', width: 16 },
        ],
        data: assets.map((a) => ({
          assetCode: a.assetCode,
          name: a.name,
          category: a.category.name,
          brand: a.brand || '',
          model: a.model || '',
          serialNumber: a.serialNumber || '',
          status: a.status,
          condition: a.condition,
          location: a.location?.name || '',
          department: a.department?.name || '',
          assignedTo: a.currentAssignedUser?.fullName || 'Unassigned',
          createdAt: a.createdAt.toISOString().slice(0, 10),
        })),
      };
    }

    case 'deployments': {
      const where = buildDeploymentScopeWhere(user);
      const assignments = await prisma.assetAssignment.findMany({
        where,
        include: {
          asset: { select: { assetCode: true, name: true, category: { select: { name: true } } } },
          employee: { select: { fullName: true, employeeId: true, department: { select: { name: true } } } },
          approvedBy: { select: { fullName: true } },
          assignedBy: { select: { fullName: true } },
          request: { select: { referenceNumber: true } },
        },
        orderBy: { deployedAt: 'desc' },
      });
      return {
        title: 'Deployment Duration',
        columns: [
          { key: 'assetCode', label: 'Asset ID', width: 14 },
          { key: 'assetName', label: 'Asset Name', width: 24 },
          { key: 'employee', label: 'Employee', width: 22 },
          { key: 'department', label: 'Department', width: 18 },
          { key: 'status', label: 'Status', width: 16 },
          { key: 'deployedAt', label: 'Deployed At', width: 20 },
          { key: 'returnedAt', label: 'Returned At', width: 20 },
          { key: 'totalDays', label: 'Total Days', width: 12 },
          { key: 'duration', label: 'Duration', width: 20 },
          { key: 'requestRef', label: 'Request Ref', width: 16 },
          { key: 'approvedBy', label: 'Approved By', width: 20 },
        ],
        data: assignments.map((a) => {
          const dur = calculateDuration(a.deployedAt, a.returnedAt);
          return {
            assetCode: a.asset.assetCode,
            assetName: a.asset.name,
            employee: a.employee.fullName,
            department: a.departmentSnapshot || a.employee.department?.name || '',
            status: a.status,
            deployedAt: a.deployedAt.toISOString().replace('T', ' ').slice(0, 16),
            returnedAt: a.returnedAt ? a.returnedAt.toISOString().replace('T', ' ').slice(0, 16) : 'Active',
            totalDays: dur.totalDays,
            duration: dur.formatted,
            requestRef: a.request?.referenceNumber || '',
            approvedBy: a.approvedBy?.fullName || a.assignedBy.fullName,
          };
        }),
      };
    }

    case 'employee-allocation': {
      const userScope = buildUserScopeWhere(user);
      const users = await prisma.user.findMany({
        where: userScope,
        include: {
          department: { select: { name: true } },
          role: { select: { displayName: true } },
          assignedAssets: { select: { assetCode: true, name: true } },
        },
        orderBy: { fullName: 'asc' },
      });
      return {
        title: 'Employee Allocation',
        columns: [
          { key: 'fullName', label: 'Employee', width: 24 },
          { key: 'employeeId', label: 'Employee ID', width: 14 },
          { key: 'role', label: 'Role', width: 16 },
          { key: 'department', label: 'Department', width: 18 },
          { key: 'assetCount', label: 'Assigned Count', width: 14 },
          { key: 'assets', label: 'Assigned Assets', width: 40 },
        ],
        data: users.map((u) => ({
          fullName: u.fullName,
          employeeId: u.employeeId || '',
          role: u.role.displayName,
          department: u.department?.name || '',
          assetCount: u.assignedAssets.length,
          assets: u.assignedAssets.map((a) => `${a.assetCode} (${a.name})`).join('; '),
        })),
      };
    }

    case 'department-allocation': {
      const depts = await prisma.department.findMany({
        include: {
          assets: { select: { status: true } },
          _count: { select: { users: true } },
        },
        orderBy: { name: 'asc' },
      });
      return {
        title: 'Department Allocation',
        columns: [
          { key: 'name', label: 'Department', width: 24 },
          { key: 'users', label: 'Employees', width: 12 },
          { key: 'totalAssets', label: 'Total Assets', width: 14 },
          { key: 'assigned', label: 'Assigned', width: 12 },
          { key: 'available', label: 'Available', width: 12 },
          { key: 'maintenance', label: 'Maintenance', width: 14 },
        ],
        data: depts.map((d) => ({
          name: d.name,
          users: d._count.users,
          totalAssets: d.assets.length,
          assigned: d.assets.filter((a) => a.status === 'ASSIGNED').length,
          available: d.assets.filter((a) => a.status === 'AVAILABLE').length,
          maintenance: d.assets.filter((a) => a.status === 'UNDER_MAINTENANCE').length,
        })),
      };
    }

    case 'requests': {
      const reqs = await prisma.assetRequest.findMany({
        include: {
          asset: { select: { assetCode: true, name: true } },
          requester: { select: { fullName: true } },
          currentHolder: { select: { fullName: true } },
          supervisor: { select: { fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      return {
        title: 'Asset Requests',
        columns: [
          { key: 'referenceNumber', label: 'Reference', width: 16 },
          { key: 'type', label: 'Type', width: 16 },
          { key: 'assetCode', label: 'Asset ID', width: 14 },
          { key: 'assetName', label: 'Asset Name', width: 24 },
          { key: 'requester', label: 'Requester', width: 22 },
          { key: 'previousHolder', label: 'Current/Prev Holder', width: 22 },
          { key: 'status', label: 'Status', width: 24 },
          { key: 'priority', label: 'Priority', width: 12 },
          { key: 'createdAt', label: 'Submitted', width: 18 },
        ],
        data: reqs.map((r) => ({
          referenceNumber: r.referenceNumber,
          type: r.type,
          assetCode: r.asset.assetCode,
          assetName: r.asset.name,
          requester: r.requester.fullName,
          previousHolder: r.currentHolder?.fullName || '',
          status: r.status,
          priority: r.priority,
          createdAt: r.createdAt.toISOString().replace('T', ' ').slice(0, 16),
        })),
      };
    }

    case 'maintenance': {
      const records = await prisma.assetMaintenance.findMany({
        include: {
          asset: { select: { assetCode: true, name: true } },
          reportedBy: { select: { fullName: true } },
        },
        orderBy: { startedAt: 'desc' },
      });
      return {
        title: 'Maintenance History',
        columns: [
          { key: 'assetCode', label: 'Asset ID', width: 14 },
          { key: 'assetName', label: 'Asset Name', width: 24 },
          { key: 'title', label: 'Title', width: 26 },
          { key: 'type', label: 'Type', width: 14 },
          { key: 'status', label: 'Status', width: 14 },
          { key: 'vendor', label: 'Vendor', width: 20 },
          { key: 'cost', label: 'Cost', width: 12 },
          { key: 'reportedBy', label: 'Reported By', width: 20 },
          { key: 'startedAt', label: 'Started', width: 18 },
        ],
        data: records.map((m) => ({
          assetCode: m.asset.assetCode,
          assetName: m.asset.name,
          title: m.title,
          type: m.type,
          status: m.status,
          vendor: m.vendor || '',
          cost: m.cost ?? '',
          reportedBy: m.reportedBy.fullName,
          startedAt: m.startedAt.toISOString().slice(0, 10),
        })),
      };
    }

    default:
      throw AppError.badRequest(`Unknown report type: ${type}`);
  }
}

export default router;
