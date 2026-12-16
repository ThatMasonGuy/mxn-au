// Run with a local Firestore emulator and FIRESTORE_EMULATOR_HOST set:
// node --test tests/emulator/everhomes-generation.test.mjs
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { Readable, Writable } from 'node:stream'
import { after, test } from 'node:test'
import { getSchema } from '../../functions/everhomes/checklistSchemas/index.mjs'
import { planStaleReportRecovery, commitStaleReportRecovery } from '../../functions/everhomes/reportMaintenanceCore.mjs'

assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost):\d+$/, 'A local Firestore emulator is required')
const projectId = 'demo-mxn-handover'
Object.assign(process.env, {
  GCLOUD_PROJECT: projectId,
  FIREBASE_CONFIG: JSON.stringify({ projectId }),
  RESEND_API_KEY: 'synthetic',
  RESEND_BASE_URL: 'https://mail.invalid',
})
const { db, firebaseAdmin } = await import('../../functions/config/firebase.mjs')
const { generateInspectionReport, processReportTask } = await import('../../functions/everhomes/generateInspectionReport.mjs')
const { syncEverhomesDraft, getEverhomesDraft, deleteEverhomesDraft } = await import('../../functions/everhomes/inspectionDrafts.mjs')
const { deleteEverhomesReport } = await import('../../functions/everhomes/deleteReport.mjs')
const { regenerateReport } = await import('../../functions/everhomes/regenerateReport.mjs')
const { resendReport } = await import('../../functions/everhomes/resendReport.mjs')
const { getReportActivity } = await import('../../functions/everhomes/getReportActivity.mjs')
const require = createRequire(new URL('../../functions/package.json', import.meta.url))
const photo = await require('sharp')({ create: { width: 16, height: 12, channels: 3, background: 'green' } }).png().toBuffer()
const admin = 'admin@everhomes.com.au'
const inspector = 'inspector@example.invalid'
const uid = randomUUID()
firebaseAdmin.auth = () => ({ verifyIdToken: async () => ({ uid }) })
await db.collection('users').doc(uid).set({ roles: ['everhomesAdmin'] })
after(async () => {
  await db.collection('users').doc(uid).delete()
  await db.terminate()
})

async function invoke(handler, body) {
  const req = { method: 'POST', headers: {}, body, get: () => 'Bearer synthetic' }
  const res = Object.assign(new EventEmitter(), {
    set() {}, getHeader() {}, setHeader() {},
    status(code) { this.code = code; return this },
    json(data) { this.body = data; this.headersSent = true; this.emit('finish') },
    send(data) { this.json(data) },
  })
  await handler(req, res)
  return { status: res.code, body: res.body }
}

