<!-- src/components/notes/NotesPage.vue -->
<template>
    <div class="flex h-screen bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100">
        <div v-if="issue" role="alert" class="fixed top-3 inset-x-3 mx-auto z-50 max-w-lg rounded-lg bg-red-950 p-3 text-white">
            {{ issue }}
            <button v-if="pending" class="underline" @click="saveNote">Retry save</button>
            <button v-else class="underline" @click="issue = ''">Dismiss</button>
        </div>
        <!-- MAIN LAYOUT CONTAINER -->
        <div class="flex flex-1 h-full min-w-0">
            <!-- Sidebar (desktop) -->
            <Sidebar :is-sidebar-open="isSidebarOpen" :force-visible="false" :grouped-notes="groupedNotes"
                :selected-note-id="selectedNoteId" :action-menu-open-id="actionMenuOpenId"
                :renaming-note-id="renamingNoteId" :user-name="userName" :account-type="accountType"
                :format-date="formatDate" :format-date-short="formatDateShort" @toggle-sidebar="toggleSidebar"
                @create-note="handleCreateNote" @select-note="handleSelectNote" @open-menu="handleOpenMenu"
                @close-menu="handleCloseMenu" @start-rename="handleStartRename" @confirm-rename="handleConfirmRename"
                @cancel-rename="handleCancelRename" @delete-note="handleDeleteNote" />

            <!-- Notes main area -->
            <Notes class="flex-1 min-w-0 flex flex-col h-full" ref="notesRef" :selected-note="selectedNote"
                :is-dark-mode="isDarkMode" :format-time="formatTime" :is-saving="!!pending && !issue"
                @toggle-theme="toggleTheme" @toggle-sidebar="toggleSidebar"
                @update-note="editNote" />
        </div>

        <!-- BACKDROP OVERLAY (for mobile sidebar) -->
        <div :class="[
            'fixed inset-0 z-40 backdrop-blur-sm transition-opacity duration-300 lg:hidden',
            isSidebarOpen ? 'bg-black/40 opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        ]" @click="toggleSidebar" />

        <!-- MOBILE SIDEBAR SLIDE-IN -->
        <transition name="slide">
            <div v-if="isSidebarOpen"
                class="fixed top-0 left-0 bottom-0 w-80 bg-zinc-900 z-50 shadow-lg overflow-y-auto lg:hidden">
                <Sidebar :is-sidebar-open="true" :force-visible="true" :grouped-notes="groupedNotes"
                    :selected-note-id="selectedNoteId" :action-menu-open-id="actionMenuOpenId"
                    :renaming-note-id="renamingNoteId" :user-name="userName" :account-type="accountType"
                    :format-date="formatDate" :format-date-short="formatDateShort" @toggle-sidebar="toggleSidebar"
                    @create-note="handleCreateNote" @open-menu="handleOpenMenu" @close-menu="handleCloseMenu"
                    @start-rename="handleStartRename" @confirm-rename="handleConfirmRename"
                    @cancel-rename="handleCancelRename" @delete-note="handleDeleteNote" @select-note="handleSelectNote" />
            </div>
        </transition>
    </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { useMainStore } from '@/shared/stores/useMainStore'
import { useNotesStore } from '@/features/personal/stores/useNotesStore'
import Sidebar from '@/features/personal/components/notes/layouts/Sidebar.vue'
import Notes from '@/features/personal/components/notes/layouts/Notes.vue'

// --- STORES & REFS ---
const mainStore = useMainStore()
const notesStore = useNotesStore()

const isSidebarOpen = ref(true)
const isDarkMode = ref(false)

const selectedNoteId = ref(null)
const pending = ref(null)

const actionMenuOpenId = ref(null)
const renamingNoteId = ref(null)

const notesRef = ref(null)

// --- COMPUTED PROPERTIES ---
const userName = computed(() => {
    const profile = notesStore.userProfile
    return profile?.displayName || mainStore.user?.userName || mainStore.user?.email || 'Guest User'
})

const accountType = computed(() => {
    const profile = notesStore.userProfile
    return profile?.accountType || 'Free Account'
})

