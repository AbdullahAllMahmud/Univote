const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const SEED_PLACEHOLDER_HASH = '$2b$10$SEEDPLACEHOLDERHASH00000000000000000000000000000000000';

const DATABASE_URL_KEYS = ['DATABASE_URL', 'MYSQL_URL', 'MYSQL_PUBLIC_URL'];
let poolConfigError = null;

function getDatabaseUrl() {
    return DATABASE_URL_KEYS.map((key) => process.env[key]).find(Boolean) || null;
}

/**
 * Builds mysql2 pool configuration from DATABASE_URL/MYSQL_URL or DB_* variables.
 */
function buildPoolConfig() {
    const connectionUrl = getDatabaseUrl();
    let host = process.env.DB_HOST || 'localhost';
    let port = Number(process.env.DB_PORT) || 3306;
    let user = process.env.DB_USER || 'root';
    let password = process.env.DB_PASSWORD || '';
    let database = process.env.DB_NAME || 'univote_db';
    let sslParam = null;

    if (connectionUrl) {
        let parsed;
        try {
            parsed = new URL(connectionUrl);
        } catch (_) {
            const configError = new Error('Invalid database connection URL. Use mysql://user:password@host:port/database.');
            configError.code = 'INVALID_DB_URL';
            configError.status = 503;
            poolConfigError = configError;
            parsed = new URL('mysql://localhost:3306/univote_db');
        }
        if (!['mysql:', 'mysql2:'].includes(parsed.protocol)) {
            const configError = new Error('Unsupported database URL protocol. Use a mysql:// connection URL.');
            configError.code = 'INVALID_DB_URL';
            configError.status = 503;
            poolConfigError = configError;
            parsed = new URL('mysql://localhost:3306/univote_db');
        }
        host = parsed.hostname || host;
        port = Number(parsed.port) || 3306;
        user = decodeURIComponent(parsed.username || user);
        password = decodeURIComponent(parsed.password || password);
        database = parsed.pathname.replace(/^\/+/, '') || database;
        sslParam = parsed.searchParams.get('ssl') || parsed.searchParams.get('ssl-mode');
    }

    const poolConfig = {
        host,
        port,
        user,
        password,
        database,
        waitForConnections: true,
        connectionLimit: process.env.VERCEL ? 5 : 10,
        queueLimit: 0,
        timezone: 'Z',
        connectTimeout: Number(process.env.DB_CONNECT_TIMEOUT_MS) || 10000,
        enableKeepAlive: true,
        keepAliveInitialDelay: 0
    };

    const isRemoteHost = !['localhost', '127.0.0.1'].includes(host);
    const sslEnabled = ['true', '1', 'yes', 'required'].includes(String(process.env.DB_SSL || '').toLowerCase());
    const useSsl =
        sslEnabled ||
        (sslParam && sslParam.toLowerCase() !== 'false' && sslParam.toLowerCase() !== 'disabled') ||
        (Boolean(process.env.VERCEL) && isRemoteHost && process.env.DB_SSL !== 'false');

    if (useSsl) {
        poolConfig.ssl = {
            rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false'
        };
        const caCertificate = process.env.DB_SSL_CA;
        if (caCertificate) {
            poolConfig.ssl.ca = caCertificate.replace(/\\n/g, '\n');
        }
    }

    return poolConfig;
}

const poolConfig = buildPoolConfig();
const pool = mysql.createPool(poolConfig);

/**
 * Creates core tables if deploying onto a fresh/empty database (e.g. cloud MySQL).
 */
