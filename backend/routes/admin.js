const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { pool } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');
const { isStrongPassword, PASSWORD_POLICY_MESSAGE } = require('../utils/validation');

const router = express.Router();

router.use(verifyToken, requireAdmin);

const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const uploadsDir = isServerless
    ? path.join(os.tmpdir(), 'uploads')
    : path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadsDir),
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
        cb(null, `candidate-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: 3 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowed = ['.png', '.jpg', '.jpeg', '.webp'];
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (allowed.includes(ext) && file.mimetype.startsWith('image/') && file.mimetype !== 'image/svg+xml') {
            return cb(null, true);
        }
        return cb(new Error('Candidate photo must be PNG, JPG, JPEG, or WEBP under 3MB.'));
    }
});

function toMysqlDatetime(input) {
    if (!input) return null;
    const date = new Date(input);
    if (Number.isNaN(date.getTime())) return null;
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

async function logAdminAudit(userId, action, details) {
    try {
        await pool.query(
            'INSERT INTO audit_logs (user_id, action, details) VALUES (?, ?, ?)',
            [userId, action, details]
        );
    } catch (err) {
        console.error('[Admin Audit Error]', err.message);
    }
}

/**
 * GET /api/admin/overview
 */
router.get('/overview', async (req, res) => {
    try {
        const [[voterCounts]] = await pool.query(
            `SELECT
                COUNT(*) AS total_voters,
                SUM(CASE WHEN is_verified = TRUE THEN 1 ELSE 0 END) AS verified_voters,
                SUM(CASE WHEN is_verified = FALSE THEN 1 ELSE 0 END) AS pending_voters
             FROM users
             WHERE role = 'voter'`
        );

        const [[choiceCounts]] = await pool.query('SELECT COUNT(*) AS total_vote_records FROM ballot_choices');
        const [[participationCounts]] = await pool.query(
            `SELECT
                COUNT(*) AS total_ballots_cast,
                COUNT(DISTINCT voter_id) AS unique_voters_participated
             FROM voter_participation`
        );
        const voteCounts = {
            total_vote_records: choiceCounts.total_vote_records,
            total_ballots_cast: participationCounts.total_ballots_cast,
            unique_voters_participated: participationCounts.unique_voters_participated
        };

        const [[electionCounts]] = await pool.query(
            `SELECT
                COUNT(*) AS total_elections,
                SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_elections
             FROM elections`
        );

        const totalVoters = Number(voterCounts.total_voters || 0);
        const verifiedVoters = Number(voterCounts.verified_voters || 0);
        const pendingVoters = Number(voterCounts.pending_voters || 0);
        const uniqueParticipants = Number(voteCounts.unique_voters_participated || 0);
        const totalBallotsCast = Number(voteCounts.total_ballots_cast || 0);
        const turnoutPercentage =
            verifiedVoters > 0
                ? Number(Math.min(100, (uniqueParticipants / verifiedVoters) * 100).toFixed(1))
                : 0;

        return res.json({
            total_voters: totalVoters,
            verified_voters: verifiedVoters,
            pending_voters: pendingVoters,
            total_ballots_cast: totalBallotsCast,
            total_vote_records: Number(voteCounts.total_vote_records || 0),
            turnout_percentage: turnoutPercentage,
            total_elections: Number(electionCounts.total_elections || 0),
            active_elections: Number(electionCounts.active_elections || 0)
        });
    } catch (err) {
        console.error('[Admin Overview Error]', err.message);
        return res.status(500).json({ message: 'Failed to load admin overview metrics.' });
    }
});

/**
 * GET /api/admin/elections
 */
router.get('/elections', async (req, res) => {
    try {
        const [elections] = await pool.query(
            `SELECT
                e.*,
                (SELECT COUNT(*) FROM candidates c WHERE c.election_id = e.id) AS candidate_count,
                (SELECT COUNT(*) FROM voter_participation vp WHERE vp.election_id = e.id) AS ballots_cast
             FROM elections e
             ORDER BY e.created_at DESC`
        );

        const [positions] = await pool.query(
            'SELECT id, election_id, title, display_order FROM positions ORDER BY display_order ASC, id ASC'
        );

        const posMap = new Map();
        for (const p of positions) {
            if (!posMap.has(p.election_id)) posMap.set(p.election_id, []);
            posMap.get(p.election_id).push(p);
        }

        return res.json({
            elections: elections.map((e) => ({
                ...e,
                results_published: Boolean(e.results_published),
                positions: posMap.get(e.id) || []
            }))
        });
    } catch (err) {
        console.error('[Admin Elections List Error]', err.message);
        return res.status(500).json({ message: 'Failed to load elections.' });
    }
});

/**
 * POST /api/admin/elections
 */
router.post('/elections', async (req, res) => {
    const title = String(req.body.title || '').trim();
    const description = String(req.body.description || '').trim();
    const startsAt = toMysqlDatetime(req.body.starts_at);
    const endsAt = toMysqlDatetime(req.body.ends_at);
    const status = ['draft', 'active', 'closed'].includes(req.body.status) ? req.body.status : 'draft';
    const initialPositions = Array.isArray(req.body.positions) ? req.body.positions : [];

    if (!title || !startsAt || !endsAt) {
        return res.status(400).json({ message: 'Election title, start date/time, and end date/time are required.' });
    }
    if (new Date(req.body.ends_at) <= new Date(req.body.starts_at)) {
        return res.status(400).json({ message: 'End date/time must be after start date/time.' });
    }

    let connection;
    try {
        connection = await pool.getConnection();
        await connection.beginTransaction();

        const [result] = await connection.query(
            `INSERT INTO elections (title, description, starts_at, ends_at, status, results_published)
             VALUES (?, ?, ?, ?, ?, FALSE)`,
            [title, description || null, startsAt, endsAt, status]
        );

        const electionId = result.insertId;
        let order = 1;
        for (const rawTitle of initialPositions) {
            const posTitle = String(rawTitle || '').trim();
            if (posTitle) {
                await connection.query(
                    'INSERT INTO positions (election_id, title, display_order) VALUES (?, ?, ?)',
                    [electionId, posTitle, order++]
                );
            }
        }

        await connection.query(
            'INSERT INTO audit_logs (user_id, action, details) VALUES (?, ?, ?)',
            [req.user.id, 'ELECTION_CREATED', `Created election "${title}" (status: ${status}).`]
        );

        await connection.commit();
        return res.status(201).json({
            message: 'Election created successfully.',
            election_id: electionId
        });
    } catch (err) {
        if (connection) await connection.rollback();
        console.error('[Create Election Error]', err.message);
        return res.status(500).json({ message: 'Failed to create election.' });
    } finally {
        if (connection) connection.release();
    }
});

/**
 * PATCH /api/admin/elections/:id
 */
router.patch('/elections/:id', async (req, res) => {
    try {
        const electionId = Number(req.params.id);
        const [rows] = await pool.query('SELECT * FROM elections WHERE id = ? LIMIT 1', [electionId]);
        if (rows.length === 0) {
            return res.status(404).json({ message: 'Election not found.' });
        }

        const current = rows[0];
        const updates = [];
        const params = [];
        const auditNotes = [];

        if (req.body.status !== undefined) {
            if (!['draft', 'active', 'closed'].includes(req.body.status)) {
                return res.status(400).json({ message: 'Invalid election status.' });
            }
            updates.push('status = ?');
            params.push(req.body.status);
            auditNotes.push(`status -> ${req.body.status}`);
        }

        if (req.body.results_published !== undefined) {
            const published = Boolean(req.body.results_published);
            updates.push('results_published = ?');
            params.push(published);
            auditNotes.push(`results_published -> ${published}`);
        }

        if (req.body.title !== undefined && String(req.body.title).trim()) {
            updates.push('title = ?');
            params.push(String(req.body.title).trim());
        }

        if (req.body.description !== undefined) {
            updates.push('description = ?');
            params.push(String(req.body.description).trim() || null);
        }

        if (req.body.starts_at !== undefined) {
            const dt = toMysqlDatetime(req.body.starts_at);
            if (!dt) return res.status(400).json({ message: 'Invalid starts_at format.' });
            updates.push('starts_at = ?');
            params.push(dt);
        }

        if (req.body.ends_at !== undefined) {
            const dt = toMysqlDatetime(req.body.ends_at);
            if (!dt) return res.status(400).json({ message: 'Invalid ends_at format.' });
            updates.push('ends_at = ?');
            params.push(dt);
        }

        if (updates.length === 0) {
            return res.status(400).json({ message: 'No valid update fields provided.' });
        }

        params.push(electionId);
        await pool.query(`UPDATE elections SET ${updates.join(', ')} WHERE id = ?`, params);

        await logAdminAudit(
            req.user.id,
            'ELECTION_UPDATED',
            `Updated election "${current.title}" (#${electionId}): ${auditNotes.join(', ') || 'metadata updated'}.`
        );

        return res.json({ message: 'Election updated successfully.' });
    } catch (err) {
        console.error('[Update Election Error]', err.message);
        return res.status(500).json({ message: 'Failed to update election.' });
    }
});

