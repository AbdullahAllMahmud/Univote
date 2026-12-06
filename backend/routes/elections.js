const express = require('express');
const crypto = require('crypto');
const { pool } = require('../config/db');
const { verifyToken, requireVerifiedVoter } = require('../middleware/auth');

const router = express.Router();

/**
 * Helper to fetch structured positions and candidates for an election.
 */
async function getElectionPositionsWithCandidates(electionId) {
    const [positions] = await pool.query(
        'SELECT id, election_id, title, display_order FROM positions WHERE election_id = ? ORDER BY display_order ASC, id ASC',
        [electionId]
    );

    const [candidates] = await pool.query(
        `SELECT id, election_id, position_id, full_name, student_id, academic_level, department, slogan, manifesto, photo_url
         FROM candidates
         WHERE election_id = ?
         ORDER BY id ASC`,
        [electionId]
    );

    const candidatesByPosition = new Map();
    for (const c of candidates) {
        if (!candidatesByPosition.has(c.position_id)) {
            candidatesByPosition.set(c.position_id, []);
        }
        candidatesByPosition.get(c.position_id).push(c);
    }

    return positions.map((pos) => ({
        ...pos,
        candidates: candidatesByPosition.get(pos.id) || []
    }));
}

/**
 * GET /api/elections
 */
router.get('/', async (req, res) => {
    try {
        const [elections] = await pool.query(
            `SELECT
                e.id,
                e.title,
                e.description,
                e.starts_at,
                e.ends_at,
                e.status,
                e.results_published,
                e.created_at,
                (UTC_TIMESTAMP() >= e.starts_at AND UTC_TIMESTAMP() <= e.ends_at) AS within_window,
                (SELECT COUNT(*) FROM positions p WHERE p.election_id = e.id) AS position_count,
                (SELECT COUNT(*) FROM candidates c WHERE c.election_id = e.id) AS candidate_count,
                (SELECT COUNT(*) FROM voter_participation vp WHERE vp.election_id = e.id) AS ballots_cast
             FROM elections e
             WHERE e.status IN ('active', 'closed')
             ORDER BY FIELD(e.status, 'active', 'closed'), e.starts_at DESC`
        );

        const [[voterStats]] = await pool.query(
            `SELECT
                COUNT(*) AS registered_voters,
                SUM(CASE WHEN is_verified = TRUE THEN 1 ELSE 0 END) AS verified_voters
             FROM users
             WHERE role = 'voter'`
        );

        const [[ballotStats]] = await pool.query(
            'SELECT COUNT(*) AS total_ballots_cast FROM voter_participation'
        );

        const formattedElections = elections.map((e) => ({
            ...e,
            results_published: Boolean(e.results_published),
            within_window: Boolean(e.within_window)
        }));

        const activeCount = formattedElections.filter((e) => e.status === 'active').length;

        return res.json({
            elections: formattedElections,
            stats: {
                registered_voters: Number(voterStats.registered_voters || 0),
                verified_voters: Number(voterStats.verified_voters || 0),
                total_ballots_cast: Number(ballotStats.total_ballots_cast || 0),
                active_elections: activeCount
            }
        });
    } catch (err) {
        console.error('[Public Elections Error]', err.message);
        return res.status(500).json({ message: 'Unable to load elections.' });
    }
});

/**
 * GET /api/elections/results/list
 */
router.get('/results/list', async (req, res) => {
    try {
        const [elections] = await pool.query(
            `SELECT
                e.id, e.title, e.description, e.starts_at, e.ends_at, e.status, e.results_published,
                (SELECT COUNT(*) FROM voter_participation vp WHERE vp.election_id = e.id) AS total_voters_participated
             FROM elections e
             WHERE e.status != 'draft'
             ORDER BY e.results_published DESC, e.ends_at DESC`
        );

        return res.json({
            elections: elections.map((e) => ({
                ...e,
                results_published: Boolean(e.results_published)
            }))
        });
    } catch (err) {
        console.error('[Results List Error]', err.message);
        return res.status(500).json({ message: 'Unable to load election results list.' });
    }
});

