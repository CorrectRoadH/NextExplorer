<script setup lang="ts">
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { requestJson } from '@/api/http';
import ModalDialog from './ModalDialog.vue';

type Result = { text: string; password?: boolean; choices?: { value: string; label: string }[] };
const { t } = useI18n();
const action = ref<{ id: string; label: string; paths: string[] } | null>(null);
const answer = ref('');
const result = ref<Result | null>(null);
let generation = 0;
const field = ref<HTMLInputElement | HTMLSelectElement | null>(null);
const dismiss = ref<HTMLButtonElement | null>(null);
watch(result, () => (field.value ?? dismiss.value)?.focus(), { flush: 'post' });
function close() {
  generation++;
  answer.value = '';
  action.value = null;
  result.value = null;
}
async function submit() {
  if (!action.value) return;
  const current = ++generation;
  const body = JSON.stringify({ paths: action.value.paths, input: answer.value });
  answer.value = '';
  result.value = null;
  try {
    const response = await requestJson('/api/plugins/' + action.value.id, { method: 'POST', body });
    if (current === generation) result.value = response;
  } catch {
    if (current === generation) close();
  }
}
function open(id: string, label: string, paths: string[]) {
  action.value = { id, label, paths };
  return submit();
}
defineExpose({ open });
</script>
<template>
  <ModalDialog :model-value="!!action" @update:model-value="close">
    <template #title>{{ action?.label }}</template>
    <form @submit.prevent="answer && submit()">
      <p
        class="max-h-[45vh] overflow-auto whitespace-pre-wrap break-all text-sm"
        id="plugin-message"
        aria-live="polite"
      >
        {{ result?.text ?? t('common.loadingEllipsis') }}
      </p>
      <input
        v-if="result?.password"
        v-model="answer"
        ref="field"
        type="password"
        required
        autocomplete="off"
        aria-labelledby="plugin-message"
        class="mt-4 w-full rounded border p-2 dark:bg-zinc-800"
      />
      <select
        v-else-if="result?.choices?.length"
        v-model="answer"
        ref="field"
        required
        aria-labelledby="plugin-message"
        class="mt-4 w-full rounded border p-2 dark:bg-zinc-800"
      >
        <option disabled value="">…</option>
        <option v-for="option in result.choices" :key="option.value" :value="option.value">
          {{ option.label }}
        </option>
      </select>
      <div class="mt-6 flex justify-end gap-3">
        <button ref="dismiss" type="button" class="rounded border px-4 py-2" @click="close">
          {{ t('common.close') }}
        </button>
        <button
          v-if="result?.password || result?.choices?.length"
          type="submit"
          class="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
          :disabled="!answer"
        >
          {{ t('common.ok', 'OK') }}
        </button>
      </div>
    </form>
  </ModalDialog>
</template>
