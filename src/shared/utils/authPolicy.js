export const MIN_PASSWORD_LENGTH = 8

// Only use this check when choosing a password. Existing passwords may be shorter.
export function newPasswordError(value) {
    if (Array.from(value).length < MIN_PASSWORD_LENGTH) {
        return `Use at least ${MIN_PASSWORD_LENGTH} characters.`
    }
    return ''
}

export function authErrorMessage(code) {
    switch (code) {
        case 'auth/invalid-email':
            return 'Enter a valid email address.'
        case 'auth/email-already-in-use':
            return 'This email already has an account. Sign in or reset your password.'
        case 'auth/invalid-credential':
        case 'auth/wrong-password':
        case 'auth/user-not-found':
            return 'The email or password didn’t match. Try again or reset your password.'
        case 'auth/network-request-failed':
        case 'unavailable':
            return 'We couldn’t connect. Check your internet connection and try again.'
        case 'auth/too-many-requests':
        case 'auth/quota-exceeded':
            return 'Too many attempts. Wait a few minutes and try again.'
        case 'auth/user-disabled':
            return 'This account is disabled. Contact MXN for help.'
        case 'auth/weak-password':
        case 'auth/password-does-not-meet-requirements':
            return 'Choose a longer password or try a different passphrase.'
        case 'auth/web-storage-unsupported':
            return 'Allow site data in your browser and try again.'
        default:
            return 'We couldn’t complete that request. Please try again.'
    }
}

export function returnPath(value) {
    if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/'
    const base = 'https://mxn.invalid'
    const url = new URL(value, base)
    if (url.origin !== base || url.pathname.startsWith('//') ||
        /^\/(?:ext\/)?(?:login|signup|forgot-password)(?:\/|$)/i.test(url.pathname)) return '/'
    return url.pathname + url.search + url.hash
}

// Firebase authorises the Hosting domain for email actions. Never put the
// email, the caller's query string or a private return URL into a reset link.
export function resetContinueUrl(origin, extension = false) {
    const useHosting = origin === 'https://mxn.au' || origin === 'https://www.mxn.au'
    const url = new URL(extension ? '/ext/login' : '/login', useHosting ? 'https://mxn-au.web.app' : origin)
    if (useHosting) url.searchParams.set('returnToMxn', '1')
    if (extension) url.searchParams.set('source', 'extension')
    return url.href
}