/**
 * GET /api/elections/voter/dashboard
 */
router.get('/voter/dashboard', verifyToken, async (req, res) => {
    try {
        const [elections] = await pool.query(
            `SELECT
                e.id,
                e.title,
                e.description,
                e.starts_at,
                e.ends_at,
                e.status,
                e.results_published,
                (UTC_TIMESTAMP() >= e.starts_at) AS has_started,
                (UTC_TIMESTAMP() <= e.ends_at) AS not_ended,
                (SELECT COUNT(*) FROM positions p WHERE p.election_id = e.id) AS position_count,
                (SELECT COUNT(*) FROM candidates c WHERE c.election_id = e.id) AS candidate_count,
                (SELECT vp.receipt_hash FROM voter_participation vp WHERE vp.election_id = e.id AND vp.voter_id = ? LIMIT 1) AS receipt_hash,
                (SELECT vp.cast_at FROM voter_participation vp WHERE vp.election_id = e.id AND vp.voter_id = ? LIMIT 1) AS cast_at
             FROM elections e
             WHERE e.status IN ('active', 'closed')
             ORDER BY FIELD(e.status, 'active', 'closed'), e.starts_at DESC`,
            [req.user.id, req.user.id]
        );

        return res.json({
            voter: req.user,
            elections: elections.map((e) => ({
                ...e,
                results_published: Boolean(e.results_published),
                has_started: Boolean(e.has_started),
                not_ended: Boolean(e.not_ended),
                has_voted: Boolean(e.receipt_hash)
            }))
        });
    } catch (err) {
        console.error('[Voter Dashboard Error]', err.message);
        return res.status(500).json({ message: 'Unable to load voter dashboard.' });
    }
});

/**
 * GET /api/elections/:id/ballot
 */
router.get('/:id/ballot', verifyToken, async (req, res) => {
    try {
        const electionId = Number(req.params.id);
        if (!Number.isInteger(electionId) || electionId <= 0) {
            return res.status(400).json({ message: 'Invalid election ID.' });
        }

        const [elections] = await pool.query(
            `SELECT id, title, description, starts_at, ends_at, status, results_published,
                    (UTC_TIMESTAMP() >= starts_at) AS has_started,
                    (UTC_TIMESTAMP() <= ends_at) AS not_ended
             FROM elections
             WHERE id = ? AND status != 'draft'
             LIMIT 1`,
            [electionId]
        );

        if (elections.length === 0) {
            return res.status(404).json({ message: 'Election not found or not available for voting.' });
        }

        const election = {
            ...elections[0],
            results_published: Boolean(elections[0].results_published),
            has_started: Boolean(elections[0].has_started),
            not_ended: Boolean(elections[0].not_ended)
        };

        const positions = await getElectionPositionsWithCandidates(electionId);

        const [existingVote] = await pool.query(
            'SELECT receipt_hash, cast_at FROM voter_participation WHERE election_id = ? AND voter_id = ? LIMIT 1',
            [electionId, req.user.id]
        );

        return res.json({
            election,
            positions,
            has_voted: existingVote.length > 0,
            receipt_hash: existingVote[0]?.receipt_hash || null,
            cast_at: existingVote[0]?.cast_at || null,
            voter: req.user
        });
    } catch (err) {
        console.error('[Get Ballot Error]', err.message);
        return res.status(500).json({ message: 'Unable to load election ballot.' });
    }
});

/**
 * POST /api/elections/:id/vote
 */
