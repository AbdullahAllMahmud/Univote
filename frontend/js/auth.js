/**
 * Authentication module for login.html and register.html
 */
(function () {
    'use strict';

    const { apiFetch, setSession, getToken, getStoredUser, showToast, initNavbar } = window.UniVoteAPI;

    function redirectByRole(user) {
        if (!user) return;
        window.location.href = user.role === 'admin' ? 'admin.html' : 'dashboard.html';
    }

    function validatePasswordComplexity(password) {
        const hasLetter = /[A-Za-z]/.test(password);
        const hasNumber = /\d/.test(password);
        const hasSymbol = /[^A-Za-z0-9\s]/.test(password);
        const hasLength = password.length >= 8;

        const missing = [];
        if (!hasLetter) missing.push('one letter');
        if (!hasNumber) missing.push('one number');
        if (!hasSymbol) missing.push('one special symbol');
        if (!hasLength) missing.push('at least 8 characters');

        return {
            valid: hasLetter && hasNumber && hasSymbol && hasLength,
            hasLetter,
            hasNumber,
            hasSymbol,
            hasLength,
            missing
        };
    }

    function showBanner(elementId, message, isError = true) {
        const el = document.getElementById(elementId);
        if (!el) return;
        el.setAttribute('role', 'alert');
        el.setAttribute('aria-live', 'assertive');
        el.innerHTML = `<div class="flex items-start gap-2.5"><i class="fa-solid ${isError ? 'fa-circle-exclamation' : 'fa-circle-check'} mt-0.5 shrink-0" aria-hidden="true"></i><span>${message}</span></div>`;
        el.className = isError
            ? 'p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium'
            : 'p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-slate-900 text-sm font-medium';
        el.classList.remove('hidden');
    }

    function setFieldError(errorId, inputEl, message) {
        const errEl = document.getElementById(errorId);
        if (errEl) {
            if (message) {
                errEl.textContent = message;
                errEl.classList.remove('hidden');
                if (inputEl) inputEl.classList.add('border-rose-500');
            } else {
                errEl.textContent = '';
                errEl.classList.add('hidden');
                if (inputEl) inputEl.classList.remove('border-rose-500');
            }
        }
    }

    function bindPasswordToggle(btnId, inputId) {
        const btn = document.getElementById(btnId);
        const input = document.getElementById(inputId);
        if (!btn || !input) return;

        btn.addEventListener('click', () => {
            const isPassword = input.type === 'password';
            input.type = isPassword ? 'text' : 'password';
            btn.setAttribute('aria-pressed', String(isPassword));
            btn.innerHTML = isPassword
                ? '<i class="fa-regular fa-eye-slash" aria-hidden="true"></i>'
                : '<i class="fa-regular fa-eye" aria-hidden="true"></i>';
        });
    }

    function updateRequirementItem(elId, met) {
        const el = document.getElementById(elId);
        if (!el) return;
        const icon = el.querySelector('i');
        if (met) {
            el.classList.remove('text-slate-500');
            el.classList.add('text-blue-700', 'font-semibold');
            if (icon) icon.className = 'fa-solid fa-circle-check text-blue-600 shrink-0';
        } else {
            el.classList.remove('text-blue-700', 'font-semibold');
            el.classList.add('text-slate-500');
            if (icon) icon.className = 'fa-regular fa-circle text-slate-400 shrink-0';
        }
    }

    function initLoginPage() {
        const existingUser = getStoredUser();
        if (getToken() && existingUser) {
            redirectByRole(existingUser);
            return;
        }

        const form = document.getElementById('loginForm');
        const submitBtn = document.getElementById('loginSubmitBtn');
        const passwordInput = document.getElementById('passwordInput');

        bindPasswordToggle('togglePasswordBtn', 'passwordInput');

        if (passwordInput) {
            passwordInput.addEventListener('input', () => {
                setFieldError('loginPasswordError', passwordInput, '');
            });
        }

        // Demo quick-fill buttons
        document.querySelectorAll('[data-demo-login]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idEl = document.getElementById('identifierInput');
                const pwdEl = document.getElementById('passwordInput');
                if (idEl) idEl.value = btn.dataset.identifier || '';
                if (pwdEl) {
                    pwdEl.value = btn.dataset.password || '';
                    setFieldError('loginPasswordError', pwdEl, '');
                }
                showToast('Demo credentials filled. Click Sign In to continue.', 'info');
            });
        });

        if (form) {
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                const identifier = document.getElementById('identifierInput').value.trim();
                const password = passwordInput.value;

                if (!identifier || !password) {
                    showBanner('loginAlert', 'Please enter your Student ID or Email and your password.');
                    return;
                }

                const check = validatePasswordComplexity(password);
                if (!check.valid) {
                    const msg = `Password must contain ${check.missing.join(', ')}.`;
                    setFieldError('loginPasswordError', passwordInput, msg);
                    showBanner('loginAlert', msg);
                    passwordInput.focus();
                    return;
                }

                setFieldError('loginPasswordError', passwordInput, '');
                submitBtn.disabled = true;
                submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> <span>Signing In...</span>';

                try {
                    const data = await apiFetch('/auth/login', {
                        method: 'POST',
                        body: { identifier, password },
                        skipAuthRedirect: true
                    });

                    setSession(data.token, data.user);
                    showToast(`Welcome back, ${data.user.full_name}!`, 'success');
                    setTimeout(() => redirectByRole(data.user), 350);
                } catch (err) {
                    showBanner('loginAlert', err.message || 'Sign in failed.');
                } finally {
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = '<i class="fa-solid fa-right-to-bracket" aria-hidden="true"></i> <span>Sign In to Portal</span>';
                }
            });
        }
    }

    function initRegisterPage() {
        const existingUser = getStoredUser();
        if (getToken() && existingUser) {
            redirectByRole(existingUser);
            return;
        }

        const form = document.getElementById('registerForm');
        const submitBtn = document.getElementById('registerSubmitBtn');
        const passwordInput = document.getElementById('passwordInput');
        const confirmInput = document.getElementById('confirmPasswordInput');

        bindPasswordToggle('toggleRegPasswordBtn', 'passwordInput');
        bindPasswordToggle('toggleConfirmPasswordBtn', 'confirmPasswordInput');

        if (passwordInput) {
            passwordInput.addEventListener('input', () => {
                const res = validatePasswordComplexity(passwordInput.value);
                updateRequirementItem('reqLetter', res.hasLetter);
                updateRequirementItem('reqNumber', res.hasNumber);
                updateRequirementItem('reqSymbol', res.hasSymbol);
                updateRequirementItem('reqLength', res.hasLength);
                if (res.valid) {
                    setFieldError('regPasswordError', passwordInput, '');
                }
            });
        }

        if (confirmInput) {
            confirmInput.addEventListener('input', () => {
                if (confirmInput.value === passwordInput.value) {
                    setFieldError('regConfirmError', confirmInput, '');
                }
            });
        }

        if (form) {
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                const student_id = document.getElementById('studentIdInput').value.trim();
                const full_name = document.getElementById('fullNameInput').value.trim();
                const email = document.getElementById('emailInput').value.trim();
                const department = document.getElementById('departmentInput').value.trim();
                const password = passwordInput.value;
                const confirmPassword = confirmInput.value;

                const check = validatePasswordComplexity(password);
                if (!check.valid) {
                    const msg = `Password must include ${check.missing.join(', ')}.`;
                    setFieldError('regPasswordError', passwordInput, msg);
                    showBanner('registerAlert', msg);
                    passwordInput.focus();
                    return;
                }
                setFieldError('regPasswordError', passwordInput, '');

                if (password !== confirmPassword) {
                    const msg = 'Passwords do not match. Please re-enter.';
                    setFieldError('regConfirmError', confirmInput, msg);
                    showBanner('registerAlert', msg);
                    confirmInput.focus();
                    return;
                }
                setFieldError('regConfirmError', confirmInput, '');

                submitBtn.disabled = true;
                submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> <span>Creating Account...</span>';

                try {
                    const data = await apiFetch('/auth/register', {
                        method: 'POST',
                        body: { student_id, full_name, email, department, password },
                        skipAuthRedirect: true
                    });

                    showBanner(
                        'registerAlert',
                        `${data.message} You may sign in once an Election Administrator verifies your Student ID.`,
                        false
                    );
                    showToast('Registration submitted for verification!', 'success');
                    form.reset();
                    updateRequirementItem('reqLetter', false);
                    updateRequirementItem('reqNumber', false);
                    updateRequirementItem('reqSymbol', false);
                    updateRequirementItem('reqLength', false);
                } catch (err) {
                    showBanner('registerAlert', err.message || 'Registration failed.');
                } finally {
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = '<i class="fa-solid fa-user-check" aria-hidden="true"></i> <span>Submit Voter Registration</span>';
                }
            });
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        const page = document.body.dataset.page;
        initNavbar(page);
        if (page === 'login') initLoginPage();
        if (page === 'register') initRegisterPage();
    });
})();
