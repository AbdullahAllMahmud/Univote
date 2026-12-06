const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const fs = require('fs');
const { spawn } = require('child_process');
const mysql = require('mysql2/promise');

const MYSQL_CANDIDATES = [
    process.env.MYSQL_BIN,
    'C:\\Program Files\\MySQL\\MySQL Server 8.4\\bin\\mysqld.exe',
    path.join(process.env.USERPROFILE || '', 'mariadb', 'bin', 'mysqld.exe')
].filter(Boolean);
const MYSQL_BIN = MYSQL_CANDIDATES.find((p) => fs.existsSync(p)) || MYSQL_CANDIDATES[0];
const DATA_DIR = path.resolve(__dirname, '..', '..', 'database', 'mysql-data');
const SCHEMA_FILE = path.resolve(__dirname, '..', '..', 'database', 'schema.sql');
const SEED_FILE = path.resolve(__dirname, '..', '..', 'database', 'seed.sql');

async function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function canConnectMySQL(host, port, user, password) {
    try {
        const conn = await mysql.createConnection({ host, port, user, password });
        await conn.ping();
        await conn.end();
        return true;
    } catch (_) {
        return false;
    }
}

async function ensureLocalDataDir() {
    if (!fs.existsSync(DATA_DIR) || fs.readdirSync(DATA_DIR).length === 0) {
        console.log('[Setup] Initializing MySQL data directory at:', DATA_DIR);
        await new Promise((resolve, reject) => {
            const initProc = spawn(MYSQL_BIN, ['--initialize-insecure', `--datadir=${DATA_DIR}`], {
                stdio: 'inherit'
            });
            initProc.on('close', (code) => {
                if (code === 0) resolve();
                else reject(new Error(`mysqld --initialize-insecure exited with code ${code}`));
            });
        });
        console.log('[Setup] MySQL data directory initialized successfully.');
    }
}

async function startLocalMySQL() {
    console.log('[Setup] Starting local MySQL server on port 3306...');
    const proc = spawn(
        MYSQL_BIN,
        [`--datadir=${DATA_DIR}`, '--port=3306', '--console'],
        { detached: true, stdio: 'ignore' }
    );
    proc.unref();

    for (let i = 0; i < 30; i++) {
        await sleep(1000);
        if (await canConnectMySQL('127.0.0.1', 3306, 'root', '')) {
            console.log('[Setup] Local MySQL server is ready for connections.');
            return true;
        }
    }
    throw new Error('Timed out waiting for MySQL server to start on port 3306.');
}

async function runSetup() {
    const host = process.env.DB_HOST || '127.0.0.1';
    const port = Number(process.env.DB_PORT) || 3306;
    const user = process.env.DB_USER || 'root';
    const password = process.env.DB_PASSWORD || '';
    const dbName = process.env.DB_NAME || 'univote_db';

    console.log('=====================================================');
    console.log('   UniVote - Complete Database & System Setup    ');
    console.log('=====================================================');

    let isConnected = await canConnectMySQL(host, port, user, password);

    if (!isConnected && fs.existsSync(MYSQL_BIN)) {
        console.log('[Setup] MySQL not running on port 3306. Setting up local instance...');
        await ensureLocalDataDir();
        await startLocalMySQL();
        isConnected = true;
    }

    if (!isConnected) {
        console.error('[Setup Error] Could not connect to MySQL at ' + host + ':' + port);
        console.error('Please make sure MySQL is started and credentials in backend/.env are correct.');
        process.exit(1);
    }

    console.log(`[Setup] Connected to MySQL. Importing schema & seed into "${dbName}"...`);
    const conn = await mysql.createConnection({
        host,
        port,
        user,
        password,
        multipleStatements: true
    });

    try {
        const schemaSql = fs.readFileSync(SCHEMA_FILE, 'utf8');
        await conn.query(schemaSql);
        console.log('  ✓ database/schema.sql applied successfully.');

        const seedSql = fs.readFileSync(SEED_FILE, 'utf8');
        await conn.query(seedSql);
        console.log('  ✓ database/seed.sql applied successfully.');

        console.log('\n[Setup Complete] All databases, tables, and seed users are ready!');
        console.log('-----------------------------------------------------');
        console.log('Default Demo Accounts:');
        console.log('  - Student Voter: arafat@univote.edu | Student@123');
        console.log('  - Admin Officer: admin@univote.edu  | Admin@123');
        console.log('-----------------------------------------------------');
        console.log('Start the server with: npm start');
        console.log('Then open: http://localhost:5000\n');
    } finally {
        await conn.end();
    }
}

runSetup().catch((err) => {
    console.error('[Setup Failed]:', err.message);
    process.exit(1);
});