// Use real Firestore transactions, PDF rendering and ZIP streams. No object
// storage, credential lookup, generator HTTP request or email leaves the test.
async function fixture(t, { email = inspector, count = 1 } = {}) {
  const id = randomUUID()
  const ref = db.collection('handovers').doc(id)
  const session = { reportType: 'handover', draftId: id, draftAccessKey: 'a'.repeat(64) }
  const setup = { inspectorEmail: email, inspectorName: 'Test Inspector', propertyAddress: 'Synthetic property', inspectionDate: '2026-12-16' }
  const schema = getSchema('handover')
  const rooms = schema.requiredSections.map(type => ({
    id: type, label: type, type, items: {}, photos: [],
    inputs: Object.fromEntries(schema.items[type].flatMap(group => group.items)
      .filter(item => item.type === 'yesno' || item.required)
      .map(item => [item.id, item.type === 'yesno' ? 'no' : 'test'])),
  }))
  const objects = new Map()
  for (let i = 0; i < count; i++) {
    const storagePath = ref.path + '/photos/' + i + '.png'
    const image = count === 1 ? photo : await require('sharp')(photo)
      .tint({ r: i, g: 255 - i, b: 80 }).png().toBuffer()
    objects.set(storagePath, image)
    rooms[i % rooms.length].photos.push({ storagePath })
  }
  const draft = { setup, checklistSections: rooms.map(({ id, type }) => ({ id, type })), checklistData: { general: { photos: rooms[0].photos } } }
  const payload = { ...setup, reportType: 'handover', reportSubtype: 'HPS', inspectionId: id, draftAccessKey: session.draftAccessKey, rooms }
  const signatureStoragePath = ref.path + '/signatures/staff_signature.png'
  objects.set(signatureStoragePath, photo)
  payload.signatures = { staff: { name: setup.inspectorName, signatureStoragePath } }
  const mail = []
  const attachments = []
  const hooks = {}
  const bucket = {
    async combine(sources, destination) {
      assert.ok(sources.length > 0 && sources.length <= 32)
      const bytes = Buffer.concat(sources.map(path => objects.get(path)))
      await hooks.beforeCompose?.()
      objects.set(destination, bytes)
    },
    file(path) {
      return {
        async download() {
          await hooks.beforeDownload?.(path)
          if (!objects.has(path)) throw new Error('Synthetic missing file')
          return [objects.get(path)]
        },
        async exists() { await hooks.beforeExists?.(); return [objects.has(path)] },
        async setMetadata() {},
        async save(bytes) { objects.set(path, bytes) },
        async delete() { objects.delete(path) },
        async getSignedUrl() { return ['https://storage.invalid/' + path] },
        createReadStream() { return hooks.openStream?.(path) ?? Readable.from([objects.get(path)]) },
        createWriteStream() {
          const chunks = []
          return new Writable({
            write(chunk, _, done) { chunks.push(chunk); done() },
            final(done) { objects.set(path, Buffer.concat(chunks)); done() },
          })
        },
      }
    },
    async deleteFiles({ prefix }) {
      for (const path of objects.keys()) if (path.startsWith(prefix)) objects.delete(path)
    },
  }
  t.mock.method(firebaseAdmin, 'storage', () => ({ bucket: () => bucket }))
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body)
    if (url === 'https://australia-southeast1-' + projectId + '.cloudfunctions.net/generateInspectionReport') {
      const result = await invoke(generateInspectionReport, body)
      return Response.json(result.body, { status: result.status })
    }
    assert.equal(url, 'https://mail.invalid/emails')
    const recipient = [body.to].flat()[0]
    attachments.push(Buffer.from(body.attachments[0].content, 'base64'))
    const number = mail.push(recipient)
    await hooks.beforeAccept?.()
    if (hooks.loseResponse === recipient) throw new Error('Synthetic connection loss')
    if (hooks.reject === recipient) return Response.json({ message: 'Synthetic rejection' }, { status: 422 })
    return Response.json({ id: 'message-' + number })
  })
  const sync = () => invoke(syncEverhomesDraft, { ...session, draft })
  const read = () => ref.get().then(snapshot => snapshot.data())
  const submit = () => invoke(generateInspectionReport, payload)
  async function step(current) {
    const { activeGenerationId: generationId, generationWork: work } = current ?? await read()
    const task = await db.collection('everhomesReportTasks').doc(work.taskId).get()
    assert.deepEqual(task.data(), { reportPath: ref.path, generationId })
    return processReportTask(task.data(), task.id)
  }
  async function drain(result) {
    for (let i = 0; result.status === 202; i++) {
      assert.ok(i < 100, 'Expected generation to terminate')
      result = await step()
    }
    return result
  }
  const generate = async () => drain(await submit())
  const request = { collection: 'handovers', docId: id, recipients: [inspector] }
  const regenerate = async () => drain(await invoke(regenerateReport, request))
  const status = () => invoke(getEverhomesDraft, session).then(result => result.body)
  assert.equal((await sync()).status, 200)
  return { ref, draft, objects, hooks, submit, step, drain, signatureStoragePath, payload, generate, regenerate, mail, attachments, sync, read, status, request, session }
}

// Advance the maintenance decision clock instead of waiting for the deadline.
async function sweep(ref) {
  const snapshot = await ref.get()
  const fields = firebaseAdmin.firestore.FieldValue
  const plan = planStaleReportRecovery(snapshot.data(), snapshot.readTime.toMillis() + 4_000_000, {
    timestamp: fields.serverTimestamp(), remove: fields.delete(),
  })
  assert.equal(await commitStaleReportRecovery(snapshot, plan), true)
}

test('acceptance requires an uploaded signature, survives disconnect and does not depend on the browser', async t => {
  const f = await fixture(t, { count: 0 })
  f.objects.delete(f.signatureStoragePath)
  assert.equal((await f.submit()).status, 400)
  assert.equal((await f.status()).status, 'draft')
  f.objects.set(f.signatureStoragePath, photo)
  const result = await f.submit()
  assert.equal(result.status, 202)
  assert.equal(result.body.submissionAccepted, true)
  assert.equal(result.body.generationProgress.phase, 'queued')
  assert.ok(result.body.generationProgress.estimatedRemainingSeconds > 0)
  const resumed = await f.status()
  assert.equal(resumed.submissionAccepted, true)
  assert.equal(resumed.generationProgress.total, 0)
  assert.deepEqual(f.mail, [])
  assert.equal((await f.submit()).status, 409)
  assert.equal((await f.step()).status, 200)
  assert.equal((await f.status()).status, 'complete')
  const zip = await require('unzipper').Open.buffer(f.objects.get((await f.read()).photosStoragePath))
  assert.equal(zip.files.length, 1)
  assert.deepEqual(await zip.files[0].buffer(), f.attachments[0])
  assert.deepEqual(f.mail, [admin, inspector])
})

