import assert from 'node:assert/strict'
import test from 'node:test'
import {
  commitStaleReportRecovery,
  interruptedReportPrefixes,
  planStaleReportRecovery,
} from '../functions/everhomes/reportMaintenanceCore.mjs'
import {
  GENERATION_TIMEOUT_SECONDS,
  REGENERATION_TIMEOUT_SECONDS,
} from '../functions/everhomes/reportGeneration.mjs'

const now = Date.UTC(2026, 11, 16, 2)
const ago = (seconds) => ({ toMillis: () => now - seconds * 1_000 })
const fields = { timestamp: ago(0), remove: Symbol('delete') }
const recover = (data) => planStaleReportRecovery(data, now, fields)
const published = {
  generationId: 'original',
  completedAt: ago(10_000),
  pdfUrl: 'https://example.test/previous.pdf',
  photosDownloadUrl: 'https://example.test/previous.zip',
}

test('a healthy checkpoint can outlive the HTTP limit and recovery only removes abandoned objects', () => {
  const data = {
    ...published, status: 'processing', startedAt: ago(8000), activeGenerationId: 'new',
    regenerationRunId: 'restore', generationWork: { taskId: 'second', retries: 0, touchedAt: ago(60) },
  }
  assert.equal(recover(data), null)
  data.generationWork.touchedAt = ago(1000)
  const stalled = recover(data)
  assert.equal(stalled.requeue, true)
  const removes = (plan, key) => interruptedReportPrefixes('handovers/a', data, plan)
    .some(prefix => ('handovers/a/' + key).startsWith(prefix))
  assert.ok(removes(stalled, 'generations/new/second/photos.zip'))
  assert.ok(removes(stalled, 'generationWork/new/second.part'))
  assert.ok(!removes(stalled, 'generationWork/new/first.part'))
  assert.ok(!removes(stalled, 'generations/original/first/photos.zip'))
  assert.ok(!removes(stalled, 'regen_photos/restore/example.jpg'))
  data.generationId = 'new'
  data.generationDeliveryStartedAt = ago(1000)
  const interrupted = recover(data)
  assert.equal(interrupted.update.emailDeliveryUnconfirmed, true)
  assert.ok(!removes(interrupted, 'generations/new/second/photos.zip'))
  assert.ok(removes(interrupted, 'generationWork/new/first.part'))
  assert.ok(removes(interrupted, 'regen_photos/restore/example.jpg'))
})

test('a slow generation and a recent delivery attempt both keep their claim', () => {
  const recent = ago(GENERATION_TIMEOUT_SECONDS + 60)
  const old = ago(GENERATION_TIMEOUT_SECONDS + 600)
  assert.equal(recover({ status: 'processing', startedAt: recent }), null)
  assert.equal(recover({ status: 'processing', startedAt: old, generationDeliveryStartedAt: recent }), null)
  assert.equal(recover({ status: 'processing', startedAt: recent, generationDeliveryStartedAt: old }), null)
  const { update } = recover({ status: 'processing', startedAt: old, generationDeliveryStartedAt: old })
  assert.equal(update.status, 'failed')
  assert.equal(update.activeGenerationId, fields.remove)
  assert.equal(update.generationDeliveryStartedAt, fields.remove)
  assert.match(update.error, /check with the recipients/i)
})

test('regeneration gets its full timeout during preparation and before a generator claims it', () => {
  for (const age of [REGENERATION_TIMEOUT_SECONDS + 60, REGENERATION_TIMEOUT_SECONDS + 600]) {
    const start = ago(age)
    for (const report of [
      { status: 'complete', regenerationPhase: 'restoring', regenerationPhaseStartedAt: start },
      { status: 'regenerating', regenStartedAt: new Date(start.toMillis()).toISOString() },
    ]) {
      const recovery = recover({ ...published, ...report })
      if (age === REGENERATION_TIMEOUT_SECONDS + 60) assert.equal(recovery, null)
      else assert.equal(recovery.update.status, 'complete')
    }
  }
})

test('a stalled regeneration in processing preserves the published files and releases the run', () => {
  const report = {
    ...published,
    status: 'processing',
    activeGenerationId: 'replacement',
    startedAt: ago(GENERATION_TIMEOUT_SECONDS + 600),
    regenerationPhase: 'generating',
    regenerationRunId: 'run-2',
    regenerationRequestedBy: { kind: 'admin', uid: 'operator' },
  }
  const { update, activity } = recover(report)
  const result = { ...report, ...update }
  assert.equal(result.status, 'complete')
  assert.equal(result.pdfUrl, published.pdfUrl)
  assert.equal(result.photosDownloadUrl, published.photosDownloadUrl)
  assert.equal(result.generationId, published.generationId)
  assert.equal(result.regenerationPhase, 'failed')
  assert.equal(result.regenerationRunId, fields.remove)
  assert.equal(result.activeGenerationId, fields.remove)
  assert.equal(result.regenerationRequestedBy, fields.remove)
  assert.equal(activity.type, 'report.regeneration_failed')
  assert.equal(activity.actor.uid, 'operator')
  assert.equal(activity.regenerationRunId, 'run-2')
})

test('pending reports and incomplete deletions retain their separate ten-minute recovery rules', () => {
  assert.equal(recover({ status: 'pending', createdAt: ago(599) }), null)
  assert.equal(recover({ status: 'pending', createdAt: ago(600) }).update.status, 'failed')
  assert.equal(recover({ status: 'deleting', createdAt: ago(800), updatedAt: ago(599) }), null)
  assert.equal(recover({ status: 'deleting', updatedAt: ago(600) }).deleteReport, true)
  const protectedReport = recover({ ...published, status: 'deleting', updatedAt: ago(600) })
  assert.equal(protectedReport.deleteReport, undefined)
  assert.equal(protectedReport.update.status, 'complete')
})

test('only saved drafts offer a retry when the generator times out before delivery', () => {
  const stalled = { status: 'processing', startedAt: ago(10_000) }
  assert.match(recover(stalled).update.error, /contact an Everhomes administrator/i)
  assert.match(recover({ ...stalled, hasRecoverySnapshot: true }).update.error, /can be retried/i)
})

test('a publication after the sweep read invalidates the recovery and its activity entry', async () => {
  const recovery = recover({ ...published, status: 'processing', startedAt: ago(10_000) })
  const current = { status: 'complete', version: 2, activity: [] }
  let write, precondition, event
  const batch = {
    update(_ref, data, condition) {
      write = data
      precondition = condition
    },
    set(_ref, data) { event = data },
    async commit() {
      if (precondition && precondition.lastUpdateTime !== current.version) {
        throw Object.assign(new Error('Document changed'), { code: 9 })
      }
      Object.assign(current, write)
      current.activity.push(event)
    },
  }
  const ref = { firestore: { batch: () => batch }, collection: () => ({ doc: () => ({}) }) }
  assert.equal(await commitStaleReportRecovery({ ref, data: () => published, updateTime: 1 }, recovery), false)
  assert.deepEqual(current, { status: 'complete', version: 2, activity: [] })
  current.status = 'processing'
  current.version = 3
  assert.equal(await commitStaleReportRecovery({ ref, data: () => published, updateTime: 3 }, recovery), true)
  assert.equal(current.status, 'complete')
  assert.equal(current.activity[0].type, 'report.regeneration_failed')
})
