import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import jsQR from 'jsqr'
import {
  project, dbUrl, origin, open, button, link, heading, address, enter, createIdentity
} from './browser.mjs'

const mobile = { viewport: { width: 375, height: 760 }, hasTouch: true }
const decline = page => button(page, 'Decline').click()

async function fixture(path, fields) {
  const result = await fetch(dbUrl + '/v1/projects/' + project + '/databases/(default)/documents/' + path, {
    method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields })
  })
  assert.equal(result.status, 200)
}

test('water bill recalculates default participation dates and suppresses invalid shares', async t => {
  const page = await open(t, '/everhomes/water-bills', mobile)
  await decline(page)
  const field = label => page.getByLabel(label, { exact: true })
  await field('Bill Cost ($)').fill('100')
  await button(page, 'Advanced Mode').tap()
  await button(page, 'Add Another Participant').waitFor()
  await field('Bill Start Date').fill('2026-12-01')
  await field('Bill End Date').fill('2026-12-10')
  await button(page, 'Add Another Participant').click()
  await page.getByText('$50.00', { exact: true }).nth(1).waitFor()
  await button(page, 'Easy Mode').tap()
  await field('Number of Participants').fill('2')
  await field('Bill End Date').fill('2026-12-05')
  assert.equal(await field('Participation End Date').inputValue(), '2026-12-05')
  assert.equal(await field('Participation Start Date').inputValue(), '2026-12-01')
  await page.getByText('$50.00', { exact: true }).waitFor()
  await field('Participation End Date').fill('2026-12-04')
  await field('Bill End Date').fill('2026-12-03')
  await page.getByRole('alert').waitFor()
  assert.equal(await page.getByText('Cost Per Participant').count(), 0)
  await button(page, 'Use bill dates for everyone').tap()
  await page.getByText('$50.00', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
})

test('signing out in another tab immediately hides a loaded admin submission and preserves its route', async t => {
  const email = address()
  const uid = await createIdentity(email)
  await fixture('users/' + uid, { email: { stringValue: email }, roles: { arrayValue: { values: [{ stringValue: 'everhomesAdmin' }] } } })
  await fixture('inspections/sample', {
    propertyAddress: { stringValue: '123 Fictional Audit Ave' },
    status: { stringValue: 'complete' }, createdAt: { timestampValue: '2026-12-01T00:00:00Z' }
  })
  const path = '/everhomes/admin?tab=submissions#reports'
  const page = await open(t, path)
  await enter(page, email)
  await page.getByRole('checkbox', { name: 'Keep me signed in on this device' }).click()
  await button(page, 'Sign in').click()
  const record = page.getByText('123 Fictional Audit Ave', { exact: true }).first()
  await record.waitFor()
  assert.equal(page.url(), origin + path)
  await fixture('users/' + uid + '/personal/goblin-todo/tasks/sample', {
    title: { stringValue: 'Private task' }, status: { stringValue: 'queue' }, priority: { stringValue: 'medium' }
  })
  const tasks = await page.context().newPage()
  await tasks.goto('/personal/todo')
  const task = tasks.getByText('Private task', { exact: true }).first()
  await task.waitFor()
  const other = await page.context().newPage()
  await other.goto('/login')
  await button(other, 'Sign out').click()
  await button(other, 'Sign in').waitFor()
  await button(tasks, 'Sign in').waitFor()
  assert.equal(await task.count(), 0)
  await button(page, 'Sign in').waitFor()
  assert.equal(await record.count(), 0)
  assert.equal(new URL(page.url()).searchParams.get('redirect'), path)
  await page.goto(path)
  await button(page, 'Sign in').waitFor()
})

test('offline inspection warns about a local storage failure, retries and survives reload', async t => {
  const page = await open(t, '/everhomes/inspection-checklist', mobile)
  await decline(page)
  const property = page.getByPlaceholder('123 Example St, Suburb')
  await property.fill('12 Synthetic Street')
  await page.getByPlaceholder('Jane Smith').fill('Draft test')
  await page.getByPlaceholder('name@everhomes.com.au').fill('demo@example.test')
  await page.context().setOffline(true)
  await page.evaluate(() => {
    const save = Storage.prototype.setItem
    window.restoreStorage = () => { Storage.prototype.setItem = save }
    Storage.prototype.setItem = () => { throw new DOMException('Storage full', 'QuotaExceededError') }
  })
  await page.getByRole('button', { name: /^start$/i }).click()
  await button(page, 'Retry local save').waitFor()
  assert.equal(await page.getByText('Saved on device').count(), 0)
  await page.getByText(/Reconnect to back up your latest changes/).waitFor()
  const leaving = page.waitForEvent('dialog').then(async dialog => {
    const type = dialog.type()
    await dialog.dismiss()
    return type
  })
  await link(page, 'All Tools').click()
  assert.equal(await leaving, 'confirm')
  assert.equal(await property.inputValue(), '12 Synthetic Street')
  await page.evaluate(() => window.restoreStorage())
  await button(page, 'Retry local save').click()
  await page.getByText('Saved on device').waitFor()
  await page.context().setOffline(false)
  await page.reload()
  await page.getByRole('button', { name: /rebuild checklist/i }).waitFor()
  assert.equal(await property.inputValue(), '12 Synthetic Street')
  await page.goto('/everhomes/handover-checklist')
  await property.waitFor()
  assert.equal(await property.inputValue(), '')
})

test('QR downloads encode the last edit, and Wi-Fi credentials clear on reload', async t => {
  const page = await open(t, '/everhomes/qr-code')
  await decline(page)
  const input = page.getByPlaceholder('Enter URL, text, or any data...')
  await input.fill('https://example.test/old')
  const exportCode = async (name, text) => {
    const downloading = page.waitForEvent('download')
    // Edit and press download in the same turn, before the preview refresh.
    await input.evaluate((el, { value, download }) => {
      el.value = value
      el.dispatchEvent(new Event('input', { bubbles: true }))
      download.click()
    }, { value: text, download: await button(page, name).elementHandle() })
    const file = await downloading
    const bytes = await readFile(await file.path())
    const mime = name === 'SVG' ? 'image/svg+xml' : 'image/png'
    const { data, width, height } = await page.evaluate(async url => {
      const img = new Image()
      img.src = url
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const context = canvas.getContext('2d')
      context.drawImage(img, 0, 0)
      return { data: Array.from(context.getImageData(0, 0, img.width, img.height).data), width: img.width, height: img.height }
    }, 'data:' + mime + ';base64,' + bytes.toString('base64'))
    assert.equal(jsQR(new Uint8ClampedArray(data), width, height)?.data, text)
  }
  await exportCode('PNG', 'https://example.test/changed?value=2')
  await exportCode('SVG', 'https://example.test/changed-again')
  await button(page, 'Wi-Fi').click()
  await page.getByPlaceholder('MyWiFiNetwork').fill('Test network')
  const secret = page.locator('input[type=password]')
  await secret.fill('local-only -_+ sample')
  await page.reload()
  assert.equal(await secret.inputValue(), '')
  assert.equal(await page.getByPlaceholder('MyWiFiNetwork').inputValue(), '')
})

async function signUpHere(page) {
  await link(page, 'Create an account').click()
  await heading(page, 'Create an account')
  await enter(page, address())
  await button(page, 'Create account').click()
}

test('creating then switching notes saves the right content under the same account', async t => {
  const page = await open(t, '/personal/notes')
  await signUpHere(page)
  await decline(page)
  const add = button(page, 'New Note')
  const title = page.getByLabel('Note title')
  const body = page.getByLabel('Note content')
  await add.click()
  await title.fill('First note')
  await body.fill('Saved as A')
  await add.click()
  await heading(page, 'Untitled Note')
  await title.fill('Second note')
  await body.fill('Saved as B')
  await page.getByText('First note', { exact: true }).filter({ visible: true }).click()
  await heading(page, 'First note')
  assert.equal(await body.inputValue(), 'Saved as A')
  await page.reload()
  await heading(page, 'Second note')
  assert.equal(await body.inputValue(), 'Saved as B')
  await page.getByText('First note', { exact: true }).filter({ visible: true }).click()
  await heading(page, 'First note')
  assert.equal(await body.inputValue(), 'Saved as A')
})

test('Professional signup returns to the dashboard and supports printing and manual status changes', async t => {
  const page = await open(t, '/professional', mobile)
  await decline(page)
  await heading(page, /Manage Your Business/)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await link(page, 'Get Started').tap()
  await heading(page, 'Sign in')
  assert.equal(new URL(page.url()).searchParams.get('redirect'), '/professional/home')
  const signup = page.waitForResponse(res => res.url().includes('accounts:signUp'))
  await signUpHere(page)
  const uid = (await (await signup).json()).localId
  await page.waitForURL(origin + '/professional/home')
  await page.getByRole('heading', { name: 'Dashboard', level: 1 }).waitFor()
  await page.setViewportSize({ width: 1280, height: 860 })
  await page.goto('/professional/contacts/new')
  await page.locator('#name').fill('Example client')
  await page.locator('#email').fill('client@example.test')
  await button(page, 'Create Contact').click()
  await page.waitForURL(origin + '/professional/contacts')
  // Older accounts may still have integrations enabled in their saved settings.
  await fixture('users/' + uid + '/professional/settings', {
    emailEnabled: { booleanValue: true }, stripeConnected: { booleanValue: true },
  })
  await page.goto('/professional/invoices/new')
  await page.locator('form select').nth(1).selectOption({ index: 1 })
  await page.locator('input[placeholder=Description]:visible').fill('Work performed')
  await page.locator('input[placeholder="0.00"]:visible').first().fill('40')
  await button(page, 'Create Invoice').click()
  await page.waitForURL(origin + '/professional/invoices')
  await page.getByText('Example client', { exact: true }).filter({ visible: true }).first().click()
  await button(page, 'Print').waitFor()
  assert.equal(await page.getByRole('button', { name: /send|email/i }).count(), 0)
  assert.equal(await link(page, 'Payments').count(), 0)
  const status = page.getByLabel('Invoice status')
  assert.equal(await status.inputValue(), 'draft')
  await page.evaluate(() => { window.print = () => { window.printRequested = true } })
  await button(page, 'Print').click()
  assert.equal(await page.evaluate(() => window.printRequested), true)
  await page.emulateMedia({ media: 'print' })
  assert.ok(await page.getByText('Work performed', { exact: true }).isVisible())
  assert.equal(await link(page, 'Contacts').isVisible(), false)
  assert.equal(await status.isVisible(), false)
  assert.equal(await page.getByText('Total', { exact: true }).isVisible(), true)
  await page.emulateMedia({ media: 'screen' })
  await status.selectOption('sent')
  await page.getByText('Invoice status updated', { exact: true }).first().waitFor()
  await page.reload()
  assert.equal(await status.inputValue(), 'sent')
  await page.goto('/professional/payments')
  await page.waitForURL(origin + '/professional/invoices')
  await page.getByRole('heading', { name: 'Invoices', level: 1 }).waitFor()
})

test('links from Discord, rankings, Translate and Daily land in the right place', async t => {
  const page = await open(t, '/discord')
  await decline(page)
  await link(page, 'Documentation').click()
  await page.waitForURL(origin + '/translate/legal')
  await page.goto('/topheroes/topheroes/velaris/apply')
  await link(page, 'Events').first().click()
  await page.waitForURL(origin + '/topheroes/velaris/events')
  await page.goto('/topheroes/tools/rankings/view')
  await heading(page, 'Published Rankings')
  await page.goto('/translate')
  await button(page, 'Open translation settings').click()
  await link(page, 'Sign in for shared translation').click()
  await button(page, 'Sign in').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('redirect'), '/translate')
  await page.route('**/getDailyWordle', route => route.fulfill({
    json: { result: { puzzleId: 'wordle-2026-12-01', answer: 'CHAOS', rolloverAt: '2099-01-01T00:00:00Z' } },
  }))
  await page.goto('/daily?game=wordle')
  await page.locator('footer').getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(url => url.pathname === '/login')
  await button(page, 'Sign in').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('redirect'), '/daily?game=wordle')
  await signUpHere(page)
  await page.waitForURL(origin + '/daily?game=wordle')
})

