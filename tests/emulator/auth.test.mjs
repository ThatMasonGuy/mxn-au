// npm run test:auth uses an isolated project and real Auth / Firestore emulators.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const project = 'demo-mxn-auth'
const authHost = '127.0.0.1:19099'
const dbHost = '127.0.0.1:18080'
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, authHost)
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, dbHost)
const authUrl = 'http://' + authHost
const dbUrl = 'http://' + dbHost
const origin = 'http://127.0.0.1:15178'
const address = () => `mxn-${randomUUID()}@example.test`
const password = '  autumn -_+ é 🌙  '
let server, browser

before(async () => {
  Object.assign(process.env, {
    VITE_FIREBASE_PROJECT_ID: project,
    VITE_FIREBASE_API_KEY: 'demo-key',
    VITE_FIREBASE_APP_ID: '1:111111111:web:abcdefabba',
    VITE_FIREBASE_AUTH_DOMAIN: project + '.firebaseapp.com',
    VITE_FIREBASE_DATABASE_URL: 'https://demo-mxn-auth-default-rtdb.firebaseio.com',
  })
  server = await createServer({
    envDir: false,
    cacheDir: 'node_modules/.vite-auth',
    server: { host: '127.0.0.1', port: 15178, strictPort: true, hmr: false },
  })
  await server.listen()
  browser = await chromium.launch()
})

after(async () => {
  await browser?.close()
  await server?.close()
})

async function open(t, path, options = {}) {
  const context = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce', ...options })
  context.setDefaultTimeout(15000)
  const errors = []
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)))
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if ([origin, authUrl, dbUrl].includes(url.origin) && !url.pathname.startsWith('/api/')) return route.continue()
    if (url.hostname === 'api.github.com') return route.fulfill({ json: [] })
    if (url.hostname.endsWith('googleapis.com') && url.hostname !== 'fonts.googleapis.com') errors.push(url.hostname)
    return route.fulfill({ status: 200, body: '', contentType: 'text/css' })
  })
  t.after(async () => {
    await context.close()
    assert.deepEqual(errors, [])
  })
  const page = await context.newPage()
  await page.goto(path)
  return page
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
const link = (page, name) => page.getByRole('link', { name, exact: true })
const emailField = page => page.getByLabel('Email', { exact: true })
const passwordField = page => page.getByLabel('Password', { exact: true })
const alert = page => page.getByRole('alert')
const heading = (page, name) => page.getByRole('heading', { name, exact: true }).waitFor()
async function enter(page, email, value = password) {
  await emailField(page).fill(email)
  await passwordField(page).fill(value)
}

async function createIdentity(email, value = password) {
  const res = await fetch(authUrl + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: value, returnSecureToken: true }),
  })
  assert.equal(res.status, 200)
  return (await res.json()).localId
}

async function profile(uid) {
  const res = await fetch(`${dbUrl}/v1/projects/${project}/databases/(default)/documents/users/${uid}`, {
    headers: { Authorization: 'Bearer owner' },
  })
  assert.equal(res.status, 200)
  return (await res.json()).fields
}

