<!-- src/features/everhomes/components/SubmitModal.vue -->

<!--
  Full submit flow modal. Handles:
    - Pre-submit summary, actionable validation, signature and confirmation
    - Loading state with capability-scoped draft status checks
    - Done state (PDF link)
    - Error state (message + retry)

  Bug 3 fix: the signature pad is NEVER destroyed when entering error state.
  The pre-submit form stays mounted at all times — loading/done/error states
  use separate views while the form is hidden with v-show. When the user
  dismisses an error and clicks "Try Again", canSubmit is still true because
  the sig pad ref was never torn down.

  Props:
    open        — bool
    schema      — full report schema
    reportState — useReportState() return value

  Emits:
    close       — parent clears the modal
    submitted   — report submitted successfully, parent can clear cache etc.
-->

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-200 ease-out motion-reduce:transition-none"
      leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
      >
        <div
          class="absolute inset-0 bg-black/70 backdrop-blur-sm"
          @click="!state.loading && !state.done && close()"
        />

        <Transition
          enter-active-class="transition duration-300 ease-out motion-reduce:transition-none"
          enter-from-class="opacity-0 translate-y-4 sm:scale-95"
          enter-to-class="opacity-100 translate-y-0 sm:scale-100"
        >
          <div
            v-if="open"
            ref="dialogRef"
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-submit-title"
            :aria-busy="state.loading && !state.canFlush"
            tabindex="-1"
            @keydown="handleDialogKeydown"
            class="relative z-10 w-full sm:w-[500px] bg-slate-900 border border-slate-700 sm:rounded-2xl rounded-t-2xl shadow-2xl max-h-[90dvh] overflow-y-auto"
          >
            <h2 id="report-submit-title" class="sr-only">Submit {{ schema.title }}</h2>

            <!-- ══ Loading overlay ══════════════════════════════════════════ -->
            <div
              v-if="state.loading"
              role="status"
              aria-live="polite"
              class="flex flex-col items-center gap-5 px-6 py-8 text-center"
            >
              <div class="w-16 h-16 rounded-2xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center">
                <CheckCircle v-if="reportState.pendingGeneration" aria-hidden="true" class="h-8 w-8 text-teal-300" />
                <div v-else class="w-8 h-8 rounded-full border-4 border-teal-500/30 border-t-teal-500 animate-spin motion-reduce:animate-none" />
              </div>
              <div class="w-full">
                <h3 class="text-white font-black text-lg">{{ state.statusMessage }}</h3>
                <ReportGenerationProgress v-if="reportState.pendingGeneration" :progress="reportState.pendingGeneration" :automatic="!state.statusUnavailable" class="mt-2" />
                <p v-else class="text-slate-300 text-sm mt-1">Keep this page open until we confirm your submission.</p>
                <p v-if="state.canFlush" class="mt-3 text-xs leading-5 text-slate-400">This window checks automatically. Select Check report status to return here.</p>
              </div>
              <div v-if="state.canFlush" class="flex flex-wrap items-center justify-center gap-3">
                <button
                  @click="flushAndCheck"
                  :aria-disabled="state.checkingStatus"
                  class="flex min-h-11 items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white font-bold text-sm transition-colors aria-disabled:cursor-wait"
                >
                  <RefreshCw class="w-4 h-4" :class="state.checkingStatus ? 'animate-spin motion-reduce:animate-none' : ''" />{{ state.checkingStatus ? 'Checking status…' : 'Check status' }}
                </button>
                <button
                  @click="close"
                  class="min-h-11 rounded-xl border border-slate-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
                >Close</button>
              </div>
            </div>

            <!-- ══ Done ════════════════════════════════════════════════════ -->
            <div
              v-else-if="state.done"
              class="flex flex-col items-center gap-4 px-6 py-10 text-center"
            >
              <div class="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                <CheckCircle class="w-8 h-8 text-emerald-400" />
              </div>
              <div class="max-w-full">
                <h3 class="text-white font-black text-lg">{{ schema.title }} Submitted</h3>
                <p class="text-slate-400 text-sm mt-1 [overflow-wrap:anywhere]">
                  {{ state.deliveryMessage }}
                </p>
              </div>
              <a
                v-if="state.pdfUrl"
                :href="state.pdfUrl"
                target="_blank"
                class="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-sm transition-colors"
              >
                <FileText class="w-4 h-4" />View PDF Report
              </a>
              <button
                @click="close"
                class="px-6 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-sm transition-colors"
              >
                Close
              </button>
            </div>

            <!-- ══ Error banner + form (bug 3 fix: form stays mounted) ═════ -->
            <!-- Error is shown as a banner above the form, not a replacement. -->
            <!-- The sig pad ref persists so canSubmit stays true on retry.   -->
            <div v-show="!state.loading && !state.done">

              <!-- Error banner -->
              <div v-if="state.error" role="alert" class="px-6 pt-6">
                <div class="flex items-start gap-3 p-4 bg-rose-500/10 border border-rose-500/25 rounded-xl mb-4">
                  <XCircle class="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  <div class="flex-1 min-w-0">
                    <p class="text-white font-bold text-sm">Submission failed</p>
                    <p class="text-rose-300 text-xs mt-0.5 leading-relaxed [overflow-wrap:anywhere]">{{ state.error }}</p>
                  </div>
                  <button
                    @click="state.error = null"
                    aria-label="Dismiss submission error"
                    class="w-6 h-6 flex items-center justify-center rounded-lg hover:bg-rose-500/20 transition-colors shrink-0"
                  >
                    <X class="w-3.5 h-3.5 text-rose-400" />
                  </button>
                </div>
              </div>

              <!-- Pre-submit form header -->
              <div class="px-5 pt-5 pb-0 flex items-start justify-between">
                <div>
                  <h3 class="text-white font-black text-base">Submit {{ schema.title }}</h3>
                  <p class="text-slate-400 text-xs mt-0.5">
                    {{ reportState.setup.propertyAddress || 'Address not set' }} · {{ formatDate(reportState.setup.inspectionDate) }}
                  </p>
                </div>
                <button
                  @click="close"
                  aria-label="Close submission review"
                  class="w-8 h-8 flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 transition-colors shrink-0"
                >
                  <X class="w-4 h-4" />
                </button>
              </div>

              <ReportValidationSummary :readiness="reportState.submissionReadiness" @go-to="emit('go-to', $event)" class="mx-5 mt-4" />

              <!-- Stats grid -->
              <div class="grid grid-cols-4 gap-2 px-5 pt-4">
                <div
                  v-for="stat in reportState.submitStats"
                  :key="stat.label"
                  class="flex flex-col items-center gap-1 py-3 rounded-xl border"
                  :style="{ borderColor: stat.color + '40', background: stat.color + '0D' }"
                >
                  <span class="text-lg font-black" :style="{ color: stat.color }">{{ stat.count }}</span>
                  <span class="text-[0.6rem] font-bold text-slate-500 text-center leading-tight">{{ stat.label }}</span>
                </div>
              </div>

              <!-- Flagged sections -->
              <div v-if="reportState.flaggedSections.length" class="px-5 pt-4">
                <p class="text-[0.65rem] font-black text-slate-500 uppercase tracking-widest mb-2">Flagged Sections</p>
                <div class="space-y-1.5">
                  <div
                    v-for="sec in reportState.flaggedSections"
                    :key="sec.id"
                    class="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border"
                    :style="flaggedStyle(sec.status)"
                  >
                    <div
                      class="w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0"
                      :style="{ background: sec.meta?.gradient ?? 'linear-gradient(135deg,#0D9488,#2DD4BF)' }"
                    >
                      <component :is="sec.meta?.icon ?? ClipboardCheck" class="w-3.5 h-3.5" />
                    </div>
                    <div class="flex-1 min-w-0">
                      <p class="text-white text-xs font-bold leading-tight truncate">{{ sec.label }}</p>
                      <p class="text-xs mt-0.5" :style="{ color: reportState.statusColour(sec.status) }">
                        {{ reportState.statusLabel(sec.status) }}
                      </p>
                    </div>
                    <component
                      :is="sec.status === 'issue' ? XCircle : AlertTriangle"
                      class="w-4 h-4 shrink-0"
                      :style="{ color: reportState.statusColour(sec.status) }"
                    />
                  </div>
                </div>
              </div>

              <!-- Unchecked sections warning -->
              <div
                v-if="!reportState.submissionReadiness.blocked && !state.generationUnconfirmed && reportState.completedCount < reportState.checklistSections.length"
                class="mx-5 mt-4 flex items-center gap-2.5 px-3.5 py-3 bg-amber-500/10 border border-amber-500/25 rounded-xl"
              >
                <AlertTriangle class="w-4 h-4 text-amber-400 shrink-0" />
                <p class="text-xs text-amber-300 font-semibold">
                  {{ reportState.checklistSections.length - reportState.completedCount }}
                  section{{ reportState.checklistSections.length - reportState.completedCount !== 1 ? 's' : '' }}
                  {{ reportState.checklistSections.length - reportState.completedCount === 1 ? 'has' : 'have' }} optional review items left unchecked. These do not block submission. Sign and confirm below to submit.
                </p>
              </div>

              <p v-if="!canSubmit" class="mx-5 mt-4 text-xs leading-5 text-slate-300">{{ !signatureState.staffSigned ? 'Add your staff signature' : 'Tick the accuracy confirmation' }}{{ !signatureState.staffSigned && !signatureState.agreementChecked ? ' and tick the accuracy confirmation' : '' }} before submitting.</p>

              <!-- ── Signature ──────────────────────────────────────────── -->
              <div class="mx-5 mt-5 border border-slate-700 rounded-xl overflow-hidden">
                <div class="bg-slate-800/50 px-4 py-3 border-b border-slate-700">
                  <p class="text-xs font-black text-slate-400 uppercase tracking-widest">Staff Signature</p>
                </div>
                <div class="px-4 py-4 space-y-3">
                  <div class="flex items-center justify-between text-xs">
                    <span class="text-slate-400">{{ reportState.setup.inspectorName || 'Staff name not set' }}</span>
                    <span class="text-slate-500">{{ formatDate(reportState.setup.inspectionDate) }}</span>
                  </div>
                  <div class="relative bg-white rounded-xl overflow-hidden" style="touch-action: none">
                    <canvas
                      ref="staffSigCanvasRef"
                      class="w-full"
                      style="height: 140px"
                    />
                    <button
                      @click="clearSignature"
                      class="absolute top-2 right-2 px-2 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-600 text-[10px] font-bold transition-colors"
                    >Clear</button>
                  </div>
                  <label class="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      v-model="signatureState.agreementChecked"
                      class="mt-0.5 w-4 h-4 rounded border-slate-600 bg-slate-800 text-teal-500 focus:ring-teal-500 focus:ring-offset-0 shrink-0"
                    />
                    <span class="text-[0.65rem] text-slate-400 leading-relaxed">
                      I, <span class="font-bold text-white">{{ reportState.setup.inspectorName || '___' }}</span>,
                      confirm that this {{ schema.title.toLowerCase() }} was completed on
                      <span class="font-bold text-white">{{ formatDate(reportState.setup.inspectionDate) || '___' }}</span>
                      and that the information recorded is accurate to the best of my knowledge.
                    </span>
                  </label>
                </div>
              </div>

              <!-- Action buttons -->
              <div class="flex gap-3 px-5 py-5">
                <button
                  @click="close"
                  class="flex-1 py-2.5 rounded-xl border-2 border-slate-700 text-slate-400 hover:text-white hover:border-slate-600 text-sm font-bold transition-colors"
                >Back</button>
                <button
                  @click="confirmSubmit"
                  :disabled="state.loading || state.generationUnconfirmed || reportState.submissionReadiness.blocked || !canSubmit"
                  class="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-black transition-all shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2"
                >
                  <Send class="w-4 h-4" />{{ state.error ? 'Try Again' : 'Confirm & Submit' }}
                </button>
              </div>

            </div>
          </div>
        </Transition>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { ref, reactive, computed, watch, nextTick, onUnmounted } from 'vue'
