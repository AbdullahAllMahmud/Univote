/**
 * Shared API client, session manager, UI utilities, and cookie consent banner.
 */
(function (global) {
    'use strict';

    const isSeparateDevPort =
        ['localhost', '127.0.0.1'].includes(global.location.hostname) &&
        global.location.port !== '' &&
        global.location.port !== '5000';

    const isBackendOrigin = global.location.protocol.startsWith('http') && !isSeparateDevPort;

    const API_BASE = isBackendOrigin ? '/api' : 'http://localhost:5000/api';
    const ASSET_BASE = isBackendOrigin ? '' : 'http://localhost:5000';

    const TOKEN_KEY = 'univote_jwt_token';
    const USER_KEY = 'univote_user_profile';
    const COOKIE_CONSENT_KEY = 'univote_cookie_consent';

    function getToken() {
        return localStorage.getItem(TOKEN_KEY);
    }

    function getStoredUser() {
        try {
            const raw = localStorage.getItem(USER_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (_) {
            return null;
        }
    }

    function setSession(token, user) {
        if (token) localStorage.setItem(TOKEN_KEY, token);
        if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    }

    function clearSession() {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
    }

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function resolveAssetUrl(url) {
        if (!url) return 'images/candidates/default-avatar.svg';
        if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
            return url;
        }
        if (url.startsWith('/uploads/')) {
            return `${ASSET_BASE}${url}`;
        }
        if (url.startsWith('/images/')) {
            return url.slice(1);
        }
        return url;
    }

    function formatDateTime(value) {
        if (!value) return '—';
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) return String(value);
        return d.toLocaleString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }

    function showToast(message, type = 'info', duration = 4200) {
        let container = document.getElementById('toastContainer');
        if (!container) {
            container = document.createElement('div');
            container.id = 'toastContainer';
            container.className = 'fixed bottom-5 right-5 z-50 flex flex-col gap-3 max-w-sm w-full pointer-events-none px-4 sm:px-0';
            document.body.appendChild(container);
        }

        const styles = {
            success: 'bg-emerald-700 text-white border-emerald-500',
            error: 'bg-rose-700 text-white border-rose-500',
            warning: 'bg-amber-600 text-white border-amber-400',
            info: 'bg-slate-900 text-white border-slate-700'
        };

        const icons = {
            success: 'fa-circle-check',
            error: 'fa-circle-xmark',
            warning: 'fa-triangle-exclamation',
            info: 'fa-circle-info'
        };

        const toast = document.createElement('div');
        toast.className = `pointer-events-auto flex items-start gap-3 px-4 py-3.5 rounded-xl border shadow-xl text-sm font-medium transition-all duration-300 translate-y-2 opacity-0 ${styles[type] || styles.info}`;
        toast.innerHTML = `
            <i class="fa-solid ${icons[type] || icons.info} mt-0.5 text-base"></i>
            <span class="flex-1 leading-snug">${escapeHtml(message)}</span>
            <button type="button" class="opacity-75 hover:opacity-100 ml-2" aria-label="Close">
                <i class="fa-solid fa-xmark"></i>
            </button>
        `;

        const closeBtn = toast.querySelector('button');
        const dismiss = () => {
            toast.classList.add('opacity-0', 'translate-y-2');
            setTimeout(() => toast.remove(), 250);
        };
        closeBtn.addEventListener('click', dismiss);

        container.appendChild(toast);
        requestAnimationFrame(() => {
            toast.classList.remove('opacity-0', 'translate-y-2');
        });
        setTimeout(dismiss, duration);
    }

    async function apiFetch(endpoint, options = {}) {
        const headers = new Headers(options.headers || {});
        const token = getToken();
        if (token && !headers.has('Authorization')) {
            headers.set('Authorization', `Bearer ${token}`);
        }

        const isFormData = options.body instanceof FormData;
        if (!isFormData && options.body && typeof options.body === 'object' && !(options.body instanceof Blob)) {
            headers.set('Content-Type', 'application/json');
            options.body = JSON.stringify(options.body);
        }

        const response = await fetch(`${API_BASE}${endpoint}`, {
            ...options,
            headers
        });

        const contentType = response.headers.get('content-type') || '';
        const isJson = contentType.includes('application/json');
        const data = isJson ? await response.json() : await response.text();

        if (!response.ok) {
            if (response.status === 401 && !options.skipAuthRedirect) {
                clearSession();
            }
            const err = new Error((isJson && data.message) || `Request failed (${response.status})`);
            err.status = response.status;
            err.data = data;
            throw err;
        }

        return data;
    }

    async function refreshCurrentUser() {
        if (!getToken()) return null;
        try {
            const res = await apiFetch('/auth/me', { skipAuthRedirect: true });
            setSession(null, res.user);
            return res.user;
        } catch (err) {
            if (err.status === 401) clearSession();
            return null;
        }
    }

    function requireAuth(requiredRole = null) {
        const token = getToken();
        const user = getStoredUser();
        if (!token || !user) {
            window.location.href = 'login.html';
            return null;
        }
        if (requiredRole && user.role !== requiredRole) {
            window.location.href = user.role === 'admin' ? 'admin.html' : 'dashboard.html';
            return null;
        }
        return user;
    }

    function logout() {
        clearSession();
        window.location.href = 'login.html';
    }

    function initCookieConsent() {
        if (localStorage.getItem(COOKIE_CONSENT_KEY)) return;

        const banner = document.createElement('div');
        banner.id = 'cookieConsentBanner';
        banner.className = 'fixed bottom-0 inset-x-0 z-50 bg-slate-900/95 backdrop-blur border-t border-slate-700 text-slate-200 py-3.5 px-4 shadow-2xl';
        banner.innerHTML = `
            <div class="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs sm:text-sm">
                <div class="flex items-center gap-2.5">
                    <i class="fa-solid fa-cookie-bite text-amber-400 text-lg"></i>
                    <span>We use essential cookies strictly for authenticated sessions and cryptographic vote verification. Read our <a href="cookies.html" class="underline text-blue-400 hover:text-blue-300">Cookie Policy</a> and <a href="privacy.html" class="underline text-blue-400 hover:text-blue-300">Privacy Policy</a>.</span>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                    <button type="button" id="acceptCookiesBtn" class="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition">
                        Accept Essential
                    </button>
                    <button type="button" id="dismissCookiesBtn" class="px-3 py-1.5 rounded-lg border border-slate-600 hover:bg-slate-800 text-slate-300 text-xs transition">
                        Dismiss
                    </button>
                </div>
            </div>
        `;
        document.body.appendChild(banner);

        const dismiss = () => {
            localStorage.setItem(COOKIE_CONSENT_KEY, 'acknowledged');
            banner.remove();
        };

        document.getElementById('acceptCookiesBtn')?.addEventListener('click', dismiss);
        document.getElementById('dismissCookiesBtn')?.addEventListener('click', dismiss);
    }

    function initNavbar(activePage) {
        const navContainer = document.getElementById('navbarAuthActions');
        const mobileContainer = document.getElementById('mobileAuthActions');
        const user = getStoredUser();
        const token = getToken();

        document.querySelectorAll('[data-nav-link]').forEach((el) => {
            if (el.dataset.navLink === activePage) {
                el.classList.add('text-blue-700', 'bg-blue-50', 'font-semibold');
                el.classList.remove('text-slate-600');
            }
        });

        const mobileToggle = document.getElementById('mobileMenuBtn');
        const mobileMenu = document.getElementById('mobileMenu');
        if (mobileToggle && mobileMenu) {
            mobileToggle.addEventListener('click', () => {
                mobileMenu.classList.toggle('hidden');
            });
        }

        const renderActions = (isMobile) => {
            if (token && user) {
                const portalHref = user.role === 'admin' ? 'admin.html' : 'dashboard.html';
                const portalLabel = user.role === 'admin' ? 'Admin Panel' : 'Voter Dashboard';
                const avatarSrc = resolveAssetUrl(user.profile_photo_url);

                return `
                    <div class="flex ${isMobile ? 'flex-col gap-2' : 'items-center gap-2'}">
                        <a href="${portalHref}" class="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 border border-slate-200 transition">
                            <i class="fa-solid ${user.role === 'admin' ? 'fa-shield-halved text-blue-700' : 'fa-check-to-slot text-blue-700'}" aria-hidden="true"></i>
                            <span>${portalLabel}</span>
                        </a>
                        <a href="profile.html" class="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-50 text-slate-900 hover:bg-blue-100 border border-blue-200 transition" title="My Profile Settings">
                            <img src="${escapeHtml(avatarSrc)}" alt="Avatar" class="w-5 h-5 rounded-full object-cover border border-blue-300" onerror="this.src='images/candidates/default-avatar.svg'">
                            <span>${escapeHtml(user.student_id)}</span>
                        </a>
                        <button type="button" data-logout-btn class="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-rose-700 hover:bg-rose-50 border border-slate-200 transition cursor-pointer" title="Sign Out">
                            <i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i>
                            <span class="${isMobile ? 'inline' : 'hidden lg:inline'}">Sign Out</span>
                        </button>
                    </div>
                `;
            }
            return `
                <div class="flex ${isMobile ? 'flex-col gap-2' : 'items-center gap-2'}">
                    <a href="login.html" class="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-800 border border-slate-300 hover:bg-slate-50 transition">
                        <i class="fa-solid fa-right-to-bracket" aria-hidden="true"></i> Sign In
                    </a>
                    <a href="register.html" class="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition">
                        <i class="fa-solid fa-user-plus" aria-hidden="true"></i> Register
                    </a>
                </div>
            `;
        };

        if (navContainer) navContainer.innerHTML = renderActions(false);
        if (mobileContainer) mobileContainer.innerHTML = renderActions(true);

        document.querySelectorAll('[data-logout-btn]').forEach((btn) => {
            btn.addEventListener('click', logout);
        });

        initCookieConsent();
    }

    global.UniVoteAPI = {
        API_BASE,
        ASSET_BASE,
        getToken,
        getStoredUser,
        setSession,
        clearSession,
        escapeHtml,
        resolveAssetUrl,
        formatDateTime,
        showToast,
        apiFetch,
        refreshCurrentUser,
        requireAuth,
        logout,
        initNavbar
    };
})(window);