/**
 * DELETE /api/admin/elections/:id
 */
router.delete('/elections/:id', async (req, res) => {
    try {
        const electionId = Number(req.params.id);
        const [rows] = await pool.query('SELECT id, title FROM elections WHERE id = ? LIMIT 1', [electionId]);
        if (rows.length === 0) {
            return res.status(404).json({ message: 'Election not found.' });
        }

        await pool.query('DELETE FROM elections WHERE id = ?', [electionId]);
        await logAdminAudit(req.user.id, 'ELECTION_DELETED', `Deleted election "${rows[0].title}" (#${electionId}).`);

        return res.json({ message: 'Election deleted.' });
    } catch (err) {
        console.error('[Delete Election Error]', err.message);
        return res.status(500).json({ message: 'Failed to delete election.' });
    }
});

/**
 * POST /api/admin/elections/:id/positions
 */
router.post('/elections/:id/positions', async (req, res) => {
    try {
        const electionId = Number(req.params.id);
        const title = String(req.body.title || '').trim();
        const displayOrder = Number(req.body.display_order) || 1;

        if (!title) {
            return res.status(400).json({ message: 'Position title is required.' });
        }

        const [elections] = await pool.query('SELECT id, title FROM elections WHERE id = ? LIMIT 1', [electionId]);
        if (elections.length === 0) {
            return res.status(404).json({ message: 'Election not found.' });
        }

        const [result] = await pool.query(
            'INSERT INTO positions (election_id, title, display_order) VALUES (?, ?, ?)',
            [electionId, title, displayOrder]
        );

        await logAdminAudit(
            req.user.id,
            'POSITION_ADDED',
            `Added position "${title}" to election "${elections[0].title}".`
        );

        return res.status(201).json({
            message: 'Position added successfully.',
            position: { id: result.insertId, election_id: electionId, title, display_order: displayOrder }
        });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ message: 'This position already exists in the selected election.' });
        }
        console.error('[Add Position Error]', err.message);
        return res.status(500).json({ message: 'Failed to add position.' });
    }
});