import {
  CheckCircle, AlertTriangle, XCircle, RefreshCw,
  FileText, Send, X, ClipboardCheck,
} from '@lucide/vue'
import SignaturePad from 'signature_pad'
import { getReportDraft } from '@/features/everhomes/utils/reportDraftApi'
import { acceptedReportProgress, reportDeliveryMessage, submissionStatus } from '@/features/everhomes/utils/reportSubmission'
import ReportGenerationProgress from './ReportGenerationProgress.vue'
import ReportValidationSummary from './ReportValidationSummary.vue'
import { isolateModalBackground } from '@/features/daily/utils/modalIsolation'

const FUNCTIONS_URL    = import.meta.env.VITE_FUNCTIONS_URL ?? ''
const SUBMIT_TIMEOUT_MS = 120_000

const props = defineProps({
  open:        { type: Boolean, required: true },
  schema:      { type: Object,  required: true },
  reportState: { type: Object,  required: true },
})

const emit = defineEmits(['close', 'submitted', 'go-to'])
const dialogRef = ref(null)
let previousFocus = null
let previousOverflow = ''
let restoreBackground = null

function releaseDialog() {
  if (!restoreBackground) return
  restoreBackground()
  restoreBackground = null
  document.body.style.overflow = previousOverflow
  if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
  previousFocus = null
}

