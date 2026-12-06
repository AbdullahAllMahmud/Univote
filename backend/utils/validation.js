const PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d)(?=.*[^A-Za-z0-9\s]).{8,}$/;
const PASSWORD_POLICY_MESSAGE =
    'Password must be at least 8 characters and include at least one letter, one number, and one special symbol.';

/**
 * Validates that a password meets the institutional complexity policy.
 */
function isStrongPassword(password) {
    return typeof password === 'string' && PASSWORD_REGEX.test(password);
}

module.exports = {
    PASSWORD_REGEX,
    PASSWORD_POLICY_MESSAGE,
    isStrongPassword
};