test('Destiny usage needs a session and displays unavailable until a successful read', async t => {
  const page = await open(t, '/destiny/usage')
  await signUpHere(page)
  await decline(page)
  await page.getByText(/Statistics are unavailable/).waitFor()
  assert.equal(await page.getByText(/Last updated:/).count(), 0)
  await fixture('destiny/global', { 'ai_stats.totalCalls': { integerValue: '7' } })
  await button(page, 'Refresh Stats').click()
  await page.getByText(/Last updated:/).first().waitFor()
})

test('Back and a new account cannot reopen the previous account’s contacts after sign-out', async t => {
  const page = await open(t, '/professional/contacts/new')
  await link(page, 'Create an account').click()
  await heading(page, 'Create an account')
  await enter(page, address())
  await page.getByRole('checkbox', { name: 'Keep me signed in on this device' }).click()
  await button(page, 'Create account').click()
  await decline(page)
  await page.locator('#name').fill('First account client')
  await page.locator('#email').fill('first@example.test')
  await button(page, 'Create Contact').click()
  const record = page.getByText('First account client', { exact: true }).first()
  await record.waitFor()
  const other = await page.context().newPage()
  await other.goto('/login')
  await button(other, 'Sign out').click()
  await button(page, 'Sign in').waitFor()
  assert.equal(await record.count(), 0)
  await page.goBack()
  await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('redirect') === '/professional/contacts/new')
  await button(page, 'Sign in').waitFor()
  assert.equal(await record.count(), 0)
  await signUpHere(page)
  await page.locator('#name').waitFor()
  await link(page, 'Contacts').first().click()
  await heading(page, 'No contacts yet')
  assert.equal(await record.count(), 0)
})

