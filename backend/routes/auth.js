const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { pool } = require('../config/db');
const { JWT_SECRET, verifyToken } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { isStrongPassword, PASSWORD_POLICY_MESSAGE } = require('../utils/validation');

const router = express.Router();

const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: 'Too many sign-in attempts. Please wait 15 minutes and try again.'
});

const registerLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many registration attempts. Please try again later.'
});

const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const profileUploadsDir = isServerless
    ? path.join(os.tmpdir(), 'uploads', 'profiles')
    : path.join(__dirname, '..', 'uploads', 'profiles');
if (!fs.existsSync(profileUploadsDir)) {
    fs.mkdirSync(profileUploadsDir, { recursive: true });
}

const profileStorage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, profileUploadsDir),
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
        cb(null, `profile-${req.user.id}-${Date.now()}${ext}`);
    }
});

const uploadProfilePhoto = multer({
    storage: profileStorage,
    limits: { fileSize: 2 * 1024 * 1024 - 1 }, // Strictly < 2MB
    fileFilter: (req, file, cb) => {
        const allowedExt = ['.png', '.jpg', '.jpeg', '.webp'];
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (allowedExt.includes(ext) && file.mimetype.startsWith('image/')) {
            return cb(null, true);
        }
        return cb(new Error('Profile photo must be a PNG, JPG, JPEG, or WEBP image smaller than 2MB.'));
    }
});

async function logAudit(userId, action, details) {
    try {
        await pool.query(
            'INSERT INTO audit_logs (user_id, action, details) VALUES (?, ?, ?)',
            [userId || null, action, details]
        );
    } catch (err) {
        console.error('[AuditLog Error]', err.message);
    }
}

/**
 * POST /api/auth/register
 */
router.post('/register', registerLimiter, async (req, res) => {
    try {
        const studentId = String(req.body.student_id || '').trim().toUpperCase();
        const fullName = String(req.body.full_name || '').trim();
        const email = String(req.body.email || '').trim().toLowerCase();
        const department = String(req.body.department || '').trim();
        const password = String(req.body.password || '');

        if (!studentId || !fullName || !email || !department || !password) {
            return res.status(400).json({ message: 'All registration fields are required.' });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({ message: 'Please enter a valid university email address.' });
        }

        if (!isStrongPassword(password)) {
            return res.status(400).json({ message: PASSWORD_POLICY_MESSAGE });
        }

        const [existing] = await pool.query(
            'SELECT id, student_id, email FROM users WHERE student_id = ? OR email = ? LIMIT 1',
            [studentId, email]
        );

        if (existing.length > 0) {
            const duplicateField = existing[0].student_id === studentId ? 'Student ID' : 'Email';
            return res.status(409).json({
                message: `An account with this ${duplicateField} is already registered.`
            });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        const [result] = await pool.query(
            `INSERT INTO users (student_id, full_name, email, department, password_hash, role, is_verified)
             VALUES (?, ?, ?, ?, ?, 'voter', FALSE)`,
            [studentId, fullName, email, department, passwordHash]
        );

        await logAudit(
            result.insertId,
            'VOTER_REGISTERED',
            `Registered student ${studentId} (${department}) awaiting admin verification.`
        );

        return res.status(201).json({
            message: 'Registration successful. Your account is pending administrator verification.',
            user: {
                id: result.insertId,
                student_id: studentId,
                full_name: fullName,
                email,
                department,
                profile_photo_url: null,
                role: 'voter',
                is_verified: false
            }
        });
    } catch (err) {
        console.error('[Register Error]', err.message);
        return res.status(500).json({ message: 'Failed to register account. Please try again.' });
    }
});

/**
 * POST /api/auth/login
 */
router.post('/login', loginLimiter, async (req, res) => {
    try {
        const identifier = String(
            req.body.identifier || req.body.email || req.body.student_id || ''
        ).trim();
        const password = String(req.body.password || '');

        if (!identifier || !password) {
            return res.status(400).json({ message: 'Student ID / Email and password are required.' });
        }

        const [rows] = await pool.query(
            `SELECT id, student_id, full_name, email, department, profile_photo_url, password_hash, role, is_verified
             FROM users
             WHERE email = ? OR student_id = ?
             LIMIT 1`,
            [identifier.toLowerCase(), identifier.toUpperCase()]
        );

        if (rows.length === 0) {
            return res.status(401).json({ message: 'Invalid credentials. Please check your ID/email and password.' });
        }

        const user = rows[0];
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({ message: 'Invalid credentials. Please check your ID/email and password.' });
        }

        const token = jwt.sign(
            { id: user.id, role: user.role, student_id: user.student_id },
            JWT_SECRET,
            { expiresIn: process.env.JWT_EXPIRES_IN || '12h' }
        );

        await logAudit(
            user.id,
            'USER_LOGIN',
            `${user.role.toUpperCase()} ${user.student_id} signed in.`
        );

        return res.json({
            message: 'Login successful.',
            token,
            user: {
                id: user.id,
                student_id: user.student_id,
                full_name: user.full_name,
                email: user.email,
                department: user.department,
                profile_photo_url: user.profile_photo_url || null,
                role: user.role,
                is_verified: Boolean(user.is_verified)
            }
        });
    } catch (err) {
        console.error('[Login Error]', err.message);
        return res.status(500).json({ message: 'Authentication failed due to a server error.' });
    }
});

