import assert from 'node:assert/strict'
import test from 'node:test'
import { regenerationRequestState } from '../functions/everhomes/regenerateReport.mjs'

const run = { regenerationRunId: 'run-1', regenerationAccessKey: 'key-1', generationId: 'original' }
const original = { status: 'complete', generationId: 'original', pdfUrl: 'https://example.invalid/original.pdf' }

test('a regeneration timeout can cancel only its own unclaimed request', () => {
  const waiting = { ...original, ...run, status: 'regenerating', regenerationPhase: 'generating' }
  assert.equal(regenerationRequestState(waiting, run), 'unclaimed')
  assert.equal(regenerationRequestState({ ...waiting, regenerationAccessKey: 'key-2' }, run), 'superseded')
  assert.equal(regenerationRequestState({ ...waiting, regenerationRunId: 'run-2' }, run), 'superseded')
  const claimed = { ...waiting, status: 'processing', activeGenerationId: 'working', regenerationAccessKey: null }
  assert.equal(regenerationRequestState(claimed, run), 'processing')
})

test('a lost response distinguishes a newly published report from the retained previous PDF', () => {
  const replacement = { ...original, generationId: 'replacement', publishedRegenerationRunId: run.regenerationRunId }
  assert.equal(regenerationRequestState(replacement, run), 'published')
  assert.equal(regenerationRequestState({ ...replacement, publishedRegenerationRunId: 'other-run' }, run), 'superseded')
  assert.equal(regenerationRequestState({
    ...replacement, status: 'processing', activeGenerationId: 'replacement', regenerationRunId: run.regenerationRunId,
  }, run), 'processing')
  assert.equal(regenerationRequestState({ ...original, regenerationPhase: 'failed' }, run), 'superseded')
  assert.equal(regenerationRequestState({ ...replacement, pdfUrl: null }, run), 'superseded')
})

test('an old archive restoration cannot advance after deletion, recovery or a replacement run', () => {
  const restoring = { ...original, regenerationRunId: 'run-1', regenerationPhase: 'restoring' }
  assert.equal(regenerationRequestState(restoring, run), 'preparing')
  assert.equal(regenerationRequestState({ ...restoring, regenerationRunId: 'run-2' }, run), 'superseded')
  assert.equal(regenerationRequestState({ ...restoring, regenerationPhase: 'failed' }, run), 'superseded')
  assert.equal(regenerationRequestState({ ...restoring, status: 'deleting' }, run), 'superseded')
  assert.equal(regenerationRequestState(undefined, run), 'superseded')
})
