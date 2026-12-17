<template>
    <LayoutComponent :header="true" :footer="true">
        <ToolBannerComponent title="Water Bill Calculator" subtitle="SDA Participant Cost Distribution Tool"
            gradient="from-teal-500 to-blue-500" />

        <main class="container mx-auto px-4 py-8">
            <div class="bg-white rounded-lg shadow-md p-6 mb-6">
                <h2 class="text-xl font-semibold text-gray-800 mb-4">Bill Details</h2>
                <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <SmartInput v-model="billCost" label="Bill Cost ($)" type="currency" min="0.01" step="0.01" prefix="$" placeholder="0.00" />
                    <SmartInput v-model="billStartDate" label="Bill Start Date" type="date" />
                    <SmartInput v-model="billEndDate" label="Bill End Date" type="date" />
                </div>
                <p v-if="result.days" class="mt-4 p-2 bg-blue-50 border-l-4 border-blue-500 rounded text-sm text-blue-700">
                    {{ result.days }} {{ result.days === 1 ? 'day' : 'days' }} at {{ money(result.cents / result.days) }} per day (rounded)
                </p>
            </div>

            <div class="bg-white rounded-lg shadow-md overflow-hidden">
                <div class="grid grid-cols-2 bg-gray-100 border-b border-gray-200">
                    <button @click="activeTab = 'easy'"
                        :class="['px-2 py-3 text-sm md:text-base font-medium',
                            activeTab === 'easy' ? 'bg-white text-teal-600 border-t-2 border-teal-500' : 'text-gray-600']">
                        Easy Mode
                    </button>
                    <button @click="activeTab = 'advanced'"
                        :class="['px-2 py-3 text-sm md:text-base font-medium',
                            activeTab === 'advanced' ? 'bg-white text-teal-600 border-t-2 border-teal-500' : 'text-gray-600']">
                        Advanced Mode
                    </button>
                </div>

                <div class="p-4 sm:p-6">
                    <div class="mb-4 flex flex-wrap justify-between gap-3 text-sm text-gray-700">
                        <p>Participation dates follow the bill until you edit them.</p>
                        <button class="text-teal-700 underline" @click="resetDates">Use bill dates for everyone</button>
                    </div>
                    <p v-if="result.error" role="alert" class="mb-4 text-red-700">{{ result.error }}</p>
                    <p v-else-if="result.hint" class="mb-4 text-gray-600">{{ result.hint }}</p>
                    <div v-if="activeTab === 'easy'">
                        <div class="mb-6">
                            <div class="flex flex-wrap gap-4 items-end">
                                <div class="flex-1 min-w-[200px]">
                                    <SmartInput v-model="participantCount" label="Number of Participants" type="number" placeholder="1" min="1" />
                                </div>
                                <div class="flex-1 min-w-[200px]">
                                    <SmartInput :model-value="period(easy).start" @update:model-value="easy.start = $event" :min="billStartDate" :max="billEndDate" label="Participation Start Date" type="date" />
                                </div>
                                <div class="flex-1 min-w-[200px]">
                                    <SmartInput :model-value="period(easy).end" @update:model-value="easy.end = $event" :min="period(easy).start" :max="billEndDate" label="Participation End Date" type="date" />
                                </div>
                            </div>
                        </div>

                        <div v-if="result.days" aria-live="polite" class="space-y-4">
                            <div class="grid gap-6 bg-teal-50 p-6 rounded-lg border border-teal-100 text-center text-sm text-gray-600 md:grid-cols-3">
                                <div>
                                    <p>Cost Per Participant</p>
                                    <p class="text-2xl font-bold text-teal-700">{{ money(result.each) }}</p>
                                    <p v-if="result.extra" class="mt-1">The first {{ result.extra }} of {{ participantCount }} pay {{ money(result.each + 1) }} each to cover rounding.</p>
                                </div>
                                <div>Untenanted Cost<p class="text-2xl font-bold text-teal-700">{{ money(result.vacant) }}</p></div>
                                <div>Total Bill<p class="text-2xl font-bold text-teal-700">{{ money(result.cents) }}</p></div>
                            </div>
                            <p class="text-sm text-blue-700">{{ participantCount }} {{ Number(participantCount) === 1 ? 'participant' : 'participants' }} over {{ result.occupiedDays }} {{ result.occupiedDays === 1 ? 'day' : 'days' }}</p>
                        </div>
                    </div>

                    <div v-if="activeTab === 'advanced'">
                        <div class="overflow-x-auto">
                            <table class="min-w-full divide-y divide-gray-200">
                                <thead class="bg-gray-50">
                                    <tr>
                                        <th
                                            class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                            Participant</th>
                                        <th
                                            class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                            Start Date</th>
                                        <th
                                            class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                            End Date</th>
                                        <th
                                            class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                            Still Active</th>
                                        <th
                                            class="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                                            Cost ($)</th>
                                        <th
                                            class="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider">
                                            Actions</th>
                                    </tr>
                                </thead>
                                <tbody class="bg-white divide-y divide-gray-200">
                                    <tr v-for="(participant, index) in participants" :key="index">
                                        <td class="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                                            Participant_{{ index + 1 }}
                                        </td>
                                        <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                            <input type="date" :value="period(participant).start" @input="participant.start = $event.target.value" :aria-label="'Participant ' + (index + 1) + ' start date'" :min="billStartDate"
                                                :max="billEndDate"
                                                class="px-2 py-1 text-gray-700 border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-teal-500" />
                                        </td>
                                        <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                            <input type="date"
                                                :value="participant.stillActive ? billEndDate : period(participant).end"
                                                :disabled="participant.stillActive"
                                                @input="participant.end = $event.target.value"
                                                :aria-label="'Participant ' + (index + 1) + ' end date'" :min="period(participant).start" :max="billEndDate"
                                                class="px-2 py-1 text-gray-700 border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-teal-500" />

                                        </td>
                                        <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                            <label class="inline-flex items-center">
                                                <input type="checkbox" :aria-label="'Participant ' + (index + 1) + ' still active'" v-model="participant.stillActive"
                                                    class="rounded text-teal-600 focus:ring-teal-500" />
                                            </label>
                                        </td>
                                        <td
                                            class="px-6 py-4 text-gray-700 whitespace-nowrap text-sm text-right font-medium">
                                            {{ money(result.costs?.[index]) }}
                                        </td>
                                        <td class="px-6 py-4 whitespace-nowrap text-center text-sm font-medium">
                                            <button @click="removeParticipant(index)"
                                                class="text-red-600 hover:text-red-800 focus:outline-none">
                                                <span class="sr-only">Delete</span>
                                                ❌
                                            </button>
                                        </td>
                                    </tr>
                                </tbody>
                                <tfoot>
                                    <tr class="bg-gray-50">
                                        <td colspan="4"
                                            class="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                                            Untenanted Cost
                                        </td>
                                        <td
                                            class="px-6 py-4 whitespace-nowrap text-sm text-right text-gray-900 font-semibold">
                                            {{ money(result.vacant) }}
                                        </td>
                                        <td></td>
                                    </tr>
                                    <tr class="bg-teal-50">
                                        <td colspan="4"
                                            class="px-6 py-4 whitespace-nowrap text-sm font-medium text-teal-800">
                                            Total
                                        </td>
                                        <td
                                            class="px-6 py-4 whitespace-nowrap text-sm text-right text-teal-800 font-bold">
                                            {{ money(result.cents) }}
                                        </td>
                                        <td></td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                        <div class="mt-4">
                            <button @click="participants.push(newPeriod())"
                                class="inline-flex items-center px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-teal-500">
                                Add Another Participant
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </main>
    </LayoutComponent>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import LayoutComponent from '@/features/everhomes/components/layouts/LayoutComponent.vue'
