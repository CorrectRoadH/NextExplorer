<script setup lang="ts">
import SidebarSectionHeading from './SidebarSectionHeading.vue';
import { ServerIcon } from '@heroicons/vue/24/outline';
import { ref, onMounted, computed } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useNavigation } from '@/composables/navigation';
import { useFeaturesStore } from '@/stores/features';
import { useVolumeUsageStore } from '@/stores/volumeUsage';
import { FolderIcon } from '@heroicons/vue/24/outline';
import VolumeUsageBar from '@/components/VolumeUsageBar.vue';
import ReadOnlyMark from '@/components/ReadOnlyMark.vue';

import { CloudIcon } from '@heroicons/vue/24/outline';
import { usePluginPages } from '@/plugins/settings';
const navigation = usePluginPages();
const locations = computed(() => navigation?.active.value.filter((page) => page.location) ?? []);
const { t } = useI18n();
const { openItem, openBreadcrumb } = useNavigation();
const route = useRoute();
const featuresStore = useFeaturesStore();
const volumeUsageStore = useVolumeUsageStore();
const volumes = computed(() => volumeUsageStore.volumes);
const usage = computed(() => volumeUsageStore.usage);
const showVolumeUsage = computed(() => featuresStore.volumeUsageEnabled);

onMounted(async () => {
  try {
    await featuresStore.ensureLoaded();
    await volumeUsageStore.loadVolumes();
  } catch (error) {
    console.error('Failed to load volumes', error);
  }
});

const open = ref(true);
const currentPath = computed(() => {
  const path = route.params.path;
  if (Array.isArray(path)) {
    return path.join('/');
  }
  return typeof path === 'string' ? path : '';
});

const activeVolumeName = computed(() => {
  const path = currentPath.value.trim();
  if (!path) {
    return '';
  }
  const segments = path.split('/').filter(Boolean);
  return segments[0] || '';
});

const isActiveVolume = (volumeName = '') => {
  if (typeof volumeName !== 'string') {
    return false;
  }
  return volumeName === activeVolumeName.value;
};

const openPersonal = () => {
  openBreadcrumb('personal');
};
</script>

<template>
  <div>
    <div v-if="featuresStore.personalEnabled">
      <h4 class="px-2 pb-1 pt-4 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
        {{ $t('drives.personal') }}
      </h4>
      <button
        @click="openPersonal"
        :class="[
          'cursor-pointer flex w-full items-center gap-3 my-0.5 px-2 py-2 hover:bg-zinc-200/60 dark:hover:bg-white/5 rounded-lg transition-colors duration-200 text-sm',
          isActiveVolume('personal') ? 'dark:text-white' : 'dark:text-neutral-300/90',
        ]"
      >
        <FolderIcon class="h-[1.38rem]" /> {{ $t('drives.myfiles') }}
      </button>
    </div>

    <SidebarSectionHeading v-model="open" :title="t('titles.locations')" />
    <div class="overflow-hidden">
      <transition
        enter-active-class="transition-[max-height,opacity] duration-300 ease-out"
        leave-active-class="transition-[max-height,opacity] duration-200 ease-in"
        enter-from-class="max-h-0 opacity-0"
        enter-to-class="max-h-96 opacity-100"
        leave-from-class="max-h-96 opacity-100"
        leave-to-class="max-h-0 opacity-0"
      >
        <div v-if="open" class="overflow-hidden">
          <button
            v-for="volume in volumes"
            :key="volume.name"
            @click="openItem(volume)"
            :class="[
              'cursor-pointer flex w-full gap-3 my-0.5 px-2 py-2 hover:bg-zinc-200/60 dark:hover:bg-white/5 rounded-lg text-left transition-colors duration-200 text-sm',
              showVolumeUsage ? 'items-start' : 'items-center',
              isActiveVolume(volume.name)
                ? 'bg-blue-50 font-medium text-blue-700 dark:bg-blue-400/15 dark:text-blue-200'
                : 'dark:text-neutral-300/90',
            ]"
          >
            <ServerIcon
              :class="showVolumeUsage ? 'self-center h-5 shrink-0' : 'h-[1.38rem] shrink-0'"
            />
            <div
              :class="
                showVolumeUsage
                  ? 'flex min-w-0 flex-1 flex-col justify-between gap-1'
                  : 'min-w-0 flex-1'
              "
            >
              <span
                :class="
                  showVolumeUsage
                    ? 'flex w-full min-w-0 items-center gap-1.5 !text-left leading-none'
                    : 'flex min-w-0 items-center gap-1.5'
                "
                style="text-align: left"
              >
                <span class="min-w-0 truncate">{{ volume.name }}</span>
                <ReadOnlyMark :reason="volume.readOnly" />
              </span>
              <VolumeUsageBar
                v-if="showVolumeUsage"
                :usage="usage[volume.path]"
                :loading="volumeUsageStore.isLoadingUsage"
                compact
                class="w-full"
              />
            </div>
          </button>
          <RouterLink
            v-for="page in locations"
            :key="page.id"
            :to="'/settings/plugins/' + page.id"
            class="my-0.5 flex items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-zinc-200/60 dark:hover:bg-white/5"
            active-class="bg-blue-500/10 text-blue-500"
          >
            <CloudIcon class="size-5 shrink-0" />
            <span class="min-w-0 truncate"
              >{{ navigation.labels.value[page.id] || page.title }}
              <small v-if="navigation.labels.value[page.id]" class="block text-zinc-500">{{
                page.title
              }}</small>
            </span>
          </RouterLink>
        </div>
      </transition>
    </div>
  </div>
</template>
