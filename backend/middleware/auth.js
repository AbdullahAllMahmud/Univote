const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');

let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
    jwtSecret = crypto.randomBytes(32).toString('hex');
    console.warn('[Security] JWT_SECRET not set in environment; generated ephemeral runtime secret.');
}

const JWT_SECRET = jwtSecret;

/**
 * Verifies JWT Bearer token and attaches the up-to-date user record to req.user.
 */
async function verifyToken(req, res, next) {
    try {
        const authHeader = req.headers.authorization || '';
        if (!authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ message: 'Authentication required. Please sign in.' });
        }

        const token = authHeader.slice(7).trim();
        if (!token) {
            return res.status(401).json({ message: 'Authentication token is missing.' });
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        const [rows] = await pool.query(
            `SELECT id, student_id, full_name, email, department, profile_photo_url, role, is_verified, created_at
             FROM users
             WHERE id = ?
             LIMIT 1`,
            [decoded.id]
        );

        if (rows.length === 0) {
            return res.status(401).json({ message: 'User account no longer exists.' });
        }

        req.user = {
            ...rows[0],
            is_verified: Boolean(rows[0].is_verified)
        };
        return next();
    } catch (err) {
        if (err.name === 'TokenExpiredError') {
            return res.status(401).json({ message: 'Session expired. Please sign in again.' });
        }
        return res.status(401).json({ message: 'Invalid authentication token.' });
    }
}

/**
 * Restricts route access strictly to administrators.
 */
function requireAdmin(req, res, next) {
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({ message: 'Administrator privileges required.' });
    }
    return next();
}

/**
 * Restricts voting actions to verified student voters.
 */
function requireVerifiedVoter(req, res, next) {
    if (!req.user) {
        return res.status(401).json({ message: 'Authentication required.' });
    }
    if (req.user.role !== 'voter') {
        return res.status(403).json({ message: 'Only registered student voters may cast a ballot.' });
    }
    if (!req.user.is_verified) {
        return res.status(403).json({
            message: 'Your student account is pending administrator verification. You cannot vote until approved.'
        });
    }
    return next();
}

module.exports = {
    JWT_SECRET,
    verifyToken,
    requireAdmin,
    requireVerifiedVoter
};