test('other Everhomes calculators apply changes to the shared date and selection fields', async t => {
  const page = await open(t, '/everhomes/placement-fee', { locale: 'en-AU', timezoneId: 'Australia/Brisbane' })
  await decline(page)
  await page.getByLabel('Move-in Date').fill('2026-12-01')
  await page.getByLabel('Duration').selectOption('3 Weeks')
  await page.getByPlaceholder('0.00').first().fill('36500')
  await page.getByPlaceholder('0.00').last().fill('280')
  await page.getByText('$2,520.00', { exact: true }).waitFor()
  assert.ok(await page.locator('input[type=date]:disabled').inputValue())
  await page.getByLabel('Duration').selectOption('Fixed')
  await page.getByText('$6,600.00', { exact: true }).waitFor()
  assert.equal(await page.locator('input[type=date]:disabled').inputValue(), '')
  const secondDwelling = 'Apartment, 2 bedrooms, 1 resident'
  const row = { mapValue: { fields: {
    dwelling: { stringValue: secondDwelling },
    improvedLiveabilityWithOOA: { integerValue: '17000' },
  } } }
  await fixture('everhomesSdaPricing/2026-27', {
    financialYear: { stringValue: '2026-27' },
    benchmarks: { mapValue: { fields: {
      newBuild_withSprinklers_itcNotClaimed: { arrayValue: { values: [row] } },
    } } },
  })
  await page.goto('/everhomes/sda-returns')
  await page.getByRole('button', { name: /Use SDA Calculator/ }).click()
  const dwelling = page.getByLabel('Dwelling Type', { exact: true })
  assert.notEqual(await dwelling.inputValue(), secondDwelling)
  await dwelling.selectOption(secondDwelling)
  await page.getByText(/\$17,000/).first().waitFor()
})