/**
 * DELETE /api/admin/positions/:positionId
 */
router.delete('/positions/:positionId', async (req, res) => {
    try {
        const positionId = Number(req.params.positionId);
        const [rows] = await pool.query('SELECT id, title FROM positions WHERE id = ? LIMIT 1', [positionId]);
        if (rows.length === 0) {
            return res.status(404).json({ message: 'Position not found.' });
        }

        await pool.query('DELETE FROM positions WHERE id = ?', [positionId]);
        await logAdminAudit(req.user.id, 'POSITION_DELETED', `Deleted position "${rows[0].title}" (#${positionId}).`);

        return res.json({ message: 'Position deleted.' });
    } catch (err) {
        console.error('[Delete Position Error]', err.message);
        return res.status(500).json({ message: 'Failed to delete position.' });
    }
});

/**
 * GET /api/admin/candidates
 */
router.get('/candidates', async (req, res) => {
    try {
        const electionId = req.query.election_id ? Number(req.query.election_id) : null;
        let query = `
            SELECT
                c.*,
                e.title AS election_title,
                p.title AS position_title,
                p.display_order
            FROM candidates c
            INNER JOIN elections e ON e.id = c.election_id
            INNER JOIN positions p ON p.id = c.position_id
        `;
        const params = [];
        if (electionId) {
            query += ' WHERE c.election_id = ?';
            params.push(electionId);
        }
        query += ' ORDER BY c.election_id DESC, p.display_order ASC, c.id ASC';

        const [candidates] = await pool.query(query, params);
        return res.json({ candidates });
    } catch (err) {
        console.error('[Admin Candidates Error]', err.message);
        return res.status(500).json({ message: 'Failed to load candidates.' });
    }
});

