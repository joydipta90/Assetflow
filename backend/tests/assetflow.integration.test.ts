import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

// Configure isolated temporary SQLite database & storage before importing app/env
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'assetflow-test-'));
const dbFile = path.join(tmpRoot, 'database', 'test.db');
fs.mkdirSync(path.dirname(dbFile), { recursive: true });
process.env.NODE_ENV = 'test';
process.env.VITEST = '1';
process.env.STORAGE_DIR = tmpRoot;
process.env.DATABASE_URL = `file:${dbFile.replace(/\\/g, '/')}`;
process.env.COOKIE_SECURE = 'false';

let app: any;
let prisma: any;

function extractCsrf(cookies: string[] | undefined): string {
  if (!cookies) return '';
  for (const c of cookies) {
    const match = c.match(/assetflow_csrf=([^;]+)/);
    if (match) return decodeURIComponent(match[1]);
  }
  return '';
}

function makeAgent(application: any) {
  const agent = request.agent(application);
  let csrf = '';
  return {
    agent,
    setCsrf: (token: string) => { csrf = token; },
    getCsrf: () => csrf,
    get: (url: string) => agent.get(url),
    post: (url: string, body?: any) =>
      agent.post(url).set('x-csrf-token', csrf).send(body),
    put: (url: string, body?: any) =>
      agent.put(url).set('x-csrf-token', csrf).send(body),
    patch: (url: string, body?: any) =>
      agent.patch(url).set('x-csrf-token', csrf).send(body),
    del: (url: string) => agent.delete(url).set('x-csrf-token', csrf),
  };
}

