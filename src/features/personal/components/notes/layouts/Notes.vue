<template>
  <div class="flex-1 flex flex-col">
    <NoteHeader
      :selected-note="selectedNote"
      :is-dark-mode="isDarkMode"
      :formatted-time="formatTime"
      @toggle-theme="$emit('toggle-theme')"
      @toggle-sidebar="$emit('toggle-sidebar')"
    />

    <NoteMain
      ref="noteMainRef"
      :selected-note="selectedNote"
      :is-saving="isSaving"
      @update-note="$emit('update-note', $event)"
    />
  </div>
</template>

<script setup>
import { ref } from "vue";
import NoteHeader from "../main/NoteHeader.vue";
import NoteMain from "../main/NoteMain.vue";

const props = defineProps({
  selectedNote: Object,
  isDarkMode: Boolean,
  formatTime: Function,
  isSaving: Boolean,
});

defineEmits([
  "toggle-theme",
  "toggle-sidebar",
  "update-note",
]);

const noteMainRef = ref(null);

const focusEditor = () => {
  noteMainRef.value?.focusEditor();
};

defineExpose({
  focusEditor,
});
</script>
