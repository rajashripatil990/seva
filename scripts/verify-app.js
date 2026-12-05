import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const TEST_PORT = 3456;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB_REL = path.join('database', 'verify_temp.sqlite');
const TEST_DB_ABS = path.join(projectRoot, TEST_DB_REL);

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`Assertion failed: ${msg}`);
  }
}

function startTestServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: projectRoot,
      env: {
        ...process.env,
        PORT: String(TEST_PORT),
        SQLITE_DB_PATH: TEST_DB_REL,
        SESSION_SECRET: 'verify-suite-test-secret-key-only',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderrBuf = '';
    let settled = false;

    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString();
    });

    child.on('exit', (code) => {
      if (!settled) {
        settled = true;
        reject(new Error(`Test server exited early (${code}): ${stderrBuf}`));
      }
    });

    const deadline = Date.now() + 10000;
    const poll = async () => {
      if (settled) return;
      try {
        const res = await fetch(`${BASE_URL}/api/health`);
        if (res.ok) {
          settled = true;
          resolve(child);
          return;
        }
      } catch {
        // Server still booting
      }
      if (Date.now() > deadline) {
        settled = true;
        child.kill('SIGTERM');
        reject(new Error(`Timed out waiting for test server on ${BASE_URL}. ${stderrBuf}`));
        return;
      }
      setTimeout(poll, 150);
    };

    poll();
  });
}

function stopTestServer(child) {
  return new Promise((resolve) => {
    if (!child || child.killed || child.exitCode !== null) {
      resolve();
      return;
    }
    child.once('exit', () => resolve());
    child.kill('SIGTERM');
    setTimeout(() => {
      if (child.exitCode === null) {
        child.kill('SIGKILL');
      }
      resolve();
    }, 2000);
  });
}

async function api(urlPath, options = {}, jar = { cookie: '' }) {
  const headers = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(jar.cookie ? { Cookie: jar.cookie } : {}),
  };

  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method: options.method || 'GET',
    headers,
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });

  const setCookie = res.headers.get('set-cookie');
  if (setCookie) {
    const pair = setCookie.split(';')[0];
    if (pair.endsWith('=')) {
      jar.cookie = '';
    } else {
      jar.cookie = pair;
    }
  }

  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json, headers: res.headers };
}