async function ensureSchemaTables(conn) {
    const statements = [
        `CREATE TABLE IF NOT EXISTS users (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            student_id VARCHAR(40) NOT NULL UNIQUE,
            full_name VARCHAR(120) NOT NULL,
            email VARCHAR(150) NOT NULL UNIQUE,
            department VARCHAR(100) NOT NULL,
            password_hash VARCHAR(255) NOT NULL,
            profile_photo_url VARCHAR(500) NULL,
            role ENUM('voter', 'admin') NOT NULL DEFAULT 'voter',
            is_verified BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_users_role_verified (role, is_verified),
            INDEX idx_users_department (department)
        ) ENGINE=InnoDB`,
        `CREATE TABLE IF NOT EXISTS elections (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            title VARCHAR(180) NOT NULL,
            description TEXT NULL,
            starts_at DATETIME NOT NULL,
            ends_at DATETIME NOT NULL,
            status ENUM('draft', 'active', 'closed') NOT NULL DEFAULT 'draft',
            results_published BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_elections_status_dates (status, starts_at, ends_at)
        ) ENGINE=InnoDB`,
        `CREATE TABLE IF NOT EXISTS positions (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            election_id INT UNSIGNED NOT NULL,
            title VARCHAR(120) NOT NULL,
            display_order INT NOT NULL DEFAULT 1,
            CONSTRAINT fk_positions_election
                FOREIGN KEY (election_id) REFERENCES elections(id)
                ON DELETE CASCADE
                ON UPDATE CASCADE,
            UNIQUE KEY unique_position_per_election (election_id, title),
            INDEX idx_positions_order (election_id, display_order)
        ) ENGINE=InnoDB`,
        `CREATE TABLE IF NOT EXISTS candidates (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            election_id INT UNSIGNED NOT NULL,
            position_id INT UNSIGNED NOT NULL,
            full_name VARCHAR(120) NOT NULL,
            student_id VARCHAR(40) NULL,
            academic_level VARCHAR(80) NULL,
            department VARCHAR(100) NOT NULL,
            slogan VARCHAR(220) NULL,
            manifesto TEXT NOT NULL,
            photo_url VARCHAR(500) NULL,
            CONSTRAINT fk_candidates_election
                FOREIGN KEY (election_id) REFERENCES elections(id)
                ON DELETE CASCADE
                ON UPDATE CASCADE,
            CONSTRAINT fk_candidates_position
                FOREIGN KEY (position_id) REFERENCES positions(id)
                ON DELETE CASCADE
                ON UPDATE CASCADE,
            INDEX idx_candidates_election_position (election_id, position_id)
        ) ENGINE=InnoDB`,
        `CREATE TABLE IF NOT EXISTS voter_participation (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            election_id INT UNSIGNED NOT NULL,
            voter_id INT UNSIGNED NOT NULL,
            receipt_hash VARCHAR(64) NOT NULL,
            cast_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT fk_participation_election
                FOREIGN KEY (election_id) REFERENCES elections(id)
                ON DELETE CASCADE
                ON UPDATE CASCADE,
            CONSTRAINT fk_participation_voter
                FOREIGN KEY (voter_id) REFERENCES users(id)
                ON DELETE CASCADE
                ON UPDATE CASCADE,
            UNIQUE KEY unique_participation (election_id, voter_id),
            INDEX idx_participation_receipt_hash (receipt_hash)
        ) ENGINE=InnoDB`,
        `CREATE TABLE IF NOT EXISTS ballot_choices (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            election_id INT UNSIGNED NOT NULL,
            position_id INT UNSIGNED NOT NULL,
            candidate_id INT UNSIGNED NOT NULL,
            cast_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT fk_choices_election
                FOREIGN KEY (election_id) REFERENCES elections(id)
                ON DELETE CASCADE
                ON UPDATE CASCADE,
            CONSTRAINT fk_choices_position
                FOREIGN KEY (position_id) REFERENCES positions(id)
                ON DELETE CASCADE
                ON UPDATE CASCADE,
            CONSTRAINT fk_choices_candidate
                FOREIGN KEY (candidate_id) REFERENCES candidates(id)
                ON DELETE CASCADE
                ON UPDATE CASCADE,
            INDEX idx_choices_election_candidate (election_id, candidate_id)
        ) ENGINE=InnoDB`,
        `CREATE TABLE IF NOT EXISTS audit_logs (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id INT UNSIGNED NULL,
            action VARCHAR(100) NOT NULL,
            details TEXT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT fk_audit_user
                FOREIGN KEY (user_id) REFERENCES users(id)
                ON DELETE SET NULL
                ON UPDATE CASCADE,
            INDEX idx_audit_action_created (action, created_at)
        ) ENGINE=InnoDB`
    ];

    for (const sql of statements) {
        await conn.query(sql);
    }
}

/**
 * Safely adds new columns if upgrading an existing database schema.
 */
async function ensureSchemaColumns(conn) {
    const [[dbRow]] = await conn.query('SELECT DATABASE() AS db_name');
    const dbName = (dbRow && dbRow.db_name) || poolConfig.database || 'univote_db';

    const ensureColumn = async (table, column, definition) => {
        const [cols] = await conn.query(
            `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
            [dbName, table, column]
        );
        if (cols.length === 0) {
            await conn.query(`ALTER TABLE \`${table}\` ADD COLUMN ${definition}`);
            console.log(`[DB] Added column ${table}.${column}`);
        }
    };

    await ensureColumn('users', 'profile_photo_url', 'profile_photo_url VARCHAR(500) NULL AFTER password_hash');
    await ensureColumn('users', 'updated_at', 'updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP AFTER created_at');
    await ensureColumn('candidates', 'student_id', 'student_id VARCHAR(40) NULL AFTER full_name');
    await ensureColumn('candidates', 'academic_level', 'academic_level VARCHAR(80) NULL AFTER student_id');
}