function handleDialogKeydown(event) {
  if (event.key === 'Escape') { event.preventDefault(); close(); return }
  if (event.key !== 'Tab') return
  const controls = [...dialogRef.value.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]')]
    .filter(element => element.getClientRects().length > 0)
  const first = controls[0]
  const last = controls.at(-1)
  if (!first) { event.preventDefault(); dialogRef.value.focus(); return }
  if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.value)) { event.preventDefault(); last.focus() }
  else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialogRef.value)) { event.preventDefault(); first.focus() }
}

// ─── Submit state ─────────────────────────────────────────────────────────────
const state = reactive({
  loading:       false,
  done:          false,
  error:         null,
  statusMessage: 'Generating report…',
  pdfUrl:        null,
  canFlush:      false,
  deliveryMessage: 'Report generated successfully.',
  checkingStatus: false,
  statusUnavailable: false,
  generationUnconfirmed: computed(() => Boolean(props.reportState.pendingSubmissionId)
    && props.reportState.pendingSubmissionId === props.reportState.setup.reportId),
})

// ─── Signature pad ────────────────────────────────────────────────────────────
const staffSigCanvasRef = ref(null)
let staffSigPad         = null

const signatureState = reactive({
  staffSigned:      false,
  agreementChecked: false,
})

// Bug 3 fix: init the sig pad when the pre-submit form becomes visible.
// We init on open (when not in loading/done state) and NEVER destroy it on
// error — the form stays mounted so the pad ref is preserved across retries.
watch(() => props.open, async (isOpen) => {
  if (isOpen) {
    if (state.generationUnconfirmed) {
      void resumeStatusChecks()
    } else if (state.loading) resetState()
    previousFocus = document.activeElement
    previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    await nextTick()
    if (!props.open) return
    restoreBackground = isolateModalBackground(document.body, dialogRef.value)
    dialogRef.value?.focus({ preventScroll: true })
    if (!state.loading && !state.done) initSigPad()
  }
  if (!isOpen) {
    releaseDialog()
    destroySigPad()
    stopStatusChecks()
    if (!state.generationUnconfirmed) resetState()
  }
})