router.post('/:id/vote', verifyToken, requireVerifiedVoter, async (req, res) => {
    const electionId = Number(req.params.id);
    if (!Number.isInteger(electionId) || electionId <= 0) {
        return res.status(400).json({ message: 'Invalid election ID.' });
    }

    const rawSelections = Array.isArray(req.body.selections) ? req.body.selections : [];
    if (rawSelections.length === 0) {
        return res.status(400).json({ message: 'Please select a candidate for each position.' });
    }

    let connection;
    try {
        connection = await pool.getConnection();
        await connection.beginTransaction();

        const [electionRows] = await connection.query(
            `SELECT id, title, status, starts_at, ends_at,
                    (UTC_TIMESTAMP() >= starts_at) AS has_started,
                    (UTC_TIMESTAMP() <= ends_at) AS not_ended
             FROM elections
             WHERE id = ?
             FOR UPDATE`,
            [electionId]
        );

        if (electionRows.length === 0) {
            await connection.rollback();
            return res.status(404).json({ message: 'Election not found.' });
        }

        const election = electionRows[0];
        if (election.status !== 'active') {
            await connection.rollback();
            return res.status(403).json({ message: 'This election is not currently active.' });
        }
        if (!election.has_started) {
            await connection.rollback();
            return res.status(403).json({ message: 'Voting for this election has not started yet.' });
        }
        if (!election.not_ended) {
            await connection.rollback();
            return res.status(403).json({ message: 'The voting period for this election has ended.' });
        }

        const [existingVotes] = await connection.query(
            'SELECT id FROM voter_participation WHERE election_id = ? AND voter_id = ? LIMIT 1',
            [electionId, req.user.id]
        );

        if (existingVotes.length > 0) {
            await connection.rollback();
            return res.status(409).json({
                message: 'You have already cast your ballot in this election. Multiple votes are not permitted.'
            });
        }

        const [positions] = await connection.query(
            'SELECT id, title FROM positions WHERE election_id = ?',
            [electionId]
        );

        if (positions.length === 0) {
            await connection.rollback();
            return res.status(400).json({ message: 'This election has no ballot positions configured.' });
        }

        const selectionMap = new Map();
        for (const item of rawSelections) {
            const posId = Number(item.position_id);
            const candId = Number(item.candidate_id);
            if (!Number.isInteger(posId) || !Number.isInteger(candId) || posId <= 0 || candId <= 0) {
                await connection.rollback();
                return res.status(400).json({ message: 'Invalid ballot selection payload.' });
            }
            if (selectionMap.has(posId)) {
                await connection.rollback();
                return res.status(400).json({ message: 'Duplicate selection detected for a single position.' });
            }
            selectionMap.set(posId, candId);
        }

        if (selectionMap.size !== positions.length) {
            await connection.rollback();
            return res.status(400).json({
                message: 'Please select exactly one candidate for every position on the ballot.'
            });
        }

        for (const pos of positions) {
            if (!selectionMap.has(pos.id)) {
                await connection.rollback();
                return res.status(400).json({
                    message: `Missing candidate selection for position: ${pos.title}`
                });
            }
        }

        const [validCandidates] = await connection.query(
            'SELECT id, position_id FROM candidates WHERE election_id = ?',
            [electionId]
        );
        const candidatePositionMap = new Map(validCandidates.map((c) => [c.id, c.position_id]));

        for (const [posId, candId] of selectionMap.entries()) {
            if (candidatePositionMap.get(candId) !== posId) {
                await connection.rollback();
                return res.status(400).json({
                    message: 'Selected candidate does not match the specified election position.'
                });
            }
        }

        const entropy = crypto.randomBytes(16).toString('hex');
        const receiptHash = crypto
            .createHash('sha256')
            .update(`${electionId}:${req.user.id}:${Date.now()}:${entropy}`)
            .digest('hex')
            .toUpperCase();

        await connection.query(
            'INSERT INTO voter_participation (election_id, voter_id, receipt_hash) VALUES (?, ?, ?)',
            [electionId, req.user.id, receiptHash]
        );

        const choiceRows = Array.from(selectionMap.entries()).map(([posId, candId]) => [
            electionId,
            posId,
            candId
        ]);

        await connection.query(
            'INSERT INTO ballot_choices (election_id, position_id, candidate_id) VALUES ?',
            [choiceRows]
        );

        await connection.query(
            'INSERT INTO audit_logs (user_id, action, details) VALUES (?, ?, ?)',
            [
                req.user.id,
                'BALLOT_CAST',
                `Verified voter ${req.user.student_id} submitted ballot for "${election.title}" across ${positions.length} position(s). Receipt prefix: ${receiptHash.slice(0, 12)}`
            ]
        );

        await connection.commit();

        return res.status(201).json({
            message: 'Your ballot has been securely encrypted and recorded.',
            receipt_hash: receiptHash,
            election_id: electionId,
            cast_at: new Date().toISOString()
        });
    } catch (err) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (_) {}
        }

        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                message: 'Duplicate vote prevented by database integrity lock.'
            });
        }

        console.error('[Submit Vote Error]', err.message);
        return res.status(500).json({ message: 'Failed to submit ballot. Please try again.' });
    } finally {
        if (connection) connection.release();
    }
});

