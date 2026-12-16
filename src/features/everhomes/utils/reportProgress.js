import { isPublishedReport } from '../../../../functions/everhomes/reportGeneration.mjs'

export function canCopyRecoveryLink(report) {
  if (!report.draftAccessKey || !['draft', 'failed'].includes(report.status)
    || reportIsActive(report) || isPublishedReport(report)) return false
  const draft = report.draftSnapshot
  return Boolean(report.hasRecoverySnapshot || (draft?.setup && Array.isArray(draft.checklistSections) && draft.checklistData))
}

export function reportIsActive(report) {
  return ['preparing', 'restoring', 'generating'].includes(report.regenerationPhase)
    || ['pending', 'processing', 'regenerating'].includes(report.status)
}

export function regenerationResult(report, previousPdfUrl) {
  if (reportIsActive(report)) return 'processing'
  if (report.regenerationPhase === 'failed' || report.status === 'failed') return 'failed'
  // The previous PDF remains available during regeneration and after a failure.
  if (report.status === 'complete' && report.pdfUrl && report.pdfUrl !== previousPdfUrl) return 'complete'
  return 'unconfirmed'
}