// An autosave can encounter a report submitted in a different tab while
// the review form is already open.
watch(() => state.generationUnconfirmed, (pending) => {
  if (pending && props.open && !state.loading && !state.done) void resumeStatusChecks()
})

watch(() => [state.loading, state.done], async () => {
  await nextTick()
  if (props.open) dialogRef.value?.focus({ preventScroll: true })
  if (props.open && !state.loading && !state.done) initSigPad()
})

function initSigPad() {
  if (!staffSigCanvasRef.value || staffSigPad) return
  const canvas = staffSigCanvasRef.value
  resizeCanvas(canvas)
  staffSigPad = new SignaturePad(canvas, {
    penColor:        '#1E293B',
    backgroundColor: 'rgba(255,255,255,0)',
  })
  staffSigPad.addEventListener('endStroke', () => {
    signatureState.staffSigned = !staffSigPad.isEmpty()
  })
}

function destroySigPad() {
  staffSigPad?.off()
  staffSigPad = null
  signatureState.staffSigned      = false
  signatureState.agreementChecked = false
}

function resizeCanvas(canvas) {
  const ratio = Math.max(window.devicePixelRatio ?? 1, 1)
  const rect  = canvas.getBoundingClientRect()
  canvas.width  = rect.width  * ratio
  canvas.height = rect.height * ratio
  canvas.getContext('2d', { willReadFrequently: true }).scale(ratio, ratio)
}

function clearSignature() {
  staffSigPad?.clear()
  signatureState.staffSigned = false
}

const canSubmit = computed(() =>
  signatureState.staffSigned && signatureState.agreementChecked
)

function cropSignatureData(pad) {
  if (!pad || pad.isEmpty()) return null
  const canvas = pad.canvas
  const ctx    = canvas.getContext('2d')
  const { width, height } = canvas
  const imageData = ctx.getImageData(0, 0, width, height)
  const { data }  = imageData

  let minX = width, minY = height, maxX = 0, maxY = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 10) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return pad.toDataURL('image/png')

  const pad4 = Math.round(Math.max(width, height) * 0.04)
  const cropX = Math.max(0, minX - pad4)
  const cropY = Math.max(0, minY - pad4)
  const cropW = Math.min(width  - cropX, maxX - minX + pad4 * 2)
  const cropH = Math.min(height - cropY, maxY - minY + pad4 * 2)

  const cropped = document.createElement('canvas')
  cropped.width  = cropW
  cropped.height = cropH
  cropped.getContext('2d').drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH)
  return cropped.toDataURL('image/png')
}