const groupedNotes = computed(() => {
    const allNotes = notesStore.activeNotes || []
    const groups = {}

    allNotes.forEach(note => {
        // Convert Firestore Timestamp or string to Date
        let dateObj = null
        if (note.updatedAt?.toDate) {
            dateObj = note.updatedAt.toDate()
        } else if (note.updatedAt instanceof Date) {
            dateObj = new Date(note.updatedAt)
        } else {
            dateObj = new Date(note.updatedAt || Date.now())
        }

        dateObj.setHours(0, 0, 0, 0)
        const dateKey = dateObj.toISOString()
        if (!Array.isArray(groups[dateKey])) {
            groups[dateKey] = []
        }
        groups[dateKey].push({
            id: note.id,
            title: note.title,
            raw: note,
        })
    })

    // Sort groups by date descending
    const sortedKeys = Object.keys(groups).sort((a, b) => new Date(b) - new Date(a))
    const sortedGroups = {}
    sortedKeys.forEach(key => {
        groups[key].sort((a, b) => {
            const aTime = a.raw.updatedAt?.toDate?.().getTime?.() || new Date(a.raw.updatedAt || 0).getTime()
            const bTime = b.raw.updatedAt?.toDate?.().getTime?.() || new Date(b.raw.updatedAt || 0).getTime()
            return bTime - aTime
        })
        sortedGroups[key] = groups[key]
    })

    return sortedGroups
})

const selectedNote = computed(() => {
    if (!selectedNoteId.value) return null
    const note = notesStore.activeNotes.find(n => n.id === selectedNoteId.value)
    if (!note) return null
    return pending.value?.id === note.id ? { ...note, ...pending.value } : note
})

// --- DATE / TIME FORMATTERS (pass down to Sidebar & Notes) ---
const asDate = (val) => {
    if (!val) return null
    if (typeof val.toDate === 'function') return val.toDate()
    if (val instanceof Date) return val
    const d = new Date(val)
    return isNaN(d.getTime()) ? null : d
}

const formatDate = (dateInput) => {
    const date = asDate(dateInput)
    if (!date) return 'Invalid Date'

    const today = new Date()
    const yesterday = new Date()
    yesterday.setDate(today.getDate() - 1)

    if (date.toDateString() === today.toDateString()) return 'Today'
    if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
    return date.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
}

