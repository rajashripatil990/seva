import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import {
  all,
  generateNextCode,
  get,
  getDatabaseFilePath,
  initDatabase,
  run,
  transaction,
} from './database/db.js';

dotenv.config();

const scryptAsync = promisify(crypto.scrypt);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, 'public');

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const COOKIE_NAME = 'seva_admin_session';
const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

const VALID_CATEGORIES = new Set([
  'Food',
  'Medical & Healthcare',
  'Education & Books',
  'Civic & Financial Aid',
]);
const VALID_URGENCY = new Set(['Low', 'Medium', 'High', 'Urgent']);
const VALID_STATUSES = new Set([
  'Pending',
  'Under Review',
  'Approved',
  'In Progress',
  'Completed',
  'Rejected',
]);

function cleanStr(val) {
  if (val === undefined || val === null) return '';
  return String(val).trim();
}

function optionalStr(val) {
  const s = cleanStr(val);
  return s.length > 0 ? s : null;
}

function isValidEmail(email) {
  return Boolean(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
}

function isValidMobile(mobile) {
  const digits = mobile.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function nowIso() {
  return new Date().toISOString();
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, 64);
  return `${salt}:${Buffer.from(derived).toString('hex')}`;
}

async function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = await scryptAsync(password, salt, 64);
  const actualBuf = Buffer.from(derived);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function signSessionToken(admin) {
  const payload = {
    sub: admin.id,
    email: admin.email,
    name: admin.full_name,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest();
  let providedSig;
  try {
    providedSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }
  if (expectedSig.length !== providedSig.length) return null;
  if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload || !payload.sub || !payload.exp || Date.now() > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function signConfirmationToken(requestCode) {
  const payload = {
    request_code: String(requestCode || ''),
    purpose: 'request_confirmation',
    exp: Date.now() + 24 * 60 * 60 * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyConfirmationToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest();
  let providedSig;
  try {
    providedSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }
  if (expectedSig.length !== providedSig.length) return null;
  if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (
      !payload ||
      payload.purpose !== 'request_confirmation' ||
      !payload.request_code ||
      !payload.exp ||
      Date.now() > payload.exp
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function isHttpsRequest(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return Boolean(req.secure || proto === 'https');
}

function setSessionCookie(req, res, token) {
  const maxAgeSec = Math.floor(TOKEN_TTL_MS / 1000);
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function verifyMutationOrigin(req, res, next) {
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
  if (safeMethods.has(req.method)) {
    return next();
  }
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return next();
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (origin && host) {
    try {
      if (new URL(origin).host === host) {
        return next();
      }
    } catch {
      // Invalid origin URL
    }
  }
  return res.status(403).json({
    success: false,
    message: 'Request blocked by origin verification.',
  });
}

function requireAdminAuth(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  const payload = verifySessionToken(token);
  if (!payload) {
    return res.status(401).json({
      success: false,
      message: 'Administrator authentication is required.',
    });
  }

  const admin = get(
    'SELECT id, full_name, email, created_at, last_login FROM admins WHERE id = ?',
    [payload.sub]
  );
  if (!admin) {
    clearSessionCookie(req, res);
    return res.status(401).json({
      success: false,
      message: 'Session is no longer valid. Please sign in again.',
    });
  }

  req.admin = admin;
  return next();
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());

// Health endpoint
app.get('/api/health', (req, res) => {
  try {
    const tables = all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
    return res.json({
      success: true,
      database: 'SQLite (sql.js)',
      dbPath: path.basename(getDatabaseFilePath()),
      tables: tables.map((t) => t.name),
    });
  } catch (err) {
    return res.status(503).json({
      success: false,
      message: 'SQLite database is not initialized.',
      error: err.message,
    });
  }
});

// Public Home Statistics Endpoint
app.get('/api/public/overview', (req, res) => {
  try {
    const statsRow = get(`
      SELECT
        COUNT(*) AS totalLogged,
        SUM(CASE WHEN status IN ('Pending', 'Under Review') THEN 1 ELSE 0 END) AS pendingReview,
        SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END) AS approved,
        SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END) AS inProgress,
        SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed
      FROM help_requests
    `);

    return res.json({
      success: true,
      data: {
        requestStats: {
          totalLogged: Number(statsRow?.totalLogged || 0),
          pendingReview: Number(statsRow?.pendingReview || 0),
          approved: Number(statsRow?.approved || 0),
          inProgress: Number(statsRow?.inProgress || 0),
          completed: Number(statsRow?.completed || 0),
        },
      },
    });
  } catch (err) {
    console.error('[Public Overview Error]', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to load request statistics.',
    });
  }
});

// Public Submit Help Request Endpoint
app.post('/api/requests', (req, res) => {
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) {
        return res.status(403).json({
          success: false,
          message: 'Cross-origin request blocked.',
        });
      }
    } catch {
      return res.status(403).json({
        success: false,
        message: 'Invalid request origin.',
      });
    }
  }
  try {
    const applicantName = cleanStr(req.body.applicant_name || req.body.full_name);
    const mobileNumber = cleanStr(req.body.mobile_number);
    const email = optionalStr(req.body.email);
    const address = cleanStr(req.body.address);
    const category = cleanStr(req.body.category);
    const urgency = cleanStr(req.body.urgency) || 'Medium';
    const description = cleanStr(req.body.description);

    if (applicantName.length < 2 || applicantName.length > 120) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid applicant name (2 to 120 characters).',
      });
    }
    if (!isValidMobile(mobileNumber)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid mobile number (7 to 15 digits).',
      });
    }
    if (!email || !isValidEmail(email)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address.',
      });
    }
    if (address.length < 5 || address.length > 300) {
      return res.status(400).json({
        success: false,
        message: 'Please enter your complete residential address (at least 5 characters).',
      });
    }
    if (!VALID_CATEGORIES.has(category)) {
      return res.status(400).json({
        success: false,
        message: 'Please choose one of: Food, Medical & Healthcare, Education & Books, or Civic & Financial Aid.',
      });
    }
    if (!VALID_URGENCY.has(urgency)) {
      return res.status(400).json({
        success: false,
        message: 'Please choose a valid urgency level (Low, Medium, High, or Urgent).',
      });
    }
    if (description.length < 5 || description.length > 2000) {
      return res.status(400).json({
        success: false,
        message: 'Please describe your need in at least 5 characters.',
      });
    }

    // Prevent accidental duplicate submissions within 20 seconds
    const recentDup = get(
      `SELECT hr.request_code, hr.created_at
       FROM help_requests hr
       JOIN beneficiaries b ON b.id = hr.beneficiary_id
       WHERE b.mobile_number = ? AND hr.category = ? AND LOWER(hr.description) = LOWER(?)
       ORDER BY hr.id DESC
       LIMIT 1`,
      [mobileNumber, category, description]
    );
    if (recentDup && Date.now() - Date.parse(recentDup.created_at) < 20000) {
      return res.status(409).json({
        success: false,
        message: `A matching request (${recentDup.request_code}) was just submitted moments ago.`,
      });
    }

    const today = todayIso();
    const ts = nowIso();

    const created = transaction(() => {
      let beneficiary = get(
        'SELECT id, beneficiary_code FROM beneficiaries WHERE mobile_number = ? LIMIT 1',
        [mobileNumber]
      );

      if (!beneficiary) {
        const beneficiaryCode = generateNextCode('beneficiaries', 'beneficiary_code', 'BEN');
        const benRes = run(
          `INSERT INTO beneficiaries
            (beneficiary_code, full_name, mobile_number, email, address, family_size, notes, registration_date, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
          [
            beneficiaryCode,
            applicantName,
            mobileNumber,
            email,
            address,
            'Registered via public Submit Help Request portal.',
            today,
            ts,
            ts,
          ]
        );
        beneficiary = {
          id: benRes.lastInsertRowid,
          beneficiary_code: beneficiaryCode,
        };
      } else {
        run(
          `UPDATE beneficiaries
           SET full_name = ?, email = ?, address = ?, updated_at = ?
           WHERE id = ?`,
          [applicantName, email, address, ts, beneficiary.id]
        );
      }

      const requestCode = generateNextCode('help_requests', 'request_code', 'REQ');
      const reqRes = run(
        `INSERT INTO help_requests
          (request_code, beneficiary_id, category, description, urgency, status, request_date, remarks, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'Pending', ?, ?, ?, ?)`,
        [
          requestCode,
          beneficiary.id,
          category,
          description,
          urgency,
          today,
          'Submitted via public help request portal.',
          ts,
          ts,
        ]
      );

      run(
        `INSERT INTO request_status_history (help_request_id, previous_status, new_status, note, changed_by, changed_at)
         VALUES (?, NULL, 'Pending', ?, NULL, ?)`,
        [reqRes.lastInsertRowid, 'Help request submitted via public portal.', ts]
      );

      const confirmed = get(
        `SELECT hr.id, hr.request_code, hr.category, hr.urgency, hr.status, hr.request_date,
                b.beneficiary_code
         FROM help_requests hr
         JOIN beneficiaries b ON b.id = hr.beneficiary_id
         WHERE hr.id = ?`,
        [reqRes.lastInsertRowid]
      );

      if (!confirmed) {
        throw new Error('Failed to verify persisted request record in SQLite.');
      }
      return confirmed;
    });

    return res.status(201).json({
      success: true,
      message: `Help request ${created.request_code} submitted and saved successfully.`,
      data: {
        ...created,
        confirmation_token: signConfirmationToken(created.request_code),
      },
    });
  } catch (err) {
    console.error('[Submit Request Error]', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to save help request. Please try again.',
    });
  }
});

// Read-only Confirmation Lookup Endpoint (prevents duplicate POST on refresh, exposes no PII)
app.get('/api/requests/confirmation', (req, res) => {
  try {
    const token = cleanStr(req.query.token);
    const payload = verifyConfirmationToken(token);
    if (!payload) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or missing request confirmation reference.',
      });
    }

    const row = get(
      `SELECT request_code, category, urgency, status, request_date
       FROM help_requests
       WHERE request_code = ?
       LIMIT 1`,
      [payload.request_code]
    );

    if (!row) {
      return res.status(404).json({
        success: false,
        message: 'Confirmed help request record was not found.',
      });
    }

    return res.json({
      success: true,
      data: row,
    });
  } catch (err) {
    console.error('[Request Confirmation Error]', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to load request confirmation details.',
    });
  }
});

// Admin Auth Endpoints
app.use('/api/admin', verifyMutationOrigin);

app.get('/api/admin/setup-status', (req, res) => {
  try {
    const row = get('SELECT COUNT(*) AS total FROM admins');
    return res.json({
      success: true,
      data: {
        needsSetup: Number(row?.total || 0) === 0,
      },
    });
  } catch (err) {
    console.error('[Setup Status Error]', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to check administrator setup status.',
    });
  }
});

app.post('/api/admin/setup', async (req, res) => {
  try {
    const existingCount = Number(get('SELECT COUNT(*) AS total FROM admins')?.total || 0);
    if (existingCount > 0) {
      return res.status(409).json({
        success: false,
        message: 'An administrator account already exists. Please sign in.',
      });
    }

    const fullName = cleanStr(req.body.full_name);
    const email = cleanStr(req.body.email).toLowerCase();
    const password = String(req.body.password || '');

    if (fullName.length < 2) {
      return res.status(400).json({ success: false, message: 'Full name must be at least 2 characters.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid administrator email address.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ success: false, message: 'Password must be at least 8 characters long.' });
    }

    const passwordHash = await hashPassword(password);
    const ts = nowIso();

    const admin = transaction(() => {
      const countCheck = Number(get('SELECT COUNT(*) AS total FROM admins')?.total || 0);
      if (countCheck > 0) {
        const conflictErr = new Error('Administrator already configured.');
        conflictErr.statusCode = 409;
        throw conflictErr;
      }

      const insertRes = run(
        `INSERT INTO admins (full_name, email, password_hash, created_at, last_login)
         VALUES (?, ?, ?, ?, ?)`,
        [fullName, email, passwordHash, ts, ts]
      );
      return get('SELECT id, full_name, email, created_at, last_login FROM admins WHERE id = ?', [
        insertRes.lastInsertRowid,
      ]);
    });

    const token = signSessionToken(admin);
    setSessionCookie(req, res, token);

    return res.status(201).json({
      success: true,
      message: 'Administrator account created and signed in.',
      data: { admin },
    });
  } catch (err) {
    if (err.statusCode === 409) {
      return res.status(409).json({ success: false, message: err.message });
    }
    console.error('[Admin Setup Error]', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to create administrator account.',
    });
  }
});

app.post('/api/admin/login', async (req, res) => {
  try {
    const email = cleanStr(req.body.email).toLowerCase();
    const password = String(req.body.password || '');

    if (!isValidEmail(email) || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required.',
      });
    }

    const adminRow = get(
      'SELECT id, full_name, email, password_hash, created_at FROM admins WHERE email = ? LIMIT 1',
      [email]
    );
    if (!adminRow) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    const ok = await verifyPassword(password, adminRow.password_hash);
    if (!ok) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    const ts = nowIso();
    run('UPDATE admins SET last_login = ? WHERE id = ?', [ts, adminRow.id]);

    const admin = {
      id: adminRow.id,
      full_name: adminRow.full_name,
      email: adminRow.email,
      created_at: adminRow.created_at,
      last_login: ts,
    };

    const token = signSessionToken(admin);
    setSessionCookie(req, res, token);

    return res.json({
      success: true,
      message: 'Signed in successfully.',
      data: { admin },
    });
  } catch (err) {
    console.error('[Admin Login Error]', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to sign in right now.',
    });
  }
});

app.post('/api/admin/logout', (req, res) => {
  clearSessionCookie(req, res);
  return res.json({
    success: true,
    message: 'Signed out successfully.',
  });
});

app.get('/api/admin/me', requireAdminAuth, (req, res) => {
  return res.json({
    success: true,
    data: { admin: req.admin },
  });
});

// Protected Admin Dashboard APIs
app.get('/api/admin/stats', requireAdminAuth, (req, res) => {
  try {
    const reqStats = get(`
      SELECT
        COUNT(*) AS totalRequests,
        SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pendingRequests,
        SUM(CASE WHEN status = 'Under Review' THEN 1 ELSE 0 END) AS underReviewRequests,
        SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END) AS approvedRequests,
        SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END) AS inProgressRequests,
        SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completedRequests,
        SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END) AS rejectedRequests
      FROM help_requests
    `);

    const benCount = get('SELECT COUNT(*) AS totalBeneficiaries FROM beneficiaries');

    const categoryRows = all(`
      SELECT category,
        COUNT(*) AS total,
        SUM(CASE WHEN status IN ('Pending', 'Under Review') THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN status IN ('Approved', 'In Progress') THEN 1 ELSE 0 END) AS active,
        SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed
      FROM help_requests
      GROUP BY category
    `);

    return res.json({
      success: true,
      data: {
        totalRequests: Number(reqStats?.totalRequests || 0),
        pendingRequests: Number(reqStats?.pendingRequests || 0),
        underReviewRequests: Number(reqStats?.underReviewRequests || 0),
        approvedRequests: Number(reqStats?.approvedRequests || 0),
        inProgressRequests: Number(reqStats?.inProgressRequests || 0),
        completedRequests: Number(reqStats?.completedRequests || 0),
        rejectedRequests: Number(reqStats?.rejectedRequests || 0),
        totalBeneficiaries: Number(benCount?.totalBeneficiaries || 0),
        categories: categoryRows,
      },
    });
  } catch (err) {
    console.error('[Admin Stats Error]', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to load dashboard statistics.',
    });
  }
});

app.get('/api/admin/requests', requireAdminAuth, (req, res) => {
  try {
    const search = cleanStr(req.query.search);
    const category = cleanStr(req.query.category);
    const status = cleanStr(req.query.status);
    const urgency = cleanStr(req.query.urgency);

    const conditions = [];
    const params = [];

    if (search) {
      const like = `%${search}%`;
      conditions.push(
        '(hr.request_code LIKE ? OR b.full_name LIKE ? OR b.mobile_number LIKE ? OR COALESCE(b.email, \'\') LIKE ? OR b.beneficiary_code LIKE ?)'
      );
      params.push(like, like, like, like, like);
    }
    if (category && VALID_CATEGORIES.has(category)) {
      conditions.push('hr.category = ?');
      params.push(category);
    }
    if (status && VALID_STATUSES.has(status)) {
      conditions.push('hr.status = ?');
      params.push(status);
    }
    if (urgency && VALID_URGENCY.has(urgency)) {
      conditions.push('hr.urgency = ?');
      params.push(urgency);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = all(
      `SELECT hr.*,
              b.beneficiary_code, b.full_name AS applicant_name, b.mobile_number,
              b.email, b.address
       FROM help_requests hr
       JOIN beneficiaries b ON b.id = hr.beneficiary_id
       ${whereClause}
       ORDER BY hr.id DESC`,
      params
    );

    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[Admin List Requests Error]', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to fetch help requests.',
    });
  }
});

app.get('/api/admin/requests/:id', requireAdminAuth, (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid help request ID.' });
    }

    const row = get(
      `SELECT hr.*,
              b.beneficiary_code, b.full_name AS applicant_name, b.mobile_number,
              b.email, b.address, b.family_size
       FROM help_requests hr
       JOIN beneficiaries b ON b.id = hr.beneficiary_id
       WHERE hr.id = ?`,
      [id]
    );
    if (!row) {
      return res.status(404).json({ success: false, message: 'Help request not found.' });
    }

    const history = all(
      `SELECT rsh.*, a.full_name AS changed_by_name
       FROM request_status_history rsh
       LEFT JOIN admins a ON a.id = rsh.changed_by
       WHERE rsh.help_request_id = ?
       ORDER BY rsh.id DESC`,
      [id]
    );

    return res.json({
      success: true,
      data: {
        ...row,
        history,
      },
    });
  } catch (err) {
    console.error('[Admin Get Request Error]', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to load help request details.',
    });
  }
});

app.patch('/api/admin/requests/:id/status', requireAdminAuth, (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid help request ID.' });
    }

    const nextStatus = cleanStr(req.body.status);
    const note = optionalStr(req.body.note);

    if (!VALID_STATUSES.has(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid status value selected.',
      });
    }

    const updated = transaction(() => {
      const existing = get('SELECT id, request_code, status FROM help_requests WHERE id = ?', [id]);
      if (!existing) {
        const notFoundErr = new Error('Help request not found.');
        notFoundErr.statusCode = 404;
        throw notFoundErr;
      }

      const ts = nowIso();
      run('UPDATE help_requests SET status = ?, updated_at = ? WHERE id = ?', [nextStatus, ts, id]);
      run(
        `INSERT INTO request_status_history
          (help_request_id, previous_status, new_status, note, changed_by, changed_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          id,
          existing.status,
          nextStatus,
          note || `Status updated from ${existing.status} to ${nextStatus}.`,
          req.admin.id,
          ts,
        ]
      );

      return get('SELECT id, request_code, status, updated_at FROM help_requests WHERE id = ?', [id]);
    });

    return res.json({
      success: true,
      message: `Request ${updated.request_code} updated to ${updated.status}.`,
      data: updated,
    });
  } catch (err) {
    if (err.statusCode === 404) {
      return res.status(404).json({ success: false, message: err.message });
    }
    console.error('[Admin Update Status Error]', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to update request status.',
    });
  }
});

