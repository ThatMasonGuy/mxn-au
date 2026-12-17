// npm run test:auth uses an isolated project and real Auth / Firestore emulators.
import assert from 'node:assert/strict'
import { after, before } from 'node:test'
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
    VITE_FUNCTIONS_URL: origin + '/emulated-functions',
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
    if (url.pathname.startsWith('/emulated-functions/')) return route.abort()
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

export { project, authUrl, dbUrl, origin, address, password, open, button, link, emailField, passwordField, alert, heading, enter, createIdentity, profile }
