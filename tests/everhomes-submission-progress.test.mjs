import assert from 'node:assert/strict'
import test from 'node:test'
import { assetsForReport, checkpoint, initialWork, submissionProgress } from '../functions/everhomes/reportTasks.mjs'
import { acceptedReportProgress, packagedPhotoCount, reportProgressDisplay } from '../src/features/everhomes/utils/reportSubmission.js'

const now = new Date(2026, 11, 16, 15, 0).getTime()
const accepted = { status: 'processing', submissionAccepted: true }
const progress = { phase: 'packaging', completed: 25, total: 244, estimatedRemainingSeconds: 840 }

test('the estimate includes marketing photos, responds to sizes and adapts to measured progress', () => {
  const photos = Array.from({ length: 100 }, () => ({ fileSize: 5_000_000 }))
  const payload = { rooms: [{ photos }], marketingPhotos: { hero: photos.slice(0, 2) } }
  const initial = initialWork(payload, now)
  assert.equal(initial.photoCount, 102)
  assert.equal(initial.photoBytes, 510_000_000)
  const smaller = initialWork({ rooms: [{ photos: photos.map(() => ({ fileSize: 500_000 })) }] }, now)
  assert.ok(smaller.finishAtMs < initial.finishAtMs)
  const batch = assetsForReport(payload).slice(0, 64)
  const fast = checkpoint({ ...initial, taskId: 'first' }, batch, now + 30_000)
  const slow = checkpoint({ ...initial, taskId: 'first' }, batch, now + 600_000)
  assert.ok(fast.finishAtMs < initial.finishAtMs)
  assert.ok(slow.finishAtMs > initial.finishAtMs)
  const data = { status: 'processing', activeGenerationId: 'job', generationWork: slow }
  assert.equal(submissionProgress(data, slow.finishAtMs + 1000).generationProgress.estimatedRemainingSeconds, 0)
})

test('only a server acknowledgement for active work lets staff leave the page', () => {
  for (const response of [
    null, {}, { processing: true }, { status: 'processing' },
    { status: 'processing', submissionAccepted: 'true' },
    { submissionAccepted: true }, { ...accepted, status: 'failed' },
    { ...accepted, status: 'draft' }, { ...accepted, ok: false },
    { ...accepted, error: 'Request rejected' }, { ...accepted, processing: false },
  ]) assert.equal(acceptedReportProgress(response, now), null)
  const waiting = acceptedReportProgress(accepted, now)
  assert.equal(reportProgressDisplay(waiting, now).estimate, 'Estimating time remaining…')
  assert.equal(waiting.total, null)
})

test('a saved estimate counts down to the same local finish time without implying completion', () => {
  const snapshot = acceptedReportProgress({ ...accepted, generationProgress: progress }, now)
  assert.equal(snapshot.completed, 25)
  assert.equal(snapshot.total, 244)
  const initial = reportProgressDisplay(snapshot, now)
  assert.equal(initial.phase, 'Packaging photos')
  assert.equal(initial.estimate, 'About 14 minutes left')
  assert.match(initial.finish, /3:14/)
  const later = reportProgressDisplay(snapshot, now + 13 * 60_000)
  assert.equal(later.finish, initial.finish)
  assert.equal(later.estimate, 'About 1 minute left')
  assert.equal(reportProgressDisplay(snapshot, snapshot.finishAt - 500).estimate, 'Less than a minute left')
  assert.equal(reportProgressDisplay(snapshot, snapshot.finishAt).estimate, 'Taking longer than estimated.')
  assert.equal(reportProgressDisplay(snapshot, snapshot.finishAt + 1_000).finish, '')
})

test('a missing estimate, overdue job and zero-photo report remain distinct', () => {
  for (const seconds of [null, '5', -1, NaN, 0]) {
    const snapshot = acceptedReportProgress({
      ...accepted, generationProgress: { phase: 'publishing', completed: 0, total: 0, estimatedRemainingSeconds: seconds },
    }, now)
    const display = reportProgressDisplay(snapshot, now)
    assert.equal(snapshot.total, null)
    assert.equal(display.finish, '')
    assert.equal(display.estimate, seconds === 0 ? 'Taking longer than estimated.' : 'Estimating time remaining…')
  }
  const midnight = new Date(2026, 11, 16, 23, 58).getTime()
  const nextDay = acceptedReportProgress({ ...accepted, generationProgress: progress }, midnight)
  assert.match(reportProgressDisplay(nextDay, midnight).finish, /17 Dec/)
})

test('staff and administrators can read the same queued job without inventing progress on a legacy report', () => {
  const report = {
    status: 'processing', activeGenerationId: 'current',
    generationWork: {
      taskId: 'step-3', startedAtMs: now - 90_000, finishAtMs: now + 840_000,
      phase: 'packaging', completed: 32, photoCount: 244,
    },
  }
  const snapshot = acceptedReportProgress({ status: report.status, ...submissionProgress(report, now) }, now)
  assert.equal(packagedPhotoCount(snapshot), '32 of 244 photos')
  assert.equal(snapshot.finishAt, report.generationWork.finishAtMs)
  const legacy = { status: 'processing', activeGenerationId: 'legacy' }
  assert.equal(acceptedReportProgress({ ...legacy, ...submissionProgress(legacy, now) }, now), null)
})
