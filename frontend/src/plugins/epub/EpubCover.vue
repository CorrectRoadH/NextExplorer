<script setup lang="ts">
import { computed } from 'vue';
import { useFileStore } from '@/stores/fileStore';
import FileIcon from '@/icons/FileIcon.vue';

const props = defineProps({ item: { type: Object, required: true } });
const files = useFileStore();
// The preview manager copies the item. Follow the listing while its cover loads.
const book = computed(
  () =>
    files.getCurrentPathItems.find(
      (entry) => entry.path === props.item.path && entry.name === props.item.name
    ) ?? props.item
);
</script>

<template>
  <div class="grid place-items-center">
    <FileIcon :item="book" class="w-[min(85vw,75vh,32rem)]" />
  </div>
</template>