app.delete('/api/admin/requests/:id', requireAdminAuth, (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid help request ID.' });
    }

    const deleted = transaction(() => {
      const existing = get('SELECT id, request_code FROM help_requests WHERE id = ?', [id]);
      if (!existing) {
        const notFoundErr = new Error('Help request not found.');
        notFoundErr.statusCode = 404;
        throw notFoundErr;
      }
      run('DELETE FROM help_requests WHERE id = ?', [id]);
      return existing;
    });

    return res.json({
      success: true,
      message: `Request ${deleted.request_code} deleted successfully.`,
    });
  } catch (err) {
    if (err.statusCode === 404) {
      return res.status(404).json({ success: false, message: err.message });
    }
    console.error('[Admin Delete Request Error]', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to delete help request.',
    });
  }
});

app.get('/api/admin/beneficiaries', requireAdminAuth, (req, res) => {
  try {
    const search = cleanStr(req.query.search);
    const params = [];
    let whereClause = '';

    if (search) {
      const like = `%${search}%`;
      whereClause =
        'WHERE b.beneficiary_code LIKE ? OR b.full_name LIKE ? OR b.mobile_number LIKE ? OR COALESCE(b.email, \'\') LIKE ?';
      params.push(like, like, like, like);
    }

    const rows = all(
      `SELECT b.*,
              (SELECT COUNT(*) FROM help_requests hr WHERE hr.beneficiary_id = b.id) AS request_count
       FROM beneficiaries b
       ${whereClause}
       ORDER BY b.id DESC`,
      params
    );

    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[Admin List Beneficiaries Error]', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to load beneficiaries.',
    });
  }
});