/**
 * POST /api/admin/candidates
 */
router.post('/candidates', upload.single('photo'), async (req, res) => {
    try {
        const electionId = Number(req.body.election_id);
        const positionId = Number(req.body.position_id);
        const fullName = String(req.body.full_name || '').trim();
        const studentId = String(req.body.student_id || '').trim().toUpperCase();
        const academicLevel = String(req.body.academic_level || '').trim();
        const department = String(req.body.department || '').trim();
        const slogan = String(req.body.slogan || '').trim();
        const manifesto = String(req.body.manifesto || '').trim();
        const imageUrlInput = String(req.body.photo_url || '').trim();

        if (!electionId || !positionId || !fullName || !department || !manifesto) {
            if (req.file) fs.unlink(req.file.path, () => {});
            return res.status(400).json({
                message: 'Election, position, candidate name, department, and manifesto are required.'
            });
        }

        const [posRows] = await pool.query(
            'SELECT id, election_id, title FROM positions WHERE id = ? AND election_id = ? LIMIT 1',
            [positionId, electionId]
        );
        if (posRows.length === 0) {
            if (req.file) fs.unlink(req.file.path, () => {});
            return res.status(400).json({ message: 'Selected position does not belong to the selected election.' });
        }

        let photoUrl = imageUrlInput || '/images/candidates/default-avatar.svg';
        if (req.file) {
            photoUrl = `/uploads/${req.file.filename}`;
        }

        const [result] = await pool.query(
            `INSERT INTO candidates (election_id, position_id, full_name, student_id, academic_level, department, slogan, manifesto, photo_url)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                electionId,
                positionId,
                fullName,
                studentId || null,
                academicLevel || null,
                department,
                slogan || null,
                manifesto,
                photoUrl
            ]
        );

        await logAdminAudit(
            req.user.id,
            'CANDIDATE_ADDED',
            `Added candidate "${fullName}" for position "${posRows[0].title}" (Election #${electionId}).`
        );

        return res.status(201).json({
            message: 'Candidate added successfully.',
            candidate_id: result.insertId,
            photo_url: photoUrl
        });
    } catch (err) {
        if (req.file) fs.unlink(req.file.path, () => {});
        console.error('[Add Candidate Error]', err.message);
        return res.status(500).json({ message: 'Failed to add candidate.' });
    }
});

/**
 * PUT /api/admin/candidates/:id
 * Full candidate edit including photo upload replacement and all candidate fields.
 */
router.put('/candidates/:id', upload.single('photo'), async (req, res) => {
    try {
        const candidateId = Number(req.params.id);
        const [rows] = await pool.query('SELECT * FROM candidates WHERE id = ? LIMIT 1', [candidateId]);
        if (rows.length === 0) {
            if (req.file) fs.unlink(req.file.path, () => {});
            return res.status(404).json({ message: 'Candidate not found.' });
        }

        const existing = rows[0];
        const electionId = Number(req.body.election_id) || existing.election_id;
        const positionId = Number(req.body.position_id) || existing.position_id;
        const fullName = String(req.body.full_name || '').trim();
        const studentId = String(req.body.student_id || '').trim().toUpperCase();
        const academicLevel = String(req.body.academic_level || '').trim();
        const department = String(req.body.department || '').trim();
        const slogan = String(req.body.slogan || '').trim();
        const manifesto = String(req.body.manifesto || '').trim();
        const imageUrlInput = String(req.body.photo_url || '').trim();

        if (!fullName || !department || !manifesto) {
            if (req.file) fs.unlink(req.file.path, () => {});
            return res.status(400).json({ message: 'Candidate name, department, and manifesto are required.' });
        }

        const [posRows] = await pool.query(
            'SELECT id FROM positions WHERE id = ? AND election_id = ? LIMIT 1',
            [positionId, electionId]
        );
        if (posRows.length === 0) {
            if (req.file) fs.unlink(req.file.path, () => {});
            return res.status(400).json({ message: 'Selected position does not belong to the selected election.' });
        }

        let photoUrl = existing.photo_url;
        if (req.file) {
            photoUrl = `/uploads/${req.file.filename}`;
            if (existing.photo_url && existing.photo_url.startsWith('/uploads/') && !existing.photo_url.startsWith('/uploads/profiles/')) {
                fs.unlink(path.join(uploadsDir, path.basename(existing.photo_url)), () => {});
            }
        } else if (imageUrlInput) {
            photoUrl = imageUrlInput;
        }

        await pool.query(
            `UPDATE candidates
             SET election_id = ?, position_id = ?, full_name = ?, student_id = ?, academic_level = ?,
                 department = ?, slogan = ?, manifesto = ?, photo_url = ?
             WHERE id = ?`,
            [
                electionId,
                positionId,
                fullName,
                studentId || null,
                academicLevel || null,
                department,
                slogan || null,
                manifesto,
                photoUrl,
                candidateId
            ]
        );

        await logAdminAudit(
            req.user.id,
            'CANDIDATE_UPDATED',
            `Updated candidate "${fullName}" (#${candidateId}).`
        );

        return res.json({ message: 'Candidate updated successfully.', photo_url: photoUrl });
    } catch (err) {
        if (req.file) fs.unlink(req.file.path, () => {});
        console.error('[Update Candidate Error]', err.message);
        return res.status(500).json({ message: 'Failed to update candidate.' });
    }
});

/**
 * DELETE /api/admin/candidates/:id
 */
router.delete('/candidates/:id', async (req, res) => {
    try {
        const candidateId = Number(req.params.id);
        const [rows] = await pool.query('SELECT * FROM candidates WHERE id = ? LIMIT 1', [candidateId]);
        if (rows.length === 0) {
            return res.status(404).json({ message: 'Candidate not found.' });
        }

        const candidate = rows[0];
        await pool.query('DELETE FROM candidates WHERE id = ?', [candidateId]);

        if (candidate.photo_url && candidate.photo_url.startsWith('/uploads/') && !candidate.photo_url.startsWith('/uploads/profiles/')) {
            const filePath = path.join(uploadsDir, path.basename(candidate.photo_url));
            fs.unlink(filePath, () => {});
        }

        await logAdminAudit(
            req.user.id,
            'CANDIDATE_DELETED',
            `Removed candidate "${candidate.full_name}" (#${candidateId}).`
        );

        return res.json({ message: 'Candidate deleted successfully.' });
    } catch (err) {
        console.error('[Delete Candidate Error]', err.message);
        return res.status(500).json({ message: 'Failed to delete candidate.' });
    }
});

/**
 * GET /api/admin/voters
 * Search and filter student registrations (supports role filter for full user management).
 */
router.get('/voters', async (req, res) => {
    try {
        const search = String(req.query.search || '').trim();
        const status = String(req.query.status || 'all').toLowerCase();
        const roleFilter = String(req.query.role || 'voter').toLowerCase();

        let query = `
            SELECT id, student_id, full_name, email, department, profile_photo_url, role, is_verified, created_at
            FROM users
            WHERE 1=1
        `;
        const params = [];

        if (roleFilter === 'voter' || roleFilter === 'admin') {
            query += ' AND role = ?';
            params.push(roleFilter);
        }

        if (status === 'verified') {
            query += ' AND is_verified = TRUE';
        } else if (status === 'pending') {
            query += ' AND is_verified = FALSE';
        }

        if (search) {
            query += ' AND (student_id LIKE ? OR full_name LIKE ? OR email LIKE ? OR department LIKE ?)';
            const like = `%${search}%`;
            params.push(like, like, like, like);
        }

        query += ' ORDER BY is_verified ASC, created_at DESC';

        const [voters] = await pool.query(query, params);
        return res.json({
            voters: voters.map((v) => ({ ...v, is_verified: Boolean(v.is_verified) }))
        });
    } catch (err) {
        console.error('[Admin Voters Error]', err.message);
        return res.status(500).json({ message: 'Failed to load voters.' });
    }
});

/**
 * POST /api/admin/voters
 * Allows admin to create a voter or admin account directly.
 */
router.post('/voters', async (req, res) => {
    try {
        const studentId = String(req.body.student_id || '').trim().toUpperCase();
        const fullName = String(req.body.full_name || '').trim();
        const email = String(req.body.email || '').trim().toLowerCase();
        const department = String(req.body.department || '').trim();
        const password = String(req.body.password || '');
        const role = req.body.role === 'admin' ? 'admin' : 'voter';
        const isVerified = req.body.is_verified !== undefined ? Boolean(req.body.is_verified) : true;

        if (!studentId || !fullName || !email || !department || !password) {
            return res.status(400).json({ message: 'All user fields and an initial password are required.' });
        }
        if (!isStrongPassword(password)) {
            return res.status(400).json({ message: PASSWORD_POLICY_MESSAGE });
        }

        const [existing] = await pool.query(
            'SELECT id FROM users WHERE student_id = ? OR email = ? LIMIT 1',
            [studentId, email]
        );
        if (existing.length > 0) {
            return res.status(409).json({ message: 'Student ID or Email is already registered.' });
        }

        const hash = await bcrypt.hash(password, 10);
        const [result] = await pool.query(
            `INSERT INTO users (student_id, full_name, email, department, password_hash, role, is_verified)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [studentId, fullName, email, department, hash, role, isVerified]
        );

        await logAdminAudit(
            req.user.id,
            'USER_CREATED',
            `Admin created ${role} account ${studentId} (${fullName}).`
        );

        return res.status(201).json({ message: 'User account created successfully.', id: result.insertId });
    } catch (err) {
        console.error('[Admin Create User Error]', err.message);
        return res.status(500).json({ message: 'Failed to create user account.' });
    }
});

/**
 * PUT /api/admin/voters/:id
 * Allows admin to edit user details, role, verification status, or reset password.
 */
router.put('/voters/:id', async (req, res) => {
    try {
        const targetId = Number(req.params.id);
        const [rows] = await pool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [targetId]);
        if (rows.length === 0) {
            return res.status(404).json({ message: 'User not found.' });
        }

        const studentId = String(req.body.student_id || rows[0].student_id).trim().toUpperCase();
        const fullName = String(req.body.full_name || rows[0].full_name).trim();
        const email = String(req.body.email || rows[0].email).trim().toLowerCase();
        const department = String(req.body.department || rows[0].department).trim();
        const role = ['voter', 'admin'].includes(req.body.role) ? req.body.role : rows[0].role;
        const isVerified =
            req.body.is_verified !== undefined ? Boolean(req.body.is_verified) : Boolean(rows[0].is_verified);
        const newPassword = String(req.body.password || '');

        if (targetId === req.user.id && role !== 'admin') {
            return res.status(400).json({ message: 'You cannot demote your own active admin account.' });
        }

        const [conflicts] = await pool.query(
            'SELECT id FROM users WHERE (student_id = ? OR email = ?) AND id != ? LIMIT 1',
            [studentId, email, targetId]
        );
        if (conflicts.length > 0) {
            return res.status(409).json({ message: 'Another account already uses this Student ID or Email.' });
        }

        const updates = ['student_id = ?', 'full_name = ?', 'email = ?', 'department = ?', 'role = ?', 'is_verified = ?'];
        const params = [studentId, fullName, email, department, role, isVerified];

        if (newPassword) {
            if (!isStrongPassword(newPassword)) {
                return res.status(400).json({ message: PASSWORD_POLICY_MESSAGE });
            }
            updates.push('password_hash = ?');
            params.push(await bcrypt.hash(newPassword, 10));
        }

        params.push(targetId);
        await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);

        await logAdminAudit(
            req.user.id,
            'USER_UPDATED',
            `Admin updated account ${studentId} (role: ${role}, verified: ${isVerified}).`
        );

        return res.json({ message: 'User account updated successfully.' });
    } catch (err) {
        console.error('[Admin Update User Error]', err.message);
        return res.status(500).json({ message: 'Failed to update user account.' });
    }
});

/**
 * PATCH /api/admin/voters/:id/verify
 */
router.patch('/voters/:id/verify', async (req, res) => {
    try {
        const voterId = Number(req.params.id);
        const [rows] = await pool.query(
            'SELECT id, student_id, full_name, is_verified FROM users WHERE id = ? LIMIT 1',
            [voterId]
        );
        if (rows.length === 0) {
            return res.status(404).json({ message: 'User not found.' });
        }

        const nextVerified =
            req.body.is_verified !== undefined ? Boolean(req.body.is_verified) : !Boolean(rows[0].is_verified);

        await pool.query('UPDATE users SET is_verified = ? WHERE id = ?', [nextVerified, voterId]);

        await logAdminAudit(
            req.user.id,
            nextVerified ? 'VOTER_VERIFIED' : 'VOTER_UNVERIFIED',
            `${nextVerified ? 'Verified' : 'Revoked verification for'} ${rows[0].student_id} (${rows[0].full_name}).`
        );

        return res.json({
            message: `Account ${rows[0].student_id} ${nextVerified ? 'verified' : 'marked pending'}.`,
            is_verified: nextVerified
        });
    } catch (err) {
        console.error('[Verify Voter Error]', err.message);
        return res.status(500).json({ message: 'Failed to update voter verification status.' });
    }
});

/**
 * DELETE /api/admin/voters/:id
 */
router.delete('/voters/:id', async (req, res) => {
    try {
        const targetId = Number(req.params.id);
        if (targetId === req.user.id) {
            return res.status(400).json({ message: 'You cannot delete your own active administrator account.' });
        }

        const [rows] = await pool.query('SELECT id, student_id, profile_photo_url FROM users WHERE id = ? LIMIT 1', [targetId]);
        if (rows.length === 0) {
            return res.status(404).json({ message: 'User not found.' });
        }

        await pool.query('DELETE FROM users WHERE id = ?', [targetId]);

        if (rows[0].profile_photo_url && rows[0].profile_photo_url.startsWith('/uploads/profiles/')) {
            const p = path.join(uploadsDir, 'profiles', path.basename(rows[0].profile_photo_url));
            fs.unlink(p, () => {});
        }

        await logAdminAudit(req.user.id, 'USER_DELETED', `Deleted account ${rows[0].student_id} (#${targetId}).`);
        return res.json({ message: 'User account deleted.' });
    } catch (err) {
        console.error('[Delete User Error]', err.message);
        return res.status(500).json({ message: 'Failed to delete user account.' });
    }
});

async function buildElectionTally(electionId) {
    const [elections] = await pool.query('SELECT * FROM elections WHERE id = ? LIMIT 1', [electionId]);
    if (elections.length === 0) return null;

    const election = {
        ...elections[0],
        results_published: Boolean(elections[0].results_published)
    };

    const [positions] = await pool.query(
        'SELECT id, title, display_order FROM positions WHERE election_id = ? ORDER BY display_order ASC, id ASC',
        [electionId]
    );

    const [rows] = await pool.query(
        `SELECT c.id, c.position_id, c.full_name, c.student_id, c.academic_level, c.department, c.slogan, c.photo_url, COUNT(bc.id) AS vote_count
         FROM candidates c
         LEFT JOIN ballot_choices bc ON bc.candidate_id = c.id AND bc.election_id = c.election_id
         WHERE c.election_id = ?
         GROUP BY c.id
         ORDER BY vote_count DESC, c.full_name ASC`,
        [electionId]
    );

    const [[participation]] = await pool.query(
        'SELECT COUNT(*) AS ballots_cast FROM voter_participation WHERE election_id = ?',
        [electionId]
    );

    const byPos = new Map();
    for (const r of rows) {
        if (!byPos.has(r.position_id)) byPos.set(r.position_id, []);
        byPos.get(r.position_id).push({ ...r, vote_count: Number(r.vote_count) });
    }

    const structuredPositions = positions.map((pos) => {
        const list = byPos.get(pos.id) || [];
        const totalVotes = list.reduce((acc, c) => acc + c.vote_count, 0);
        const maxVotes = list.length > 0 ? Math.max(...list.map((c) => c.vote_count)) : 0;

        return {
            ...pos,
            total_votes: totalVotes,
            candidates: list.map((c) => ({
                ...c,
                percentage: totalVotes > 0 ? Number(((c.vote_count / totalVotes) * 100).toFixed(1)) : 0,
                is_winner: maxVotes > 0 && c.vote_count === maxVotes
            }))
        };
    });

    return {
        election,
        ballots_cast: Number(participation.ballots_cast || 0),
        positions: structuredPositions
    };
}

/**
 * GET /api/admin/elections/:id/tally
 */
router.get('/elections/:id/tally', async (req, res) => {
    try {
        const electionId = Number(req.params.id);
        const tally = await buildElectionTally(electionId);
        if (!tally) {
            return res.status(404).json({ message: 'Election not found.' });
        }
        return res.json(tally);
    } catch (err) {
        console.error('[Admin Tally Error]', err.message);
        return res.status(500).json({ message: 'Failed to load live vote tally.' });
    }
});

/**
 * GET /api/admin/elections/:id/export-csv
 */
router.get('/elections/:id/export-csv', async (req, res) => {
    try {
        const electionId = Number(req.params.id);
        const tally = await buildElectionTally(electionId);
        if (!tally) {
            return res.status(404).json({ message: 'Election not found.' });
        }

        const escapeCsv = (val) => {
            const str = String(val ?? '');
            return `"${str.replace(/"/g, '""')}"`;
        };

        const lines = ['Election,Position,Candidate,StudentID,Department,Votes,Percentage,LeadingOrWinner'];
        for (const pos of tally.positions) {
            for (const cand of pos.candidates) {
                lines.push(
                    [
                        escapeCsv(tally.election.title),
                        escapeCsv(pos.title),
                        escapeCsv(cand.full_name),
                        escapeCsv(cand.student_id || ''),
                        escapeCsv(cand.department),
                        cand.vote_count,
                        `${cand.percentage}%`,
                        cand.is_winner ? 'YES' : 'NO'
                    ].join(',')
                );
            }
        }

        await logAdminAudit(
            req.user.id,
            'RESULTS_EXPORTED',
            `Exported CSV results for "${tally.election.title}" (#${electionId}).`
        );

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="election-${electionId}-results.csv"`);
        return res.send(lines.join('\r\n'));
    } catch (err) {
        console.error('[CSV Export Error]', err.message);
        return res.status(500).json({ message: 'Failed to export CSV results.' });
    }
});

/**
 * GET /api/admin/audit-logs
 */
router.get('/audit-logs', async (req, res) => {
    try {
        const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));
        const actionFilter = String(req.query.action || '').trim();

        let query = `
            SELECT
                a.id,
                a.user_id,
                a.action,
                a.details,
                a.created_at,
                u.student_id,
                u.full_name,
                u.role
            FROM audit_logs a
            LEFT JOIN users u ON u.id = a.user_id
        `;
        const params = [];

        if (actionFilter) {
            query += ' WHERE a.action = ?';
            params.push(actionFilter);
        }

        query += ' ORDER BY a.created_at DESC, a.id DESC LIMIT ?';
        params.push(limit);

        const [logs] = await pool.query(query, params);
        return res.json({ logs });
    } catch (err) {
        console.error('[Audit Logs Error]', err.message);
        return res.status(500).json({ message: 'Failed to load audit logs.' });
    }
});

module.exports = router;
