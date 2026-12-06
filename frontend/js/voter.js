/**
 * Public & Voter Portal module:
 * - index.html (Public landing & active elections)
 * - dashboard.html (Voter dashboard with Voted / Not Voted status and profile avatar)
 * - ballot.html (Interactive ballot, manifesto modal, review & confirm modal, receipt hash)
 * - results.html (Public results viewer with counts, percentages & winners)
 */
(function () {
    'use strict';

    const {
        apiFetch,
        requireAuth,
        refreshCurrentUser,
        getStoredUser,
        getToken,
        escapeHtml,
        resolveAssetUrl,
        formatDateTime,
        showToast,
        initNavbar
    } = window.UniVoteAPI;

    function getElectionTimingBadge(election) {
        const now = Date.now();
        const start = new Date(election.starts_at).getTime();
        const end = new Date(election.ends_at).getTime();

        if (election.status === 'closed' || now > end) {
            return { label: 'Closed', classes: 'bg-slate-100 text-slate-700 border-slate-200' };
        }
        if (election.status === 'active' && now < start) {
            return { label: 'Upcoming', classes: 'bg-amber-50 text-amber-700 border-amber-200' };
        }
        if (election.status === 'active') {
            return { label: 'Live Voting', classes: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
        }
        return { label: 'Draft', classes: 'bg-slate-100 text-slate-600 border-slate-200' };
    }

    /* ======================================================================
       1. PUBLIC LANDING PAGE (index.html)
       ====================================================================== */
    async function initHomePage() {
        const grid = document.getElementById('homeElectionsGrid');

        try {
            const data = await apiFetch('/elections', { skipAuthRedirect: true });
            const { elections, stats } = data;

            const setText = (id, val) => {
                const el = document.getElementById(id);
                if (el) el.textContent = val;
            };

            setText('statRegisteredVoters', stats.registered_voters);
            setText('statVerifiedVoters', stats.verified_voters);
            setText('statBallotsCast', stats.total_ballots_cast);
            setText('statActiveElections', stats.active_elections);

            if (!grid) return;

            if (elections.length === 0) {
                grid.innerHTML = `
                    <div class="col-span-full bg-white border border-slate-200 rounded-2xl p-10 text-center">
                        <i class="fa-solid fa-box-archive text-4xl text-slate-300 mb-3"></i>
                        <h3 class="text-lg font-bold text-slate-800">No Active or Upcoming Elections</h3>
                        <p class="text-slate-500 text-sm mt-1">Check back soon or sign in to the administrator console to schedule an election.</p>
                    </div>
                `;
                return;
            }

            const user = getStoredUser();
            const isSignedIn = Boolean(getToken() && user);

            grid.innerHTML = elections
                .map((election) => {
                    const badge = getElectionTimingBadge(election);
                    const voteTarget = isSignedIn
                        ? user.role === 'admin'
                            ? 'admin.html'
                            : `ballot.html?electionId=${election.id}`
                        : 'login.html';

                    const primaryAction =
                        election.results_published
                            ? `<a href="results.html?electionId=${election.id}" class="inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition">
                                    <i class="fa-solid fa-chart-column"></i> View Certified Results
                               </a>`
                            : election.status === 'active'
                            ? `<a href="${voteTarget}" class="inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold transition">
                                    <i class="fa-solid fa-check-to-slot"></i> ${isSignedIn ? 'Enter Voting Booth' : 'Sign In to Vote'}
                               </a>`
                            : `<a href="results.html?electionId=${election.id}" class="inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold transition">
                                    <i class="fa-solid fa-hourglass-half"></i> Results Pending
                               </a>`;

                    return `
                        <article class="designer-card designer-card-hover rounded-3xl p-6 sm:p-7 flex flex-col justify-between relative overflow-hidden group">
                            <div>
                                <div class="flex items-center justify-between gap-2 mb-4">
                                    <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${badge.classes}">
                                        <span class="w-2 h-2 rounded-full ${election.status === 'active' ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}"></span>
                                        ${badge.label}
                                    </span>
                                    <span class="text-xs font-semibold text-slate-500 font-mono">${election.ballots_cast} Ballot(s) Cast</span>
                                </div>
                                <h3 class="font-display text-xl font-extrabold text-slate-900 mb-2 group-hover:text-blue-700 transition">${escapeHtml(election.title)}</h3>
                                <p class="text-xs sm:text-sm text-slate-600 leading-relaxed mb-5">${escapeHtml(election.description || 'Official university election contest.')}</p>
                            </div>
                            <div class="space-y-4">
                                <div class="grid grid-cols-2 gap-3 pt-4 border-t border-slate-100 text-xs">
                                    <div>
                                        <span class="text-slate-400 block font-medium">Ballot Content</span>
                                        <strong class="text-slate-800 font-semibold">${election.position_count} Positions · ${election.candidate_count} Candidates</strong>
                                    </div>
                                    <div>
                                        <span class="text-slate-400 block font-medium">Polling Deadline</span>
                                        <strong class="text-slate-800 font-semibold">${formatDateTime(election.ends_at)}</strong>
                                    </div>
                                </div>
                                ${primaryAction}
                            </div>
                        </article>
                    `;
                })
                .join('');
        } catch (err) {
            if (grid) {
                const isLocalHost = ['localhost', '127.0.0.1', ''].includes(window.location.hostname);
                const hint = isLocalHost
                    ? 'Unable to connect to the UniVote backend API. Ensure the server is running on port 5000.'
                    : `Unable to load elections from the UniVote backend API (${err.message || 'check database environment variables in Vercel'}).`;
                grid.innerHTML = `
                    <div class="col-span-full bg-amber-50 border border-amber-200 rounded-2xl p-6 text-amber-900 text-sm">
                        <i class="fa-solid fa-triangle-exclamation mr-2"></i>
                        ${escapeHtml(hint)}
                    </div>
                `;
            }
        }
    }

    /* ======================================================================
       2. VOTER DASHBOARD (dashboard.html)
       ====================================================================== */
    async function initDashboardPage() {
        const user = requireAuth();
        if (!user) return;
        if (user.role === 'admin') {
            window.location.href = 'admin.html';
            return;
        }

        const freshUser = (await refreshCurrentUser()) || user;
        const listEl = document.getElementById('voterElectionsList');
        const alertEl = document.getElementById('verificationBanner');

        const setText = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.textContent = val;
        };

        setText('voterFullName', freshUser.full_name);
        setText('voterStudentId', freshUser.student_id);
        setText('voterDepartment', freshUser.department);
        setText('voterEmail', freshUser.email);

        const avatarImg = document.getElementById('voterAvatarImg');
        if (avatarImg) {
            avatarImg.src = resolveAssetUrl(freshUser.profile_photo_url);
        }

        const statusBadge = document.getElementById('voterVerificationBadge');
        if (statusBadge) {
            if (freshUser.is_verified) {
                statusBadge.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800';
                statusBadge.innerHTML = '<i class="fa-solid fa-circle-check"></i> Verified Voter';
            } else {
                statusBadge.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800';
                statusBadge.innerHTML = '<i class="fa-solid fa-clock"></i> Pending Commission Approval';
            }
        }

        if (alertEl && !freshUser.is_verified) {
            alertEl.classList.remove('hidden');
        }

        try {
            const data = await apiFetch('/elections/voter/dashboard');
            const elections = data.elections || [];

            if (!listEl) return;
            if (elections.length === 0) {
                listEl.innerHTML = `
                    <div class="bg-white border border-slate-200 rounded-2xl p-10 text-center">
                        <i class="fa-solid fa-inbox text-4xl text-slate-300 mb-3"></i>
                        <h3 class="text-lg font-bold text-slate-800">No Eligible Elections Available</h3>
                        <p class="text-sm text-slate-500 mt-1">Active elections will appear here once published by the Election Commission.</p>
                    </div>
                `;
                return;
            }

            listEl.innerHTML = elections
                .map((e) => {
                    const timing = getElectionTimingBadge(e);
                    const voteBadge = e.has_voted
                        ? `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                               <i class="fa-solid fa-check-double"></i> Voted
                           </span>`
                        : `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-800">
                               <i class="fa-regular fa-circle-dot"></i> Not Voted
                           </span>`;

                    let actionHtml = '';
                    if (e.has_voted) {
                        actionHtml = `
                            <a href="ballot.html?electionId=${e.id}" class="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold transition">
                                <i class="fa-solid fa-receipt"></i> View Vote Receipt
                            </a>
                        `;
                    } else if (e.status === 'active' && e.has_started && e.not_ended) {
                        actionHtml = freshUser.is_verified
                            ? `<a href="ballot.html?electionId=${e.id}" class="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold shadow-sm transition">
                                   <i class="fa-solid fa-check-to-slot"></i> Enter Voting Booth
                               </a>`
                            : `<button type="button" disabled class="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-200 text-slate-500 text-sm font-semibold cursor-not-allowed">
                                   <i class="fa-solid fa-lock"></i> Verification Required
                               </button>`;
                    } else {
                        actionHtml = `
                            <span class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 text-slate-500 text-sm font-medium">
                                <i class="fa-solid fa-calendar-xmark"></i> Polling ${e.status === 'closed' || !e.not_ended ? 'Ended' : 'Not Yet Open'}
                            </span>
                        `;
                    }

                    const resultsBtn = e.results_published
                        ? `<a href="results.html?electionId=${e.id}" class="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition">
                               <i class="fa-solid fa-chart-column"></i> Certified Results
                           </a>`
                        : '';

                    const receiptLine = e.has_voted
                        ? `<div class="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                               <span><strong>Receipt Hash:</strong> <code class="font-mono font-bold">${escapeHtml(e.receipt_hash)}</code></span>
                               <span class="text-emerald-700 font-medium">Cast at ${formatDateTime(e.cast_at)}</span>
                           </div>`
                        : '';

                    return `
                        <div class="designer-card designer-card-hover rounded-3xl p-6 sm:p-7 bg-white border border-slate-200">
                            <div class="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
                                <div class="space-y-2 flex-1">
                                    <div class="flex flex-wrap items-center gap-2">
                                        ${voteBadge}
                                        <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${timing.classes}">
                                            ${timing.label}
                                        </span>
                                        <span class="text-xs text-slate-500 font-medium font-mono">${e.position_count} Positions · ${e.candidate_count} Candidates</span>
                                    </div>
                                    <h3 class="font-display text-xl font-extrabold text-slate-900">${escapeHtml(e.title)}</h3>
                                    <p class="text-xs sm:text-sm text-slate-600 leading-relaxed">${escapeHtml(e.description || '')}</p>
                                    <div class="flex flex-wrap gap-4 text-xs text-slate-500 pt-1">
                                        <span><i class="fa-regular fa-clock mr-1 text-blue-600"></i> Polls Open: ${formatDateTime(e.starts_at)}</span>
                                        <span><i class="fa-solid fa-hourglass-end mr-1 text-slate-400"></i> Polls Close: ${formatDateTime(e.ends_at)}</span>
                                    </div>
                                    ${receiptLine}
                                </div>
                                <div class="flex flex-wrap items-center gap-3 shrink-0">
                                    ${actionHtml}
                                    ${resultsBtn}
                                </div>
                            </div>
                        </div>
                    `;
                })
                .join('');
        } catch (err) {
            showToast(err.message || 'Failed to load elections.', 'error');
        }
    }

    /* ======================================================================
       3. INTERACTIVE BALLOT PAGE (ballot.html)
       ====================================================================== */
    async function initBallotPage() {
        const user = requireAuth();
        if (!user) return;
        if (user.role === 'admin') {
            window.location.href = 'admin.html';
            return;
        }

        const params = new URLSearchParams(window.location.search);
        const electionId = Number(params.get('electionId'));
        const container = document.getElementById('ballotContent');

        if (!electionId) {
            if (container) {
                container.innerHTML = `
                    <div class="bg-white border border-slate-200 rounded-2xl p-8 text-center">
                        <h2 class="text-xl font-bold text-slate-900 mb-2">No Election Selected</h2>
                        <p class="text-slate-600 text-sm mb-5">Please choose an active contest from your voter dashboard.</p>
                        <a href="dashboard.html" class="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-700 text-white text-sm font-semibold">
                            <i class="fa-solid fa-arrow-left"></i> Go to Dashboard
                        </a>
                    </div>
                `;
            }
            return;
        }

        const state = {
            election: null,
            positions: [],
            selections: new Map(),
            voter: user
        };

        function renderReceiptCard(receiptHash, castAt, electionTitle) {
            container.innerHTML = `
                <div class="max-w-2xl mx-auto bg-white border border-emerald-200 rounded-2xl p-8 shadow-sm text-center">
                    <div class="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto mb-4 text-2xl">
                        <i class="fa-solid fa-shield-check"></i>
                    </div>
                    <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold mb-3">
                        BALLOT COMMITTED &amp; VERIFIED
                    </span>
                    <h2 class="text-2xl font-extrabold text-slate-900 mb-2">Official Digital Vote Receipt</h2>
                    <p class="text-sm text-slate-600 mb-6">
                        Your vote for <strong>${escapeHtml(electionTitle)}</strong> has been permanently committed to the database. In accordance with ballot secrecy laws, your candidate choices are decoupled from your identity.
                    </p>
                    <div class="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-5 text-left">
                        <div class="flex items-center justify-between gap-2 mb-1.5">
                            <span class="text-xs font-bold uppercase tracking-wider text-slate-500">Irreversible SHA-256 Receipt Hash</span>
                            <button type="button" id="copyReceiptBtn" class="text-xs font-semibold text-blue-700 hover:text-blue-900">
                                <i class="fa-regular fa-copy mr-1"></i> Copy Receipt Hash
                            </button>
                        </div>
                        <code class="block font-mono text-xs sm:text-sm text-slate-900 break-all select-all font-bold">${escapeHtml(receiptHash)}</code>
                    </div>
                    <p class="text-xs text-slate-500 mb-6">Timestamp: ${formatDateTime(castAt)}</p>
                    <div class="flex flex-wrap items-center justify-center gap-3">
                        <a href="dashboard.html" class="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold transition">
                            <i class="fa-solid fa-arrow-left"></i> Return to Dashboard
                        </a>
                        <a href="results.html?electionId=${electionId}" class="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold transition">
                            <i class="fa-solid fa-chart-column"></i> Results Page
                        </a>
                    </div>
                </div>
            `;

            const copyBtn = document.getElementById('copyReceiptBtn');
            if (copyBtn) {
                copyBtn.addEventListener('click', async () => {
                    try {
                        await navigator.clipboard.writeText(receiptHash);
                        showToast('Vote Receipt Hash copied to clipboard.', 'success');
                    } catch (_) {
                        showToast('Please select and copy the hash manually.', 'info');
                    }
                });
            }
        }

        function updateProgressBar() {
            const total = state.positions.length;
            const selected = state.selections.size;
            const countEl = document.getElementById('ballotProgressText');
            const barEl = document.getElementById('ballotProgressBar');
            const reviewBtn = document.getElementById('reviewVoteBtn');

            if (countEl) countEl.textContent = `${selected} of ${total} positions selected`;
            if (barEl) barEl.style.width = `${total > 0 ? Math.round((selected / total) * 100) : 0}%`;
            if (reviewBtn) {
                reviewBtn.disabled = selected !== total || total === 0 || !state.voter.is_verified;
            }
        }

        function openManifestoModal(candidate, positionTitle) {
            const modal = document.getElementById('manifestoModal');
            if (!modal) return;
            document.getElementById('manifestoCandidateName').textContent = candidate.full_name;
            const metaInfo = [
                positionTitle,
                candidate.student_id ? `Roll: ${candidate.student_id}` : '',
                candidate.academic_level || '',
                candidate.department
            ].filter(Boolean).join(' · ');

            document.getElementById('manifestoCandidateMeta').textContent = metaInfo;
            document.getElementById('manifestoCandidateSlogan').textContent = candidate.slogan ? `"${candidate.slogan}"` : '';
            document.getElementById('manifestoBody').textContent = candidate.manifesto || 'No manifesto provided.';
            document.getElementById('manifestoPhoto').src = resolveAssetUrl(candidate.photo_url);
            modal.classList.remove('hidden');
            modal.classList.add('flex');
        }

        function openConfirmModal() {
            const modal = document.getElementById('confirmVoteModal');
            const summaryList = document.getElementById('confirmSummaryList');
            if (!modal || !summaryList) return;

            summaryList.innerHTML = state.positions
                .map((pos) => {
                    const chosen = state.selections.get(pos.id);
                    return `
                        <div class="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                            <div>
                                <span class="text-xs font-bold uppercase tracking-wide text-slate-500 block">${escapeHtml(pos.title)}</span>
                                <span class="text-sm font-bold text-slate-900">${escapeHtml(chosen.full_name)}</span>
                            </div>
                            <span class="text-xs font-medium text-slate-600">${escapeHtml(chosen.department)}</span>
                        </div>
                    `;
                })
                .join('');

            modal.classList.remove('hidden');
            modal.classList.add('flex');
        }

        try {
            const data = await apiFetch(`/elections/${electionId}/ballot`);
            state.election = data.election;
            state.positions = data.positions || [];
            state.voter = data.voter || user;

            const titleEl = document.getElementById('ballotElectionTitle');
            const descEl = document.getElementById('ballotElectionDesc');
            const endEl = document.getElementById('ballotElectionEnds');
            if (titleEl) titleEl.textContent = state.election.title;
            if (descEl) descEl.textContent = state.election.description || '';
            if (endEl) endEl.textContent = `Polls close ${formatDateTime(state.election.ends_at)}`;

            if (data.has_voted) {
                renderReceiptCard(data.receipt_hash, data.cast_at, state.election.title);
                return;
            }

            const canVote =
                state.voter.is_verified &&
                state.election.status === 'active' &&
                state.election.has_started &&
                state.election.not_ended;

            let lockNotice = '';
            if (!state.voter.is_verified) {
                lockNotice = 'Your student account is pending Commission verification. Voting controls are locked.';
            } else if (state.election.status !== 'active' || !state.election.has_started || !state.election.not_ended) {
                lockNotice = 'This election contest is currently not open for ballot casting.';
            }

            const candidateLookup = new Map();

            const positionsHtml = state.positions
                .map((pos, idx) => {
                    const cardsHtml = pos.candidates
                        .map((cand) => {
                            candidateLookup.set(cand.id, { cand, posTitle: pos.title });
                            const imgUrl = resolveAssetUrl(cand.photo_url);
                            return `
                                <label class="candidate-option relative flex flex-col justify-between p-5 rounded-2xl border-2 border-slate-200 bg-white hover:border-blue-300 transition cursor-pointer">
                                    <input type="radio" name="position_${pos.id}" value="${cand.id}" data-position-id="${pos.id}" class="sr-only ballot-radio" ${canVote ? '' : 'disabled'}>
                                    <div>
                                        <div class="flex items-start gap-4 mb-3">
                                            <img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(cand.full_name)}"
                                                 onerror="this.src='images/candidates/default-avatar.svg'"
                                                 class="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0 bg-slate-100">
                                            <div class="flex-1 min-w-0">
                                                <div class="flex items-start justify-between gap-2">
                                                    <h4 class="text-base font-bold text-slate-900 leading-snug">${escapeHtml(cand.full_name)}</h4>
                                                    <span class="radio-indicator w-5 h-5 rounded-full border-2 border-slate-300 flex items-center justify-center shrink-0 mt-0.5">
                                                        <span class="w-2.5 h-2.5 rounded-full bg-blue-700 hidden"></span>
                                                    </span>
                                                </div>
                                                <p class="text-xs font-semibold text-blue-700 mt-0.5">
                                                    ${cand.student_id ? `${escapeHtml(cand.student_id)} · ` : ''}
                                                    ${escapeHtml(cand.department)}
                                                </p>
                                            </div>
                                        </div>
                                        ${cand.slogan ? `<p class="text-xs italic text-slate-600 bg-slate-50 rounded-lg px-3 py-2 mb-4 border border-slate-100">"${escapeHtml(cand.slogan)}"</p>` : ''}
                                    </div>
                                    <div class="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                                        <button type="button" data-manifesto-id="${cand.id}" class="text-xs font-semibold text-blue-700 hover:text-blue-900 inline-flex items-center gap-1">
                                            <i class="fa-regular fa-file-lines"></i> Read Manifesto
                                        </button>
                                        <span class="selected-tag hidden text-xs font-bold text-blue-700">
                                            <i class="fa-solid fa-circle-check"></i> Selected
                                        </span>
                                    </div>
                                </label>
                            `;
                        })
                        .join('');

                    return `
                        <section class="designer-card rounded-3xl p-6 sm:p-7 bg-white border border-slate-200 space-y-4">
                            <div class="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
                                <div>
                                    <span class="text-xs font-bold uppercase tracking-wider text-blue-700">Contest Position ${idx + 1} of ${state.positions.length}</span>
                                    <h3 class="font-display text-xl font-extrabold text-slate-900 mt-0.5">${escapeHtml(pos.title)}</h3>
                                </div>
                                <span class="text-xs font-semibold px-3 py-1 rounded-full bg-slate-100 text-slate-600">Select exactly 1 candidate</span>
                            </div>
                            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                ${cardsHtml || '<p class="text-sm text-slate-500 col-span-full">No candidates registered for this position.</p>'}
                            </div>
                        </section>
                    `;
                })
                .join('');

            container.innerHTML = `
                ${lockNotice ? `
                    <div class="mb-6 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-sm font-medium flex items-center gap-3">
                        <i class="fa-solid fa-lock text-lg"></i>
                        <span>${escapeHtml(lockNotice)}</span>
                    </div>
                ` : ''}

                <div class="sticky top-20 z-20 mb-6 bg-white/95 backdrop-blur border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div class="flex-1">
                        <div class="flex items-center justify-between text-xs font-semibold text-slate-600 mb-1.5">
                            <span>Ballot Progress</span>
                            <span id="ballotProgressText">0 of ${state.positions.length} positions selected</span>
                        </div>
                        <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                            <div id="ballotProgressBar" class="h-full bg-blue-700 transition-all duration-300" style="width: 0%"></div>
                        </div>
                    </div>
                    <button type="button" id="reviewVoteBtn" disabled
                            class="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-bold shadow-sm transition shrink-0">
                        <i class="fa-solid fa-clipboard-check"></i> Review &amp; Confirm Vote
                    </button>
                </div>

                <div class="space-y-6">
                    ${positionsHtml}
                </div>
            `;

            container.querySelectorAll('.ballot-radio').forEach((radio) => {
                radio.addEventListener('change', (e) => {
                    const posId = Number(e.target.dataset.positionId);
                    const candId = Number(e.target.value);
                    const entry = candidateLookup.get(candId);
                    if (entry) state.selections.set(posId, entry.cand);

                    container.querySelectorAll(`input[name="position_${posId}"]`).forEach((input) => {
                        const card = input.closest('.candidate-option');
                        const dot = card.querySelector('.radio-indicator span');
                        const ring = card.querySelector('.radio-indicator');
                        const tag = card.querySelector('.selected-tag');
                        if (input.checked) {
                            card.classList.add('border-blue-700', 'bg-blue-50/40', 'ring-2', 'ring-blue-100');
                            card.classList.remove('border-slate-200');
                            dot.classList.remove('hidden');
                            ring.classList.add('border-blue-700');
                            tag.classList.remove('hidden');
                        } else {
                            card.classList.remove('border-blue-700', 'bg-blue-50/40', 'ring-2', 'ring-blue-100');
                            card.classList.add('border-slate-200');
                            dot.classList.add('hidden');
                            ring.classList.remove('border-blue-700');
                            tag.classList.add('hidden');
                        }
                    });

                    updateProgressBar();
                });
            });

            container.querySelectorAll('[data-manifesto-id]').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const candId = Number(btn.dataset.manifestoId);
                    const entry = candidateLookup.get(candId);
                    if (entry) openManifestoModal(entry.cand, entry.posTitle);
                });
            });

            const reviewBtn = document.getElementById('reviewVoteBtn');
            if (reviewBtn) {
                reviewBtn.addEventListener('click', () => {
                    if (state.selections.size !== state.positions.length) {
                        showToast('Please select a candidate for every position.', 'warning');
                        return;
                    }
                    openConfirmModal();
                });
            }

            document.querySelectorAll('[data-close-modal]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const target = document.getElementById(btn.dataset.closeModal);
                    if (target) {
                        target.classList.add('hidden');
                        target.classList.remove('flex');
                    }
                });
            });

            const finalSubmitBtn = document.getElementById('finalSubmitVoteBtn');
            if (finalSubmitBtn) {
                finalSubmitBtn.addEventListener('click', async () => {
                    finalSubmitBtn.disabled = true;
                    finalSubmitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Submitting Ballot...';

                    try {
                        const selectionsPayload = Array.from(state.selections.entries()).map(([position_id, cand]) => ({
                            position_id,
                            candidate_id: cand.id
                        }));

                        const res = await apiFetch(`/elections/${electionId}/vote`, {
                            method: 'POST',
                            body: { selections: selectionsPayload }
                        });

                        const modal = document.getElementById('confirmVoteModal');
                        if (modal) {
                            modal.classList.add('hidden');
                            modal.classList.remove('flex');
                        }

                        showToast('Ballot recorded successfully! Official receipt generated.', 'success');
                        renderReceiptCard(res.receipt_hash, res.cast_at, state.election.title);
                    } catch (err) {
                        showToast(err.message || 'Vote submission failed.', 'error');
                    } finally {
                        finalSubmitBtn.disabled = false;
                        finalSubmitBtn.innerHTML = '<i class="fa-solid fa-lock"></i> Confirm &amp; Cast Final Vote';
                    }
                });
            }

            updateProgressBar();
        } catch (err) {
            container.innerHTML = `
                <div class="bg-rose-50 border border-rose-200 rounded-2xl p-6 text-rose-800 text-sm">
                    <i class="fa-solid fa-circle-exclamation mr-2"></i>
                    ${escapeHtml(err.message || 'Could not load ballot.')}
                </div>
            `;
        }
    }

    /* ======================================================================
       4. PUBLIC RESULTS PAGE (results.html)
       ====================================================================== */
    async function initResultsPage() {
        const selector = document.getElementById('resultsElectionSelect');
        const container = document.getElementById('resultsContainer');
        const params = new URLSearchParams(window.location.search);
        const requestedId = Number(params.get('electionId'));

        async function loadElectionResults(electionId) {
            if (!electionId) return;
            container.innerHTML = `
                <div class="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500">
                    <i class="fa-solid fa-spinner fa-spin text-2xl mb-2 text-blue-700"></i>
                    <p class="text-sm">Loading official certified results...</p>
                </div>
            `;

            try {
                const data = await apiFetch(`/elections/${electionId}/results`, { skipAuthRedirect: true });
                const { election, stats, positions } = data;

                const positionsHtml = positions
                    .map((pos) => {
                        const rowsHtml = pos.candidates
                            .map((c) => {
                                const winnerBadge = c.is_winner
                                    ? `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                           <i class="fa-solid fa-trophy"></i> Winner
                                       </span>`
                                    : '';

                                return `
                                    <div class="p-4 rounded-xl border ${c.is_winner ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 bg-white'}">
                                        <div class="flex items-center justify-between gap-3 mb-2">
                                            <div class="flex items-center gap-3 min-w-0">
                                                <img src="${escapeHtml(resolveAssetUrl(c.photo_url))}" alt="${escapeHtml(c.full_name)}"
                                                     onerror="this.src='images/candidates/default-avatar.svg'"
                                                     class="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0">
                                                <div class="min-w-0">
                                                    <div class="flex flex-wrap items-center gap-2">
                                                        <h4 class="font-bold text-slate-900 text-sm sm:text-base">${escapeHtml(c.full_name)}</h4>
                                                        ${winnerBadge}
                                                    </div>
                                                    <p class="text-xs text-slate-500">
                                                        ${c.student_id ? `${escapeHtml(c.student_id)} · ` : ''}
                                                        ${escapeHtml(c.department)}
                                                    </p>
                                                </div>
                                            </div>
                                            <div class="text-right shrink-0">
                                                <span class="block text-base font-extrabold text-slate-900">${c.vote_count} vote${c.vote_count === 1 ? '' : 's'}</span>
                                                <span class="text-xs font-bold text-blue-700">${c.percentage}%</span>
                                            </div>
                                        </div>
                                        <div class="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                                            <div class="h-full ${c.is_winner ? 'bg-emerald-600' : 'bg-blue-700'} rounded-full transition-all duration-500" style="width: ${c.percentage}%"></div>
                                        </div>
                                    </div>
                                `;
                            })
                            .join('');

                        return `
                            <section class="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
                                <div class="flex items-center justify-between pb-4 mb-4 border-b border-slate-100">
                                    <h3 class="text-lg font-extrabold text-slate-900">${escapeHtml(pos.title)}</h3>
                                    <span class="text-xs font-semibold text-slate-500">${pos.total_votes} Total Vote(s)</span>
                                </div>
                                <div class="space-y-3">
                                    ${rowsHtml || '<p class="text-sm text-slate-500">No candidates recorded.</p>'}
                                </div>
                            </section>
                        `;
                    })
                    .join('');

                container.innerHTML = `
                    <div class="bg-slate-900 text-white rounded-2xl p-6 sm:p-8 mb-6 shadow-md border border-slate-800">
                        <div class="flex flex-col md:flex-row md:items-center justify-between gap-4">
                            <div>
                                <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold mb-2">
                                    <i class="fa-solid fa-circle-check"></i> OFFICIAL CERTIFIED RESULTS
                                </span>
                                <h2 class="text-2xl font-extrabold">${escapeHtml(election.title)}</h2>
                                <p class="text-sm text-slate-300 mt-1">${escapeHtml(election.description || '')}</p>
                            </div>
                            <div class="grid grid-cols-3 gap-3 text-center shrink-0">
                                <div class="bg-slate-800 rounded-xl px-4 py-3 border border-slate-700">
                                    <span class="block text-xl font-extrabold">${stats.total_voters_participated}</span>
                                    <span class="text-[11px] text-slate-400 uppercase font-semibold">Ballots Cast</span>
                                </div>
                                <div class="bg-slate-800 rounded-xl px-4 py-3 border border-slate-700">
                                    <span class="block text-xl font-extrabold">${stats.verified_voters}</span>
                                    <span class="text-[11px] text-slate-400 uppercase font-semibold">Verified Voters</span>
                                </div>
                                <div class="bg-slate-800 rounded-xl px-4 py-3 border border-slate-700">
                                    <span class="block text-xl font-extrabold">${stats.turnout_percentage}%</span>
                                    <span class="text-[11px] text-slate-400 uppercase font-semibold">Turnout</span>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div class="space-y-6">
                        ${positionsHtml}
                    </div>
                `;
            } catch (err) {
                if (err.status === 403 && err.data && err.data.election) {
                    const el = err.data.election;
                    container.innerHTML = `
                        <div class="bg-white border border-amber-200 rounded-2xl p-10 text-center shadow-sm">
                            <div class="w-14 h-14 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center mx-auto mb-4 text-2xl">
                                <i class="fa-solid fa-hourglass-half"></i>
                            </div>
                            <h3 class="text-xl font-bold text-slate-900 mb-2">${escapeHtml(el.title)}</h3>
                            <p class="text-sm text-slate-600 max-w-lg mx-auto mb-4">
                                Certified results for this contest have not been published yet. Once the Election Returning Officer closes polling and marks results published, official tallies and winners will appear here.
                            </p>
                            <span class="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold">
                                <i class="fa-regular fa-clock"></i> Scheduled Close: ${formatDateTime(el.ends_at)}
                            </span>
                        </div>
                    `;
                } else {
                    container.innerHTML = `
                        <div class="bg-rose-50 border border-rose-200 rounded-2xl p-6 text-rose-800 text-sm">
                            ${escapeHtml(err.message || 'Failed to load results.')}
                        </div>
                    `;
                }
            }
        }

        try {
            const listData = await apiFetch('/elections/results/list', { skipAuthRedirect: true });
            const elections = listData.elections || [];

            if (elections.length === 0) {
                if (selector) selector.innerHTML = '<option value="">No elections available</option>';
                container.innerHTML = `
                    <div class="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500">
                        No public elections found yet.
                    </div>
                `;
                return;
            }

            if (selector) {
                selector.innerHTML = elections
                    .map(
                        (e) =>
                            `<option value="${e.id}">${escapeHtml(e.title)} ${e.results_published ? '(Published)' : '(Pending)'}</option>`
                    )
                    .join('');

                const defaultId =
                    requestedId && elections.some((e) => e.id === requestedId)
                        ? requestedId
                        : (elections.find((e) => e.results_published) || elections[0]).id;

                selector.value = String(defaultId);
                selector.addEventListener('change', () => loadElectionResults(Number(selector.value)));
                await loadElectionResults(defaultId);
            }
        } catch (err) {
            container.innerHTML = `
                <div class="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-amber-900 text-sm">
                    Unable to reach backend API. Ensure the server is running to inspect election results.
                </div>
            `;
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        const page = document.body.dataset.page;
        initNavbar(page);
        if (page === 'home') initHomePage();
        if (page === 'dashboard') initDashboardPage();
        if (page === 'ballot') initBallotPage();
        if (page === 'results') initResultsPage();
    });
})();
