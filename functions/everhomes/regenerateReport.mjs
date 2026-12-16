// functions/everhomes/regenerateReport.mjs
//
// Re-runs the full report generation pipeline for an existing submission.
//
// Flow:
//   1. Load the stored submissionPayload from Firestore.
//   2. Check that any original assets needed directly are available.
//   3. Restore deleted room/marketing photos from the retained photos ZIP.
//   4. Refuse to regenerate if any expected asset is still unavailable.
//   5. Reset the report status and call generateInspectionReport.

import { onRequest } from 'firebase-functions/v2/https'
import { firebaseAdmin, db } from '../config/firebase.mjs'
import { randomUUID } from 'node:crypto'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import unzipper from 'unzipper'
import { requireEverhomesAdmin } from './requireEverhomesAdmin.mjs'
import { selectDirectRegenerationAssets } from './regenerationAssets.mjs'
import { safeArchiveKey } from './reportArtifacts.mjs'
import { runConcurrent } from './reportAssetDownloads.mjs'
import { sanitiseActivityActor } from './reportActivity.mjs'
import { REGENERATION_TIMEOUT_SECONDS, isPublishedReport } from './reportGeneration.mjs'

const MAX_RESTORED_PHOTO_BYTES = 15 * 1024 * 1024
const SUBMISSION_TIMEOUT_MS = 120_000

// A failed HTTP request does not tell us whether the generator claimed the
// photos or even finished publishing. Only the current Firestore record can.
export function regenerationRequestState(current, { regenerationRunId, regenerationAccessKey, generationId }) {
  if (!current || !regenerationRunId) return 'superseded'
  if (current.regenerationRunId === regenerationRunId
    && (current.activeGenerationId || current.status === 'processing')) return 'processing'
  if (current.generationId !== generationId) {
    const published = !current.regenerationRunId && current.publishedRegenerationRunId === regenerationRunId
      && current.generationId && isPublishedReport(current)
    return published ? 'published' : 'superseded'
  }
  if (current.regenerationRunId !== regenerationRunId) return 'superseded'
  if (current.status === 'regenerating') {
    return regenerationAccessKey && current.regenerationAccessKey === regenerationAccessKey
      ? 'unclaimed' : 'superseded'
  }
  if (['pending', 'deleting', 'draft'].includes(current.status)) return 'superseded'
  return ['preparing', 'restoring'].includes(current.regenerationPhase) ? 'preparing' : 'superseded'
}

function archiveImageContentType(extension) {
  return {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    heic: 'image/heic',
    heif: 'image/heif',
    avif: 'image/avif',
  }[extension] ?? 'application/octet-stream'
}