// ─── Submission timeout ───────────────────────────────────────────────────────
let disposed = false
let statusTimer = null
let statusController = null

function resumeStatusChecks() {
  state.loading = true
  state.statusMessage = 'Checking report status…'
  return checkDraftStatus()
}

function stopStatusChecks() {
  clearTimeout(statusTimer)
  statusController?.abort()
  statusController = null
  state.checkingStatus = false
}

function scheduleStatusCheck() {
  clearTimeout(statusTimer)
  if (props.open && state.generationUnconfirmed && !disposed) {
    statusTimer = setTimeout(checkDraftStatus, document.hidden ? 60_000 : 15_000)
  }
}

function draftSession() {
  return {
    reportType: props.schema.reportType,
    draftId: props.reportState.setup.reportId,
    draftAccessKey: props.reportState.setup.draftAccessKey,
  }
}

function applyDraftStatus(result) {
  if (state.done) return
  const status = submissionStatus(result)
  state.statusUnavailable = status === 'unconfirmed'
  if (status !== 'unconfirmed') props.reportState.pendingGeneration = acceptedReportProgress(result)
  if (status === 'complete') {
    props.reportState.pendingSubmissionId = null
    state.loading = false
    state.done = true
    state.pdfUrl = result.pdfUrl ?? null
    state.deliveryMessage = reportDeliveryMessage(result)
    emit('submitted')
  } else if (status === 'failed' || status === 'draft') {
    props.reportState.pendingSubmissionId = null
    state.loading = false
    state.error = status === 'draft'
      ? 'Your report is still a draft. Review it before submitting again.'
      : result.error ?? 'Report generation failed. Contact an Everhomes administrator for help.'
  } else if (status === 'processing') {
    state.statusMessage = props.reportState.pendingGeneration ? 'Report received' : 'Your report is still being generated.'
  } else {
    state.statusMessage = 'We couldn’t confirm the report status yet.'
  }
}

async function checkDraftStatus() {
  if (disposed || statusController || !props.open || !state.generationUnconfirmed) return
  clearTimeout(statusTimer)
  const session = draftSession()
  const controller = new AbortController()
  statusController = controller
  state.checkingStatus = true
  state.canFlush = true
  try {
    const result = await getReportDraft({ ...session, includeDraft: false }, { signal: controller.signal })
    if (controller.signal.aborted || !props.open || session.draftId !== props.reportState.pendingSubmissionId) return
    applyDraftStatus(result)
  } catch {
    if (!controller.signal.aborted) {
      state.statusUnavailable = true
      state.statusMessage = 'We couldn’t confirm the report status. Check your connection.'
    }
  } finally {
    if (statusController === controller) {
      statusController = null
      state.checkingStatus = false
      scheduleStatusCheck()
    }
  }
}

async function uploadStaffSignature(payload) {
  const signatureData = payload.signatures?.staff?.signature
  if (!signatureData) return

  const { uploadBytesResumable, ref: storageRef } = await import('firebase/storage')
  const { storage } = await import('@/firebase')
  const signatureBlob = await (await fetch(signatureData)).blob()
  // Two tabs can finish uploading before either submission claims the draft.
  // The winning payload must always refer to the signature its author drew.
  const signatureName = `staff_signature_${crypto.randomUUID()}.png`
  const signatureFile = new File([signatureBlob], signatureName, { type: 'image/png' })
  const signaturePath = `${props.schema.reportType}s/${payload.inspectionId}/signatures/${signatureName}`
  const signatureRef = storageRef(storage, signaturePath)
  const uploadTask = uploadBytesResumable(signatureRef, signatureFile, {
    contentType: 'image/png',
    customMetadata: { everhomesDraftKey: payload.draftAccessKey },
  })
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      uploadTask.cancel()
      reject(new Error('Signature upload timed out after 60 seconds.'))
    }, 60_000)
    uploadTask.on('state_changed', undefined, (error) => {
      clearTimeout(timeout)
      reject(error)
    }, () => {
      clearTimeout(timeout)
      resolve()
    })
  })
  // The server verifies the stored object. Keep the image and its download
  // token out of the submission request.
  delete payload.signatures.staff.signature
  payload.signatures.staff.signatureStoragePath = signaturePath
}

