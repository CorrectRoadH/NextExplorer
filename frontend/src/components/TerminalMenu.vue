<script setup lang="ts">
import SidebarSectionHeading from './SidebarSectionHeading.vue';
import { computed, ref } from 'vue';
import { CommandLineIcon } from '@heroicons/vue/24/outline';
import { useI18n } from 'vue-i18n';
import { useTerminalStore } from '@/stores/terminal';
import { useAuthStore } from '@/stores/auth';
import { useFileStore } from '@/stores/fileStore';
import { useRoute } from 'vue-router';

const terminalStore = useTerminalStore();
const { toggle, isOpen } = terminalStore;
const fileStore = useFileStore();
const route = useRoute();

const auth = useAuthStore();
const isAdmin = computed(
  () => Array.isArray(auth.currentUser?.roles) && auth.currentUser.roles.includes('admin')
);

const { t } = useI18n();

const open = ref(true);
const terminalPath = computed(() => (route.name === 'HomeView' ? '' : fileStore.currentPath || ''));

const toggleTerminal = () => {
  toggle(terminalPath.value);
};
</script>

<template>
  <div v-if="isAdmin">
    <SidebarSectionHeading v-model="open" :title="t('terminal.menuHeading')" />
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
          <button
            @click="toggleTerminal"
            :class="[
              'cursor-pointer flex w-full items-center gap-3 my-3 rounded-lg transition-colors duration-200 text-sm',
              isOpen ? 'dark:text-white' : 'dark:text-neutral-300/90',
            ]"
          >
            <CommandLineIcon class="ml-2 h-5" /> {{ t('terminal.menuOpen') }}
          </button>
        </div>
      </transition>
    </div>
  </div>
</template>
