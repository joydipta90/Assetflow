import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'assetflow-ext-test-'));
const dbFile = path.join(tmpRoot, 'database', 'ext-test.db');
fs.mkdirSync(path.dirname(dbFile), { recursive: true });
process.env.NODE_ENV = 'test';
process.env.VITEST = '1';
process.env.STORAGE_DIR = tmpRoot;
process.env.DATABASE_URL = `file:${dbFile.replace(/\\/g, '/')}`;
process.env.COOKIE_SECURE = 'false';

let app: any;
let prisma: any;

describe('AssetFlow Extension API Integration Suite', () => {
  let adminAccess = '';
  let supAccess = '';
  let empAccess = '';
  let empRefresh = '';
  let emp2Access = '';
  let emp2Id = '';
  let supId = '';
  let assetId = '';
  let requestId = '';
  let convId = '';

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

    // Initialize org via setup wizard
    await request(app).post('/api/setup/complete').send({
      organizationName: 'ExtCorp',
      organizationShortName: 'EC',
      adminFullName: 'Admin User',
      adminUsername: 'admin',
      adminEmail: 'admin@extcorp.local',
      adminPassword: 'Password!123',
      adminConfirmPassword: 'Password!123',
      includeDefaultCategories: true,
    });
  });

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('exposes /api/extension/health with compatibility metadata', async () => {
    const res = await request(app).get('/api/extension/health');
    expect(res.status).toBe(200);
    expect(res.body.service).toBe('assetflow');
    expect(res.body.extensionCompatible).toBe(true);
    expect(res.body.setupCompleted).toBe(true);
    expect(res.body.organization.name).toBe('ExtCorp');
  });

  it('supports extension login with CORS header for chrome-extension origin', async () => {
    const res = await request(app)
      .post('/api/extension/auth/login')
      .set('Origin', 'chrome-extension://abcdefghijklmnop')
      .send({ identifier: 'admin', password: 'Password!123', rememberMe: true });

    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.refreshToken).toBeTruthy();
    expect(res.headers['access-control-allow-origin']).toBe('chrome-extension://abcdefghijklmnop');
    adminAccess = res.body.accessToken;
  });

  it('seeds supervisor, employees, and asset via bearer token without CSRF', async () => {
    const cats = await request(app)
      .get('/api/assets/categories')
      .set('Authorization', `Bearer ${adminAccess}`);
    const laptopCatId = cats.body.categories.find((c: any) => c.prefix === 'LT').id;

    const aRes = await request(app)
      .post('/api/assets')
      .set('Authorization', `Bearer ${adminAccess}`)
      .send({ name: 'Dell Latitude 5540', categoryId: laptopCatId });
    expect(aRes.status).toBe(201);
    assetId = aRes.body.asset.id;

    const supRes = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminAccess}`)
      .send({
        fullName: 'Lead Sam',
        username: 'sam',
        email: 'sam@extcorp.local',
        password: 'Password!123',
        roleName: 'SUPERVISOR',
      });
    supId = supRes.body.user.id;

    await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminAccess}`)
      .send({
        fullName: 'Emp One',
        username: 'emp1',
        email: 'emp1@extcorp.local',
        password: 'Password!123',
        roleName: 'EMPLOYEE',
        supervisorId: supId,
      });

    const emp2Res = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminAccess}`)
      .send({
        fullName: 'Emp Two',
        username: 'emp2',
        email: 'emp2@extcorp.local',
        password: 'Password!123',
        roleName: 'EMPLOYEE',
      });
    emp2Id = emp2Res.body.user.id;

    const lSup = await request(app).post('/api/extension/auth/login').send({ identifier: 'sam', password: 'Password!123' });
    supAccess = lSup.body.accessToken;

    const lEmp1 = await request(app).post('/api/extension/auth/login').send({ identifier: 'emp1', password: 'Password!123' });
    empAccess = lEmp1.body.accessToken;
    empRefresh = lEmp1.body.refreshToken;

    const lEmp2 = await request(app).post('/api/extension/auth/login').send({ identifier: 'emp2', password: 'Password!123' });
    emp2Access = lEmp2.body.accessToken;
  });

  it('rotates refresh tokens and invalidates the old refresh token', async () => {
    const oldRefresh = empRefresh;
    const rotated = await request(app).post('/api/extension/auth/refresh').send({ refreshToken: oldRefresh });
    expect(rotated.status).toBe(200);
    expect(rotated.body.accessToken).toBeTruthy();
    expect(rotated.body.refreshToken).not.toBe(oldRefresh);

    // Reusing old refresh token MUST fail
    const reused = await request(app).post('/api/extension/auth/refresh').send({ refreshToken: oldRefresh });
    expect(reused.status).toBe(401);

    empAccess = rotated.body.accessToken;
    empRefresh = rotated.body.refreshToken;
  });

  it('serves role-aware extension dashboards and blocks unauthorized employee approvals', async () => {
    const empDash = await request(app).get('/api/extension/dashboard').set('Authorization', `Bearer ${empAccess}`);
    expect(empDash.status).toBe(200);
    expect(empDash.body.role).toBe('EMPLOYEE');

    const adminDash = await request(app).get('/api/extension/dashboard').set('Authorization', `Bearer ${adminAccess}`);
    expect(adminDash.status).toBe(200);
    expect(adminDash.body.stats.totalAssets).toBe(1);

    const denied = await request(app).get('/api/extension/approvals').set('Authorization', `Bearer ${empAccess}`);
    expect(denied.status).toBe(403);
  });

  it('allows employee asset request and supervisor approval without ownership transfer', async () => {
    const reqRes = await request(app)
      .post('/api/extension/requests')
      .set('Authorization', `Bearer ${empAccess}`)
      .send({ assetId, reason: 'Need laptop for remote work duties' });
    expect(reqRes.status).toBe(201);
    requestId = reqRes.body.request.id;

    const approvals = await request(app).get('/api/extension/approvals').set('Authorization', `Bearer ${supAccess}`);
    expect(approvals.status).toBe(200);
    expect(approvals.body.approvals.some((a: any) => a.id === requestId)).toBe(true);

    const approve = await request(app)
      .post(`/api/extension/approvals/${requestId}/approve`)
      .set('Authorization', `Bearer ${supAccess}`)
      .send({ comment: 'Looks good' });
    expect(approve.status).toBe(200);
    expect(approve.body.request.status).toBe('PENDING_ADMIN_APPROVAL');

    // Ownership must still be unassigned
    const asset = await request(app).get(`/api/assets/${assetId}`).set('Authorization', `Bearer ${adminAccess}`);
    expect(asset.body.asset.currentAssignedUserId).toBeNull();
  });

  it('enforces chat policies and blocks unauthorized conversation reads', async () => {
    const blocked = await request(app)
      .post('/api/extension/chat/conversations/direct')
      .set('Authorization', `Bearer ${empAccess}`)
      .send({ recipientId: emp2Id });
    expect(blocked.status).toBe(403);

    const ok = await request(app)
      .post('/api/extension/chat/conversations/direct')
      .set('Authorization', `Bearer ${empAccess}`)
      .send({ recipientId: supId });
    expect(ok.status).toBe(201);
    convId = ok.body.conversationId;

    const msg = await request(app)
      .post('/api/extension/chat/messages')
      .set('Authorization', `Bearer ${empAccess}`)
      .send({ conversationId: convId, content: 'Hi from AssetFlow Companion!' });
    expect(msg.status).toBe(201);

    const snoop = await request(app)
      .get(`/api/extension/chat/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${emp2Access}`);
    expect(snoop.status).toBe(403);
  });

  it('revokes extension session cleanly on logout', async () => {
    const logout = await request(app).post('/api/extension/auth/logout').set('Authorization', `Bearer ${empAccess}`);
    expect(logout.status).toBe(200);

    const me = await request(app).get('/api/extension/auth/me').set('Authorization', `Bearer ${empAccess}`);
    expect(me.status).toBe(401);
  });
});
