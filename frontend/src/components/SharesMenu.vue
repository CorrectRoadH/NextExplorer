<script setup lang="ts">
import SidebarSectionHeading from './SidebarSectionHeading.vue';
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { ShareIcon } from '@heroicons/vue/24/outline';

const { t } = useI18n();
const open = ref(true);
const route = useRoute();
const router = useRouter();

const isSharedWithMeActive = computed(() => route.name === 'SharedWithMe');
const isSharedByMeActive = computed(() => route.name === 'SharedByMe');

const handleOpenSharedWithMe = () => {
  router.push({ name: 'SharedWithMe' });
};

const handleOpenSharedByMe = () => {
  router.push({ name: 'SharedByMe' });
};
</script>

<template>
  <div>
    <SidebarSectionHeading v-model="open" :title="t('common.shares')" />
    <div class="overflow-hidden">
      <transition
        enter-active-class="transition-all duration-500"
        leave-active-class="transition-all duration-500"
        enter-from-class="-mt-[100%]"
        enter-to-class="mt-0"
        leave-from-class="mt-0"
        leave-to-class="-mt-[100%]"
      >
        <div v-if="open" class="overflow-hidden">
          <div class="my-0.5">
            <button
              type="button"
              @click="handleOpenSharedWithMe"
              class="cursor-pointer flex w-full items-center gap-3 px-2 py-2 hover:bg-zinc-200/60 dark:hover:bg-white/5 rounded-lg text-sm truncate"
              :class="[
                isSharedWithMeActive
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-400/15 dark:text-blue-200'
                  : 'text-neutral-950 dark:text-neutral-300/90',
              ]"
            >
              <ShareIcon class="h-5 shrink-0" />
              <span class="truncate">{{ t('share.sharedWithMe') }}</span>
            </button>
          </div>
          <div class="my-0.5">
            <button
              type="button"
              @click="handleOpenSharedByMe"
              class="cursor-pointer flex w-full items-center gap-3 px-2 py-2 hover:bg-zinc-200/60 dark:hover:bg-white/5 rounded-lg text-sm truncate"
              :class="[
                isSharedByMeActive
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-400/15 dark:text-blue-200'
                  : 'text-neutral-950 dark:text-neutral-300/90',
              ]"
            >
              <ShareIcon class="h-5 shrink-0" />
              <span class="truncate">{{ t('share.sharedByMe') }}</span>
            </button>
          </div>
        </div>
      </transition>
    </div>
  </div>
</template>
