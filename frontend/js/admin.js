/**
 * Admin Commission Controller (admin.html)
 * Full administrative control: Elections, Positions, Candidates with photos & student info,
 * Voter & Admin User management with direct edit/create/delete, live tally, CSV export & audit logs.
 */
(function () {
    'use strict';

    const {
        API_BASE,
        getToken,
        apiFetch,
        requireAuth,
        escapeHtml,
        resolveAssetUrl,
        formatDateTime,
        showToast,
        initNavbar
    } = window.UniVoteAPI;

    const state = {
        elections: [],
        candidates: [],
        voters: [],
        editingCandidateId: null,
        editingUserId: null
    };

    function switchTab(tabName) {
        document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
            const active = btn.dataset.adminTab === tabName;
            btn.className = active
                ? 'px-4 py-2.5 rounded-xl text-sm font-bold bg-blue-700 text-white shadow-sm transition'
                : 'px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 transition';
        });
        document.querySelectorAll('[data-admin-panel]').forEach((panel) => {
            panel.classList.toggle('hidden', panel.dataset.adminPanel !== tabName);
        });
    }

    async function loadOverview() {
        const data = await apiFetch('/admin/overview');
        const setText = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.textContent = val;
        };
        setText('adminTotalVoters', data.total_voters);
        setText('adminVerifiedVoters', data.verified_voters);
        setText('adminTotalVotesCast', data.total_ballots_cast);
        setText('adminTurnoutPct', `${data.turnout_percentage}%`);
    }

    async function loadElections() {
        const data = await apiFetch('/admin/elections');
        state.elections = data.elections || [];
        renderElectionsList();
        populateElectionSelects();
    }

    function populateElectionSelects() {
        const candElSelect = document.getElementById('candElectionSelect');
        const candFilterSelect = document.getElementById('candFilterElectionSelect');
        const tallyElSelect = document.getElementById('tallyElectionSelect');
        const editCandElSelect = document.getElementById('editCandElectionSelect');

        const options = state.elections
            .map((e) => `<option value="${e.id}">${escapeHtml(e.title)} (${e.status})</option>`)
            .join('');

        if (candElSelect) {
            const prev = candElSelect.value;
            candElSelect.innerHTML = options || '<option value="">Create an election first</option>';
            if (prev && state.elections.some((e) => String(e.id) === prev)) candElSelect.value = prev;
            updateCandidatePositionSelect();
        }

        if (editCandElSelect) {
            editCandElSelect.innerHTML = options;
        }

        if (candFilterSelect) {
            const prev = candFilterSelect.value;
            candFilterSelect.innerHTML = `<option value="">All Elections</option>${options}`;
            candFilterSelect.value = prev;
        }

        if (tallyElSelect) {
            const prev = tallyElSelect.value;
            tallyElSelect.innerHTML = options || '<option value="">No elections</option>';
            if (prev && state.elections.some((e) => String(e.id) === prev)) tallyElSelect.value = prev;
            if (tallyElSelect.value) loadLiveTally(Number(tallyElSelect.value));
        }
    }

    function updateCandidatePositionSelect() {
        const candElSelect = document.getElementById('candElectionSelect');
        const candPosSelect = document.getElementById('candPositionSelect');
        if (!candElSelect || !candPosSelect) return;

        const election = state.elections.find((e) => String(e.id) === candElSelect.value);
        const positions = election ? election.positions || [] : [];
        candPosSelect.innerHTML = positions.length
            ? positions.map((p) => `<option value="${p.id}">${escapeHtml(p.title)}</option>`).join('')
            : '<option value="">Add positions to this election first</option>';
    }

    function renderElectionsList() {
        const container = document.getElementById('adminElectionsList');
        if (!container) return;

        if (state.elections.length === 0) {
            container.innerHTML = '<p class="text-sm text-slate-500">No elections created yet.</p>';
            return;
        }

        container.innerHTML = state.elections
            .map((e) => {
                const statusColors = {
                    draft: 'bg-slate-100 text-slate-700',
                    active: 'bg-emerald-100 text-emerald-800',
                    closed: 'bg-rose-100 text-rose-800'
                };

                const positionsChips = (e.positions || [])
                    .map(
                        (p) => `
                        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-medium">
                            ${escapeHtml(p.title)}
                            <button type="button" data-delete-position="${p.id}" class="text-slate-400 hover:text-rose-600" title="Remove position">
                                <i class="fa-solid fa-xmark"></i>
                            </button>
                        </span>
                    `
                    )
                    .join('');

                return `
                    <div class="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                        <div class="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                            <div>
                                <div class="flex flex-wrap items-center gap-2 mb-1.5">
                                    <span class="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${statusColors[e.status] || statusColors.draft}">${e.status}</span>
                                    <span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${e.results_published ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-500'}">
                                        ${e.results_published ? 'Results Published' : 'Results Hidden'}
                                    </span>
                                    <span class="text-xs text-slate-500">${e.candidate_count} Candidates · ${e.ballots_cast} Ballots</span>
                                </div>
                                <h4 class="text-lg font-bold text-slate-900">${escapeHtml(e.title)}</h4>
                                <p class="text-xs text-slate-500 mt-1">
                                    ${formatDateTime(e.starts_at)} — ${formatDateTime(e.ends_at)}
                                </p>
                            </div>
                            <div class="flex flex-wrap items-center gap-2">
                                <select data-status-election="${e.id}" class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white">
                                    <option value="draft" ${e.status === 'draft' ? 'selected' : ''}>Status: Draft</option>
                                    <option value="active" ${e.status === 'active' ? 'selected' : ''}>Status: Active</option>
                                    <option value="closed" ${e.status === 'closed' ? 'selected' : ''}>Status: Closed</option>
                                </select>
                                <button type="button" data-toggle-publish="${e.id}" data-published="${e.results_published}"
                                        class="px-3 py-1.5 rounded-lg text-xs font-bold transition ${e.results_published ? 'bg-amber-100 text-amber-800 hover:bg-amber-200' : 'bg-emerald-600 text-white hover:bg-emerald-700'}">
                                    <i class="fa-solid ${e.results_published ? 'fa-eye-slash' : 'fa-bullhorn'} mr-1"></i>
                                    ${e.results_published ? 'Unpublish Results' : 'Publish Results'}
                                </button>
                                <button type="button" data-delete-election="${e.id}" class="px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 border border-rose-200 transition">
                                    <i class="fa-regular fa-trash-can"></i> Delete
                                </button>
                            </div>
                        </div>

                        <div class="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div class="flex flex-wrap items-center gap-2">
                                <span class="text-xs font-bold text-slate-500">Positions:</span>
                                ${positionsChips || '<span class="text-xs text-slate-400">None yet</span>'}
                            </div>
                            <form data-add-position-form="${e.id}" class="flex items-center gap-2 shrink-0">
                                <input type="text" name="title" placeholder="New position title" required
                                       class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs w-44 focus:ring-2 focus:ring-blue-500 focus:outline-none">
                                <button type="submit" class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold">
                                    + Add Position
                                </button>
                            </form>
                        </div>
                    </div>
                `;
            })
            .join('');

        // Bind election events
        container.querySelectorAll('[data-status-election]').forEach((sel) => {
            sel.addEventListener('change', async () => {
                try {
                    await apiFetch(`/admin/elections/${sel.dataset.statusElection}`, {
                        method: 'PATCH',
                        body: { status: sel.value }
                    });
                    showToast('Election status updated.', 'success');
                    await Promise.all([loadElections(), loadOverview(), loadAuditLogs()]);
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        });

        container.querySelectorAll('[data-toggle-publish]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const currentlyPublished = btn.dataset.published === 'true';
                try {
                    await apiFetch(`/admin/elections/${btn.dataset.togglePublish}`, {
                        method: 'PATCH',
                        body: { results_published: !currentlyPublished }
                    });
                    showToast(!currentlyPublished ? 'Results published to public page!' : 'Results hidden from public page.', 'success');
                    await Promise.all([loadElections(), loadAuditLogs()]);
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        });

        container.querySelectorAll('[data-delete-election]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!confirm('Are you sure you want to delete this election and all associated positions, candidates, and votes?')) return;
                try {
                    await apiFetch(`/admin/elections/${btn.dataset.deleteElection}`, { method: 'DELETE' });
                    showToast('Election deleted.', 'info');
                    await Promise.all([loadElections(), loadCandidates(), loadOverview(), loadAuditLogs()]);
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        });

        container.querySelectorAll('[data-delete-position]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!confirm('Remove this position and its associated candidates?')) return;
                try {
                    await apiFetch(`/admin/positions/${btn.dataset.deletePosition}`, { method: 'DELETE' });
                    showToast('Position removed.', 'info');
                    await Promise.all([loadElections(), loadCandidates(), loadAuditLogs()]);
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        });

        container.querySelectorAll('[data-add-position-form]').forEach((form) => {
            form.addEventListener('submit', async (ev) => {
                ev.preventDefault();
                const electionId = form.dataset.addPositionForm;
                const titleInput = form.querySelector('input[name="title"]');
                const election = state.elections.find((item) => String(item.id) === String(electionId));
                const nextOrder = election ? (election.positions?.length || 0) + 1 : 1;

                try {
                    await apiFetch(`/admin/elections/${electionId}/positions`, {
                        method: 'POST',
                        body: { title: titleInput.value.trim(), display_order: nextOrder }
                    });
                    showToast('Position added.', 'success');
                    await Promise.all([loadElections(), loadAuditLogs()]);
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        });
    }

    async function loadCandidates() {
        const filterId = document.getElementById('candFilterElectionSelect')?.value || '';
        const query = filterId ? `?election_id=${encodeURIComponent(filterId)}` : '';
        const data = await apiFetch(`/admin/candidates${query}`);
        state.candidates = data.candidates || [];

        const container = document.getElementById('adminCandidatesList');
        if (!container) return;

        if (state.candidates.length === 0) {
            container.innerHTML = '<p class="text-sm text-slate-500 col-span-full">No candidates registered for this selection.</p>';
            return;
        }

        container.innerHTML = state.candidates
            .map(
                (c) => `
                <div class="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col justify-between gap-4">
                    <div>
                        <div class="flex items-start gap-3.5">
                            <img src="${escapeHtml(resolveAssetUrl(c.photo_url))}" alt="${escapeHtml(c.full_name)}"
                                 onerror="this.src='images/candidates/default-avatar.svg'"
                                 class="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0 bg-slate-100">
                            <div class="min-w-0 flex-1">
                                <span class="inline-block px-2.5 py-0.5 rounded bg-blue-50 text-blue-700 text-xs font-bold mb-1">${escapeHtml(c.position_title)}</span>
                                <h4 class="font-bold text-slate-900 text-base leading-snug">${escapeHtml(c.full_name)}</h4>
                                <p class="text-xs text-slate-600 font-medium">
                                    ${c.student_id ? `<span class="font-mono font-semibold">${escapeHtml(c.student_id)}</span> · ` : ''}
                                    ${c.academic_level ? `${escapeHtml(c.academic_level)} · ` : ''}
                                    ${escapeHtml(c.department)}
                                </p>
                            </div>
                        </div>
                        <p class="text-xs text-slate-400 mt-2 font-medium truncate">${escapeHtml(c.election_title)}</p>
                        ${c.slogan ? `<p class="text-xs italic text-slate-700 mt-2 p-2 rounded-lg bg-slate-50 border border-slate-100">"${escapeHtml(c.slogan)}"</p>` : ''}
                    </div>
                    <div class="pt-3 border-t border-slate-100 flex items-center justify-between">
                        <button type="button" data-edit-candidate="${c.id}" class="text-xs font-semibold text-blue-700 hover:text-blue-900 inline-flex items-center gap-1">
                            <i class="fa-solid fa-pen-to-square"></i> Edit Candidate
                        </button>
                        <button type="button" data-delete-candidate="${c.id}" class="text-xs font-semibold text-rose-600 hover:text-rose-800 inline-flex items-center gap-1">
                            <i class="fa-regular fa-trash-can"></i> Remove
                        </button>
                    </div>
                </div>
            `
            )
            .join('');

        container.querySelectorAll('[data-edit-candidate]').forEach((btn) => {
            btn.addEventListener('click', () => openEditCandidateModal(Number(btn.dataset.editCandidate)));
        });

        container.querySelectorAll('[data-delete-candidate]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!confirm('Remove this candidate?')) return;
                try {
                    await apiFetch(`/admin/candidates/${btn.dataset.deleteCandidate}`, { method: 'DELETE' });
                    showToast('Candidate removed.', 'info');
                    await Promise.all([loadCandidates(), loadElections(), loadAuditLogs()]);
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        });
    }

    function openEditCandidateModal(candidateId) {
        const candidate = state.candidates.find((c) => c.id === candidateId);
        if (!candidate) return;

        state.editingCandidateId = candidateId;
        const modal = document.getElementById('editCandidateModal');
        if (!modal) return;

        document.getElementById('editCandFullName').value = candidate.full_name || '';
        document.getElementById('editCandStudentId').value = candidate.student_id || '';
        document.getElementById('editCandAcademicLevel').value = candidate.academic_level || '';
        document.getElementById('editCandDepartment').value = candidate.department || '';
        document.getElementById('editCandSlogan').value = candidate.slogan || '';
        document.getElementById('editCandManifesto').value = candidate.manifesto || '';
        document.getElementById('editCandPhotoUrl').value = candidate.photo_url || '';

        const elSelect = document.getElementById('editCandElectionSelect');
        const posSelect = document.getElementById('editCandPositionSelect');

        if (elSelect) {
            elSelect.value = String(candidate.election_id);
            const election = state.elections.find((e) => e.id === candidate.election_id);
            const positions = election ? election.positions || [] : [];
            posSelect.innerHTML = positions.map((p) => `<option value="${p.id}">${escapeHtml(p.title)}</option>`).join('');
            posSelect.value = String(candidate.position_id);
        }

        modal.classList.remove('hidden');
        modal.classList.add('flex');
    }

    async function loadVoters() {
        const search = document.getElementById('voterSearchInput')?.value.trim() || '';
        const status = document.getElementById('voterStatusFilter')?.value || 'all';
        const role = document.getElementById('voterRoleFilter')?.value || 'all';

        const params = new URLSearchParams();
        if (search) params.set('search', search);
        if (status) params.set('status', status);
        if (role) params.set('role', role);

        const data = await apiFetch(`/admin/voters?${params.toString()}`);
        state.voters = data.voters || [];

        const tbody = document.getElementById('adminVotersTableBody');
        if (!tbody) return;

        if (state.voters.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" class="px-4 py-8 text-center text-sm text-slate-500">No matching user accounts found.</td></tr>';
            return;
        }

        tbody.innerHTML = state.voters
            .map(
                (v) => `
                <tr class="hover:bg-slate-50 transition">
                    <td class="px-4 py-3 whitespace-nowrap">
                        <div class="flex items-center gap-2.5">
                            <img src="${escapeHtml(resolveAssetUrl(v.profile_photo_url))}" alt="Avatar"
                                 onerror="this.src='images/candidates/default-avatar.svg'"
                                 class="w-8 h-8 rounded-full object-cover border border-slate-200 bg-slate-100">
                            <span class="text-sm font-bold text-slate-900">${escapeHtml(v.student_id)}</span>
                        </div>
                    </td>
                    <td class="px-4 py-3 text-sm text-slate-800">${escapeHtml(v.full_name)}</td>
                    <td class="px-4 py-3 text-xs text-slate-500">${escapeHtml(v.email)}</td>
                    <td class="px-4 py-3 text-xs text-slate-600">${escapeHtml(v.department)}</td>
                    <td class="px-4 py-3 whitespace-nowrap">
                        <span class="px-2 py-0.5 rounded text-xs font-bold ${v.role === 'admin' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}">
                            ${v.role}
                        </span>
                    </td>
                    <td class="px-4 py-3 whitespace-nowrap">
                        <span class="px-2.5 py-1 rounded-full text-xs font-bold ${v.is_verified ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">
                            ${v.is_verified ? 'Verified' : 'Pending'}
                        </span>
                    </td>
                    <td class="px-4 py-3 text-right whitespace-nowrap space-x-1">
                        <button type="button" data-verify-voter="${v.id}" data-next-verified="${!v.is_verified}"
                                class="px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${v.is_verified ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}">
                            ${v.is_verified ? 'Revoke' : 'Verify'}
                        </button>
                        <button type="button" data-edit-user="${v.id}"
                                class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-700 hover:bg-blue-50 border border-blue-200 transition">
                            <i class="fa-solid fa-user-pen"></i> Edit
                        </button>
                        <button type="button" data-delete-user="${v.id}"
                                class="px-2 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 border border-rose-200 transition">
                            <i class="fa-regular fa-trash-can"></i>
                        </button>
                    </td>
                </tr>
            `
            )
            .join('');

        tbody.querySelectorAll('[data-verify-voter]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const nextVerified = btn.dataset.nextVerified === 'true';
                try {
                    const res = await apiFetch(`/admin/voters/${btn.dataset.verifyVoter}/verify`, {
                        method: 'PATCH',
                        body: { is_verified: nextVerified }
                    });
                    showToast(res.message, 'success');
                    await Promise.all([loadVoters(), loadOverview(), loadAuditLogs()]);
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        });

        tbody.querySelectorAll('[data-edit-user]').forEach((btn) => {
            btn.addEventListener('click', () => openEditUserModal(Number(btn.dataset.editUser)));
        });

        tbody.querySelectorAll('[data-delete-user]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!confirm('Are you sure you want to permanently delete this user account?')) return;
                try {
                    await apiFetch(`/admin/voters/${btn.dataset.deleteUser}`, { method: 'DELETE' });
                    showToast('User account deleted.', 'info');
                    await Promise.all([loadVoters(), loadOverview(), loadAuditLogs()]);
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        });
    }

    function openEditUserModal(userId) {
        const user = state.voters.find((u) => u.id === userId);
        if (!user) return;

        state.editingUserId = userId;
        const modal = document.getElementById('editUserModal');
        if (!modal) return;

        document.getElementById('editUserStudentId').value = user.student_id || '';
        document.getElementById('editUserFullName').value = user.full_name || '';
        document.getElementById('editUserEmail').value = user.email || '';
        document.getElementById('editUserDepartment').value = user.department || '';
        document.getElementById('editUserRole').value = user.role || 'voter';
        document.getElementById('editUserVerified').value = user.is_verified ? 'true' : 'false';
        document.getElementById('editUserNewPassword').value = '';

        modal.classList.remove('hidden');
        modal.classList.add('flex');
    }

    async function loadLiveTally(electionId) {
        const container = document.getElementById('adminTallyContainer');
        if (!container || !electionId) return;

        try {
            const data = await apiFetch(`/admin/elections/${electionId}/tally`);
            if (!data.positions.length) {
                container.innerHTML = '<p class="text-sm text-slate-500">No positions configured for this election.</p>';
                return;
            }

            container.innerHTML = `
                <div class="mb-4 text-xs font-semibold text-slate-600">
                    Total Ballots Cast in "${escapeHtml(data.election.title)}": <strong class="text-slate-900">${data.ballots_cast}</strong>
                </div>
                <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    ${data.positions
                        .map(
                            (pos) => `
                            <div class="bg-slate-50 border border-slate-200 rounded-xl p-4">
                                <div class="flex items-center justify-between mb-3">
                                    <h4 class="font-bold text-slate-900 text-sm">${escapeHtml(pos.title)}</h4>
                                    <span class="text-xs text-slate-500">${pos.total_votes} vote(s)</span>
                                </div>
                                <div class="space-y-2.5">
                                    ${pos.candidates
                                        .map(
                                            (c) => `
                                            <div>
                                                <div class="flex justify-between text-xs mb-1">
                                                    <span class="font-semibold text-slate-800">${escapeHtml(c.full_name)} ${c.is_winner ? '<i class="fa-solid fa-trophy text-slate-700 ml-1" aria-hidden="true"></i>' : ''}</span>
                                                    <span class="font-bold text-slate-700">${c.vote_count} (${c.percentage}%)</span>
                                                </div>
                                                <div class="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                                                    <div class="h-full ${c.is_winner ? 'bg-emerald-600' : 'bg-blue-600'}" style="width: ${c.percentage}%"></div>
                                                </div>
                                            </div>
                                        `
                                        )
                                        .join('')}
                                </div>
                            </div>
                        `
                        )
                        .join('')}
                </div>
            `;
        } catch (err) {
            container.innerHTML = `<p class="text-sm text-rose-600">${escapeHtml(err.message)}</p>`;
        }
    }

    async function loadAuditLogs() {
        const actionFilter = document.getElementById('auditActionFilter')?.value || '';
        const query = actionFilter ? `?action=${encodeURIComponent(actionFilter)}` : '';
        const data = await apiFetch(`/admin/audit-logs${query}`);
        const tbody = document.getElementById('adminAuditTableBody');
        if (!tbody) return;

        const logs = data.logs || [];
        if (logs.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="px-4 py-6 text-center text-sm text-slate-500">No audit log entries found.</td></tr>';
            return;
        }

        tbody.innerHTML = logs
            .map(
                (log) => `
                <tr class="hover:bg-slate-50">
                    <td class="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">${formatDateTime(log.created_at)}</td>
                    <td class="px-4 py-2.5 text-xs font-semibold text-slate-800 whitespace-nowrap">
                        ${log.student_id ? `${escapeHtml(log.student_id)} (${escapeHtml(log.role)})` : 'System'}
                    </td>
                    <td class="px-4 py-2.5 whitespace-nowrap">
                        <span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px] font-bold">${escapeHtml(log.action)}</span>
                    </td>
                    <td class="px-4 py-2.5 text-xs text-slate-600">${escapeHtml(log.details || '')}</td>
                </tr>
            `
            )
            .join('');
    }

    async function exportResultsCsv() {
        const electionId = document.getElementById('tallyElectionSelect')?.value;
        if (!electionId) {
            showToast('Select an election first.', 'warning');
            return;
        }

        try {
            const response = await fetch(`${API_BASE}/admin/elections/${electionId}/export-csv`, {
                headers: { Authorization: `Bearer ${getToken()}` }
            });
            if (!response.ok) throw new Error('Failed to export CSV.');

            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `election-${electionId}-results.csv`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            showToast('Certified CSV results downloaded.', 'success');
            loadAuditLogs();
        } catch (err) {
            showToast(err.message, 'error');
        }
    }

    function bindForms() {
        // Create Election
        const createElectionForm = document.getElementById('createElectionForm');
        if (createElectionForm) {
            createElectionForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const title = document.getElementById('elTitle').value.trim();
                const description = document.getElementById('elDesc').value.trim();
                const starts_at = document.getElementById('elStartsAt').value;
                const ends_at = document.getElementById('elEndsAt').value;
                const status = document.getElementById('elStatus').value;
                const positionsRaw = document.getElementById('elPositions').value;
                const positions = positionsRaw
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);

                try {
                    await apiFetch('/admin/elections', {
                        method: 'POST',
                        body: { title, description, starts_at, ends_at, status, positions }
                    });
                    showToast('Election created successfully.', 'success');
                    createElectionForm.reset();
                    await Promise.all([loadElections(), loadOverview(), loadAuditLogs()]);
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        }

        // Add Candidate
        const addCandidateForm = document.getElementById('addCandidateForm');
        if (addCandidateForm) {
            addCandidateForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const fileInput = addCandidateForm.querySelector('input[name="photo"]');
                if (fileInput && fileInput.files[0] && fileInput.files[0].size > 3 * 1024 * 1024) {
                    showToast('Candidate photo must be under 3MB.', 'warning');
                    return;
                }

                const formData = new FormData(addCandidateForm);
                try {
                    await apiFetch('/admin/candidates', {
                        method: 'POST',
                        body: formData
                    });
                    showToast('Candidate registered successfully.', 'success');
                    addCandidateForm.reset();
                    updateCandidatePositionSelect();
                    await Promise.all([loadCandidates(), loadElections(), loadAuditLogs()]);
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        }

        // Edit Candidate Form
        const editCandidateForm = document.getElementById('editCandidateForm');
        if (editCandidateForm) {
            editCandidateForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                if (!state.editingCandidateId) return;

                const fileInput = editCandidateForm.querySelector('input[name="photo"]');
                if (fileInput && fileInput.files[0] && fileInput.files[0].size > 3 * 1024 * 1024) {
                    showToast('Candidate photo must be under 3MB.', 'warning');
                    return;
                }

                const formData = new FormData(editCandidateForm);
                try {
                    await apiFetch(`/admin/candidates/${state.editingCandidateId}`, {
                        method: 'PUT',
                        body: formData
                    });
                    showToast('Candidate updated successfully.', 'success');
                    document.getElementById('editCandidateModal')?.classList.add('hidden');
                    document.getElementById('editCandidateModal')?.classList.remove('flex');
                    await Promise.all([loadCandidates(), loadAuditLogs()]);
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        }

        // Create User Form
        const createUserForm = document.getElementById('createUserForm');
        if (createUserForm) {
            createUserForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const student_id = document.getElementById('newStudentId').value.trim();
                const full_name = document.getElementById('newFullName').value.trim();
                const email = document.getElementById('newEmail').value.trim();
                const department = document.getElementById('newDepartment').value.trim();
                const role = document.getElementById('newRole').value;
                const is_verified = document.getElementById('newVerified').value === 'true';
                const password = document.getElementById('newPassword').value;

                try {
                    await apiFetch('/admin/voters', {
                        method: 'POST',
                        body: { student_id, full_name, email, department, role, is_verified, password }
                    });
                    showToast('User account created.', 'success');
                    createUserForm.reset();
                    document.getElementById('createUserModal')?.classList.add('hidden');
                    document.getElementById('createUserModal')?.classList.remove('flex');
                    await Promise.all([loadVoters(), loadOverview(), loadAuditLogs()]);
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        }

        // Edit User Form
        const editUserForm = document.getElementById('editUserForm');
        if (editUserForm) {
            editUserForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                if (!state.editingUserId) return;

                const student_id = document.getElementById('editUserStudentId').value.trim();
                const full_name = document.getElementById('editUserFullName').value.trim();
                const email = document.getElementById('editUserEmail').value.trim();
                const department = document.getElementById('editUserDepartment').value.trim();
                const role = document.getElementById('editUserRole').value;
                const is_verified = document.getElementById('editUserVerified').value === 'true';
                const password = document.getElementById('editUserNewPassword').value;

                try {
                    await apiFetch(`/admin/voters/${state.editingUserId}`, {
                        method: 'PUT',
                        body: { student_id, full_name, email, department, role, is_verified, password }
                    });
                    showToast('User account updated.', 'success');
                    document.getElementById('editUserModal')?.classList.add('hidden');
                    document.getElementById('editUserModal')?.classList.remove('flex');
                    await Promise.all([loadVoters(), loadOverview(), loadAuditLogs()]);
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        }

        // Modal triggers
        document.getElementById('openCreateUserModalBtn')?.addEventListener('click', () => {
            const modal = document.getElementById('createUserModal');
            modal?.classList.remove('hidden');
            modal?.classList.add('flex');
        });

        document.querySelectorAll('[data-close-admin-modal]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const modal = document.getElementById(btn.dataset.closeAdminModal);
                modal?.classList.add('hidden');
                modal?.classList.remove('flex');
            });
        });

        document.getElementById('candElectionSelect')?.addEventListener('change', updateCandidatePositionSelect);
        document.getElementById('candFilterElectionSelect')?.addEventListener('change', loadCandidates);
        document.getElementById('editCandElectionSelect')?.addEventListener('change', () => {
            const elId = Number(document.getElementById('editCandElectionSelect').value);
            const election = state.elections.find((e) => e.id === elId);
            const posSelect = document.getElementById('editCandPositionSelect');
            if (posSelect) {
                posSelect.innerHTML = (election?.positions || [])
                    .map((p) => `<option value="${p.id}">${escapeHtml(p.title)}</option>`)
                    .join('');
            }
        });

        document.getElementById('voterSearchInput')?.addEventListener('input', () => {
            clearTimeout(window.__voterSearchTimer);
            window.__voterSearchTimer = setTimeout(loadVoters, 250);
        });
        document.getElementById('voterStatusFilter')?.addEventListener('change', loadVoters);
        document.getElementById('voterRoleFilter')?.addEventListener('change', loadVoters);
        document.getElementById('tallyElectionSelect')?.addEventListener('change', (e) => {
            loadLiveTally(Number(e.target.value));
        });
        document.getElementById('refreshTallyBtn')?.addEventListener('click', () => {
            const id = Number(document.getElementById('tallyElectionSelect')?.value);
            if (id) loadLiveTally(id);
            loadAuditLogs();
        });
        document.getElementById('exportCsvBtn')?.addEventListener('click', exportResultsCsv);
        document.getElementById('auditActionFilter')?.addEventListener('change', loadAuditLogs);
    }

    document.addEventListener('DOMContentLoaded', async () => {
        const user = requireAuth('admin');
        if (!user) return;
        initNavbar('admin');

        const adminNameEl = document.getElementById('adminWelcomeName');
        if (adminNameEl) adminNameEl.textContent = `${user.full_name} (${user.student_id})`;

        document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
            btn.addEventListener('click', () => switchTab(btn.dataset.adminTab));
        });

        bindForms();
        switchTab('elections');

        try {
            await Promise.all([loadOverview(), loadElections(), loadCandidates(), loadVoters(), loadAuditLogs()]);
        } catch (err) {
            showToast(err.message || 'Error loading admin data.', 'error');
        }
    });
})();