test('an older tab that treats every 2xx as complete enters its status check while the job runs', async t => {
  const f = await fixture(t)
  f.payload.signatures.staff.signatureUrl = 'https://storage.invalid/legacy-signature'
  const result = await f.submit()
  assert.equal(result.status, 409)
  assert.equal(result.body.processing, true)
  assert.equal((await f.status()).status, 'processing')
  assert.deepEqual(f.mail, [])
  assert.equal((await f.drain({ status: 202 })).status, 200)
  assert.deepEqual(f.mail, [admin, inspector])
})

test('a stalled batch resumes from the last checkpoint and duplicate events cannot advance it twice', async t => {
  const f = await fixture(t, { count: 35 })
  const downloads = new Map()
  f.hooks.beforeDownload = path => {
    if (path.includes('/photos/')) downloads.set(path, (downloads.get(path) ?? 0) + 1)
  }
  assert.equal((await f.submit()).status, 202)
  const initial = await f.read()
  assert.equal((await f.step()).status, 202)
  const checkpoint = await f.read()
  const progress = (await f.status()).generationProgress
  assert.ok(progress.completed > 0 && progress.completed < 35)
  assert.equal(progress.completed, downloads.size)
  const redeliver = data => processReportTask({
    reportPath: f.ref.path, generationId: data.activeGenerationId,
  }, data.generationWork.taskId)
  assert.equal((await redeliver(initial)).status, 409)
  await sweep(f.ref)
  assert.equal((await f.status()).generationProgress.phase, 'retrying')
  assert.equal((await redeliver(checkpoint)).status, 409)
  assert.equal((await f.drain({ status: 202 })).status, 200)
  assert.equal(downloads.size, 35)
  for (const count of downloads.values()) assert.equal(count, 1)
  assert.deepEqual(f.mail, [admin, inspector])
  assert.equal((await f.read()).generationWork, undefined)
  assert.ok(![...f.objects.keys()].some(path => path.includes('/generationWork/')))
})

test('temporary signature and compose failures reuse the saved originals and never send partial packages', async t => {
  const f = await fixture(t)
  let originalDownloads = 0
  let failSignature = true
  f.hooks.beforeDownload = path => {
    if (path.includes('/photos/')) originalDownloads++
    if (path === f.signatureStoragePath && failSignature) {
      failSignature = false
      throw Object.assign(new Error('Temporary signature error'), { code: 503 })
    }
  }
  f.hooks.beforeCompose = () => { throw Object.assign(new Error('Storage unavailable'), { code: 503 }) }
  assert.equal((await f.submit()).status, 202)
  assert.equal((await f.step()).status, 202)
  assert.equal((await f.step()).status, 202)
  assert.equal((await f.step()).status, 202)
  assert.deepEqual(f.mail, [])
  assert.equal((await f.status()).generationProgress.phase, 'retrying')
  delete f.hooks.beforeCompose
  assert.equal((await f.step()).status, 200)
  assert.equal(originalDownloads, 1)
  assert.deepEqual(f.mail, [admin, inspector])
})

test('a replaced publishing task cannot overwrite the winner or deliver a second email', async t => {
  const f = await fixture(t)
  const started = Promise.withResolvers()
  const resume = Promise.withResolvers()
  assert.equal((await f.submit()).status, 202)
  assert.equal((await f.step()).status, 202)
  f.hooks.beforeCompose = () => { started.resolve(); return resume.promise }
  const stale = f.step()
  await started.promise
  delete f.hooks.beforeCompose
  await sweep(f.ref)
  assert.equal((await f.step()).status, 200)
  const winner = await f.read()
  resume.resolve()
  assert.equal((await stale).status, 409)
  assert.deepEqual(await f.read(), winner)
  assert.ok(f.objects.has(winner.pdfStoragePath) && f.objects.has(winner.photosStoragePath))
  assert.equal([...f.objects.keys()].filter(path => path.includes('/generations/')).length, 2)
  assert.deepEqual(f.mail, [admin, inspector])
})