async function run() {
  fs.rmSync(TEST_DB_ABS, { force: true });
  fs.rmSync(`${TEST_DB_ABS}.tmp`, { force: true });

  let serverChild = null;
  try {
    console.log('1. Starting Express + SQLite (sql.js) server...');
    serverChild = await startTestServer();

    const health = await api('/api/health');
    assert(health.status === 200 && health.json.success === true, 'Health check failed');
    const tables = health.json.tables || [];
    for (const expected of ['admins', 'beneficiaries', 'help_requests', 'request_status_history']) {
      assert(tables.includes(expected), `Missing SQLite table: ${expected}`);
    }
    console.log(`   Verified SQLite tables: ${tables.join(', ')}`);

    console.log('2. Checking static HTML, CSS, and JS endpoints...');
    for (const page of [
      '/index.html',
      '/categories.html',
      '/submit-request.html',
      '/request-submitted.html',
      '/admin-dashboard.html',
      '/css/styles.css',
      '/js/api.js',
      '/js/common.js',
      '/js/home.js',
      '/js/submit-request.js',
      '/js/request-submitted.js',
      '/js/admin-dashboard.js',
    ]) {
      const pageRes = await fetch(`${BASE_URL}${page}`);
      assert(pageRes.status === 200, `Expected HTTP 200 for ${page}, got ${pageRes.status}`);
    }

    console.log('3. Testing unauthenticated admin access guard & setup status...');
    const unauthStats = await api('/api/admin/stats');
    assert(unauthStats.status === 401, `Expected 401 on /api/admin/stats, got ${unauthStats.status}`);

    const setupStatus1 = await api('/api/admin/setup-status');
    assert(setupStatus1.status === 200 && setupStatus1.json.data.needsSetup === true, 'Expected needsSetup=true');

    console.log('4. Testing public Help Request validation & submission...');
    const badCat = await api('/api/requests', {
      method: 'POST',
      body: {
        applicant_name: 'Test User',
        mobile_number: '9876543210',
        email: 'user@example.com',
        address: '10 Relief Road, Pune',
        category: 'Other Invalid',
        urgency: 'Medium',
        description: 'Need emergency help',
      },
    });
    assert(badCat.status === 400, `Expected 400 for invalid category, got ${badCat.status}`);

    const validReq = await api('/api/requests', {
      method: 'POST',
      body: {
        applicant_name: 'Asha Deshmukh',
        mobile_number: '9876501234',
        email: 'asha@example.com',
        address: '24 Shanti Nagar, Nagpur',
        category: 'Food',
        urgency: 'High',
        description: 'Need dry ration support for family of four this month.',
      },
    });
    assert(validReq.status === 201 && validReq.json.data?.request_code?.startsWith('REQ-'), 'Help request submit failed');
    assert(validReq.json.data?.confirmation_token, 'Missing confirmation_token in POST /api/requests response');
    const createdReqId = validReq.json.data.id;
    const createdReqCode = validReq.json.data.request_code;
    const confirmationToken = validReq.json.data.confirmation_token;

    const confirmRes = await api(`/api/requests/confirmation?token=${encodeURIComponent(confirmationToken)}`);
    assert(
      confirmRes.status === 200 &&
        confirmRes.json.data?.request_code === createdReqCode &&
        confirmRes.json.data?.category === 'Food' &&
        confirmRes.json.data?.status === 'Pending' &&
        !confirmRes.json.data?.applicant_name,
      `Confirmation lookup mismatch: ${JSON.stringify(confirmRes.json)}`
    );

    const confirmRefresh = await api(`/api/requests/confirmation?token=${encodeURIComponent(confirmationToken)}`);
    assert(confirmRefresh.status === 200 && confirmRefresh.json.data?.request_code === createdReqCode, 'Confirmation refresh failed');

    const badConfirm = await api('/api/requests/confirmation?token=tampered.token');
    assert(badConfirm.status === 400, `Expected 400 for tampered confirmation token, got ${badConfirm.status}`);

    const dupReq = await api('/api/requests', {
      method: 'POST',
      body: {
        applicant_name: 'Asha Deshmukh',
        mobile_number: '9876501234',
        email: 'asha@example.com',
        address: '24 Shanti Nagar, Nagpur',
        category: 'Food',
        urgency: 'High',
        description: 'Need dry ration support for family of four this month.',
      },
    });
    assert(dupReq.status === 409, `Expected 409 duplicate protection, got ${dupReq.status}`);

    const overview = await api('/api/public/overview');
    assert(overview.status === 200 && overview.json.data.requestStats.totalLogged === 1, 'Overview stats mismatch');

    console.log('5. Testing first-run Admin setup, duplicate lock, logout, and login...');
    const jar = { cookie: '' };
    const setupRes = await api(
      '/api/admin/setup',
      {
        method: 'POST',
        body: {
          full_name: 'Seva Coordinator',
          email: 'admin@sevafoundation.org',
          password: 'SecureAdminPassword99',
        },
      },
      jar
    );
    assert(setupRes.status === 201 && jar.cookie, 'Admin setup failed');

    const secondSetup = await api('/api/admin/setup', {
      method: 'POST',
      body: {
        full_name: 'Another User',
        email: 'second@sevafoundation.org',
        password: 'AnotherPassword99',
      },
    });
    assert(secondSetup.status === 409, 'Expected 409 on duplicate admin setup');

    await api('/api/admin/logout', { method: 'POST' }, jar);
    const badLogin = await api(
      '/api/admin/login',
      {
        method: 'POST',
        body: { email: 'admin@sevafoundation.org', password: 'WrongPassword' },
      },
      jar
    );
    assert(badLogin.status === 401, 'Expected 401 for wrong password');

    const goodLogin = await api(
      '/api/admin/login',
      {
        method: 'POST',
        body: { email: 'admin@sevafoundation.org', password: 'SecureAdminPassword99' },
      },
      jar
    );
    assert(goodLogin.status === 200 && jar.cookie, 'Valid admin login failed');

    console.log('6. Testing Admin Help Request status workflow & Beneficiary management...');
    const reqList = await api(`/api/admin/requests?search=${encodeURIComponent(createdReqCode)}`, {}, jar);
    assert(reqList.status === 200 && reqList.json.data.length === 1, 'Search by Request ID failed');

    const statusUpdate = await api(
      `/api/admin/requests/${createdReqId}/status`,
      {
        method: 'PATCH',
        body: { status: 'Approved', note: 'Verified by intake team' },
      },
      jar
    );
    assert(statusUpdate.status === 200 && statusUpdate.json.data.status === 'Approved', 'Status update failed');

    const detail = await api(`/api/admin/requests/${createdReqId}`, {}, jar);
    assert(detail.status === 200 && detail.json.data.history.length >= 2, 'Status history audit trail missing');

    const addBen = await api(
      '/api/admin/beneficiaries',
      {
        method: 'POST',
        body: {
          full_name: 'Ramesh Kulkarni',
          mobile_number: '9988776655',
          email: 'ramesh@example.com',
          family_size: 4,
          address: '45 Civil Lines, Pune',
          notes: 'Registered during field intake',
        },
      },
      jar
    );
    assert(addBen.status === 201 && addBen.json.data.beneficiary_code.startsWith('BEN-'), 'Add beneficiary failed');
    const benId = addBen.json.data.id;

    const benDetail = await api(`/api/admin/beneficiaries/${benId}`, {}, jar);
    assert(benDetail.status === 200 && benDetail.json.data.full_name === 'Ramesh Kulkarni', 'Beneficiary detail failed');

    console.log('7. Restarting server to verify SQLite disk persistence...');
    await stopTestServer(serverChild);
    serverChild = await startTestServer();

    const postRestartJar = { cookie: '' };
    const relogin = await api(
      '/api/admin/login',
      {
        method: 'POST',
        body: { email: 'admin@sevafoundation.org', password: 'SecureAdminPassword99' },
      },
      postRestartJar
    );
    assert(relogin.status === 200, 'Re-login after restart failed');

    const persistedStats = await api('/api/admin/stats', {}, postRestartJar);
    assert(
      persistedStats.status === 200 &&
        persistedStats.json.data.totalRequests === 1 &&
        persistedStats.json.data.approvedRequests === 1 &&
        persistedStats.json.data.totalBeneficiaries === 2,
      `Persistence check failed: ${JSON.stringify(persistedStats.json)}`
    );

    const delReq = await api(`/api/admin/requests/${createdReqId}`, { method: 'DELETE' }, postRestartJar);
    assert(delReq.status === 200, 'Delete help request failed');

    const afterDeleteStats = await api('/api/admin/stats', {}, postRestartJar);
    assert(afterDeleteStats.json.data.totalRequests === 0, 'Deleted request still counted');

    console.log('ALL END-TO-END VERIFICATION CHECKS PASSED!');
  } finally {
    await stopTestServer(serverChild);
    fs.rmSync(TEST_DB_ABS, { force: true });
    fs.rmSync(`${TEST_DB_ABS}.tmp`, { force: true });
  }
}

run().catch((err) => {
  console.error('Verification failed:', err.message || err);
  process.exit(1);
});