test('signup waits for the profile, returns to a protected page and signs out without retaining credentials', async t => {
  const email = address()
  const page = await open(t, '/professional/home')
  await emailField(page).fill(email)
  await link(page, 'Create an account').click()
  await heading(page, 'Create an account')
  assert.equal(await emailField(page).inputValue(), email)
  await passwordField(page).fill('short')
  await button(page, 'Create account').click()
  assert.match(await alert(page).innerText(), /at least 8/)
  assert.equal(await passwordField(page).evaluate(el => document.activeElement === el), true)
  await passwordField(page).fill(password)
  await button(page, 'Show password').click()
  assert.equal(await passwordField(page).getAttribute('type'), 'text')
  await button(page, 'Hide password').click()

  const signup = page.waitForResponse(res => res.url().includes('accounts:signUp'))
  await button(page, 'Create account').click()
  const uid = (await (await signup).json()).localId
  await heading(page, 'Dashboard')
  assert.equal(page.url(), origin + '/professional/home')
  const data = await profile(uid)
  assert.equal(data.email.stringValue, email)
  assert.deepEqual(data.roles.arrayValue.values, [{ stringValue: 'user' }])
  assert.equal(data.loginCount.integerValue, '1')
  await page.reload()
  await heading(page, 'Dashboard')
  assert.equal(await page.evaluate(() => localStorage.getItem('main')), null)
  const otherTab = await page.context().newPage()
  await otherTab.goto('/login')
  await button(otherTab, 'Sign in').waitFor()
  await page.goto('/login')
  await button(page, 'Sign out').click()
  await button(page, 'Sign in').waitFor()
  assert.equal(await passwordField(page).inputValue(), '')
  await page.goto('/professional/home')
  await button(page, 'Sign in').waitFor()
})

test('duplicate signup leads to reset, resend, one-use link, and sign-in with the new password', async t => {
  const email = address()
  const uid = await createIdentity(email)
  const page = await open(t, '/login/signup', { viewport: { width: 360, height: 720 }, hasTouch: true })
  const replacement = ' +after reset-_ with spaces '
  await enter(page, email, 'another password')
  await button(page, 'Create account').tap()
  assert.match(await alert(page).innerText(), /already has an account/)
  assert.equal(await passwordField(page).inputValue(), '')
  await link(page, 'Reset password').tap()
  await heading(page, 'Reset your password')
  assert.equal(await emailField(page).inputValue(), email)

  const resets = async () => {
    const response = await fetch(authUrl + '/emulator/v1/projects/' + project + '/oobCodes')
    return (await response.json()).oobCodes.filter(code => code.email === email)
  }
  await button(page, 'Send reset link').tap()
  await heading(page, 'Check your email')
  const first = (await resets()).at(-1)
  assert.equal(first.requestType, 'PASSWORD_RESET')
  await button(page, 'Send another link').tap()
  await button(page, 'Send another link').waitFor()
  const action = (await resets()).find(code => code.oobCode !== first.oobCode)
  assert.ok(action)
  // The Auth emulator's email action endpoint takes a test password in the URL
  // instead of rendering Firebase's hosted password form. Never send it off-box.
  const url = new URL(action.oobLink)
  assert.equal(url.origin, authUrl)
  assert.equal(url.searchParams.get('continueUrl'), origin + '/login')
  url.searchParams.set('newPassword', replacement)
  const complete = () => fetch(url, { redirect: 'manual' })
  const changed = await complete()
  assert.equal(changed.status, 303)
  assert.equal(changed.headers.get('location'), origin + '/login')
  assert.equal((await complete()).status, 400)
  await page.goto(changed.headers.get('location'))
  await enter(page, email)
  await button(page, 'Sign in').tap()
  assert.match(await alert(page).innerText(), /email or password/)
  await passwordField(page).fill(replacement)
  await page.getByRole('checkbox', { name: 'Keep me signed in on this device' }).tap()
  await button(page, 'Sign in').tap()
  await page.waitForURL(origin + '/')
  assert.equal((await profile(uid)).email.stringValue, email)
  await page.locator('.loading-screen').waitFor({ state: 'detached' })
  await page.getByRole('region', { name: /Notifications/ }).getByText('You’re signed in.').waitFor()
  assert.equal(await link(page, 'Account').evaluate(el => {
    const box = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
  }), true, 'The success notification must leave the account link accessible')
  await link(page, 'Account').tap()
  await heading(page, 'You’re signed in')
  const tab = await page.context().newPage()
  await tab.goto('/login')
  await heading(tab, 'You’re signed in')
  await button(tab, 'Sign out').click()
  await button(tab, 'Sign in').waitFor()
  await page.goto('/')
  await link(page, 'Sign in').tap()
  await button(page, 'Sign in').waitFor()
})

