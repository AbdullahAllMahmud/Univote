const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const fs = require('fs');
const os = require('os');
const express = require('express');
const cors = require('cors');
const multer = require('multer');

const { initDatabase } = require('./config/db');
const authRoutes = require('./routes/auth');
const electionRoutes = require('./routes/elections');
const adminRoutes = require('./routes/admin');

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.disable('x-powered-by');

// Ensure uploads directories exist for candidate and user profile photos
const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const uploadsDir = isServerless ? path.join(os.tmpdir(), 'uploads') : path.join(__dirname, 'uploads');
const profileUploadsDir = path.join(uploadsDir, 'profiles');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
if (!fs.existsSync(profileUploadsDir)) fs.mkdirSync(profileUploadsDir, { recursive: true });

// Security headers
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com data:; img-src 'self' data: https: blob:; connect-src 'self'; frame-ancestors 'none';");
    next();
});

// Middleware
app.use(
    cors({
        origin: process.env.CORS_ORIGIN === '*' || !process.env.CORS_ORIGIN ? true : process.env.CORS_ORIGIN.split(','),
        credentials: true
    })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static assets (dotfiles denied so .env or config files are never exposed)
app.use('/uploads', express.static(uploadsDir, { dotfiles: 'deny' }));
app.use(express.static(path.join(__dirname, '..', 'frontend'), { dotfiles: 'deny' }));

// Ensure database is initialized once per serverless cold start
let dbInitPromise = null;
async function ensureDatabaseReady() {
    if (!dbInitPromise) {
        dbInitPromise = initDatabase().catch((err) => {
            dbInitPromise = null;
            throw err;
        });
    }
    return dbInitPromise;
}

// Health check (reports safe, non-secret DB connectivity status)
app.get('/api/health', async (req, res) => {
    const dbConfigured = Boolean(
        process.env.DATABASE_URL ||
        process.env.MYSQL_URL ||
        process.env.MYSQL_PUBLIC_URL ||
        process.env.DB_HOST
    );
    try {
        await ensureDatabaseReady();
        return res.json({
            status: 'ok',
            service: 'UniVote API',
            db: 'connected',
            dbConfigured,
            timestamp: new Date().toISOString()
        });
    } catch (err) {
        return res.status(err.status || 503).json({
            status: 'degraded',
            service: 'UniVote API',
            db: 'disconnected',
            dbConfigured,
            errorCode: err.code || 'DB_INIT_FAILED',
            message: ['MISSING_DB_ENV', 'INCOMPLETE_DB_ENV', 'INVALID_DB_URL'].includes(err.code)
                ? err.message
                : 'Database connection failed. Check Vercel Environment Variables and SSL/network access.',
            timestamp: new Date().toISOString()
        });
    }
});

app.use('/api', async (req, res, next) => {
    try {
        await ensureDatabaseReady();
        return next();
    } catch (err) {
        return next(err);
    }
});

// REST API Routes
app.use('/api/auth', authRoutes);
app.use('/api/elections', electionRoutes);
app.use('/api/admin', adminRoutes);

// 404 handler for unknown API routes
app.use('/api', (req, res) => {
    res.status(404).json({ message: `API endpoint not found: ${req.method} ${req.originalUrl}` });
});

// Global error handler (including Multer upload validation errors)
app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ message: 'Uploaded file exceeds the allowed size limit.' });
        }
        return res.status(400).json({ message: `File upload error: ${err.message}` });
    }
    if (err) {
        const status = err.status || 500;
        console.error('[Server Error]', err.code || '', err.message);
        const exposeError = status < 500 || err.code === 'MISSING_DB_ENV' || process.env.NODE_ENV !== 'production';
        const message = exposeError
            ? (err.message || 'Internal server error.')
            : `Database/server error (${err.code || 'INTERNAL_ERROR'}). Check /api/health for details.`;
        return res.status(status).json({ message });
    }
    return next();
});

async function startServer() {
    try {
        await initDatabase();
        app.listen(PORT, () => {
            console.log(`[Server] UniVote running at http://localhost:${PORT}`);
        });
    } catch (err) {
        console.error('[Startup Failed] Could not initialize database connection:', err.message);
        console.error('Check your backend/.env settings and ensure MySQL is running with database/schema.sql imported.');
        process.exit(1);
    }
}

if (require.main === module) {
    startServer();
}

module.exports = app;
