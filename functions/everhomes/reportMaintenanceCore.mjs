import {
  GENERATION_TIMEOUT_SECONDS,
  REGENERATION_TIMEOUT_SECONDS,
  finishPublishedGeneration,
  isPublishedReport,
} from './reportGeneration.mjs'
import { enqueueTask, MAX_STEP_RETRIES, retryWork, TASK_COLLECTION, TASK_TIMEOUT_SECONDS } from './reportTasks.mjs'

export const ACTIVE_STATUSES = ['processing', 'regenerating', 'pending', 'deleting']
export const ACTIVE_REGENERATION_PHASES = ['preparing', 'restoring', 'generating']
const BUFFER_MS = 5 * 60_000
const GENERATION_STALE_MS = GENERATION_TIMEOUT_SECONDS * 1_000 + BUFFER_MS
const REGENERATION_STALE_MS = REGENERATION_TIMEOUT_SECONDS * 1_000 + BUFFER_MS

function isStale(data, now) {
  const expired = (start, limit) => Number.isFinite(start) && now - start >= limit
  switch (data.status) {
    case 'deleting':
      return expired(data.updatedAt?.toMillis?.(), 10 * 60_000)
    case 'pending':
      return expired(data.createdAt?.toMillis?.(), 10 * 60_000)
    case 'processing':
      if (data.generationWork?.taskId) {
        return expired(data.generationWork.touchedAt?.toMillis?.(), (TASK_TIMEOUT_SECONDS + 90) * 1000)
      }
      // A long-running worker can still be sending the report after its
      // request timed out. Give that work the same grace as a fresh claim.
      return expired(Math.max(
        data.startedAt?.toMillis?.() ?? -Infinity,
        data.generationDeliveryStartedAt?.toMillis?.() ?? -Infinity,
      ), GENERATION_STALE_MS)
    case 'regenerating':
      return expired(Date.parse(data.regenStartedAt), REGENERATION_STALE_MS)
    default:
      return ACTIVE_REGENERATION_PHASES.includes(data.regenerationPhase)
        && expired(data.regenerationPhaseStartedAt?.toMillis?.(), REGENERATION_STALE_MS)
  }
}

export function planStaleReportRecovery(data, now, { timestamp, remove }) {
  if (!isStale(data, now)) return null
  const published = isPublishedReport(data)
  const work = data.generationWork
  if (data.status === 'processing' && data.activeGenerationId && work?.taskId
    && !data.generationDeliveryStartedAt && work.retries < MAX_STEP_RETRIES) {
    return { requeue: true, update: { staleRecoveredAt: timestamp } }
  }
  if (data.status === 'deleting') {
    if (published) {
      return {
        update: {
          status: 'complete',
          staleRecoveredAt: timestamp,
          clearError: 'Deletion stopped because this report has already been published.',
        },
      }
    }
    // Claim the deletion against the same document version before touching Storage.
    return { deleteReport: true, update: { updatedAt: timestamp } }
  }

  if (published && data.generationDeliveryStartedAt && data.generationId === data.activeGenerationId) {
    // The package was published before delivery began. A worker that died
    // after sending cannot tell us which provider requests were accepted.
    return { update: {
      ...finishPublishedGeneration(remove),
      staleRecoveredAt: timestamp,
      emailDeliveryUnconfirmed: true,
    } }
  }

  const regeneration = published || data.status === 'regenerating'
    || ACTIVE_REGENERATION_PHASES.includes(data.regenerationPhase)
  const warning = data.generationDeliveryStartedAt
    ? 'The report may already have been emailed. Check with the recipients before trying again.'
    : null
  const update = {
    staleRecoveredAt: timestamp,
    activeGenerationId: remove,
    generationWork: remove,
    generationDeliveryStartedAt: remove,
    generationDeadlineWarning: remove,
    generationDeadlineReachedAt: remove,
    regenerationAccessKey: remove,
    regenerationProgress: remove,
    regenerationRunId: remove,
    regenerationRequestedBy: remove,
    regenerationRecipients: remove,
    regenerationPhaseStartedAt: remove,
  }
  if (published) {
    update.status = 'complete'
    update.error = remove
    update.failedAt = remove
  } else if (ACTIVE_STATUSES.includes(data.status)) {
    update.status = 'failed'
    update.failedAt = timestamp
    update.error = warning ?? (data.draftSnapshot || data.hasRecoverySnapshot || data.status === 'pending'
      ? 'Report generation stopped before completion. The saved report can be retried.'
      : 'Report generation stopped before completion. Contact an Everhomes administrator for help.')
  }
  if (!regeneration) return { update }

  const error = warning ?? (published
    ? 'Regeneration stopped before completion. The previous report remains available.'
    : 'Regeneration stopped before completion.')
  update.regenerationPhase = 'failed'
  update.regenerationFinishedAt = timestamp
  update.regenerationError = error
  return {
    update,
    activity: {
      kind: 'lifecycle',
      type: 'report.regeneration_failed',
      label: 'Regeneration failed',
      actor: data.regenerationRequestedBy ?? { kind: 'system' },
      regenerationRunId: data.regenerationRunId ?? null,
      error,
      createdAt: timestamp,
    },
  }
}

// Call only after the version-checked recovery has committed. The old task's
// output folder is private to that task. A replacement still needs every
// committed checkpoint and all restored photos from this regeneration.
export function interruptedReportPrefixes(path, data, recovery) {
  const prefixes = []
  const id = data.activeGenerationId
  const task = data.generationWork?.taskId
  if (id && task) {
    const work = path + '/generationWork/' + id + '/'
    prefixes.push(recovery.requeue ? work + task + '.' : work)
    if (!data.generationDeliveryStartedAt && data.generationId !== id) {
      prefixes.push(path + '/generations/' + id + '/' + task + '/')
    }
  }
  if (!recovery.requeue && data.regenerationRunId) {
    prefixes.push(path + '/regen_photos/' + data.regenerationRunId + '/')
  }
  return prefixes
}

export async function commitStaleReportRecovery(document, { update, activity, requeue }) {
  const batch = document.ref.firestore.batch()
  const data = document.data()
  if (data.generationWork?.taskId) {
    batch.delete(document.ref.firestore.collection(TASK_COLLECTION).doc(data.generationWork.taskId))
    if (requeue) {
      update = { ...update, generationWork: enqueueTask(batch, document.ref, data.activeGenerationId,
        retryWork(data.generationWork), update.staleRecoveredAt) }
    } else if (data.activeGenerationId) {
      batch.delete(document.ref.collection('generationJobs').doc(data.activeGenerationId))
    }
  }
  // A successful publish, delivery claim or replacement run invalidates both
  // the recovery decision and its activity entry.
  batch.update(document.ref, update, { lastUpdateTime: document.updateTime })
  if (activity) batch.set(document.ref.collection('activity').doc(), activity)
  try {
    await batch.commit()
    return true
  } catch (error) {
    if (error.code === 5 || error.code === 9) return false // NOT_FOUND or FAILED_PRECONDITION
    throw error
  }
}