async function submitViaDraftService() {
  if (
    state.loading
    || state.generationUnconfirmed
    || props.reportState.submissionReadiness.blocked
    || !canSubmit.value
  ) return
  if (!navigator.onLine) {
    state.error = 'You appear to be offline. Your draft is kept on this device and will be backed up when you reconnect.'
    return
  }

  state.loading = true
  state.error = null
  state.canFlush = false
  state.statusMessage = 'Saving a final backup…'

  try {
    await props.reportState.flushDraftSync()
  } catch (error) {
    if (disposed) return
    if (error.status === 409 && props.reportState.setup.reportId) {
      props.reportState.pendingSubmissionId = props.reportState.setup.reportId
      return resumeStatusChecks()
    }
    state.loading = false
    state.error = `The final draft backup failed: ${error.message ?? 'unknown error'}. Nothing has been submitted.`
    return
  }

  if (disposed) return
  const payload = props.reportState.buildSubmitPayload(cropSignatureData(staffSigPad))
  try {
    state.statusMessage = 'Uploading signature…'
    await uploadStaffSignature(payload)
  } catch (error) {
    if (disposed || payload.inspectionId !== props.reportState.setup.reportId) return
    // A second tab can also claim the draft between the backup and signature.
    if (error.code === 'storage/unauthorized') {
      props.reportState.pendingSubmissionId = payload.inspectionId
      return resumeStatusChecks()
    }
    state.loading = false
    state.error = `The signature could not be uploaded: ${error.message ?? 'unknown error'}. Your report remains saved and can be retried.`
    return
  }

  if (disposed || payload.inspectionId !== props.reportState.setup.reportId) return
  state.statusMessage = 'Generating report…'
  props.reportState.pendingGeneration = null
  props.reportState.pendingSubmissionId = payload.inspectionId
  const controller = new AbortController()
  const requestTimeout = setTimeout(() => controller.abort(), SUBMIT_TIMEOUT_MS)
  try {
    const response = await fetch(`${FUNCTIONS_URL}/generateInspectionReport`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(payload),
    })
    const body = await response.json().catch(() => ({}))
    if (disposed || payload.inspectionId !== props.reportState.pendingSubmissionId) return
    if (!response.ok) throw new Error(body.details ?? body.error ?? `HTTP ${response.status}`)
    if (response.status === 202 && body.submissionAccepted === true && submissionStatus(body) === 'processing') {
      applyDraftStatus(body)
      state.canFlush = true
      scheduleStatusCheck()
      return
    }
    if (response.status === 202 || body.processing || body.success !== true) {
      return resumeStatusChecks()
    }
    applyDraftStatus({ ...body, status: 'complete' })
  } catch (error) {
    if (disposed || payload.inspectionId !== props.reportState.pendingSubmissionId) return
    // A timeout is ambiguous: use the same capability-scoped draft to learn
    // whether the server is still working rather than replacing its identity.
    state.statusMessage = error.name === 'AbortError'
      ? 'The request is taking a while. Checking whether the report is still generating…'
      : 'Checking whether the report reached the server…'
    await checkDraftStatus()
  } finally {
    clearTimeout(requestTimeout)
  }
}

// ─── Submit ───────────────────────────────────────────────────────────────────
async function confirmSubmit() {
  return submitViaDraftService()
}

// ─── Flush and check ──────────────────────────────────────────────────────────
async function flushAndCheck() {
  return checkDraftStatus()
}

// ─── Close ────────────────────────────────────────────────────────────────────
function close() {
  if (state.loading && !state.canFlush) return
  emit('close')
}

function resetState() {
  state.loading       = false
  state.done          = false
  state.error         = null
  state.statusMessage = 'Generating report…'
  state.pdfUrl        = null
  state.canFlush      = false
  state.statusUnavailable = false
  state.deliveryMessage = 'Report generated successfully.'
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function formatDate(dateStr) {
  if (!dateStr) return ''
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-AU', {
    day: 'numeric', month: 'long', year: 'numeric',
  })
}

function flaggedStyle(status) {
  if (status === 'issue')     return { borderColor: '#F43F5E30', background: '#F43F5E08' }
  if (status === 'attention') return { borderColor: '#F59E0B30', background: '#F59E0B08' }
  return {}
}

// ─── Cleanup ──────────────────────────────────────────────────────────────────
onUnmounted(() => {
  disposed = true
  stopStatusChecks()
  destroySigPad()
  releaseDialog()
})
</script>
