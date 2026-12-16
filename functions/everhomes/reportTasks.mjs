// Queue entries contain only routing information. The private submission and
// the cursor stay in Firestore so a redelivered event cannot replay old work.
export const TASK_COLLECTION = 'everhomesReportTasks'
export const TASK_TIMEOUT_SECONDS = 540
export const MAX_STEP_RETRIES = 3
export const PHOTOS_PER_BATCH = 16

export function assetsForReport({ rooms, marketingPhotos }) {
  return [
    ...rooms.flatMap(room => (room.photos ?? []).map((asset, index) => ({
      asset, index, roomId: room.id, roomLabel: room.label,
    }))),
    ...Object.entries(marketingPhotos ?? {}).flatMap(([slotKey, photos]) =>
      Array.isArray(photos) ? photos.map((asset, index) => ({ asset, index, slotKey })) : []),
  ]
}

// Approximate starting pace from a 244-photo, 1.15 GB handover (~14 min).
// Replace that prior with measured throughput over the first few batches.
// Old drafts don't necessarily have sizes, so use their photo count too.
const estimatedBytes = asset => Number.isSafeInteger(asset?.fileSize) && asset.fileSize > 0
  ? asset.fileSize : 4_700_000
const cost = (bytes, count) => bytes * 600 / 1e9 + count * 0.5
export function initialWork(payload, now = Date.now()) {
  const assets = assetsForReport(payload)
  const photoBytes = assets.reduce((sum, { asset }) => sum + estimatedBytes(asset), 0)
  return {
    phase: 'queued', startedAtMs: now, completed: 0, completedBytes: 0,
    photoCount: assets.length, photoBytes, parts: [], retries: 0,
    finishAtMs: now + Math.max(60, 30 + cost(photoBytes, assets.length)) * 1000,
  }
}

export function checkpoint(work, batch, now = Date.now()) {
  const completed = work.completed + batch.length
  const completedBytes = work.completedBytes + batch.reduce((sum, { asset }) => sum + estimatedBytes(asset), 0)
  const remaining = cost(work.photoBytes - completedBytes, work.photoCount - completed)
  const measured = (now - work.startedAtMs) / 1000 / cost(completedBytes, completed)
  const weight = Math.min(1, completed / 64)
  const seconds = 30 + remaining * (1 - weight + weight * measured)
  return {
    ...work, phase: completed === work.photoCount ? 'publishing' : 'packaging',
    completed, completedBytes, parts: [...work.parts, work.taskId],
    finishAtMs: now + Math.ceil(seconds) * 1000, retries: 0,
  }
}

export function submissionProgress(data, now = Date.now()) {
  const work = data.generationWork
  if (data.status !== 'processing' || !work?.taskId || !data.activeGenerationId) return {}
  return {
    submissionAccepted: true,
    generationProgress: {
      phase: work.phase, completed: work.completed, total: work.photoCount,
      photoCount: work.photoCount, photoBytes: work.photoBytes,
      estimatedRemainingSeconds: Number.isFinite(work.finishAtMs)
        ? Math.max(0, Math.ceil((work.finishAtMs - now) / 1000)) : null,
      startedAt: new Date(work.startedAtMs).toJSON(),
    },
  }
}

export function enqueueTask(transaction, ref, generationId, work, timestamp) {
  const task = ref.firestore.collection(TASK_COLLECTION).doc()
  transaction.create(task, { reportPath: ref.path, generationId })
  return { ...work, taskId: task.id, running: false, touchedAt: timestamp }
}

export function retryWork(work) {
  return { ...work, phase: 'retrying', retries: work.retries + 1 }
}

export async function claimTask(ref, generationId, taskId, timestamp) {
  return ref.firestore.runTransaction(async tx => {
    const current = (await tx.get(ref)).data()
    const work = current?.generationWork
    if (!taskId || current?.status !== 'processing' || current.activeGenerationId !== generationId
      || work?.taskId !== taskId || work.running || current.generationDeliveryStartedAt) return null
    tx.delete(ref.firestore.collection(TASK_COLLECTION).doc(taskId))
    tx.update(ref, {
      'generationWork.running': true,
      'generationWork.phase': work.completed < work.photoCount ? 'packaging' : 'publishing',
      'generationWork.touchedAt': timestamp,
    })
    return current
  })
}
