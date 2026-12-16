// Only an explicit editable status can unlock a submitted checklist. A missing
// or unfamiliar response may arrive while generation is still running.
export function submissionStatus(result) {
  const status = result?.status
  if (['processing', 'regenerating', 'pending'].includes(status)) return 'processing'
  if (['complete', 'failed', 'draft'].includes(status)) return status
  return 'unconfirmed'
}

const PHASES = new Map([
  ['queued', 'Waiting to start'],
  ['preparing', 'Preparing photos'],
  ['packaging', 'Packaging photos'],
  ['publishing', 'Creating the PDF and photo package'],
  ['email', 'Sending report emails'],
  ['retrying', 'Retrying automatically'],
])

// Store a fixed finish time alongside the last acknowledgement. Reopening a
// saved checklist must not restart the countdown or imply a new submission.
export function acceptedReportProgress(result, now = Date.now()) {
  if (result?.submissionAccepted !== true || !['processing', 'regenerating'].includes(result.status)
    || result.ok === false || result.error || result.processing === false) return null

  const progress = result.generationProgress ?? {}
  const seconds = progress.estimatedRemainingSeconds
  const finish = Number.isFinite(seconds) && seconds >= 0 ? now + seconds * 1000 : null
  const hasCount = Number.isSafeInteger(progress.total) && progress.total > 0
    && Number.isSafeInteger(progress.completed) && progress.completed >= 0 && progress.completed <= progress.total
  return {
    phase: PHASES.has(progress.phase) ? progress.phase : null,
    completed: hasCount ? progress.completed : null,
    total: hasCount ? progress.total : null,
    checkedAt: now,
    finishAt: finish !== null && Number.isFinite(new Date(finish).getTime()) ? finish : null,
  }
}

export function packagedPhotoCount(progress) {
  if (!progress.total) return ''
  return `${progress.completed} of ${progress.total} ${progress.total === 1 ? 'photo' : 'photos'}`
}

export function reportProgressDisplay(progress, now = Date.now()) {
  const phase = PHASES.get(progress.phase) ?? 'Generating your report'
  const remaining = Number.isFinite(progress.finishAt) ? progress.finishAt - now : null
  if (remaining === null) return { phase, estimate: 'Estimating time remaining…', finish: '' }
  if (remaining <= 0) return { phase, estimate: 'Taking longer than estimated.', finish: '' }

  const minutes = Math.ceil(remaining / 60_000)
  const estimate = remaining < 60_000
    ? 'Less than a minute left'
    : `About ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} left`
  const date = new Date(progress.finishAt)
  const nextDay = date.toDateString() !== new Date(now).toDateString()
  const time = date.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })
  const day = nextDay ? ` on ${date.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}` : ''
  return { phase, estimate, finish: `Around ${time}${day}` }
}

export function reportDeliveryMessage(result) {
  if (result.emailDeliveryUnconfirmed) {
    return 'Your report is ready. We couldn’t confirm whether the emails were sent. Ask an Everhomes administrator to check before resending.'
  }
  const sent = result.emailsSent ?? result.emailDelivery?.sent
  const failed = result.emailFailures ?? result.emailDelivery?.failed
  if (Array.isArray(failed) && failed.length) {
    const recipients = failed.map((entry) => entry?.email ?? entry).filter(Boolean)
    return `Your report is ready. Email could not be sent to ${recipients.join(', ')}. Contact an Everhomes administrator for help.`
  }
  return Array.isArray(sent) && sent.length
    ? `Report emailed to ${sent.join(', ')}.`
    : 'Your report is ready.'
}
