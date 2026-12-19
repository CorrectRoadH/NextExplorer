<script setup lang="ts">
import { ChevronDownIcon } from '@heroicons/vue/24/outline';
import { useI18n } from 'vue-i18n';

defineProps<{ title: string; showActions?: boolean }>();
const expanded = defineModel<boolean>({ required: true });
const { t } = useI18n();
</script>

<template>
  <h4
    class="section-heading flex min-h-9 items-center justify-between gap-1 px-2 pt-3 text-xs font-semibold text-zinc-500 dark:text-zinc-400"
  >
    <span class="truncate" :title="title">{{ title }}</span>
    <span
      class="section-actions flex shrink-0 items-center gap-1"
      :class="{ persistent: showActions || !expanded }"
    >
      <slot />
      <button
        type="button"
        :aria-expanded="expanded"
        :aria-label="t('common.toggleSection') + ' · ' + title"
        class="grid size-6 place-items-center rounded-md hover:bg-zinc-500/10 focus-visible:ring-2 focus-visible:ring-blue-500"
        @click="expanded = !expanded"
      >
        <ChevronDownIcon
          class="size-4 transition-transform motion-reduce:transition-none"
          :class="{ '-rotate-90': !expanded }"
        />
      </button>
    </span>
  </h4>
</template>

<style scoped>
/* Reserve the same action area for mouse, keyboard and touch. */
@media (hover: hover) and (pointer: fine) {
  .section-heading:not(:hover):not(:focus-within) .section-actions:not(.persistent) {
    opacity: 0;
    pointer-events: none;
  }
}
</style>
