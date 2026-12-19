<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { usePluginPages } from './index';
const route = useRoute();
const { active, labels, loading } = usePluginPages();
const { t, locale } = useI18n();
const page = computed(() => active.value.find((item) => item.id === route.params.pluginId));
</script>
<template>
  <section class="max-w-3xl text-sm text-zinc-900 dark:text-zinc-100">
    <RouterLink class="text-blue-500" to="/settings/plugins"
      >← {{ t('settings.categories.plugins') }}</RouterLink
    >
    <component
      v-if="page"
      :is="page.component"
      :key="page.id"
      @location="page && (labels[page.id] = $event)"
    />
    <p v-else class="my-5">
      {{
        loading
          ? t('common.loadingEllipsis')
          : locale.startsWith('zh')
            ? '插件不可用，请检查安装和启用状态。'
            : 'Plugin unavailable. Check installation and activation.'
      }}
    </p>
  </section>
</template>
