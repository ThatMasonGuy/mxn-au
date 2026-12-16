import assert from 'node:assert/strict'
import test from 'node:test'
import { canCopyRecoveryLink, regenerationResult } from '../src/features/everhomes/utils/reportProgress.js'

test('a recovery link needs both access and a recoverable draft', () => {
  const failed = { status: 'failed', draftAccessKey: 'draft-key' }
  assert.equal(canCopyRecoveryLink(failed), false)
  assert.equal(canCopyRecoveryLink({ ...failed, draftSnapshot: { setup: {} } }), false)
  assert.equal(canCopyRecoveryLink({ ...failed, hasRecoverySnapshot: true }), true)
  assert.equal(canCopyRecoveryLink({ status: 'draft', hasRecoverySnapshot: true }), false)
  assert.equal(canCopyRecoveryLink({
    ...failed, status: 'draft', draftSnapshot: { setup: {}, checklistSections: [], checklistData: {} },
  }), true)
  assert.equal(canCopyRecoveryLink({
    ...failed, hasRecoverySnapshot: true, completedAt: '2026-12-15T06:42:04Z', pdfUrl: 'published.pdf',
  }), false)
})

test('a retained PDF alone cannot confirm that a new regeneration succeeded', () => {
  const prior = { status: 'complete', pdfUrl: 'prior.pdf' }
  assert.equal(regenerationResult(prior, prior.pdfUrl), 'unconfirmed')
  assert.equal(regenerationResult({ ...prior, regenerationPhase: 'restoring' }, prior.pdfUrl), 'processing')
  assert.equal(regenerationResult({ ...prior, status: 'processing' }, prior.pdfUrl), 'processing')
  assert.equal(regenerationResult({ ...prior, regenerationPhase: 'failed' }, prior.pdfUrl), 'failed')
  assert.equal(regenerationResult({ ...prior, pdfUrl: 'replacement.pdf' }, prior.pdfUrl), 'complete')
})
