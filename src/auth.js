import { ref } from 'vue'
import {
    browserLocalPersistence, browserSessionPersistence, createUserWithEmailAndPassword,
    onAuthStateChanged, sendPasswordResetEmail, setPersistence, signInWithEmailAndPassword
} from 'firebase/auth'
import { addDoc, collection, doc, increment, serverTimestamp, updateDoc } from 'firebase/firestore'
import { auth, firestore } from './firebase'
import { useMainStore } from '@/shared/stores/useMainStore'
import { trackAnalyticsEvent } from '@/shared/analytics/analyticsClient'
import { loadOrCreateProfile } from '@/shared/utils/loadOrCreateProfile'
import { newPasswordError, resetContinueUrl } from '@/shared/utils/authPolicy'
import router from './router'

const isExtension = () => location.pathname.startsWith('/ext/') ||
    new URLSearchParams(location.search).get('source') === 'extension'

async function trackLogin(uid, type) {
    return addDoc(collection(firestore, 'users', uid, 'logins'), {
        type,
        timestamp: serverTimestamp(),
        userAgent: navigator.userAgent,
        source: isExtension() ? 'extension' : 'web',
        ipInfo: {
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            locale: navigator.language || 'en-AU'
        }
    })
}

async function recordSignup(profile) {
    await addDoc(collection(firestore, 'users', profile.uid, 'userEvents'), {
        type: 'account_created',
        timestamp: serverTimestamp(),
        data: {
            provider: profile.provider,
            areas: Object.keys(profile.areas).filter(area => profile.areas[area]),
            device: navigator.userAgent,
            locale: profile.locale,
            timezone: profile.timezone
        }
    })
    const { startTrackingSession } = await import('@/shared/utils/useTrackingSession')
    await startTrackingSession(profile.uid)
}

function optionalFailure(error) {
    console.warn('[Auth] Could not record account activity', error.code)
}

export const profileUnavailable = ref(false)
let session = null

function clearSession() {
    session = null
    profileUnavailable.value = false
    useMainStore().clearAuth()
}

async function openSession(attempt) {
    const { user } = attempt
    let timer
    try {
        const deadline = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Profile timed out')), 15000)
        })
        const [{ profile, created }, token] = await Promise.race([
            Promise.all([loadOrCreateProfile(user), user.getIdToken()]),
            deadline
        ])

        // A sign-out or another sign-in may have overtaken this read.
        if (attempt !== session || user !== auth.currentUser) return false

        if (!created) {
            profile.lastLogin = new Date().toISOString()
            profile.loginCount = (profile.loginCount || 0) + 1
            void updateDoc(doc(firestore, 'users', user.uid), {
                lastLogin: profile.lastLogin,
                loginCount: increment(1)
            }).catch(optionalFailure)
        }
        useMainStore().setUser({ user: { ...profile, uid: user.uid, email: user.email }, token })

        if (created) {
            void trackLogin(user.uid, 'signup').catch(optionalFailure)
            void recordSignup(profile).catch(optionalFailure)
        }
        if (isExtension()) sendAuthToExtension(user, token)
        return true
    } catch (error) {
        if (attempt === session && auth.currentUser === user) {
            profileUnavailable.value = true
            console.warn('[Auth] Profile unavailable', error.code || error.name)
        }
        return false
    } finally {
        clearTimeout(timer)
    }
}

// Firebase can notify the observer before the credential promise resolves.
// Both the form and router must await the very same profile load.
function sessionFor(user) {
    if (user !== auth.currentUser) return Promise.resolve(false)
    if (session?.user === user) return session.ready
    clearSession()
    session = { user }
    session.ready = openSession(session)
    return session.ready
}

onAuthStateChanged(auth, user => {
    if (user !== auth.currentUser) return
    if (user) void sessionFor(user)
    else clearSession()
})

export async function waitForAuth() {
    await auth.authStateReady()
    if (auth.currentUser) await sessionFor(auth.currentUser)
}

export async function retryProfile() {
    if (!auth.currentUser) return false
    if (profileUnavailable.value) session = null
    return sessionFor(auth.currentUser)
}

async function authenticate(method, email, password, rememberMe) {
    await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence)
    const { user } = await method(auth, email.trim(), password)
    const signingUp = method === createUserWithEmailAndPassword
    if (!signingUp) void trackLogin(user.uid, 'login').catch(optionalFailure)
    void trackAnalyticsEvent(signingUp ? 'sign_up' : 'login', { method: 'password' }).catch(optionalFailure)

    return sessionFor(user)
}

export function signUp(email, password, rememberMe = false) {
    const message = newPasswordError(password)
    if (message) throw new Error(message)
    return authenticate(createUserWithEmailAndPassword, email, password, rememberMe)
}

export function signIn(email, password, rememberMe = false) {
    return authenticate(signInWithEmailAndPassword, email, password, rememberMe)
}

export async function requestPasswordReset(email) {
    try {
        await sendPasswordResetEmail(auth, email.trim(), {
            url: resetContinueUrl(location.origin, isExtension())
        })
    } catch (error) {
        // Keep the same response even on projects without email privacy protection.
        if (error.code !== 'auth/user-not-found') throw error
    }
}

// Firebase's local persistence can miss a change when a second tab opens
// and signs out before the first storage poll. Notify only the same account.
let signOutChannel
try {
    signOutChannel = new BroadcastChannel('mxn-sign-out')
    signOutChannel.onmessage = async ({ data }) => {
        if (!data?.uid || auth.currentUser?.uid !== data.uid) return
        try {
            await auth.signOut()
        } catch {
            // Hide the previous user's view even if local persistence fails.
            clearSession()
            location.reload()
        }
    }
} catch {
    // The Firebase observer remains active where BroadcastChannel is unavailable.
}

export async function endSession() {
    const uid = auth.currentUser?.uid
    if (uid) void trackLogin(uid, 'logout').catch(optionalFailure)
    await auth.signOut()
    clearSession()
    if (uid) signOutChannel?.postMessage({ uid })
}

export async function signOut() {
    await endSession()
    await router.replace('/login')
}

function sendAuthToExtension(user, token) {
    if (!window.chrome?.runtime?.sendMessage) return
    try {
        chrome.runtime.sendMessage('ppbpipbkkmndolmdbakacjomopaagldo', {
            type: 'TOKEN_RECEIVED', token, email: user.email, uid: user.uid
        })?.catch(optionalFailure)
    } catch (error) {
        console.warn('[Auth] Extension unavailable', error.name)
    }
}