test('missing source preserves the editable draft, a repaired retry publishes once and removes its backup', async t => {
  const f = await fixture(t)
  const [path] = f.objects.keys()
  f.objects.delete(path)
  assert.equal((await f.generate()).status, 500)
  const failed = await f.status()
  assert.equal(failed.status, 'failed')
  assert.deepEqual(failed.draft, f.draft)
  assert.deepEqual(f.mail, [])
  f.objects.set(path, photo)
  f.draft.setup.inspectorName = 'Updated inspector'
  assert.equal((await f.sync()).status, 200)
  assert.deepEqual((await f.status()).draft, f.draft)
  assert.equal((await f.generate()).status, 200)
  const complete = await f.status()
  assert.equal(complete.status, 'complete')
  assert.equal(complete.error, null)
  assert.equal(complete.draft, null)
  assert.equal((await f.ref.collection('recovery').get()).empty, true)
  assert.equal((await f.generate()).status, 409)
  assert.deepEqual(f.mail, [admin, inspector])
  const pdf = f.objects.get((await f.read()).pdfStoragePath)
  for (const attachment of f.attachments) assert.deepEqual(attachment, pdf)
})

test('a late failure on an already published report cannot expose the backup, resubmit or delete it', async t => {
  const f = await fixture(t)
  const pdfUrl = 'https://storage.invalid/retained.pdf'
  await f.ref.update({ status: 'failed', error: 'Stale worker', pdfUrl, generationId: 'published' })
  const original = await f.read()
  const result = await f.status()
  assert.equal(result.status, 'complete')
  assert.equal(result.pdfUrl, pdfUrl)
  assert.equal(result.error, null)
  assert.equal(result.draft, null)
  assert.equal((await f.sync()).status, 409)
  assert.equal((await f.generate()).status, 409)
  assert.equal((await invoke(deleteEverhomesDraft, f.session)).status, 409)
  assert.equal((await invoke(deleteEverhomesReport, f.request)).status, 409)
  assert.deepEqual(await f.read(), original)
  assert.deepEqual(f.mail, [])
})

for (const lateFailure of [false, true]) {
  test('a replaced worker cannot send mail or undo completion after ' + (lateFailure ? 'a missing file' : 'a delayed download'), async t => {
    const f = await fixture(t)
    const start = Promise.withResolvers()
    const resume = Promise.withResolvers()
    f.hooks.beforeDownload = () => { start.resolve(); return resume.promise }
    const stale = f.generate()
    await start.promise
    delete f.hooks.beforeDownload
    assert.equal((await f.generate()).status, 409)
    // Exhaust automatic retries to exercise a new submission taking ownership.
    await f.ref.update({ 'generationWork.retries': 3 })
    await sweep(f.ref)
    assert.deepEqual((await f.status()).draft, f.draft)
    if (!lateFailure) {
      resume.resolve()
      assert.equal((await stale).status, 409)
      assert.deepEqual(f.mail, [])
    }
    assert.equal((await f.generate()).status, 200)
    const winner = await f.read()
    if (lateFailure) {
      resume.resolve()
      assert.equal((await stale).status, 409)
    }
    assert.deepEqual(await f.read(), winner)
    assert.equal(winner.status, 'complete')
    assert.ok(f.objects.has(winner.pdfStoragePath) && f.objects.has(winner.photosStoragePath))
    assert.deepEqual(f.mail, [admin, inspector])
    const events = (await f.ref.collection('activity').get()).docs.map(doc => doc.data().type)
    assert.equal(events.filter(type => type === 'report.generated').length, 1)
    assert.ok(!events.includes('report.generation_failed'))
  })
}

test('an admin rejection preserves the inspector delivery and cannot trigger a second submission', async t => {
  const f = await fixture(t)
  f.hooks.reject = admin
  assert.equal((await f.generate()).status, 200)
  const result = await f.status()
  assert.equal(result.status, 'complete')
  assert.deepEqual(result.emailsSent, [inspector])
  assert.deepEqual(result.emailFailures.map(item => item.email), [admin])
  assert.equal((await f.generate()).status, 409)
  assert.equal((await f.sync()).status, 409)
  assert.deepEqual(f.mail, [admin, inspector])
  const activity = await invoke(getReportActivity, { ...f.request, refreshProviderStatuses: false })
  assert.deepEqual(activity.body.report.emailFailures, result.emailFailures)
  assert.equal(activity.body.events.filter(event => event.kind === 'email').length, 2)
})

