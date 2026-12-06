/**
 * User Profile Management (profile.html)
 * Allows students and admins to update details, upload profile picture (< 2MB) with live preview, and change password.
 */
(function () {
    'use strict';

    const {
        requireAuth,
        refreshCurrentUser,
        setSession,
        resolveAssetUrl,
        showToast,
        initNavbar,
        escapeHtml
    } = window.UniVoteAPI;

    let selectedFile = null;

    function renderProfile(user) {
        document.getElementById('profileStudentIdDisplay').textContent = user.student_id;
        document.getElementById('profileRoleBadge').textContent = user.role.toUpperCase();
        document.getElementById('profileVerifiedBadge').textContent = user.is_verified ? 'Verified' : 'Pending Verification';
        document.getElementById('profileVerifiedBadge').className = user.is_verified
            ? 'px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800'
            : 'px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800';

        document.getElementById('profileFullName').value = user.full_name || '';
        document.getElementById('profileEmail').value = user.email || '';
        document.getElementById('profileDepartment').value = user.department || '';

        const avatarImg = document.getElementById('profileAvatarPreview');
        if (avatarImg) {
            avatarImg.src = resolveAssetUrl(user.profile_photo_url);
        }
    }

    async function initProfilePage() {
        const user = requireAuth();
        if (!user) return;

        const freshUser = (await refreshCurrentUser()) || user;
        renderProfile(freshUser);

        const photoInput = document.getElementById('profilePhotoInput');
        const avatarPreview = document.getElementById('profileAvatarPreview');
        const photoNotice = document.getElementById('photoSizeNotice');

        if (photoInput && avatarPreview) {
            photoInput.addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (!file) return;

                // Enforce strictly < 2MB
                const maxBytes = 2 * 1024 * 1024;
                if (file.size >= maxBytes) {
                    showToast('File size exceeds the 2MB limit. Please select a smaller image.', 'warning');
                    if (photoNotice) {
                        photoNotice.textContent = `Selected file is ${(file.size / (1024 * 1024)).toFixed(2)}MB — must be under 2MB.`;
                        photoNotice.className = 'text-xs text-rose-600 font-semibold';
                    }
                    photoInput.value = '';
                    selectedFile = null;
                    return;
                }

                if (!file.type.startsWith('image/')) {
                    showToast('Only image files (PNG, JPG, JPEG, WEBP) are allowed.', 'warning');
                    photoInput.value = '';
                    selectedFile = null;
                    return;
                }

                selectedFile = file;
                const reader = new FileReader();
                reader.onload = (ev) => {
                    avatarPreview.src = ev.target.result;
                };
                reader.readAsDataURL(file);

                if (photoNotice) {
                    photoNotice.textContent = `Selected: ${file.name} (${(file.size / 1024).toFixed(0)} KB) — ready to upload.`;
                    photoNotice.className = 'text-xs text-emerald-700 font-semibold';
                }
            });
        }

        const form = document.getElementById('profileForm');
        const saveBtn = document.getElementById('saveProfileBtn');
        const alertBox = document.getElementById('profileAlert');

        if (form) {
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                alertBox?.classList.add('hidden');

                const fullName = document.getElementById('profileFullName').value.trim();
                const email = document.getElementById('profileEmail').value.trim();
                const department = document.getElementById('profileDepartment').value.trim();
                const currentPassword = document.getElementById('profileCurrentPassword').value;
                const newPassword = document.getElementById('profileNewPassword').value;
                const confirmPassword = document.getElementById('profileConfirmPassword').value;

                if (!fullName || !email || !department) {
                    showToast('Full name, email, and department are required.', 'warning');
                    return;
                }

                if (newPassword) {
                    if (!currentPassword) {
                        showToast('Please enter your current password to set a new password.', 'warning');
                        return;
                    }
                    if (!/^(?=.*[A-Za-z])(?=.*\d)(?=.*[^A-Za-z0-9\s]).{8,}$/.test(newPassword)) {
                        showToast('New password must be at least 8 characters and include a letter, a number, and a symbol.', 'warning');
                        return;
                    }
                    if (newPassword !== confirmPassword) {
                        showToast('New passwords do not match.', 'warning');
                        return;
                    }
                }

                saveBtn.disabled = true;
                saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Saving Profile...';

                try {
                    const formData = new FormData();
                    formData.append('full_name', fullName);
                    formData.append('email', email);
                    formData.append('department', department);
                    if (currentPassword) formData.append('current_password', currentPassword);
                    if (newPassword) formData.append('new_password', newPassword);
                    if (selectedFile) formData.append('profile_photo', selectedFile);

                    const res = await window.UniVoteAPI.apiFetch('/auth/profile', {
                        method: 'PUT',
                        body: formData
                    });

                    setSession(null, res.user);
                    renderProfile(res.user);
                    showToast('Profile updated successfully!', 'success');

                    document.getElementById('profileCurrentPassword').value = '';
                    document.getElementById('profileNewPassword').value = '';
                    document.getElementById('profileConfirmPassword').value = '';
                    if (photoInput) photoInput.value = '';
                    selectedFile = null;

                    if (photoNotice) {
                        photoNotice.textContent = 'Maximum file size: 2MB (PNG, JPG, JPEG, WEBP)';
                        photoNotice.className = 'text-xs text-slate-500';
                    }

                    initNavbar('profile');
                } catch (err) {
                    if (alertBox) {
                        alertBox.textContent = err.message || 'Failed to update profile.';
                        alertBox.className = 'p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium';
                        alertBox.classList.remove('hidden');
                    }
                    showToast(err.message || 'Update failed.', 'error');
                } finally {
                    saveBtn.disabled = false;
                    saveBtn.innerHTML = '<i class="fa-solid fa-floppy-disk mr-1.5"></i> Save Profile Changes';
                }
            });
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        initNavbar('profile');
        initProfilePage();
    });
})();