describe('AssetFlow End-to-End Integration Suite', () => {
  let adminClient: ReturnType<typeof makeAgent>;
  let supAClient: ReturnType<typeof makeAgent>;
  let supGlobalClient: ReturnType<typeof makeAgent>;
  let empAClient: ReturnType<typeof makeAgent>;
  let empBClient: ReturnType<typeof makeAgent>;

  let deptEngId = '';
  let deptSupportId = '';
  let teamAId = '';
  let teamBId = '';
  let laptopCatId = '';
  let supAId = '';
  let supGlobalId = '';
  let empAId = '';
  let empBId = '';
  let assetId = '';
  let availableReqId = '';
  let reassignReqId = '';
  let empAConvId = '';

  beforeAll(async () => {
    const projectRoot = path.resolve(__dirname, '../..');
    execSync(`npx prisma db push --schema="${path.join(projectRoot, 'prisma/schema.prisma')}" --skip-generate`, {
      env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL },
      stdio: 'pipe',
    });

    const dbModule = await import('../src/db/prisma');
    prisma = dbModule.prisma;
    await prisma.$connect();
    await dbModule.initializeSqlite();

    const { seedSystemCatalog } = await import('../src/db/seedCatalog');
    await seedSystemCatalog();

    const { createApp } = await import('../src/app');
    app = createApp();

    adminClient = makeAgent(app);
    supAClient = makeAgent(app);
    supGlobalClient = makeAgent(app);
    empAClient = makeAgent(app);
    empBClient = makeAgent(app);
  });

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  describe('1. Health & First-Time Setup Wizard', () => {
    it('returns healthy status from /api/system/health', async () => {
      const res = await request(app).get('/api/system/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
    });

    it('detects uninitialized state before setup', async () => {
      const res = await request(app).get('/api/setup/status');
      expect(res.status).toBe(200);
      expect(res.body.setupCompleted).toBe(false);
    });

    it('completes first-time setup and authenticates initial Super Admin', async () => {
      const res = await adminClient.agent.post('/api/setup/complete').send({
        organizationName: 'TestCorp Enterprise',
        organizationShortName: 'TC',
        contactEmail: 'it@testcorp.local',
        timezone: 'UTC',
        dateFormat: 'YYYY-MM-DD',
        timeFormat: 'HH:mm',
        adminFullName: 'Super Admin',
        adminUsername: 'superadmin',
        adminEmail: 'admin@testcorp.local',
        adminPassword: 'StrongPassword!123',
        adminConfirmPassword: 'StrongPassword!123',
        appName: 'AssetFlow',
        includeDefaultCategories: true,
      });
      expect(res.status).toBe(201);
      expect(res.body.csrfToken).toBeTruthy();
      adminClient.setCsrf(res.body.csrfToken || extractCsrf(res.headers['set-cookie']));

      const status = await request(app).get('/api/setup/status');
      expect(status.body.setupCompleted).toBe(true);
      expect(status.body.organization.name).toBe('TestCorp Enterprise');
    });

    it('permanently blocks setup wizard after completion', async () => {
      const res = await request(app).post('/api/setup/complete').send({
        organizationName: 'Evil Corp',
        organizationShortName: 'EV',
        adminFullName: 'Evil',
        adminUsername: 'evil',
        adminEmail: 'evil@test.local',
        adminPassword: 'StrongPassword!123',
        adminConfirmPassword: 'StrongPassword!123',
      });
      expect(res.status).toBe(403);
    });
  });

  describe('2. Organization, Users & Auth Security', () => {
    it('rejects unauthenticated access to protected endpoints', async () => {
      const res = await request(app).get('/api/assets');
      expect(res.status).toBe(401);
    });

    it('rejects mutating request without CSRF token', async () => {
      const res = await adminClient.agent.post('/api/org/departments').send({ name: 'NoCSRF' });
      expect(res.status).toBe(403);
    });

    it('creates departments, teams, and retrieves default laptop category', async () => {
      const d1 = await adminClient.post('/api/org/departments', { name: 'Engineering', code: 'ENG' });
      const d2 = await adminClient.post('/api/org/departments', { name: 'Support', code: 'SUP' });
      expect(d1.status).toBe(201);
      expect(d2.status).toBe(201);
      deptEngId = d1.body.department.id;
      deptSupportId = d2.body.department.id;

      const t1 = await adminClient.post('/api/org/teams', { name: 'IT Team A', departmentId: deptEngId });
      const t2 = await adminClient.post('/api/org/teams', { name: 'Support Team B', departmentId: deptSupportId });
      teamAId = t1.body.team.id;
      teamBId = t2.body.team.id;

      const cats = await adminClient.get('/api/assets/categories');
      laptopCatId = cats.body.categories.find((c: any) => c.prefix === 'LT').id;
      expect(laptopCatId).toBeTruthy();
    });

    it('creates restricted supervisor, global supervisor, and two employees in separate teams', async () => {
      const rSupA = await adminClient.post('/api/users', {
        fullName: 'Supervisor Team A',
        username: 'supa',
        email: 'supa@testcorp.local',
        password: 'Password!123',
        roleName: 'SUPERVISOR',
        departmentId: deptEngId,
        teamId: teamAId,
        monitoringMode: 'RESTRICTED',
      });
      expect(rSupA.status).toBe(201);
      supAId = rSupA.body.user.id;

      // Assign team A scope to supA
      const scRes = await adminClient.put(`/api/users/${supAId}/monitoring-scope`, {
        monitoringMode: 'RESTRICTED',
        teamIds: [teamAId],
        departmentIds: [],
      });
      expect(scRes.status).toBe(200);

      const rSupG = await adminClient.post('/api/users', {
        fullName: 'Global Supervisor',
        username: 'supglobal',
        email: 'supg@testcorp.local',
        password: 'Password!123',
        roleName: 'SUPERVISOR',
        monitoringMode: 'GLOBAL',
      });
      supGlobalId = rSupG.body.user.id;

      const rEmpA = await adminClient.post('/api/users', {
        fullName: 'Employee Alice',
        username: 'alice',
        email: 'alice@testcorp.local',
        password: 'Password!123',
        roleName: 'EMPLOYEE',
        departmentId: deptEngId,
        teamId: teamAId,
        supervisorId: supAId,
      });
      empAId = rEmpA.body.user.id;

      const rEmpB = await adminClient.post('/api/users', {
        fullName: 'Employee Bob',
        username: 'bob',
        email: 'bob@testcorp.local',
        password: 'Password!123',
        roleName: 'EMPLOYEE',
        departmentId: deptSupportId,
        teamId: teamBId,
        supervisorId: supGlobalId,
      });
      empBId = rEmpB.body.user.id;
    });

    it('rejects invalid credentials and logs in valid users', async () => {
      const bad = await request(app).post('/api/auth/login').send({ identifier: 'alice', password: 'WrongPassword!' });
      expect(bad.status).toBe(401);

      const lSupA = await supAClient.agent.post('/api/auth/login').send({ identifier: 'supa', password: 'Password!123' });
      expect(lSupA.status).toBe(200);
      supAClient.setCsrf(lSupA.body.csrfToken);

      const lSupG = await supGlobalClient.agent.post('/api/auth/login').send({ identifier: 'supglobal', password: 'Password!123' });
      expect(lSupG.status).toBe(200);
      supGlobalClient.setCsrf(lSupG.body.csrfToken);

      const lEmpA = await empAClient.agent.post('/api/auth/login').send({ identifier: 'alice', password: 'Password!123' });
      expect(lEmpA.status).toBe(200);
      empAClient.setCsrf(lEmpA.body.csrfToken);

      const lEmpB = await empBClient.agent.post('/api/auth/login').send({ identifier: 'bob', password: 'Password!123' });
      expect(lEmpB.status).toBe(200);
      empBClient.setCsrf(lEmpB.body.csrfToken);
    });
  });

  describe('3. RBAC & Monitoring Scope Enforcement', () => {
    it('blocks employees and supervisors from creating assets', async () => {
      const eRes = await empAClient.post('/api/assets', { name: 'Hacked Laptop', categoryId: laptopCatId });
      expect(eRes.status).toBe(403);

      const sRes = await supAClient.post('/api/assets', { name: 'Sup Laptop', categoryId: laptopCatId });
      expect(sRes.status).toBe(403);
    });

    it('blocks restricted supervisor from viewing out-of-scope employee by direct ID', async () => {
      const okRes = await supAClient.get(`/api/users/${empAId}`);
      expect(okRes.status).toBe(200);

      const deniedRes = await supAClient.get(`/api/users/${empBId}`);
      expect(deniedRes.status).toBe(403);
    });

    it('allows global supervisor to view all employees', async () => {
      const resA = await supGlobalClient.get(`/api/users/${empAId}`);
      const resB = await supGlobalClient.get(`/api/users/${empBId}`);
      expect(resA.status).toBe(200);
      expect(resB.status).toBe(200);
    });
  });

  describe('4. Asset Lifecycle, Request Workflow & Reassignment History', () => {
    it('auto-generates Asset ID and prevents duplicate IDs/serials', async () => {
      const a1 = await adminClient.post('/api/assets', {
        name: 'MacBook Pro 14',
        categoryId: laptopCatId,
        brand: 'Apple',
        model: 'M3 Pro',
        serialNumber: 'SN-MBP-0001',
        departmentId: deptEngId,
      });
      expect(a1.status).toBe(201);
      expect(a1.body.asset.assetCode).toBe('LT-0001');
      assetId = a1.body.asset.id;

      const dup = await adminClient.post('/api/assets', {
        assetCode: 'LT-0001',
        name: 'Duplicate Laptop',
        categoryId: laptopCatId,
      });
      expect(dup.status).toBe(409);

      const dupSerial = await adminClient.post('/api/assets', {
        name: 'Duplicate Serial',
        categoryId: laptopCatId,
        serialNumber: 'SN-MBP-0001',
      });
      expect(dupSerial.status).toBe(409);
    });

    it('runs Scenario A: available request -> supervisor approve -> admin approve -> physical handover', async () => {
      const reqRes = await empAClient.post('/api/requests', {
        assetId,
        reason: 'Need primary laptop for software development work',
        priority: 'HIGH',
      });
      expect(reqRes.status).toBe(201);
      expect(reqRes.body.request.status).toBe('PENDING_SUPERVISOR_APPROVAL');
      availableReqId = reqRes.body.request.id;

      // Supervisor approves — ownership must NOT change yet!
      const supApprove = await supAClient.post(`/api/requests/${availableReqId}/supervisor-decision`, {
        decision: 'APPROVED',
        comment: 'Approved by Team A Lead',
      });
      expect(supApprove.status).toBe(200);
      expect(supApprove.body.request.status).toBe('PENDING_ADMIN_APPROVAL');

      const assetMid = await adminClient.get(`/api/assets/${assetId}`);
      expect(assetMid.body.asset.currentAssignedUserId).toBeNull();

      // Admin approves -> RESERVED
      const admApprove = await adminClient.post(`/api/requests/${availableReqId}/admin-decision`, {
        decision: 'APPROVED',
        comment: 'Ready for pickup',
      });
      expect(admApprove.status).toBe(200);
      expect(admApprove.body.request.status).toBe('ALLOCATION_IN_PROGRESS');

      const assetReserved = await adminClient.get(`/api/assets/${assetId}`);
      expect(assetReserved.body.asset.status).toBe('RESERVED');

      // Admin confirms physical handover -> ASSIGNED to Alice
      const handover = await adminClient.post(`/api/requests/${availableReqId}/confirm-handover`, {
        notes: 'Handed over charger and laptop in good condition',
      });
      expect(handover.status).toBe(200);
      expect(handover.body.request.status).toBe('COMPLETED');

      const assetFinal = await adminClient.get(`/api/assets/${assetId}`);
      expect(assetFinal.body.asset.status).toBe('ASSIGNED');
      expect(assetFinal.body.asset.currentAssignedUserId).toBe(empAId);
    });

    it('hides private holder email from another employee viewing a deployed asset', async () => {
      const bobView = await empBClient.get(`/api/assets/${assetId}`);
      expect(bobView.status).toBe(200);
      expect(bobView.body.asset.currentAssignedUser.fullName).toBe('Employee Alice');
      expect(bobView.body.asset.currentAssignedUser.email).toBeUndefined();
      expect(bobView.body.asset.assignments).toEqual([]);
    });

    it('runs Scenario B: reassignment request -> supervisor approval does NOT transfer -> admin handover preserves history', async () => {
      // Direct NEW_ASSET request on assigned asset must fail
      const blocked = await empBClient.post('/api/requests', {
        assetId,
        type: 'NEW_ASSET',
        reason: 'Trying direct allocation on deployed laptop',
      });
      expect(blocked.status).toBe(409);

      // Submit REASSIGNMENT request
      const reassign = await empBClient.post('/api/requests', {
        assetId,
        type: 'REASSIGNMENT',
        reason: 'Need this workstation for urgent client migration',
      });
      expect(reassign.status).toBe(201);
      expect(reassign.body.request.type).toBe('REASSIGNMENT');
      reassignReqId = reassign.body.request.id;

      // Global supervisor approves -> MUST STILL belong to Alice!
      const supOk = await supGlobalClient.post(`/api/requests/${reassignReqId}/supervisor-decision`, {
        decision: 'APPROVED',
        comment: 'Urgent priority verified',
      });
      expect(supOk.status).toBe(200);

      const stillAlice = await adminClient.get(`/api/assets/${assetId}`);
      expect(stillAlice.body.asset.currentAssignedUserId).toBe(empAId);

      // Admin confirms handover -> closes Alice's deployment as REASSIGNED, creates Bob's as ACTIVE
      const finish = await adminClient.post(`/api/requests/${reassignReqId}/confirm-handover`, {
        notes: 'Physical transfer verified between Alice and Bob',
      });
      expect(finish.status).toBe(200);

      const nowBob = await adminClient.get(`/api/assets/${assetId}`);
      expect(nowBob.body.asset.currentAssignedUserId).toBe(empBId);
      expect(nowBob.body.asset.assignments.length).toBe(2);

      const statuses = nowBob.body.asset.assignments.map((a: any) => a.status).sort();
      expect(statuses).toEqual(['ACTIVE', 'REASSIGNED']);
    });
  });

  describe('5. Messaging Policy & Security Enforcement', () => {
    it('blocks employee-to-employee messaging by default', async () => {
      const blocked = await empAClient.post('/api/messaging/conversations/direct', {
        recipientId: empBId,
      });
      expect(blocked.status).toBe(403);
    });

    it('allows employee-to-assigned-supervisor messaging and blocks unauthorized conversation read', async () => {
      const convRes = await empAClient.post('/api/messaging/conversations/direct', {
        recipientId: supAId,
      });
      expect(convRes.status).toBe(201);
      empAConvId = convRes.body.conversation.id;

      const msgRes = await empAClient.post(`/api/messaging/conversations/${empAConvId}/messages`, {
        content: 'Hello supervisor, quick question about my laptop request.',
      });
      expect(msgRes.status).toBe(201);

      // Bob must NOT be able to read Alice's conversation by manipulating ID!
      const snoop = await empBClient.get(`/api/messaging/conversations/${empAConvId}/messages`);
      expect(snoop.status).toBe(403);
    });

    it('dynamically permits employee-to-employee messaging when Admin enables policy', async () => {
      const upd = await adminClient.put('/api/system/settings', { msg_employee_to_employee: true });
      expect(upd.status).toBe(200);

      const allowed = await empAClient.post('/api/messaging/conversations/direct', {
        recipientId: empBId,
      });
      expect(allowed.status).toBe(201);
    });
  });

  describe('6. Audit Logs, Reports Exports & SQLite Backup', () => {
    it('records audit logs for major operations', async () => {
      const res = await adminClient.get('/api/audit');
      expect(res.status).toBe(200);
      expect(res.body.items.length).toBeGreaterThan(5);
      const actions = res.body.items.map((i: any) => i.action);
      expect(actions).toContain('ASSET_REASSIGNED');
      expect(actions).toContain('SYSTEM_SETUP_COMPLETED');
    });

    it('exports inventory report as CSV and Excel', async () => {
      const csv = await adminClient.get('/api/reports/export/inventory?format=csv');
      expect(csv.status).toBe(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.text).toContain('LT-0001');

      const xlsx = await adminClient.get('/api/reports/export/inventory?format=xlsx');
      expect(xlsx.status).toBe(200);
      expect(xlsx.headers['content-type']).toContain('spreadsheetml.sheet');
    });

    it('creates, lists, and deletes a consistent SQLite backup', async () => {
      const createRes = await adminClient.post('/api/system/backups');
      expect(createRes.status).toBe(201);
      const name = createRes.body.backup.name;
      expect(name).toMatch(/\.db$/);

      const listRes = await adminClient.get('/api/system/backups');
      expect(listRes.body.backups.some((b: any) => b.name === name)).toBe(true);

      const delRes = await adminClient.del(`/api/system/backups/${encodeURIComponent(name)}`);
      expect(delRes.status).toBe(200);
    });
  });
});
