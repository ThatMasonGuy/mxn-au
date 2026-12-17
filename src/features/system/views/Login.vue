<template>
    <main class="account-page grid bg-gray-900 lg:grid-cols-2">
        <div class="flex min-w-0 flex-col items-center justify-center gap-5 px-[min(1rem,4vw)] py-6 sm:p-8">
            <section class="w-full max-w-[28rem] rounded-3xl border border-white/10 bg-black/20 p-[min(1.25rem,5vw)] shadow-2xl sm:p-8"
                aria-labelledby="account-title">
                <header class="mb-6 text-center">
                    <div class="font-heading text-[min(13vw,clamp(2rem,9vw,3rem))] font-bold tracking-tight leading-tight">
                        <span class="bg-gradient-to-r from-white to-purple-200 bg-clip-text text-transparent">Tempest</span>
                        <span class="bg-gradient-to-r from-purple-400 to-pink-400 bg-clip-text text-transparent">ID</span>
                    </div>
                    <h1 id="account-title" tabindex="-1" class="mt-3 text-2xl font-semibold leading-tight outline-none">{{ title }}</h1>
                    <p v-if="intro" class="mt-2 text-[0.9375rem] leading-relaxed text-slate-300">{{ intro }}</p>
                </header>

                <div v-if="retrying || profileUnavailable || main.isAuthenticated" class="grid gap-4 text-center">
                    <p v-if="retrying" role="status" class="text-slate-200">Loading your profile…</p>
                    <p v-else-if="profileUnavailable" role="alert" class="text-slate-200">
                        Your sign-in worked, but we couldn’t load your profile. Check your connection and try again.
                    </p>
                    <p v-else class="break-words text-slate-200">{{ main.user.email }}</p>
                    <Button type="button" class="primary" :disabled="busy" @click="continueSession">
                        {{ retrying || profileUnavailable ? 'Retry loading profile' : 'Continue to MXN' }}
                    </Button>
                    <button type="button" class="link" :disabled="busy" @click="leaveSession">Sign out</button>
                </div>

                <div v-else-if="sent" class="grid gap-4 text-center">
                    <p role="status" class="break-words text-slate-200">
                        If there’s an account for <strong>{{ sent }}</strong>, we’ve sent {{ resent ? 'another' : 'a' }} password reset link.
                        Check your spam folder if you can’t find it.
                    </p>
                    <Button type="button" class="primary" :disabled="busy" @click="submit">
                        {{ busy ? 'Sending…' : 'Send another link' }}
                    </Button>
                    <button type="button" class="link" :disabled="busy" @click="editEmail">Use another email</button>
                </div>

                <form v-else ref="form" class="grid gap-5" :aria-busy="busy" novalidate @submit.prevent="submit">
                    <div class="grid gap-2">
                        <Label for="email" class="field-label"><Mail aria-hidden="true" />Email</Label>
                        <Input id="email" v-model="email" name="email" type="email" inputmode="email"
                            autocomplete="username" autocapitalize="none" :spellcheck="false" required
                            placeholder="you@example.com" class="field" :disabled="busy"
                            :aria-invalid="field === 'email'" :aria-describedby="field === 'email' ? 'account-error' : undefined"
                            @input="clearError" />
                    </div>
                    <div v-if="mode !== 'reset'" class="grid gap-2">
                        <div class="flex flex-wrap items-center justify-between gap-1">
                            <Label for="password" class="field-label"><Lock aria-hidden="true" />Password</Label>
                            <RouterLink v-if="mode === 'login'" class="link" :to="target('reset')">Forgot your password?</RouterLink>
                        </div>
                        <div class="relative">
                            <Input id="password" :key="mode" v-model="password" name="password"
                                :type="visible ? 'text' : 'password'" :autocomplete="mode === 'signup' ? 'new-password' : 'current-password'"
                                :spellcheck="false" autocapitalize="none" required class="field pr-12" :disabled="busy"
                                :aria-invalid="field === 'password'" :aria-describedby="passwordDescription" @input="clearError" />
                            <button type="button" class="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-xl text-slate-300 hover:text-white"
                                :aria-label="visible ? 'Hide password' : 'Show password'" :disabled="busy"
                                @click="visible = !visible">
                                <EyeOff v-if="visible" :size="20" aria-hidden="true" />
                                <Eye v-else :size="20" aria-hidden="true" />
                            </button>
                        </div>
                        <p v-if="mode === 'signup'" id="password-hint" class="text-[0.875rem] leading-snug text-slate-300" aria-live="polite">
                            {{ lengthHint }} Spaces and symbols are allowed.
                        </p>
                    </div>
                    <div v-if="mode !== 'reset'" class="flex items-center gap-3">
                        <Checkbox id="rememberMe" v-model:checked="remember" :disabled="busy"
                            class="size-5 border-slate-400 data-[state=checked]:bg-purple-600" />
                        <Label for="rememberMe" class="cursor-pointer py-1 text-[0.9375rem]">Keep me signed in on this device</Label>
                    </div>
                    <Button class="primary" type="submit" :disabled="busy">
                        <Loader2 v-if="busy" class="mr-2 size-4 motion-safe:animate-spin" aria-hidden="true" />
                        {{ submitLabel }}
                    </Button>
                </form>

                <div v-if="error" id="account-error" class="mt-4 rounded-xl border border-rose-300/30 bg-rose-400/10 p-3 text-[0.9375rem] text-rose-100" role="alert">
                    {{ error }}
                    <RouterLink v-if="duplicate" :to="target('reset')" class="link mt-1 block">Reset password</RouterLink>
                </div>
                <footer v-if="!retrying && !profileUnavailable && !main.isAuthenticated" class="mt-5 text-center text-[0.9375rem] text-slate-300">
                    <template v-if="mode === 'login'">
                        New to MXN? <RouterLink class="link" :to="target('signup')">Create an account</RouterLink>
                    </template>
                    <template v-else>
                        {{ mode === 'signup' ? 'Already have an account?' : '' }}
                        <RouterLink class="link" :to="target('login')">{{ mode === 'signup' ? 'Sign in' : 'Back to sign in' }}</RouterLink>
                    </template>
                </footer>
            </section>
            <div class="w-full max-w-[28rem] empty:hidden"><AnalyticsNotice inline /></div>
        </div>
        <div class="landscape hidden lg:block" aria-hidden="true"></div>
    </main>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Eye, EyeOff, Loader2, Lock, Mail } from '@lucide/vue'