import ToolBannerComponent from '@/features/everhomes/components/ui/ToolBannerComponent.vue'
import SmartInput from '@/features/everhomes/components/ui/SmartInput.vue'
import { trackEverhomesToolUsage } from '@/features/everhomes/utils/toolUsage'
import { waterBill } from '@/features/everhomes/utils/waterBill'

const billCost = ref('')
const billStartDate = ref('')
const billEndDate = ref('')
const activeTab = ref('easy')
const participantCount = ref(1)
const newPeriod = () => ({ start: null, end: null, stillActive: false })
const easy = ref(newPeriod())
const participants = ref([newPeriod()])
const money = cents => cents == null ? '—' : '$' + (cents / 100).toFixed(2)

// Unedited fields follow the bill. Preserve explicitly entered dates for review.
function period(p) {
    return { start: p.start ?? billStartDate.value, end: p.end ?? billEndDate.value, stillActive: p.stillActive }
}
function resetDates() {
    const rows = activeTab.value === 'easy' ? [easy.value] : participants.value
    for (const row of rows) row.start = row.end = null
}
function removeParticipant(index) {
    participants.value.splice(index, 1)
    if (!participants.value.length) participants.value.push(newPeriod())
}
const result = computed(() => waterBill({
    amount: billCost.value, start: billStartDate.value, end: billEndDate.value,
    count: activeTab.value === 'easy' ? participantCount.value : null,
    periods: activeTab.value === 'easy' ? [period(easy.value)] : participants.value.map(period),
}))
watch(result, value => {
    if (value.cents) {
        void trackEverhomesToolUsage({
            toolId: 'water-bills',
            action: 'calculation_completed',
            variant: activeTab.value,
        })
    }
})
</script>