app.get('/api/admin/beneficiaries/:id', requireAdminAuth, (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid beneficiary ID.' });
    }

    const ben = get('SELECT * FROM beneficiaries WHERE id = ?', [id]);
    if (!ben) {
      return res.status(404).json({ success: false, message: 'Beneficiary not found.' });
    }

    const requests = all(
      `SELECT id, request_code, category, urgency, status, request_date, description
       FROM help_requests
       WHERE beneficiary_id = ?
       ORDER BY id DESC`,
      [id]
    );

    return res.json({
      success: true,
      data: {
        ...ben,
        help_requests: requests,
      },
    });
  } catch (err) {
    console.error('[Admin Get Beneficiary Error]', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to fetch beneficiary details.',
    });
  }
});

app.post('/api/admin/beneficiaries', requireAdminAuth, (req, res) => {
  try {
    const fullName = cleanStr(req.body.full_name);
    const mobileNumber = cleanStr(req.body.mobile_number);
    const email = optionalStr(req.body.email);
    const address = cleanStr(req.body.address);
    const familySize = Number.parseInt(req.body.family_size ?? 1, 10);
    const notes = optionalStr(req.body.notes);

    if (fullName.length < 2 || fullName.length > 120) {
      return res.status(400).json({ success: false, message: 'Full name must be between 2 and 120 characters.' });
    }
    if (!isValidMobile(mobileNumber)) {
      return res.status(400).json({ success: false, message: 'Valid mobile number (7 to 15 digits) is required.' });
    }
    if (email && !isValidEmail(email)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }
    if (address.length < 5 || address.length > 300) {
      return res.status(400).json({ success: false, message: 'Complete address (at least 5 characters) is required.' });
    }
    if (!Number.isInteger(familySize) || familySize < 1 || familySize > 50) {
      return res.status(400).json({ success: false, message: 'Family size must be between 1 and 50.' });
    }

    const today = todayIso();
    const ts = nowIso();

    const record = transaction(() => {
      const code = generateNextCode('beneficiaries', 'beneficiary_code', 'BEN');
      const insertRes = run(
        `INSERT INTO beneficiaries
          (beneficiary_code, full_name, mobile_number, email, address, family_size, notes, registration_date, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [code, fullName, mobileNumber, email, address, familySize, notes, today, ts, ts]
      );
      return get('SELECT * FROM beneficiaries WHERE id = ?', [insertRes.lastInsertRowid]);
    });

    return res.status(201).json({
      success: true,
      message: `Beneficiary ${record.beneficiary_code} added successfully.`,
      data: record,
    });
  } catch (err) {
    console.error('[Admin Add Beneficiary Error]', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to save beneficiary record.',
    });
  }
});

// Unknown API routes return clean JSON 404
app.use('/api', (req, res) => {
  res.status(404).json({
    success: false,
    message: `API endpoint not found: ${req.method} ${req.originalUrl}`,
  });
});

// Static HTML/CSS/JS/Image serving
app.use(express.static(publicDir, { extensions: ['html'] }));

app.get('/', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.use((err, req, res, _next) => {
  console.error('[Server Error]', err);
  if (req.path.startsWith('/api')) {
    return res.status(500).json({
      success: false,
      message: 'An unexpected server error occurred.',
    });
  }
  return res.status(500).send('Internal Server Error');
});

async function startServer() {
  await initDatabase();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Seva Foundation server running at http://localhost:${PORT}`);
    console.log(`SQLite database active: ${getDatabaseFilePath()}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Seva Foundation server:', err);
  process.exit(1);
});
