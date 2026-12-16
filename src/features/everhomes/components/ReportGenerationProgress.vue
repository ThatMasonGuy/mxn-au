<template>
  <div class="w-full max-w-lg space-y-4 text-sm">
    <div>
      <p class="font-bold text-teal-200">You can lock your phone or close this page.</p>
      <p class="mt-1 leading-5 text-slate-300">Your report will continue in the background.</p>
    </div>
    <div class="space-y-2 rounded-xl bg-slate-800 px-4 py-3 text-left">
      <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span class="font-semibold text-white">{{ display.phase }}</span>
        <span v-if="progress.total" class="text-xs tabular-nums text-slate-300">{{ photoCount }}</span>
      </div>
      <div
        v-if="progress.total"
        role="progressbar"
        aria-label="Photos packaged"
        :aria-valuenow="progress.completed"
        :aria-valuemax="progress.total"
        :aria-valuetext="photoCount"
        class="h-1.5 overflow-hidden rounded-full bg-slate-600"
      >
        <div class="h-full rounded-full bg-teal-400" :style="{ width: `${100 * progress.completed / progress.total}%` }" />
      </div>
      <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 tabular-nums">
        <span class="font-semibold text-teal-200">{{ display.estimate }}</span>
        <span v-if="display.finish" class="text-xs text-slate-300">{{ display.finish }}</span>
      </div>
      <p v-if="!automatic" class="text-xs text-slate-400">Last checked {{ lastChecked }}. Check the status for an update.</p>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { packagedPhotoCount, reportProgressDisplay } from '@/features/everhomes/utils/reportSubmission'

const props = defineProps({
  progress: { type: Object, required: true },
  automatic: Boolean,
})
const now = ref(Date.now())
const display = computed(() => reportProgressDisplay(props.progress, Math.max(now.value, props.progress.checkedAt)))
const photoCount = computed(() => packagedPhotoCount(props.progress))
const lastChecked = computed(() => new Date(props.progress.checkedAt).toLocaleString('en-AU', {
  day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
}))

let timer
function refreshClock() {
  if (!document.hidden) now.value = Date.now()
}
onMounted(() => {
  timer = setInterval(refreshClock, 15_000)
  document.addEventListener('visibilitychange', refreshClock)
})
onUnmounted(() => {
  clearInterval(timer)
  document.removeEventListener('visibilitychange', refreshClock)
})
</script>
