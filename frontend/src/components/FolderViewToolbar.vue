<script setup lang="ts">
import { computed, ref } from 'vue';
import NavButtons from '@/components/NavButtons.vue';
import BreadCrumb from '@/components/BreadCrumb.vue';
import MenuItemInfo from '@/components/MenuItemInfo.vue';
import MenuSortBy from '@/components/MenuSortBy.vue';
import ViewMode from '@/components/ViewMode.vue';
import PhotoSizeControl from '@/components/PhotoSizeControl.vue';
import NotificationBell from '@/components/NotificationBell.vue';
import SearchBar from '@/components/SearchBar.vue';
import MenuShare from '@/components/MenuShare.vue';
import CreateNew from '@/components/CreateNew.vue';
import { useFileActions } from '@/composables/fileActions';
import { useSettingsStore } from '@/stores/settings';
import { useAuthStore } from '@/stores/auth';
import { useFileStore } from '@/stores/fileStore';
import { useRoute, useRouter } from 'vue-router';
import { ArrowDownTrayIcon, ArrowPathIcon, Bars3Icon, HomeIcon } from '@heroicons/vue/24/outline';
import { useInputMode } from '@/composables/useInputMode';
import InlineQuickActions from '@/components/InlineQuickActions.vue';

const settings = useSettingsStore();
const auth = useAuthStore();
const fileStore = useFileStore();
const route = useRoute();
const router = useRouter();
const { isTouchDevice } = useInputMode();
const actions = useFileActions();

defineEmits(['toggle-sidebar']);

// Check if we're at the volumes home view (no path selected)
const isVolumesView = computed(() => {
  const p = route.params.path;
  const s = Array.isArray(p) ? p.join('/') : p || '';
  return !s || s.trim() === '';
});

// Check if user can upload/create (based on backend permissions)
const canCreate = computed(() => {
  // Always hide on volumes view
  if (isVolumesView.value) return false;

  const currentPathData = fileStore.currentPathData;

  // If access metadata is available, honor it for everyone (including authenticated users on shares).
  if (currentPathData && typeof currentPathData === 'object') {
    const canCreateFolder = currentPathData?.canCreateFolder ?? true;
    const canCreateFile = currentPathData?.canCreateFile ?? true;
    const canUpload = currentPathData?.canUpload ?? true;
    return Boolean(canCreateFolder || canCreateFile || canUpload);
  }

  // Backward compat: if backend doesn't send access metadata, fail open for authenticated users.
  if (auth.isAuthenticated && !auth.isGuest) return true;

  // Guests should only see create/upload actions when explicitly allowed.
  return false;
});

const goHome = async () => {
  await router.push('/browse/');
};

const currentFolderPath = computed(() => {
  const p = route.params.path;
  return Array.isArray(p) ? p.join('/') : p || '';
});

// Drives lazy rendering of the folder quick-actions (only while hovered).
const crumbHover = ref(false);

// Refresh: re-fetch the current folder listing (spins the icon while loading).
const refreshing = ref(false);
const refreshFolder = async () => {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    await fileStore.fetchPathItems(currentFolderPath.value);
  } finally {
    refreshing.value = false;
  }
};

const toggleSelectionMode = () => {
  fileStore.toggleSelectionMode({ clearOnDisable: true });
};

const downloadCurrentFolder = () => {
  actions.runDownloadCurrentFolder();
};
</script>

<template>
  <div
    class="sticky top-0 z-40 shrink-0 border-b border-zinc-200 bg-white px-2 py-1 sm:px-5 dark:border-white/10 dark:bg-[#1c1d21]"
  >
    <div class="flex min-h-9 max-sm:flex-wrap items-center">
      <button
        type="button"
        class="-ml-1 sm:mr-1.5 rounded-md p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-700 lg:hidden"
        :aria-label="$t('browser.openSidebar')"
        @click="$emit('toggle-sidebar')"
      >
        <Bars3Icon class="h-6 w-6" />
      </button>

      <CreateNew v-if="canCreate" class="sm:mr-3" />

      <div
        class="flex min-w-0 sm:flex-1 items-center max-sm:order-2 max-sm:basis-full max-sm:bg-zinc-100 max-sm:dark:bg-zinc-800 max-sm:p-1 max-sm:my-1 max-sm:rounded-xl"
      >
        <button
          v-if="!isVolumesView"
          type="button"
          class="p-1.5 rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-700 md:hidden"
          :aria-label="$t('nav.home')"
          :title="$t('nav.home')"
          @click="goHome"
        >
          <HomeIcon class="h-5 w-5" />
        </button>
        <button
          v-if="!isVolumesView"
          type="button"
          class="shrink-0 mr-1 p-1.5 rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-700 dark:active:bg-neutral-600"
          :title="$t('nav.refresh')"
          :aria-label="$t('nav.refresh')"
          @click="refreshFolder"
        >
          <ArrowPathIcon class="h-5 w-5" :class="{ 'animate-spin': refreshing }" />
        </button>
        <NavButtons />
        <div
          class="group/crumb flex min-w-0 items-center overflow-hidden mr-auto"
          @mouseenter="crumbHover = true"
          @mouseleave="crumbHover = false"
        >
          <BreadCrumb class="ml-2 min-w-0 text-sm font-semibold" />
          <InlineQuickActions v-if="!isVolumesView" folder :active="crumbHover" class="ml-1" />
        </div>
        <button
          v-if="isTouchDevice && !isVolumesView"
          type="button"
          class="ml-2 shrink-0 rounded-md px-3 py-1.5 text-sm font-medium transition-colors"
          :class="
            fileStore.selectionMode
              ? 'bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600'
              : 'bg-white text-neutral-700 hover:bg-neutral-100 dark:bg-neutral-900/40 dark:text-neutral-200 dark:hover:bg-neutral-800'
          "
          @click="toggleSelectionMode"
        >
          {{ fileStore.selectionMode ? $t('common.done') : $t('common.select') }}
        </button>
      </div>

      <div class="flex items-center ml-auto">
        <template v-if="!isVolumesView">
          <button
            v-if="actions.canDownloadCurrentFolder.value"
            type="button"
            class="p-[6px] rounded-md transition-colors hover:bg-[rgb(239,239,240)] active:bg-zinc-200 dark:hover:bg-zinc-700 dark:active:bg-zinc-600"
            :title="$t('actions.downloadFolder')"
            :aria-label="$t('actions.downloadFolder')"
            @click="downloadCurrentFolder"
          >
            <ArrowDownTrayIcon class="w-5" />
          </button>
          <MenuItemInfo class="ml-auto" />
          <MenuShare />
          <div class="max-sm:hidden h-5 w-px mx-1 md:mx-2 bg-zinc-200 dark:bg-white/15"></div>
          <MenuSortBy />
          <div class="max-sm:hidden h-5 w-px mx-1 md:mx-2 bg-zinc-200 dark:bg-white/15"></div>
          <ViewMode />
          <PhotoSizeControl v-if="settings.view === 'photos'" />
          <div class="max-md:hidden h-5 w-px mx-1 md:mx-2 bg-zinc-200 dark:bg-white/15"></div>
        </template>
        <NotificationBell />
        <SearchBar />
      </div>
    </div>
  </div>
</template>