test('duplicate addresses and a worker interrupted during delivery never cause a second send', async t => {
  const f = await fixture(t, { email: admin.toUpperCase() })
  const started = Promise.withResolvers()
  const resume = Promise.withResolvers()
  f.hooks.beforeAccept = () => { started.resolve(); return resume.promise }
  const pending = f.generate()
  await started.promise
  const published = await f.read()
  assert.ok(f.objects.has(published.pdfStoragePath) && f.objects.has(published.photosStoragePath))
  assert.equal((await invoke(resendReport, f.request)).status, 409)
  await sweep(f.ref)
  assert.equal((await f.generate()).status, 409)
  resume.resolve()
  assert.equal((await pending).status, 409)
  const result = await f.status()
  assert.equal(result.status, 'complete')
  assert.equal(result.emailDeliveryUnconfirmed, true)
  assert.equal(result.pdfUrl, published.pdfUrl)
  assert.deepEqual(f.mail, [admin])
})

test('a lost mail response is reported as unconfirmed, with no automatic resend', async t => {
  const f = await fixture(t)
  f.hooks.loseResponse = admin
  const result = await f.generate()
  assert.equal(result.status, 200)
  assert.equal(result.body.emailDeliveryUnconfirmed, true)
  assert.deepEqual(result.body.emailsSent, [inspector])
  assert.deepEqual(result.body.emailFailures, [])
  assert.equal((await f.status()).emailDeliveryUnconfirmed, true)
  assert.equal((await f.generate()).status, 409)
  assert.deepEqual(f.mail, [admin, inspector])
})

test('losing the database write after email acceptance cannot reopen the draft or remove the files', async t => {
  const f = await fixture(t)
  f.hooks.beforeAccept = () => {
    delete f.hooks.beforeAccept
    t.mock.method(db, 'runTransaction', async () => { throw new Error('Synthetic write failure') }, { times: 1 })
  }
  assert.equal((await f.generate()).status, 409)
  const current = await f.read()
  assert.equal(current.status, 'complete')
  assert.equal(current.emailDeliveryUnconfirmed, true)
  assert.ok(f.objects.has(current.pdfStoragePath) && f.objects.has(current.photosStoragePath))
  assert.equal((await f.sync()).status, 409)
  assert.equal((await f.generate()).status, 409)
  assert.deepEqual(f.mail, [admin, inspector])
})

test('a failed archive check releases the run, and regeneration restores all original photos from the ZIP', async t => {
  const f = await fixture(t, { count: 244 })
  const sourceImages = [...f.objects].filter(([path]) => path.includes('/photos/')).map(([, image]) => image.toString('base64')).sort()
  assert.equal((await f.generate()).status, 200)
  const original = await f.read()
  f.hooks.beforeExists = () => { throw new Error('Synthetic storage failure') }
  assert.equal((await f.regenerate()).status, 503)
  const retained = await f.read()
  assert.equal(retained.status, 'complete')
  assert.equal(retained.regenerationPhase, 'failed')
  assert.equal(retained.pdfUrl, original.pdfUrl)
  assert.equal(retained.regenerationRunId, undefined)
  assert.deepEqual(f.mail, [admin, inspector])
  delete f.hooks.beforeExists
  f.hooks.openStream = path => Readable.from((async function* () {
    yield f.objects.get(path).subarray(0, 100)
    throw new Error('Synthetic interrupted archive')
  })())
  assert.equal((await f.regenerate()).status, 409)
  assert.equal((await f.read()).regenerationRunId, undefined)
  assert.equal((await f.read()).pdfUrl, original.pdfUrl)
  assert.deepEqual(f.mail, [admin, inspector])
  delete f.hooks.openStream
  assert.equal((await f.regenerate()).status, 200)
  const replacement = await f.read()
  assert.equal(replacement.status, 'complete')
  assert.notEqual(replacement.pdfUrl, original.pdfUrl)
  assert.deepEqual(replacement.submissionPayload, original.submissionPayload)
  assert.deepEqual(f.mail, [admin, inspector, inspector])
  assert.equal(f.objects.size, 5)
  const archive = await require('unzipper').Open.buffer(f.objects.get(replacement.photosStoragePath))
  const photos = archive.files.filter(entry => entry.path.endsWith('.png'))
  assert.equal(photos.length, 244)
  const restoredImages = []
  for (const entry of photos) restoredImages.push((await entry.buffer()).toString('base64'))
  assert.deepEqual(restoredImages.sort(), sourceImages)
})
