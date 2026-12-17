<!-- src/components/personal/notes/main/NoteMain.vue -->
<template>
    <div class="flex-1 flex flex-col overflow-hidden">
        <!-- If no note is selected, show a placeholder -->
        <div v-if="!currentNote" class="flex-1 flex items-center justify-center text-gray-500 italic">
            Select (or create) a note to begin.
        </div>

        <!-- Once currentNote is defined, render title/input and editor/preview -->
        <div v-else class="flex-1 flex flex-col">
            <!-- Title Bar -->
            <div class="flex items-center justify-between px-4 py-2 border-b border-zinc-700 bg-zinc-900">
                <input :value="currentNote.title" aria-label="Note title"
                    @input="$emit('update-note', {id: currentNote.id, title: $event.target.value})"
                    @blur="normaliseTitle"
                    class="text-lg font-semibold bg-transparent text-white outline-none w-full"
                    placeholder="Untitled Note" />
                <span v-if="isSaving" role="status" class="text-sm text-zinc-300">Saving…</span>
            </div>

            <!-- Editor + Preview -->
            <div class="flex-1 flex overflow-hidden">
                <!-- Markdown Editor -->
                <textarea ref="textareaRef" :value="currentNote.content" aria-label="Note content"
                    @input="$emit('update-note', {id: currentNote.id, content: $event.target.value})"
                    class="w-full md:w-1/2 p-4 bg-zinc-950 text-zinc-100 border-r border-zinc-800 resize-none outline-none"
                    placeholder="Write your markdown here..."></textarea>

                <!-- Live Preview -->
                <div class="hidden md:block w-1/2 p-4 overflow-auto prose prose-invert bg-zinc-900 text-white"
                    v-html="renderedMarkdown"></div>
            </div>
        </div>
    </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import MarkdownIt from 'markdown-it'

const props = defineProps({ selectedNote: Object, isSaving: Boolean })
const emit = defineEmits(['update-note'])
const md = new MarkdownIt({ breaks: true })
const currentNote = computed(() => props.selectedNote)
const renderedMarkdown = computed(() => md.render(currentNote.value?.content ?? ''))
function normaliseTitle(event) {
    if (!event.target.value.trim()) emit('update-note', { id: currentNote.value.id, title: 'Untitled Note' })
}

const textareaRef = ref(null)
function focusEditor() {
    textareaRef.value?.focus()
}
defineExpose({ focusEditor })
</script>

<style scoped>
textarea::-webkit-scrollbar {
    width: 6px;
}

textarea::-webkit-scrollbar-thumb {
    background-color: #555;
    border-radius: 4px;
}
</style>