test('profile interruption retries the same account without a second signup', async t => {
  const page = await open(t, '/login/signup')
  const email = address()
  const attempts = []
  page.on('request', request => {
    if (request.url().includes('accounts:signUp')) attempts.push(request.method())
  })
  await page.route('**/documents:batchGet*', route => route.fulfill({
    status: 403, json: { error: { status: 'PERMISSION_DENIED', message: 'temporarily unavailable' } },
  }), { times: 1 })
  await enter(page, email)
  await button(page, 'Create account').click()
  await button(page, 'Retry loading profile').waitFor()
  assert.equal(await button(page, 'Create account').count(), 0)
  await button(page, 'Retry loading profile').click()
  await page.waitForURL(origin + '/')
  assert.deepEqual(attempts, ['POST'])
  await page.goto('/login')
  await page.getByText(email, { exact: true }).waitFor()
})

test('extension login shares recovery, handles network errors and honours its destination', async t => {
  const email = address()
  await createIdentity(email, 'old6pw')
  const page = await open(t, '/ext/login?redirect=/professional/home')
  await emailField(page).fill(email)
  await link(page, 'Create an account').click()
  await link(page, 'Sign in').click()
  await link(page, 'Forgot your password?').click()
  await heading(page, 'Reset your password')
  assert.equal(new URL(page.url()).pathname, '/ext/forgot-password')
  await link(page, 'Back to sign in').click()
  assert.equal(await emailField(page).inputValue(), email)
  await passwordField(page).fill('old6pw')
  await page.route('**/accounts:signInWithPassword*', route => route.abort(), { times: 1 })
  await passwordField(page).press('Enter')
  assert.match(await alert(page).innerText(), /internet connection/)
  await button(page, 'Sign in').click()
  await heading(page, 'Dashboard')
})

test('a slow profile keeps the signup locked until ready and sign-out clears the same form', async t => {
  const page = await open(t, '/ext/login')
  await link(page, 'Create an account').click()
  await enter(page, address())
  const requests = []
  page.on('request', request => {
    if (request.url().includes('accounts:signUp')) requests.push(request.method())
  })
  let release
  const gate = new Promise(resolve => { release = resolve })
  await page.route('**/documents:batchGet*', async route => {
    await gate
    await route.continue()
  }, { times: 1 })
  const started = page.waitForRequest('**/documents:batchGet*')
  try {
    await button(page, 'Create account').click()
    await started
    assert.equal(await button(page, 'Creating account…').isDisabled(), true)
    await page.keyboard.press('Enter')
    assert.equal(await button(page, 'Sign out').count(), 0)
  } finally {
    release()
  }
  await heading(page, 'You’re signed in')
  assert.deepEqual(requests, ['POST'])
  await button(page, 'Sign out').click()
  await button(page, 'Sign in').waitFor()
  assert.equal(await emailField(page).inputValue(), '')
  assert.equal(await passwordField(page).inputValue(), '')
})

test('recovery keeps an unknown address private and allows correction without losing the destination', async t => {
  const page = await open(t, '/login?redirect=/daily', { viewport: { width: 320, height: 640 } })
  await link(page, 'Forgot your password?').click()
  await button(page, 'Send reset link').click()
  assert.match(await alert(page).innerText(), /valid email/)
  await emailField(page).fill(address())
  await button(page, 'Send reset link').click()
  await heading(page, 'Check your email')
  assert.match(await page.getByRole('status').innerText(), /If there’s an account/)
  await button(page, 'Use another email').click()
  const revised = address()
  await emailField(page).fill(revised)
  await link(page, 'Back to sign in').click()
  await button(page, 'Sign in').waitFor()
  assert.equal(await emailField(page).inputValue(), revised)
  assert.equal(new URL(page.url()).searchParams.get('redirect'), '/daily')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
})
