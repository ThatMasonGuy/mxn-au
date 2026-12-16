import { onSchedule } from 'firebase-functions/v2/scheduler'
import { firebaseAdmin, db } from '../config/firebase.mjs'
import {
  ACTIVE_STATUSES,
  ACTIVE_REGENERATION_PHASES,
  commitStaleReportRecovery,
  interruptedReportPrefixes,
  planStaleReportRecovery,
} from './reportMaintenanceCore.mjs'

export const sweepStaleEverhomesReports = onSchedule(
  {
    region: 'australia-southeast1',
    schedule: 'every 5 minutes',
    timeoutSeconds: 120,
    memory: '256MiB',
  },
  async () => {
    const now = Date.now()
    let recovered = 0

    for (const collectionName of ['inspections', 'handovers']) {
      const reports = db.collection(collectionName)
      for (const [field, states] of [['status', ACTIVE_STATUSES], ['regenerationPhase', ACTIVE_REGENERATION_PHASES]]) {
        const snapshot = await reports.where(field, 'in', states).get()
        for (const document of snapshot.docs) {
          const data = document.data()
          if (field === 'regenerationPhase' && ACTIVE_STATUSES.includes(data.status)) continue
          const recovery = planStaleReportRecovery(data, now, {
            timestamp: firebaseAdmin.firestore.FieldValue.serverTimestamp(),
            remove: firebaseAdmin.firestore.FieldValue.delete(),
          })
          if (!recovery || !await commitStaleReportRecovery(document, recovery)) continue
          for (const prefix of interruptedReportPrefixes(document.ref.path, data, recovery)) {
            await firebaseAdmin.storage().bucket().deleteFiles({ prefix })
              .catch(error => console.warn('Could not remove interrupted report workspace:', error.message))
          }
          if (recovery.deleteReport) {
            try {
              await firebaseAdmin.storage().bucket()
                .deleteFiles({ prefix: `${collectionName}/${document.id}/` })
              await db.recursiveDelete(document.ref)
            } catch (error) {
              console.error(`Could not finish deleting stale ${collectionName}/${document.id}:`, error.message)
              continue
            }
          }
          recovered += 1
        }
      }
    }

    console.log(JSON.stringify({
      scope: 'everhomes-report-maintenance',
      staleReportsRecovered: recovered,
    }))
  },
)
