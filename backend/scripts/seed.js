/**
 * Standalone Database Seeder (optional alternative/complement to database/seed.sql).
 * Run with: npm run seed
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');

async function seed() {
    const conn = await pool.getConnection();
    try {
        console.log('[Seed] Initializing sample university accounts and election data...');
        await conn.beginTransaction();

        const adminHash = await bcrypt.hash(process.env.DEMO_ADMIN_PASSWORD || 'Admin@123', 10);
        const studentHash = await bcrypt.hash(process.env.DEMO_STUDENT_PASSWORD || 'Student@123', 10);

        const users = [
            ['ADMIN-001', 'Dr. Farhana Rahman', 'admin@univote.edu', 'Computer Science & Engineering', adminHash, 'admin', true],
            ['CSE-2023-001', 'Arafat Hossain', 'arafat@univote.edu', 'Computer Science & Engineering', studentHash, 'voter', true],
            ['CSE-2023-002', 'Nusrat Jahan', 'nusrat@univote.edu', 'Computer Science & Engineering', studentHash, 'voter', true],
            ['EEE-2023-014', 'Tanvir Ahmed', 'tanvir@univote.edu', 'Electrical & Electronic Engineering', studentHash, 'voter', false]
        ];

        for (const u of users) {
            await conn.query(
                `INSERT INTO users (student_id, full_name, email, department, password_hash, role, is_verified)
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash)`,
                u
            );
        }

        const [existingElections] = await conn.query('SELECT id FROM elections LIMIT 1');
        if (existingElections.length === 0) {
            const [elRes] = await conn.query(
                `INSERT INTO elections (title, description, starts_at, ends_at, status, results_published)
                 VALUES (
                    'Student Council General Election 2026',
                    'Annual campus-wide digital election to choose the executive leadership of the University Student Council for the 2026–2027 academic session.',
                    DATE_SUB(NOW(), INTERVAL 1 DAY),
                    DATE_ADD(NOW(), INTERVAL 7 DAY),
                    'active',
                    FALSE
                 )`
            );
            const electionId = elRes.insertId;

            const [pos1] = await conn.query(
                'INSERT INTO positions (election_id, title, display_order) VALUES (?, ?, ?)',
                [electionId, 'President', 1]
            );
            const [pos2] = await conn.query(
                'INSERT INTO positions (election_id, title, display_order) VALUES (?, ?, ?)',
                [electionId, 'Vice President', 2]
            );
            const [pos3] = await conn.query(
                'INSERT INTO positions (election_id, title, display_order) VALUES (?, ?, ?)',
                [electionId, 'General Secretary', 3]
            );

            const candidates = [
                [electionId, pos1.insertId, 'Mehedi Hasan Rafi', 'Computer Science & Engineering', 'Transparent Governance, Stronger Labs, Smarter Campus.', '1. Establish a 24/7 innovation makerspace.\n2. Publish monthly budget breakdowns.\n3. Expand campus Wi-Fi.', '/images/candidates/candidate-1.svg'],
                [electionId, pos1.insertId, 'Sabrina Karim', 'Business Administration', 'Every Voice Heard, Every Student Empowered.', '1. Increase student welfare grants.\n2. Extend exam-week library hours.\n3. Reform campus shuttle scheduling.', '/images/candidates/candidate-2.svg'],
                [electionId, pos1.insertId, 'Tariqul Islam', 'Electrical & Electronic Engineering', 'Action Over Promises — Building Campus Excellence.', '1. Upgrade auditorium AV and solar backup.\n2. Negotiate student software licenses.\n3. Host flagship tech festivals.', '/images/candidates/candidate-3.svg'],
                [electionId, pos2.insertId, 'Nadia Sultana', 'Software Engineering', 'Inclusive Clubs, Modern Academics, Unified Campus.', '1. Digitize club approvals.\n2. Guarantee fair society funding.\n3. Monthly faculty-student town halls.', '/images/candidates/candidate-4.svg'],
                [electionId, pos2.insertId, 'Rashedul Alam', 'Civil Engineering', 'Better Spaces, Safer Campus, Active Athletics.', '1. Renovate outdoor sports courts.\n2. Improve pedestrian lighting.\n3. Launch peer-tutoring circles.', '/images/candidates/candidate-5.svg'],
                [electionId, pos2.insertId, 'Farzana Yeasmin', 'Economics', 'Accountable Leadership for Student Welfare.', '1. Audit cafeteria hygiene.\n2. Create a textbook exchange bank.\n3. Expand paid research assistantships.', '/images/candidates/candidate-6.svg'],
                [electionId, pos3.insertId, 'Imran Mahmud', 'Computer Science & Engineering', 'Precision, Paperless Operations & Zero Bottlenecks.', '1. Automate council resolution tracking.\n2. Build a volunteer credit portal.\n3. Weekly council newsletters.', '/images/candidates/candidate-7.svg'],
                [electionId, pos3.insertId, 'Tasnim Tabassum', 'English & Humanities', 'Connecting Societies, Empowering Creativity.', '1. Standardize inter-club calendars.\n2. Launch campus journalism fellowship.\n3. Streamline activity certificates.', '/images/candidates/candidate-8.svg']
            ];

            await conn.query(
                'INSERT INTO candidates (election_id, position_id, full_name, department, slogan, manifesto, photo_url) VALUES ?',
                [candidates]
            );
        }

        await conn.commit();
        console.log('[Seed] Done! Demo credentials -> Admin: admin@univote.edu / Admin@123 | Student: arafat@univote.edu / Student@123');
    } catch (err) {
        await conn.rollback();
        console.error('[Seed Error]', err.message);
        process.exitCode = 1;
    } finally {
        conn.release();
        await pool.end();
    }
}

seed();
