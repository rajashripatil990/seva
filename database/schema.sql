-- Seva Foundation – NGO Management Software
-- SQLite Database Schema (automatically initialized by database/db.js using sql.js)

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_login TEXT
);

CREATE TABLE IF NOT EXISTS beneficiaries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  beneficiary_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  mobile_number TEXT NOT NULL,
  email TEXT,
  address TEXT NOT NULL,
  family_size INTEGER NOT NULL DEFAULT 1 CHECK (family_size >= 1 AND family_size <= 50),
  notes TEXT,
  registration_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS help_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_code TEXT NOT NULL UNIQUE,
  beneficiary_id INTEGER NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN ('Food', 'Medical & Healthcare', 'Education & Books', 'Civic & Financial Aid')
  ),
  description TEXT NOT NULL,
  urgency TEXT NOT NULL DEFAULT 'Medium' CHECK (urgency IN ('Low', 'Medium', 'High', 'Urgent')),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (
    status IN ('Pending', 'Under Review', 'Approved', 'In Progress', 'Completed', 'Rejected')
  ),
  request_date TEXT NOT NULL,
  remarks TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (beneficiary_id) REFERENCES beneficiaries(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS request_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  help_request_id INTEGER NOT NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL CHECK (
    new_status IN ('Pending', 'Under Review', 'Approved', 'In Progress', 'Completed', 'Rejected')
  ),
  note TEXT,
  changed_by INTEGER,
  changed_at TEXT NOT NULL,
  FOREIGN KEY (help_request_id) REFERENCES help_requests(id) ON DELETE CASCADE,
  FOREIGN KEY (changed_by) REFERENCES admins(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_beneficiaries_mobile ON beneficiaries(mobile_number);
CREATE INDEX IF NOT EXISTS idx_help_requests_status ON help_requests(status);
CREATE INDEX IF NOT EXISTS idx_help_requests_category ON help_requests(category);
CREATE INDEX IF NOT EXISTS idx_help_requests_beneficiary ON help_requests(beneficiary_id);
CREATE INDEX IF NOT EXISTS idx_history_help_request ON request_status_history(help_request_id);
