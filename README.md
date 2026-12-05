# Seva Foundation – NGO Management Software

A full-stack MCA mini-project built with **HTML5**, **CSS3**, **Vanilla JavaScript**, **Node.js**, **Express.js**, and **SQLite (`sql.js`)**. Runs locally on Windows, macOS, and Linux with zero native build tools required.

---

## Pages & Features

1. **Home (`/index.html`)**
   - Hero section introducing Seva Foundation's community relief portal.
   - About Seva Foundation (Mission & Purpose + intake highlights).
   - Live SQLite-backed Request Statistics (`Requests Logged`, `Pending Review`, `Approved Cases`, `Completed`).
   - Simple Three-Step Relief Process (`How It Works`).
   - Community Impact Success Stories (`Before → Help Provided → Result`).
2. **Assistance Categories (`/categories.html`)**
   - Responsive 2×2 desktop / 1-column mobile layout featuring Seva Foundation's four official categories:
     - **Food**
     - **Medical & Healthcare**
     - **Education & Books**
     - **Civic & Financial Aid**
   - Clicking **Request Help** opens `/submit-request.html?category=...` with the category preselected.
3. **Submit Help Request (`/submit-request.html`)**
   - Collects Applicant Name, Mobile Number, Email Address, Residential Address, Category, Urgency (`Low`, `Medium`, `High`, `Urgent`), and Need Description.
   - Validates inputs client-side and server-side, stores records in SQLite (`beneficiaries`, `help_requests`, and `request_status_history`), generates a unique Request ID (`REQ-YYYY-XXXX`), and prevents accidental duplicate submissions.
4. **Admin Dashboard (`/admin-dashboard.html`)**
   - Protected by salted password hashing (`crypto.scrypt`) and `HttpOnly` signed session cookies.
   - On first launch with an empty database, presents a one-time **Create Administrator Account** form; once created, requires **Admin Sign In**.
   - Modules:
     - **Dashboard Overview**: Live KPI counts and recent requests table.
     - **Help Request Management**: Search by Request ID/name/mobile/email, filter by category/status, inspect full details & status history, update statuses (`Pending`, `Under Review`, `Approved`, `In Progress`, `Completed`, `Rejected`), and delete requests.
     - **Beneficiary Management**: Search beneficiary profiles, view linked help requests, and add new beneficiaries (`BEN-YYYY-XXXX`).
     - **Assistance Categories**: Live category-wise request counts across the four official programs.

---

## Project Structure

```text
seva-foundation-ngo-management/
├── database/
│   ├── db.js                  # sql.js SQLite loader, atomic disk persistence, parameterized helpers
│   ├── schema.sql             # Relational SQLite tables, foreign keys, and indexes
│   └── seva_foundation.sqlite # Auto-created SQLite database file (gitignored)
├── public/
│   ├── css/
│   │   └── styles.css         # Responsive Blue & White theme stylesheet
│   ├── images/                # Local portal and category images
│   ├── js/
│   │   ├── api.js             # Relative /api fetch client, escaping, badges, modals, toasts
│   │   ├── common.js          # Mobile navigation drawer toggle
│   │   ├── home.js            # Live statistics loader for index.html
│   │   ├── submit-request.js  # Form validation, category preselection, submission handler
│   │   └── admin-dashboard.js # Admin setup/login gate and dashboard modules
│   ├── index.html
│   ├── categories.html
│   ├── submit-request.html
│   └── admin-dashboard.html
├── scripts/
│   ├── build.js               # Syntax checks and static build preparation
│   ├── lint.js                # Syntax and constraint verification
│   └── verify-app.js          # End-to-end API & SQLite persistence verification suite
├── .env.example
├── .gitignore
├── package.json
├── README.md
└── server.js                  # Express server, API routes, session auth, static hosting
```

---

## Running Locally in VS Code on Windows

1. **Prerequisites**: Install [Node.js](https://nodejs.org/) (v18 or later).
2. **Open the folder in VS Code** and open a terminal (`Ctrl + \``).
3. **Install dependencies**:
   ```bash
   npm install
   ```
4. *(Optional)* Copy `.env.example` to `.env` and set a custom `SESSION_SECRET`:
   ```powershell
   copy .env.example .env
   ```
5. *(Optional)* Pre-initialize the SQLite database file:
   ```bash
   npm run init-db
   ```
6. **Start the server**:
   ```bash
   npm start
   ```
7. **Open in browser**:
   - Home: `http://localhost:3000/index.html`
   - Assistance Categories: `http://localhost:3000/categories.html`
   - Submit Help Request: `http://localhost:3000/submit-request.html`
   - Admin Dashboard: `http://localhost:3000/admin-dashboard.html`

> **First-Time Admin Setup**: Open `http://localhost:3000/admin-dashboard.html` and create your administrator account on first launch. No default password is hardcoded.

---

## Verification Commands

- `npm run lint` — Checks JavaScript syntax and project compliance rules.
- `npm run build` — Verifies required files, checks syntax, and builds `dist/`.
- `npm run verify` — Starts an isolated test server on a temporary SQLite file, tests public submissions, admin setup/login, status updates, beneficiary management, deletion, and server-restart disk persistence.
