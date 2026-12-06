# University Online Voting System (UniVote CSE)

A complete, production-structured full-stack **University Online Voting System** engineered for the Department of Computer Science & Engineering. Designed with **institutional civic authority**, **cryptographic ballot verification**, **Plus Jakarta Sans** and **Inter** design system, **Node.js + Express.js**, and **MySQL 8.4**.

---

## Key Features & Visual Architecture

### 1. Bespoke Institutional Design System
* **Curated Typography:** Headings crafted in **Plus Jakarta Sans** with optical negative letter-spacing (`-0.025em`) for authoritative editorial presence; high-legibility UI text in **Inter**; timestamps, voter counts, and receipt hashes in **JetBrains Mono** with `tabular-nums`.
* **Elevated Surface Layering:** Handcrafted multi-layer directional shadows, hairline borders (`border-slate-200`), architectural blueprint dot grid patterns, and live emerald status pulses (`.status-pulse-dot`).
* **Distraction-Free Ballot Booth:** Cryptographically sealed ballot terminal with sticky completion meter, candidate profile cards, verified tags, tactile radio card selection, **Manifesto Modal**, and **Review & Confirm Vote Modal**.

### 2. Complete Electoral Modules
* **Landing Page (`frontend/index.html`):** Institutional masthead, real-time polling countdown, live KPI metric strip, active campus elections, 4-step voting workflow, and ACID transaction architecture breakdown.
* **Voter Dashboard (`frontend/dashboard.html`):** Official digital student credential card with verification chip (`Verified Voter` vs `Pending Verification`), and eligible contests directory with live status pills (`Live Voting`, `Voted`, `Closed`).
* **Digital Ballot Booth (`frontend/ballot.html`):** Secure voting booth that issues an immutable **SHA-256 Vote Receipt Hash** upon atomic transaction commit.
* **Public Results Ledger (`frontend/results.html`):** Certified contest tallies, candidate percentages, animated vote progress bars, and certified winner trophies.
* **Admin Commission Console (`frontend/admin.html`):** Executive control panel with 4 real-time KPI cards, election scheduler, candidate roster with photo upload, voter verification table, live tallies, CSV export, and audit trails.
* **Authentication & Profile:** Unified sign-in (`login.html`), student ID registration (`register.html`), account profile settings (`profile.html`), and voter privacy charter (`privacy.html`).

---

## Project Structure

```text
Online_Voting_System/
├── package.json                 # Root npm scripts (npm run setup, npm start, npm run dev)
├── run.bat                      # 1-Click Windows launcher (DB check + server + browser)
├── start-mysql.bat              # Dedicated Windows launcher for local MySQL 8.4
├── README.md                    # System documentation and setup guide
├── database/
│   ├── schema.sql               # Normalized MySQL schema (users, elections, positions, candidates, votes, audit_logs)
│   ├── seed.sql                 # Sample university dataset (1 admin, 3 students, 1 election, 3 positions, 8 candidates)
│   └── mysql-data/              # Local MySQL 8.4 data directory (git-ignored)
├── backend/
│   ├── config/db.js             # MySQL2 connection pool & auto-schema migration
│   ├── middleware/auth.js       # verifyToken, requireAdmin, requireVerifiedVoter
│   ├── routes/
│   │   ├── auth.js              # /api/auth/register, /api/auth/login, /api/auth/me, /api/auth/profile
│   │   ├── elections.js         # Public & voter ballot endpoints + MySQL ACID vote transaction
│   │   └── admin.js             # Admin management, multer uploads, live tally, CSV export, audit logs
│   ├── scripts/
│   │   ├── setup.js             # 1-click database & local MySQL initializer (`npm run setup`)
│   │   └── seed.js              # Database seeder (`npm run seed`)
│   ├── uploads/                 # Candidate & user profile photos uploaded via multer
│   ├── .env                     # Active environment variables
│   ├── .env.example             # Environment template
│   ├── package.json             # Backend dependencies & scripts
│   └── server.js                # Express server (serves REST API + frontend static pages)
└── frontend/
    ├── css/
    │   └── design-system.css    # Plus Jakarta Sans, Inter, shadows, pulses & card tokens
    ├── js/
    │   ├── api.js               # API fetch wrapper, JWT storage, toast notifications, shared navbar
    │   ├── auth.js              # Login & registration handlers
    │   ├── voter.js             # Landing page, voter dashboard, ballot booth, public results
    │   ├── admin.js             # Admin commission console controller
    │   └── profile.js           # Student/admin profile manager & photo uploader
    ├── images/                  # University crest, hero illustration, candidate avatars
    ├── index.html               # Institutional landing portal
    ├── login.html               # Unified authentication with demo accounts
    ├── register.html            # Student voter enrollment
    ├── dashboard.html           # Voter credentials & eligible elections
    ├── ballot.html              # Encrypted digital voting booth
    ├── results.html             # Public certified election results
    ├── admin.html               # Central Election Commission control console
    ├── profile.html             # Account profile & photo upload
    └── privacy.html             # Constitutional ballot secrecy & data ethics policy
```

---

## Security & Electoral Integrity Architecture

1. **Database-Level Duplicate Prevention:** `votes` enforces `UNIQUE KEY unique_vote (election_id, position_id, voter_id)` alongside strict foreign keys.
2. **ACID Transactional Vote Submission:** `POST /api/elections/:id/vote` wraps eligibility checks, time-window validation, multi-row vote insertion, and audit logging inside a single MySQL `beginTransaction()` / `commit()` / `rollback()` block.
3. **Strict Ballot Secrecy:** System audit logs record participation timestamp (`BALLOT_CAST`) and receipt prefix, **never** linking candidate choices to student identity.
4. **Password & Token Security:** Passwords salted and hashed with `bcrypt`, authenticated sessions governed by cryptographically signed JWTs with role guards.

---

## 1-Click Setup & Launch (Windows)

### Option A: Automatic 1-Click Launch (Recommended)
Simply double-click:
```text
run.bat
```
This automatically initializes the local MySQL database, imports the schema and sample seed dataset, starts the Node server, and opens `http://localhost:5000` in your default browser.

### Option B: Terminal / Command Line
1. **Initialize & Seed the Database:**
   ```bash
   npm run setup
   ```
2. **Start the Application:**
   ```bash
   npm start
   ```
3. Open **`http://localhost:5000`** in your browser.

---

## Demo Accounts for Fast Evaluation

| Role | Student ID | Email | Password | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Admin Officer** | `ADMIN-001` | `admin@univote.edu` | `Admin@123` | Verified Admin |
| **Student Voter 1** | `CSE-2023-001` | `arafat@univote.edu` | `Student@123` | Verified Voter |
| **Student Voter 2** | `CSE-2023-002` | `nusrat@univote.edu` | `Student@123` | Verified Voter |
| **Student Voter 3** | `EEE-2023-014` | `tanvir@univote.edu` | `Student@123` | Pending Verification |

*(The Sign In page includes 1-click **Evaluation Demo Account** quick-fill buttons for instant testing).*