/**
 * GET /api/auth/me
 */
router.get('/me', verifyToken, (req, res) => {
    return res.json({ user: req.user });
});

/**
 * PUT /api/auth/profile
 * Allows authenticated users (voter or admin) to update profile details, password, and upload photo (< 2MB).
 */
router.put('/profile', verifyToken, uploadProfilePhoto.single('profile_photo'), async (req, res) => {
    try {
        const fullName = String(req.body.full_name || '').trim();
        const email = String(req.body.email || '').trim().toLowerCase();
        const department = String(req.body.department || '').trim();
        const currentPassword = String(req.body.current_password || '');
        const newPassword = String(req.body.new_password || '');

        if (!fullName || !email || !department) {
            if (req.file) fs.unlink(req.file.path, () => {});
            return res.status(400).json({ message: 'Full name, university email, and department are required.' });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            if (req.file) fs.unlink(req.file.path, () => {});
            return res.status(400).json({ message: 'Please enter a valid university email address.' });
        }

        const [emailConflicts] = await pool.query(
            'SELECT id FROM users WHERE email = ? AND id != ? LIMIT 1',
            [email, req.user.id]
        );
        if (emailConflicts.length > 0) {
            if (req.file) fs.unlink(req.file.path, () => {});
            return res.status(409).json({ message: 'This email address is already associated with another account.' });
        }

        const updates = ['full_name = ?', 'email = ?', 'department = ?'];
        const params = [fullName, email, department];

        if (newPassword) {
            if (!currentPassword) {
                if (req.file) fs.unlink(req.file.path, () => {});
                return res.status(400).json({ message: 'Current password is required to set a new password.' });
            }
            if (!isStrongPassword(newPassword)) {
                if (req.file) fs.unlink(req.file.path, () => {});
                return res.status(400).json({ message: PASSWORD_POLICY_MESSAGE });
            }

            const [[userRow]] = await pool.query('SELECT password_hash FROM users WHERE id = ? LIMIT 1', [req.user.id]);
            const matches = await bcrypt.compare(currentPassword, userRow.password_hash);
            if (!matches) {
                if (req.file) fs.unlink(req.file.path, () => {});
                return res.status(401).json({ message: 'Current password is incorrect.' });
            }

            const newHash = await bcrypt.hash(newPassword, 10);
            updates.push('password_hash = ?');
            params.push(newHash);
        }

        let nextPhotoUrl = req.user.profile_photo_url || null;
        if (req.file) {
            nextPhotoUrl = `/uploads/profiles/${req.file.filename}`;
            updates.push('profile_photo_url = ?');
            params.push(nextPhotoUrl);

            if (req.user.profile_photo_url && req.user.profile_photo_url.startsWith('/uploads/profiles/')) {
                const oldPath = path.join(profileUploadsDir, path.basename(req.user.profile_photo_url));
                fs.unlink(oldPath, () => {});
            }
        }

        params.push(req.user.id);
        await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);

        const [updatedRows] = await pool.query(
            `SELECT id, student_id, full_name, email, department, profile_photo_url, role, is_verified, created_at
             FROM users
             WHERE id = ?
             LIMIT 1`,
            [req.user.id]
        );

        await logAudit(req.user.id, 'PROFILE_UPDATED', `User ${req.user.student_id} updated profile details.`);

        return res.json({
            message: 'Profile updated successfully.',
            user: {
                ...updatedRows[0],
                is_verified: Boolean(updatedRows[0].is_verified)
            }
        });
    } catch (err) {
        if (req.file) fs.unlink(req.file.path, () => {});
        console.error('[Profile Update Error]', err.message);
        return res.status(500).json({ message: 'Failed to update profile.' });
    }
});

module.exports = router;
