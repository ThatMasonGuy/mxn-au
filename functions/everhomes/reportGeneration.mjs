// An HTTP timeout can end the request while the worker is still running.
// Recovery and the callers use these same limits, but only the current
// generation may send mail or commit a result, regardless of elapsed time.
export const GENERATION_TIMEOUT_SECONDS = 60 * 60
export const REGENERATION_TIMEOUT_SECONDS = 60 * 60

export function isPublishedReport(data) {
  return Boolean(data?.pdfUrl && (data.completedAt || data.generationId))
}

export function reportStatus(data) {
  if (['preparing', 'restoring'].includes(data.regenerationPhase)
    && ['complete', 'failed'].includes(data.status)) return 'regenerating'
  return data.status === 'failed' && isPublishedReport(data) ? 'complete' : data.status
}

export function canSubmitDraft(data) {
  return ['draft', 'failed', 'pending'].includes(data.status)
    && !isPublishedReport(data) && !data.activeGenerationId && !data.regenerationRunId
}

// A separate document keeps the editable draft and the final submission
// below Firestore's per-document limit. Its lifetime ends at publication.
export function recoveryRef(reportRef) {
  return reportRef.collection('recovery').doc('submission')
}

export function saveRecoverySnapshot(transaction, reportRef, current) {
  if (!current.draftSnapshot) return Boolean(current.hasRecoverySnapshot)
  transaction.set(recoveryRef(reportRef), {
    draft: current.draftSnapshot,
    revision: current.draftRevision ?? 0,
  })
  return true
}

export async function getRecoverySnapshot(reportRef, current) {
  if (!canSubmitDraft(current)) return null
  if (current.status !== 'failed' || !current.hasRecoverySnapshot || current.draftSnapshot) {
    return current.draftSnapshot ?? null
  }
  const backup = (await recoveryRef(reportRef).get()).data()
  return backup && backup.revision === (current.draftRevision ?? 0) ? backup.draft : null
}

// The callback must only enqueue Firestore writes. Firestore can replay a
// transaction, so email delivery and Storage operations belong outside it.
export async function updateActiveGeneration(reportRef, generationId, write, taskId) {
  return reportRef.firestore.runTransaction(async transaction => {
    const current = (await transaction.get(reportRef)).data()
    if (!generationId || current?.status !== 'processing' || current.activeGenerationId !== generationId
      || (taskId && current.generationWork?.taskId !== taskId)) {
      return false
    }
    write(transaction, current)
    return true
  })
}

// Both normal completion and recovery after a lost delivery result must
// release the claim without making the published report editable again.
export function finishPublishedGeneration(remove) {
  return {
    status: 'complete',
    activeGenerationId: remove,
    generationWork: remove,
    generationDeliveryStartedAt: remove,
    generationDeadlineWarning: remove,
    generationDeadlineReachedAt: remove,
    regenerationPhase: remove,
    regenerationPhaseStartedAt: remove,
    regenerationProgress: remove,
    regenerationRunId: remove,
    regenerationRequestedBy: remove,
    regenerationRecipients: remove,
    regenerationAccessKey: remove,
    regenerationError: remove,
    error: remove,
    failedAt: remove,
  }
}