import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import { Input } from '@/shared/components/ui/input'
import { Label } from '@/shared/components/ui/label'
import { useToast } from '@/shared/components/ui/toast'
import AnalyticsNotice from '@/shared/components/common/AnalyticsNotice.vue'
import { useMainStore } from '@/shared/stores/useMainStore'
import { authErrorMessage, MIN_PASSWORD_LENGTH, newPasswordError, returnPath } from '@/shared/utils/authPolicy'
import { profileUnavailable, requestPasswordReset, retryProfile, signIn, signOut, signUp } from '@/auth'

const main = useMainStore()
const route = useRoute()
const router = useRouter()
const { toast } = useToast()
const form = ref(null)
const mode = computed(() => route.meta.accountMode)
const extension = computed(() => route.path.startsWith('/ext/') || route.query.source === 'extension')
const email = ref('')
const password = ref('')
const remember = ref(false)
const visible = ref(false)
const busy = ref(false)
const retrying = ref(false)
const error = ref('')
const field = ref('')
const duplicate = ref(false)
const sent = ref('')
const resent = ref(false)

const title = computed(() => {
    if (profileUnavailable.value || retrying.value) return 'Let’s finish signing in'
    if (main.isAuthenticated) return 'You’re signed in'
    if (sent.value) return 'Check your email'
    return { login: 'Sign in', signup: 'Create an account', reset: 'Reset your password' }[mode.value]
})
const intro = computed(() => {
    if (retrying.value || profileUnavailable.value || main.isAuthenticated || sent.value) return ''
    if (mode.value === 'reset') return 'Enter your account email and we’ll send you a reset link.'
    if (mode.value === 'signup') return 'Use one Tempest ID across MXN tools and games.'
    if (extension.value) return 'Sign in to connect your extension.'
    return route.query.redirect ? 'Sign in to continue to the page you requested.' : ''
})
const submitLabel = computed(() => {
    if (mode.value === 'reset') return busy.value ? 'Sending…' : 'Send reset link'
    if (mode.value === 'signup') return busy.value ? 'Creating account…' : 'Create account'
    return busy.value ? 'Signing in…' : 'Sign in'
})
const passwordDescription = computed(() => {
    if (field.value === 'password') return 'account-error'
    return mode.value === 'signup' ? 'password-hint' : undefined
})
const lengthHint = computed(() => {
    if (!password.value) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`
    const remaining = MIN_PASSWORD_LENGTH - Array.from(password.value).length
    if (remaining <= 0) return 'Minimum length met.'
    return `Add ${remaining} more character${remaining === 1 ? '' : 's'}.`
})

function target(next) {
    const paths = extension.value
        ? { login: '/ext/login', signup: '/ext/signup', reset: '/ext/forgot-password' }
        : { login: '/login', signup: '/login/signup', reset: '/login/forgot-password' }
    const query = {}
    if (route.query.redirect) query.redirect = returnPath(route.query.redirect)
    if (extension.value) query.source = 'extension'
    return { path: paths[next], query }
}

function clearError() {
    error.value = ''
    field.value = ''
    duplicate.value = false
}
function clearSecrets() {
    password.value = ''
    visible.value = false
}
async function focus(id) {
    await nextTick()
    document.getElementById(id)?.focus()
}
function editEmail() {
    clearError()
    sent.value = ''
    resent.value = false
    focus('email')
}

watch(() => route.fullPath, () => {
    clearSecrets()
    clearError()
    sent.value = ''
    resent.value = false
    focus('account-title')
})
watch(() => main.isAuthenticated, () => {
    clearSecrets()
    email.value = ''
    remember.value = false
})

async function submit() {
    if (busy.value) return
    clearError()
    const currentPage = route.fullPath
    // Read the actual inputs so password manager autofill works even when
    // a browser has not dispatched an input event.
    const address = (form.value?.elements.email.value ?? sent.value).trim()
    email.value = address
    if (!address || form.value?.elements.email.validity.typeMismatch) {
        error.value = 'Enter a valid email address.'
        field.value = 'email'
        return focus('email')
    }
    if (mode.value !== 'reset') {
        password.value = form.value.elements.password.value
        const invalid = mode.value === 'signup' ? newPasswordError(password.value) : !password.value && 'Enter your password.'
        if (invalid) {
            error.value = invalid
            field.value = 'password'
            return focus('password')
        }
    }

    busy.value = true
    try {
        if (mode.value === 'reset') {
            await requestPasswordReset(address)
            if (route.fullPath === currentPage) {
                resent.value = Boolean(sent.value)
                sent.value = address
                focus('account-title')
            }
            return
        }
        const creating = mode.value === 'signup'
        const authenticate = creating ? signUp : signIn
        const ready = await authenticate(address, password.value, remember.value)
        clearSecrets()
        if (ready && route.fullPath === currentPage && (!extension.value || route.query.redirect)) {
            const destination = returnPath(route.query.redirect)
            await router.replace(destination)
            if (route.fullPath === destination) {
                toast({ title: creating ? 'Account created. You’re signed in.' : 'You’re signed in.', variant: 'success' })
            }
        }
    } catch (failure) {
        if (route.fullPath !== currentPage) return
        duplicate.value = failure.code === 'auth/email-already-in-use'
        error.value = authErrorMessage(failure.code)
        if (duplicate.value) clearSecrets()
    } finally {
        busy.value = false
    }
}

async function continueSession() {
    if (busy.value) return
    busy.value = true
    retrying.value = profileUnavailable.value
    try {
        if (retrying.value && !await retryProfile()) return
        await router.replace(returnPath(route.query.redirect))
    } finally {
        retrying.value = false
        busy.value = false
    }
}

async function leaveSession() {
    busy.value = true
    clearError()
    try {
        await signOut()
    } catch {
        error.value = 'We couldn’t sign you out. Please try again.'
    } finally {
        busy.value = false
    }
}
</script>

<style scoped>
@reference "../../../style.css";

.account-page {
    min-height: 100dvh;
    overflow-wrap: anywhere;
    background-image: radial-gradient(ellipse at top left, #322052, transparent 40%),
        radial-gradient(ellipse at 55% bottom, #193057, transparent 50%);
}
.landscape {
    background: #202440 url('@/assets/images/mxn/tempest-dusk.svg') center / cover no-repeat;
}
.field-label {
    @apply flex items-center gap-2 text-[0.9375rem] font-medium;
}
.field-label :deep(svg) {
    @apply size-4 text-slate-300;
}
.field {
    @apply h-12 rounded-xl border-slate-500 bg-white/10 pl-4 text-base text-white placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-purple-300;
}
.link {
    @apply inline-flex min-h-7 items-center text-[0.9375rem] font-medium text-purple-200 underline underline-offset-4 hover:text-white;
}
.primary {
    @apply min-h-12 h-auto w-full whitespace-normal rounded-xl bg-gradient-to-r from-purple-700 to-blue-700 text-base font-semibold text-white hover:from-purple-600 hover:to-blue-600;
}
button:focus-visible, a:focus-visible {
    outline: 2px solid #e9d5ff;
    outline-offset: 3px;
}
</style>