/**
 * Seeds demo accounts and sample election on an empty database unless AUTO_SEED=false.
 */
async function ensureInitialSeedData(conn) {
    if (process.env.AUTO_SEED === 'false') return;

    const [[userCount]] = await conn.query('SELECT COUNT(*) AS count FROM users');
    if (Number(userCount.count) > 0) return;

    const adminHash = await bcrypt.hash(process.env.DEMO_ADMIN_PASSWORD || 'Admin@123', 10);
    const studentHash = await bcrypt.hash(process.env.DEMO_STUDENT_PASSWORD || 'Student@123', 10);

    await conn.beginTransaction();
    try {
        const users = [
            ['ADMIN-001', 'Dr. Farhana Rahman', 'admin@univote.edu', 'Computer Science & Engineering', adminHash, 'admin', true],
            ['CSE-2023-001', 'Arafat Hossain', 'arafat@univote.edu', 'Computer Science & Engineering', studentHash, 'voter', true],
            ['CSE-2023-002', 'Nusrat Jahan', 'nusrat@univote.edu', 'Computer Science & Engineering', studentHash, 'voter', true],
            ['EEE-2023-014', 'Tanvir Ahmed', 'tanvir@univote.edu', 'Electrical & Electronic Engineering', studentHash, 'voter', false]
        ];

        let adminUserId = null;
        for (const u of users) {
            const [res] = await conn.query(
                `INSERT IGNORE INTO users (student_id, full_name, email, department, password_hash, role, is_verified)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                u
            );
            if (u[5] === 'admin' && res.insertId) {
                adminUserId = res.insertId;
            }
        }

        const [[electionCount]] = await conn.query('SELECT COUNT(*) AS count FROM elections');
        if (Number(electionCount.count) === 0) {
            const [elRes] = await conn.query(
                `INSERT INTO elections (title, description, starts_at, ends_at, status, results_published)
                 VALUES (
                    'Student Council General Election 2026',
                    'Annual campus-wide election to select the executive leadership of the University Student Council for the 2026–2027 academic session.',
                    DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY),
                    DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 DAY),
                    'active',
                    FALSE
                 )`
            );
            const electionId = elRes.insertId;

            const [pos1] = await conn.query('INSERT INTO positions (election_id, title, display_order) VALUES (?, ?, ?)', [electionId, 'President', 1]);
            const [pos2] = await conn.query('INSERT INTO positions (election_id, title, display_order) VALUES (?, ?, ?)', [electionId, 'Vice President', 2]);
            const [pos3] = await conn.query('INSERT INTO positions (election_id, title, display_order) VALUES (?, ?, ?)', [electionId, 'General Secretary', 3]);

            const candidates = [
                [electionId, pos1.insertId, 'Mehedi Hasan Rafi', 'CSE-2022-018', '4th Year B.Sc.', 'Computer Science & Engineering', 'Transparent Governance, Stronger Labs, Smarter Campus.', '1. Establish a 24/7 innovation and robotics lab open to all departments.\n2. Publish monthly Student Council budget breakdowns on the campus portal.\n3. Expand campus Wi-Fi coverage across hostels and central study halls.\n4. Launch an alumni mentorship bridge for final-year students.', '/images/candidates/candidate-1.svg'],
                [electionId, pos1.insertId, 'Sabrina Karim', 'BBA-2022-041', '4th Year BBA', 'Business Administration', 'Every Voice Heard, Every Student Empowered.', '1. Increase emergency student welfare and counseling grants.\n2. Introduce extended library hours during midterm and final exam weeks.\n3. Create an inter-departmental student venture fund.\n4. Improve campus shuttle bus scheduling based on class hours.', '/images/candidates/candidate-2.svg'],
                [electionId, pos1.insertId, 'Tariqul Islam', 'EEE-2022-009', '4th Year B.Sc.', 'Electrical & Electronic Engineering', 'Action Over Promises — Building Campus Excellence.', '1. Upgrade central auditorium AV systems and solar power backup.\n2. Negotiate academic software and research database licenses.\n3. Host annual inter-university technical and cultural festivals.\n4. Strengthen student representation on academic grievance panels.', '/images/candidates/candidate-3.svg'],
                [electionId, pos2.insertId, 'Nadia Sultana', 'SWE-2023-012', '3rd Year B.Sc.', 'Software Engineering', 'Inclusive Clubs, Modern Academics, Unified Campus.', '1. Digitize student club approvals and event room bookings.\n2. Guarantee fair funding distribution across technical and cultural clubs.\n3. Host monthly open town halls between deans and class representatives.', '/images/candidates/candidate-4.svg'],
                [electionId, pos2.insertId, 'Rashedul Alam', 'CE-2023-027', '3rd Year B.Sc.', 'Civil Engineering', 'Better Spaces, Safer Campus, Active Athletics.', '1. Renovate outdoor sports courts and modernize gymnasium equipment.\n2. Improve campus pedestrian lighting and covered walkways.\n3. Establish peer-tutoring circles for first-year foundational courses.', '/images/candidates/candidate-5.svg'],
                [electionId, pos2.insertId, 'Farzana Yeasmin', 'ECO-2023-019', '3rd Year B.A.', 'Economics', 'Accountable Leadership for Student Welfare.', '1. Audit cafeteria hygiene and introduce affordable student meal plans.\n2. Launch a textbook exchange bank to cut semester costs for students.\n3. Expand paid on-campus research and teaching assistantships.', '/images/candidates/candidate-6.svg'],
                [electionId, pos3.insertId, 'Imran Mahmud', 'CSE-2023-033', '3rd Year B.Sc.', 'Computer Science & Engineering', 'Precision, Paperless Operations & Zero Bottlenecks.', '1. Automate Student Council meeting minutes and resolution tracking.\n2. Build a centralized volunteer credit portal for campus events.\n3. Deliver weekly newsletter digests summarizing council decisions.', '/images/candidates/candidate-7.svg'],
                [electionId, pos3.insertId, 'Tasnim Tabassum', 'ENG-2023-008', '3rd Year B.A.', 'English & Humanities', 'Connecting Societies, Empowering Creativity.', '1. Standardize inter-club collaboration calendars to avoid event clashes.\n2. Create a student media and campus journalism fellowship.\n3. Streamline certificate issuance for extracurricular achievements.', '/images/candidates/candidate-8.svg']
            ];

            await conn.query(
                `INSERT INTO candidates (election_id, position_id, full_name, student_id, academic_level, department, slogan, manifesto, photo_url)
                 VALUES ?`,
                [candidates]
            );

            await conn.query(
                'INSERT INTO audit_logs (user_id, action, details) VALUES (?, ?, ?)',
                [adminUserId, 'ELECTION_CREATED', 'Initialized Student Council General Election 2026 with 3 positions and 8 candidates.']
            );
        }

        await conn.commit();
        console.log('[DB] Auto-seeded initial university accounts and sample election.');
    } catch (err) {
        await conn.rollback();
        throw err;
    }
}

/**
 * Verifies MySQL connectivity, ensures tables/columns exist, seeds empty DBs, and upgrades placeholder hashes.
 */
async function initDatabase() {
    const connectionUrl = getDatabaseUrl();
    const hasAnyIndividualConfig = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']
        .some((key) => process.env[key]);
    const missingIndividualConfig = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']
        .filter((key) => !process.env[key]);

    if (process.env.VERCEL && !connectionUrl && !hasAnyIndividualConfig) {
        const err = new Error('Database not configured: add DATABASE_URL (recommended) or DB_HOST, DB_USER, DB_PASSWORD, and DB_NAME in Vercel Environment Variables, then redeploy.');
        err.status = 503;
        err.code = 'MISSING_DB_ENV';
        throw err;
    }
    if (process.env.VERCEL && !connectionUrl && missingIndividualConfig.length > 0) {
        const err = new Error(`Incomplete database configuration: missing ${missingIndividualConfig.join(', ')}. Add DATABASE_URL instead, or set all required DB_* variables.`);
        err.status = 503;
        err.code = 'INCOMPLETE_DB_ENV';
        throw err;
    }
    if (poolConfigError) throw poolConfigError;

    const conn = await pool.getConnection();
    try {
        await conn.ping();
        await conn.query("SET time_zone = '+00:00'");
        console.log(`[DB] Connected to MySQL database "${poolConfig.database}"`);

        await ensureSchemaTables(conn);
        await ensureSchemaColumns(conn);
        await ensureInitialSeedData(conn);

        const [placeholderUsers] = await conn.query(
            'SELECT id, role FROM users WHERE password_hash = ?',
            [SEED_PLACEHOLDER_HASH]
        );

        if (placeholderUsers.length > 0) {
            const adminHash = await bcrypt.hash(process.env.DEMO_ADMIN_PASSWORD || 'Admin@123', 10);
            const studentHash = await bcrypt.hash(process.env.DEMO_STUDENT_PASSWORD || 'Student@123', 10);

            for (const u of placeholderUsers) {
                const hash = u.role === 'admin' ? adminHash : studentHash;
                await conn.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, u.id]);
            }
            console.log(`[DB] Initialized bcrypt hashes for ${placeholderUsers.length} seeded account(s).`);
        }
    } finally {
        conn.release();
    }
}

module.exports = {
    pool,
    initDatabase,
    buildPoolConfig,
    SEED_PLACEHOLDER_HASH
};