const formatDateShort = (dateInput) => {
    const date = asDate(dateInput)
    if (!date) return ''
    const today = new Date()
    const yesterday = new Date()
    yesterday.setDate(today.getDate() - 1)

    if (date.toDateString() === today.toDateString()) return 'Today'
    if (date.toDateString() === yesterday.toDateString()) return 'Yst'
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

const formatTime = (timeInput) => {
    const date = asDate(timeInput)
    if (!date) return ''
    return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
}

// --- METHODS ---
// Toggle sidebar open/close (desktop + mobile)
const toggleSidebar = () => {
    isSidebarOpen.value = !isSidebarOpen.value
}

// Toggle dark/light theme
const toggleTheme = () => {
    isDarkMode.value = !isDarkMode.value
    if (isDarkMode.value) {
        document.documentElement.classList.add('dark')
    } else {
        document.documentElement.classList.remove('dark')
    }
}

// User edits are bound to the note that produced them. Hydration and remote
// snapshots never schedule writes.
const creating = ref(false)
const issue = ref('')
let timer
let writing
function editNote(change) {
    if (change.id !== selectedNoteId.value) return
    pending.value = { ...pending.value, ...change }
    clearTimeout(timer)
    timer = setTimeout(saveNote, 400)
}

async function saveNote() {
    clearTimeout(timer)
    if (writing) return writing
    if (!pending.value) return true
    issue.value = ''
    writing = writePendingEdits()
    try {
        return await writing
    } finally {
        writing = null
    }
}

async function writePendingEdits() {
    try {
        while (pending.value) {
            const draft = pending.value
            const { id, ...changes } = draft
            await notesStore.updateNote(mainStore.user.uid, id, changes)
            if (draft === pending.value) pending.value = null
        }
        return true
    } catch {
        issue.value = 'Your changes haven’t been saved. Keep this note open and retry.'
        return false
    }
}

function warnUnsaved(event) {
    event.preventDefault()
    event.returnValue = true
}
watch(() => !!pending.value, (dirty, _, cleanup) => {
    if (!dirty) return
    window.addEventListener('beforeunload', warnUnsaved)
    cleanup(() => window.removeEventListener('beforeunload', warnUnsaved))
})
onBeforeRouteLeave(() => !mainStore.user || saveNote())

function showNote(id) {
    selectedNoteId.value = id
    actionMenuOpenId.value = renamingNoteId.value = null
    if (window.matchMedia('(max-width: 1023px)').matches) isSidebarOpen.value = false
    nextTick(() => notesRef.value?.focusEditor())
}
async function handleCreateNote() {
    if (creating.value || !mainStore.user) return
    creating.value = true
    try {
        if (!await saveNote()) return
        issue.value = ''
        const id = await notesStore.createNote(mainStore.user.uid)
        if (await saveNote()) showNote(id)
    } catch {
        issue.value = 'Couldn’t create a note. Check your connection and try again.'
    } finally {
        creating.value = false
    }
}
async function handleSelectNote(note) {
    if (note?.id && await saveNote()) showNote(note.id)
}

// Open the “…” menu for a specific note
const handleOpenMenu = (noteId) => {
    actionMenuOpenId.value = noteId
    renamingNoteId.value = null
}

// Close any open action menu
const handleCloseMenu = () => {
    actionMenuOpenId.value = null
}

// Start renaming a note
const handleStartRename = (note) => {
    renamingNoteId.value = note.id
    actionMenuOpenId.value = null
}

// Confirm rename
const handleConfirmRename = async (note, newName) => {
    if (!await saveNote()) return
    const trimmed = newName.trim()
    if (trimmed && note?.id && mainStore.user?.uid) {
        try {
            await notesStore.renameNote(mainStore.user.uid, note.id, trimmed)
        } catch (err) {
            issue.value = 'Couldn’t rename this note. Try again.'
        }
    }
    renamingNoteId.value = null
}

// Cancel renaming
const handleCancelRename = () => {
    renamingNoteId.value = null
}

// Delete a note
const handleDeleteNote = async (note) => {
    if (note?.id && mainStore.user?.uid) {
        try {
            if (!await saveNote()) return
            await notesStore.deleteNote(mainStore.user.uid, note.id)
            if (selectedNoteId.value === note.id) {
                selectedNoteId.value = null
            }
        } catch (err) {
            issue.value = 'Couldn’t delete this note. Try again.'
        }
    }
    actionMenuOpenId.value = null
}

watch(selectedNoteId, (id, previous) => {
    if (previous) notesStore.unsubscribeFromNote(previous)
    if (id && mainStore.user) notesStore.subscribeToNoteContent(mainStore.user.uid, id)
})

onMounted(async () => {
    try {
        const uid = mainStore.user.uid
        await Promise.all([notesStore.loadUserProfile(uid), notesStore.loadNotes(uid)])
        if (!selectedNoteId.value) selectedNoteId.value = notesStore.activeNotes[0]?.id ?? null
    } catch {
        issue.value = 'Couldn’t load your notes. Check your connection and reload this page.'
    }
    // Detect system dark‐mode preference
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        isDarkMode.value = true
        document.documentElement.classList.add('dark')
    }
})

onUnmounted(() => {
    clearTimeout(timer)
    notesStore.unsubscribeAll()
})
</script>

<style scoped>
body {
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

/* BACKDROP FADE */
.fade-enter-active,
.fade-leave-active {
    transition: opacity 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
    opacity: 0;
}

/* SIDEBAR SLIDE-IN */
.slide-enter-active,
.slide-leave-active {
    transition: transform 0.3s ease;
}

.slide-enter-from {
    transform: translateX(-100%);
}

.slide-leave-to {
    transform: translateX(-100%);
}
</style>