export const regenerateReport = onRequest(
  {
    region: 'australia-southeast1',
    // Restoring the previous archive can take longer than submitting the job.
    timeoutSeconds: REGENERATION_TIMEOUT_SECONDS,
    memory: '4GiB',
    cpu: 2,
    concurrency: 1,
    maxInstances: 3,
    cors: true,
  },
  async (req, res) => {
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    if (req.method === 'OPTIONS') return res.status(204).send('')
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })

    let admin
    try {
      admin = await requireEverhomesAdmin(req)
    } catch (error) {
      return res.status(error.status ?? 500).json({ error: error.message ?? 'Could not verify administrator access' })
    }

    const { collection, docId, recipients: requestedRecipients } = req.body
    if (!collection || !docId) {
      return res.status(400).json({ error: 'Missing collection or docId' })
    }
    if (!['inspections', 'handovers'].includes(collection)) {
      return res.status(400).json({ error: 'Invalid collection' })
    }
    if (
      requestedRecipients !== undefined
      && (
        !Array.isArray(requestedRecipients)
        || requestedRecipients.length < 1
        || requestedRecipients.length > 20
        || requestedRecipients.some((email) => (
          typeof email !== 'string'
          || email.length > 320
          || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ))
      )
    ) {
      return res.status(400).json({ error: 'Recipients must contain one to 20 valid email addresses' })
    }

    const docRef = db.collection(collection).doc(docId)
    const snap = await docRef.get()
    if (!snap.exists) return res.status(404).json({ error: 'Report not found' })

    const data = snap.data()
    const recipients = Array.from(new Set(
      requestedRecipients === undefined
        ? ['admin@everhomes.com.au', data.inspectorEmail]
            .filter((email) => typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
            .map((email) => email.trim().toLowerCase())
        : requestedRecipients.map((email) => email.trim().toLowerCase()),
    ))
    if (!data.submissionPayload) {
      return res.status(400).json({
        error: 'No stored payload - this report was submitted before the regenerate feature was added.',
      })
    }

    // Temporary restore paths belong only to this run. Keep the retained
    // submission intact for future regeneration attempts.
    const payload = JSON.parse(JSON.stringify(data.submissionPayload))
    payload.draftAccessKey = data.draftAccessKey

    const bucket = firebaseAdmin.storage().bucket()
    const storagePrefix = `${collection}/${docId}/`
    const regenerationRunId = randomUUID()
    const regenerationAccessKey = `${randomUUID().replaceAll('-', '')}${randomUUID().replaceAll('-', '')}`
    const run = { regenerationRunId, regenerationAccessKey, generationId: data.generationId }
    const regenerationRoot = `${storagePrefix}regen_photos/${regenerationRunId}`
    const temporaryStoragePaths = []
    const archiveImageExtensions = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'avif']
    const requestStartedAt = Date.now()
    const logStage = (stage, details = {}) => {
      const { rss, heapUsed, external, arrayBuffers } = process.memoryUsage()
      console.log(JSON.stringify({
        scope: 'everhomes-regeneration',
        stage,
        collection,
        docId,
        regenerationRunId,
        elapsedMs: Date.now() - requestStartedAt,
        rssBytes: rss,
        heapUsedBytes: heapUsed,
        externalBytes: external,
        arrayBufferBytes: arrayBuffers,
        ...details,
      }))
    }
    const activityActor = sanitiseActivityActor({
      kind: 'admin',
      uid: admin.uid,
      name: admin.name,
      email: admin.email,
    }, 'admin')
    const phaseStartedAt = firebaseAdmin.firestore.FieldValue.serverTimestamp()
    const regenerationActivityRef = docRef.collection('activity').doc()
    try {
      await db.runTransaction(async (transaction) => {
        const currentSnapshot = await transaction.get(docRef)
        const current = currentSnapshot.data()
        if (!currentSnapshot.updateTime?.isEqual(snap.updateTime)) {
          throw Object.assign(new Error('The report changed. Refresh it before regenerating.'), { status: 409 })
        }
        if (
          ['processing', 'regenerating', 'pending', 'deleting', 'draft'].includes(current.status)
          || current.activeGenerationId
          || ['preparing', 'restoring', 'generating'].includes(current.regenerationPhase)
        ) {
          const conflict = new Error('This report is already being generated.')
          conflict.status = 409
          throw conflict
        }
        transaction.update(docRef, {
          regenerationPhase: 'preparing',
          regenerationPhaseStartedAt: phaseStartedAt,
          regenerationRunId,
          regenerationRequestedBy: activityActor,
          regenerationRecipients: recipients,
          regenerationProgress: { completed: 0, total: 0 },
          regenerationError: firebaseAdmin.firestore.FieldValue.delete(),
        })
        transaction.set(regenerationActivityRef, {
          kind: 'lifecycle',
          type: 'report.regeneration_started',
          label: 'Regeneration started',
          actor: activityActor,
          regenerationRunId,
          recipients,
          createdAt: phaseStartedAt,
        })
      })
    } catch (error) {
      return res.status(error.status ?? 409).json({ error: error.message })
    }

    async function updatePreparation(changes) {
      await db.runTransaction(async (transaction) => {
        const current = (await transaction.get(docRef)).data()
        if (regenerationRequestState(current, run) !== 'preparing') {
          throw Object.assign(new Error('This regeneration is no longer active.'), { status: 409 })
        }
        transaction.update(docRef, changes)
      })
    }

    async function markRegenerationFailed(message, generatorRequested = false) {
      const timestamp = firebaseAdmin.firestore.FieldValue.serverTimestamp()
      const state = await db.runTransaction(async (transaction) => {
        const current = (await transaction.get(docRef)).data()
        const state = regenerationRequestState(current, run)
        if (state !== 'preparing' && state !== 'unclaimed') return state
        transaction.update(docRef, {
          ...(state === 'unclaimed' ? { status: isPublishedReport(current) ? 'complete' : 'failed' } : {}),
          regenerationPhase: 'failed',
          regenerationError: message,
          regenerationFinishedAt: timestamp,
          regenerationProgress: firebaseAdmin.firestore.FieldValue.delete(),
          regenerationRunId: firebaseAdmin.firestore.FieldValue.delete(),
          regenerationRecipients: firebaseAdmin.firestore.FieldValue.delete(),
          regenerationAccessKey: firebaseAdmin.firestore.FieldValue.delete(),
        })
        transaction.set(docRef.collection('activity').doc(), {
          kind: 'lifecycle',
          type: 'report.regeneration_failed',
          label: 'Regeneration failed',
          actor: activityActor,
          regenerationRunId,
          error: message,
          createdAt: timestamp,
        })
        return state
      }).catch((error) => {
        console.error('Could not persist regeneration failure state:', error)
        return 'unknown'
      })
      // Once the generator claims the run, it owns the restored files. On
      // ambiguous outcomes, never remove files it may still be reading.
      if (!generatorRequested || state === 'unclaimed') {
        await Promise.allSettled(
          temporaryStoragePaths.map((storagePath) => bucket.file(storagePath).delete({ ignoreNotFound: true })),
        )
      }
      return state
    }

    // The worker reads the report's objects through the Admin SDK. A signed
    // URL per photo can exceed the payload limit and expire in the queue.
    async function checkStoredAsset(asset, storagePathKey, urlKey, label) {
      const storagePath = typeof asset?.[storagePathKey] === 'string'
        ? asset[storagePathKey]
        : ''
      if (!storagePath.startsWith(storagePrefix)) return false

      try {
        const file = bucket.file(storagePath)
        const [exists] = await file.exists()
        if (!exists) {
          console.warn(`regenerateReport: stored ${label} is missing: ${storagePath}`)
          return false
        }
        delete asset[urlKey]
        return true
      } catch (error) {
        console.warn(`regenerateReport: could not check stored ${label}:`, error.message)
        return false
      }
    }

    const photoAssets = []
    for (const room of payload.rooms ?? []) {
      for (let index = 0; index < (room.photos ?? []).length; index++) {
        const photo = room.photos[index]
        const cleanLabel = (room.label ?? '').replace(/[^a-zA-Z0-9]/g, '_')
        const filenameRoots = [
          `${safeArchiveKey(room.id, 'room')}_${index + 1}`,
          `${cleanLabel}_${index + 1}`,
        ]
        photoAssets.push({
          asset: photo,
          label: `room photo ${index + 1} in ${room.label ?? room.id ?? 'unknown room'}`,
          archiveGroup: 'room',
          archiveFilenames: filenameRoots.flatMap((filenameRoot) =>
            archiveImageExtensions.map((extension) => `${filenameRoot}.${extension}`),
          ),
          temporaryStoragePath: `${regenerationRoot}/${filenameRoots[0]}`,
        })
      }
    }
    for (const [slotKey, photos] of Object.entries(payload.marketingPhotos ?? {})) {
      if (!Array.isArray(photos)) continue
      for (let index = 0; index < photos.length; index++) {
        const photo = photos[index]
        const legacySlotKey = slotKey.replace(/[^a-zA-Z0-9_-]/g, '_')
        const safeSlotKey = safeArchiveKey(slotKey, 'marketing')
        const filenameRoots = [
          `${safeSlotKey}_${index + 1}`,
          `${legacySlotKey}_${index + 1}`,
        ]
        photoAssets.push({
          asset: photo,
          label: `marketing photo ${index + 1} in ${slotKey}`,
          archiveGroup: 'marketing',
          archiveFilenames: filenameRoots.flatMap((filenameRoot) =>
            archiveImageExtensions.map((extension) => `${filenameRoot}.${extension}`),
          ),
          temporaryStoragePath: `${regenerationRoot}/marketing/${safeSlotKey}_${index + 1}`,
        })
      }
    }
    const signatureAssets = []
    const staffSignature = payload.signatures?.staff
    if (
      staffSignature
      && (
        staffSignature.name
        || staffSignature.date
        || staffSignature.signatureUrl
        || staffSignature.signatureStoragePath
      )
    ) {
      signatureAssets.push({ asset: staffSignature, label: 'staff signature' })
    }
    const tenantSignatures = Array.isArray(payload.signatures?.tenants)
      ? payload.signatures.tenants
      : []
    for (let index = 0; index < tenantSignatures.length; index++) {
      const tenant = tenantSignatures[index]
      if (!tenant?.signatureUrl && !tenant?.signatureStoragePath) continue
      signatureAssets.push({ asset: tenant, label: `tenant signature ${index + 1}` })
    }

    // First use the individual files when they are still present. This covers
    // interrupted first-generation attempts that never reached cleanup.
    const allAssets = [
      ...photoAssets.map((record) => ({
        ...record,
        storagePathKey: 'storagePath',
        urlKey: 'url',
      })),
      ...signatureAssets.map((record) => ({
        ...record,
        storagePathKey: 'signatureStoragePath',
        urlKey: 'signatureUrl',
      })),
    ]

    const zipStoragePath = data.photosStoragePath?.startsWith(storagePrefix)
      ? data.photosStoragePath
      : `${storagePrefix}photos.zip`
    const zipFile = bucket.file(zipStoragePath)
    let zipExists
    try {
      [zipExists] = await zipFile.exists()
    } catch (error) {
      console.error('Could not check the original photo archive:', error.message)
      const message = 'Regeneration stopped because the photo archive could not be checked.'
      await markRegenerationFailed(message)
      return res.status(503).json({ error: message })
    }
    // A completed report deliberately removes its individual photos after the
    // retained archive is published. When that archive exists, checking every
    // old photo path adds minutes of guaranteed misses to large regenerations.
    // Signatures are not archived and must still be checked directly.
    const directCheckAssets = selectDirectRegenerationAssets(allAssets, zipExists)
    logStage('assets.discovered', {
      photoCount: photoAssets.length,
      signatureCount: signatureAssets.length,
      archiveAvailable: zipExists,
      directCheckCount: directCheckAssets.length,
    })
    const directResults = await runConcurrent(
      directCheckAssets.map((record) => () => checkStoredAsset(
        record.asset,
        record.storagePathKey,
        record.urlKey,
        record.label,
      )),
      10,
    )
    directCheckAssets.forEach((record, index) => {
      record.available = directResults[index] === true
    })
    logStage('direct-assets.checked', {
      checkedCount: directCheckAssets.length,
      availableCount: directCheckAssets.filter((record) => record.available).length,
    })

    const missingSignatures = allAssets
      .filter((record) => record.storagePathKey === 'signatureStoragePath' && !record.available)
    if (missingSignatures.length) {
      await markRegenerationFailed('Regeneration stopped because a saved signature is unavailable.')
      return res.status(409).json({
        error: 'Regeneration stopped because a saved signature is unavailable.',
        details: `Missing ${missingSignatures.map((record) => record.label).join(', ')}. The existing PDF and photo archive were left unchanged.`,
      })
    }

    const missingPhotos = allAssets.filter(
      (record) => record.storagePathKey === 'storagePath' && !record.available,
    )
    if (missingPhotos.length) {
      if (!zipExists) {
        await markRegenerationFailed('Regeneration stopped because the original photo archive is unavailable.')
        return res.status(409).json({
          error: 'Regeneration stopped because the original photo archive is unavailable.',
          details: `${missingPhotos.length} expected photo(s) could not be restored. The existing PDF was left unchanged.`,
        })
      }

      const archiveEntries = new Map()
      for (const record of missingPhotos) {
        for (const filename of record.archiveFilenames) {
          archiveEntries.set(`${record.archiveGroup}:${filename}`, record)
        }
      }
      const restoredRecords = new Set()
      let restoredImageBytes = 0
      try {
        await updatePreparation({
          regenerationPhase: 'restoring',
          regenerationProgress: { completed: 0, total: missingPhotos.length },
        })
        logStage('archive.restore.started', {
          missingPhotoCount: missingPhotos.length,
          zipStoragePath,
        })
        const zipSource = zipFile.createReadStream()
        // Google Cloud Storage's retrying PassThrough already owns several
        // listeners; unzipper legitimately adds more for this one stream.
        zipSource.setMaxListeners(Math.max(zipSource.getMaxListeners(), 20))
        const archive = unzipper.Parse({ forceStream: true })
        // A failed upstream read must also end a partially extracted image,
        // otherwise the inner pipeline can wait forever for the next bytes.
        const extraction = new AbortController()
        archive.on('error', error => extraction.abort(error))
        zipSource.on('error', error => archive.destroy(error))
        archive.on('close', () => zipSource.destroy())
        zipSource.pipe(archive)
        for await (const entry of archive) {
          if (entry.type === 'Directory') {
            entry.autodrain()
            continue
          }

          const archivePath = entry.path.replaceAll('\\', '/')
          const filename = archivePath.split('/').pop()
          const archiveGroup = archivePath.includes('/marketing/') ? 'marketing' : 'room'
          const record = archiveEntries.get(`${archiveGroup}:${filename}`)
          if (!record || restoredRecords.has(record)) {
            entry.autodrain()
            continue
          }

          const extension = filename.split('.').pop().toLowerCase()
          const contentType = archiveImageContentType(extension)
          const storagePath = `${record.temporaryStoragePath}.${extension}`
          const file = bucket.file(storagePath)
          temporaryStoragePaths.push(storagePath)
          let currentImageBytes = 0
          const sizeGuard = new Transform({
            transform(chunk, _encoding, callback) {
              currentImageBytes += chunk.length
              restoredImageBytes += chunk.length
              if (currentImageBytes >= MAX_RESTORED_PHOTO_BYTES) {
                callback(new Error(`Archived photo ${filename} exceeds the 15 MB per-image safety limit.`))
                return
              }
              callback(null, chunk)
            },
          })
          await pipeline(
            entry,
            sizeGuard,
            file.createWriteStream({ resumable: false, metadata: { contentType } }),
            { signal: extraction.signal },
          )
          record.asset.storagePath = storagePath
          record.asset.fileSize = currentImageBytes
          delete record.asset.url
          record.available = true
          restoredRecords.add(record)
          if (restoredRecords.size % 25 === 0 || restoredRecords.size === missingPhotos.length) {
            await updatePreparation({
              regenerationProgress: {
                completed: restoredRecords.size,
                total: missingPhotos.length,
              },
            })
            logStage('archive.restore.progress', {
              restoredPhotoCount: restoredRecords.size,
              missingPhotoCount: missingPhotos.length,
              restoredImageBytes,
            })
          }
        }
      } catch (error) {
        console.error(`regenerateReport: could not read ${zipStoragePath}:`, error.message)
        await markRegenerationFailed(`The original photo archive could not be restored: ${error.message}`)
        return res.status(409).json({
          error: 'Regeneration stopped because the original photo archive could not be restored.',
          details: 'The existing PDF and photo archive were left unchanged.',
        })
      }

      logStage('archive.restore.finished', {
        restoredPhotoCount: restoredRecords.size,
        restoredImageBytes,
      })

      const unrestorablePhotos = missingPhotos.filter((record) => !record.available)
      if (unrestorablePhotos.length) {
        await markRegenerationFailed(`The photo archive is missing ${unrestorablePhotos.length} expected photo(s).`)
        return res.status(409).json({
          error: 'Regeneration stopped because the photo archive is incomplete.',
          details: `Missing ${unrestorablePhotos.map((record) => record.label).join(', ')}. The existing PDF and photo archive were left unchanged.`,
        })
      }
    }

    const readyCount = allAssets.filter((record) => record.available).length
    logStage('assets.prepared', {
      readyCount,
      totalAssetCount: allAssets.length,
      temporaryPhotoCount: temporaryStoragePaths.length,
    })

    try {
      await updatePreparation({
        status: 'regenerating',
        regenStartedAt: new Date().toISOString(),
        regenerationAccessKey,
        regenerationPhase: 'generating',
        regenerationProgress: firebaseAdmin.firestore.FieldValue.delete(),
        error: firebaseAdmin.firestore.FieldValue.delete(),
      })
    } catch (error) {
      await markRegenerationFailed(error.message)
      return res.status(error.status ?? 409).json({ error: error.message })
    }

    const projectId = JSON.parse(process.env.FIREBASE_CONFIG ?? '{}').projectId
      ?? process.env.GCLOUD_PROJECT
    const fnUrl = `https://australia-southeast1-${projectId}.cloudfunctions.net/generateInspectionReport`
    payload.regenerationAccessKey = regenerationAccessKey
    payload.regenerationActor = activityActor
    payload.regenerationRecipients = recipients

    try {
      logStage('generation.started', {
        temporaryPhotoCount: temporaryStoragePaths.length,
      })
      const resp = await fetch(fnUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(SUBMISSION_TIMEOUT_MS),
      })

      if (resp.status === 202) {
        // A queued worker still needs the restored files. Forward only the
        // acknowledgement and public progress, keeping run credentials private.
        const accepted = await resp.json().catch(() => null)
        return res.status(202).json({
          processing: true,
          ...(accepted?.submissionAccepted === true ? {
            submissionAccepted: true,
            status: 'processing',
            generationProgress: accepted.generationProgress ?? null,
          } : {}),
          message: 'Check report activity for the latest status.',
        })
      }
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}))
        throw new Error(err.details ?? err.error ?? `HTTP ${resp.status}`)
      }

      logStage('generation.finished', { status: resp.status })

      return res.status(200).json({
        success: true,
        message: 'Regeneration complete.',
      })
    } catch (err) {
      const state = await markRegenerationFailed(err.message, true)
      logStage('generation.request_failed', { error: err.message, state })
      if (state === 'published') {
        return res.status(200).json({ success: true, message: 'Regeneration complete.' })
      }
      if (state === 'processing' || state === 'unknown') {
        return res.status(202).json({ processing: true, message: 'Check report activity for the latest status.' })
      }
      return res.status(500).json({
        error: 'Report regeneration could not be confirmed',
        details: err.message,
      })
    }
  },
)