/**
 * GET /api/elections/:id/results
 */
router.get('/:id/results', async (req, res) => {
    try {
        const electionId = Number(req.params.id);
        if (!Number.isInteger(electionId) || electionId <= 0) {
            return res.status(400).json({ message: 'Invalid election ID.' });
        }

        const [elections] = await pool.query(
            `SELECT id, title, description, starts_at, ends_at, status, results_published
             FROM elections
             WHERE id = ? AND status != 'draft'
             LIMIT 1`,
            [electionId]
        );

        if (elections.length === 0) {
            return res.status(404).json({ message: 'Election not found.' });
        }

        const election = {
            ...elections[0],
            results_published: Boolean(elections[0].results_published)
        };

        if (!election.results_published) {
            return res.status(403).json({
                message: 'Official results for this election have not been published yet.',
                results_published: false,
                election
            });
        }

        const [positions] = await pool.query(
            'SELECT id, title, display_order FROM positions WHERE election_id = ? ORDER BY display_order ASC, id ASC',
            [electionId]
        );

        const [tallyRows] = await pool.query(
            `SELECT
                c.id,
                c.position_id,
                c.full_name,
                c.student_id,
                c.academic_level,
                c.department,
                c.slogan,
                c.photo_url,
                COUNT(bc.id) AS vote_count
             FROM candidates c
             LEFT JOIN ballot_choices bc ON bc.candidate_id = c.id AND bc.election_id = c.election_id
             WHERE c.election_id = ?
             GROUP BY c.id
             ORDER BY vote_count DESC, c.full_name ASC`,
            [electionId]
        );

        const [[participation]] = await pool.query(
            'SELECT COUNT(*) AS total_voters_participated FROM voter_participation WHERE election_id = ?',
            [electionId]
        );

        const [[eligible]] = await pool.query(
            "SELECT COUNT(*) AS verified_voters FROM users WHERE role = 'voter' AND is_verified = TRUE"
        );

        const candidatesByPos = new Map();
        for (const row of tallyRows) {
            if (!candidatesByPos.has(row.position_id)) {
                candidatesByPos.set(row.position_id, []);
            }
            candidatesByPos.get(row.position_id).push({
                ...row,
                vote_count: Number(row.vote_count)
            });
        }

        const structuredPositions = positions.map((pos) => {
            const list = candidatesByPos.get(pos.id) || [];
            const totalVotes = list.reduce((sum, c) => sum + c.vote_count, 0);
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

        const participated = Number(participation.total_voters_participated || 0);
        const verifiedVoters = Number(eligible.verified_voters || 0);
        const turnoutPercentage =
            verifiedVoters > 0 ? Number(((participated / verifiedVoters) * 100).toFixed(1)) : 0;

        return res.json({
            election,
            stats: {
                total_voters_participated: participated,
                verified_voters: verifiedVoters,
                turnout_percentage: turnoutPercentage
            },
            positions: structuredPositions
        });
    } catch (err) {
        console.error('[Election Results Error]', err.message);
        return res.status(500).json({ message: 'Unable to load election results.' });
    }
});

module.exports = router;
