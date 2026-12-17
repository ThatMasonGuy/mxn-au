import { doc, runTransaction, serverTimestamp } from 'firebase/firestore'
import { firestore } from '@/firebase'
import { generateCompatibilityUserName, generateUserProfile } from './useGenerateUserProfile'

// A new signup and a second tab may both try to initialise the same profile.
// The transaction rechecks existence before writing defaults.
export function loadOrCreateProfile(user) {
    const ref = doc(firestore, 'users', user.uid)
    return runTransaction(firestore, async transaction => {
        const existing = await transaction.get(ref)
        if (existing.exists()) return { profile: existing.data(), created: false }

        const profile = generateUserProfile({
            uid: user.uid,
            email: user.email,
            provider: user.providerData[0]?.providerId || 'password',
            userName: generateCompatibilityUserName({ uid: user.uid })
        })
        transaction.set(ref, profile)
        transaction.set(doc(ref, 'settings/general'), {
            emailNotifications: true,
            pushNotifications: false,
            MFAEnabled: false,
            theme: 'system',
            privacy: { showEmail: false, showPhone: false, publicProfile: true }
        })

        for (const [area, enabled] of Object.entries(profile.areas)) {
            if (!enabled) continue
            transaction.set(doc(ref, 'settings', area), {
                emailNotifications: true,
                pushNotifications: false,
                preferences: {}
            })
            transaction.set(doc(ref, area, 'meta'), {
                initializedAt: serverTimestamp(),
                onboardingComplete: false,
                dataVersion: 1
            })
        }
        return { profile, created: true }
    })
}
