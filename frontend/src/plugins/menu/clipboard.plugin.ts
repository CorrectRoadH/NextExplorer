import type { MenuPlugin, PluginAction } from '../contracts';
import { ClipboardDocumentIcon, DocumentDuplicateIcon } from '@heroicons/vue/24/outline';
import { useNotificationsStore } from '@/stores/notifications';

export default {
  id: 'clipboard',
  actions({ items, directory, isShare, t }) {
    const copy = async (text: string) => {
      const notifications = useNotificationsStore();
      try {
        await navigator.clipboard.writeText(text);
        notifications.addNotification({ type: 'success', heading: t('actions.copied') });
      } catch {
        notifications.addNotification({
          type: 'error',
          heading: t('errors.failed'),
          body: t('actions.copy'),
        });
      }
    };

    const commands: PluginAction[] = [];
    if (items.length) {
      commands.push({
        id: 'name',
        label: t('actions.copyName'),
        icon: DocumentDuplicateIcon,
        run: () => copy(items.map((item) => item.name).join('\n')),
      });
    }
    if (!isShare && directory) {
      commands.push({
        id: 'path',
        label: t('actions.copyPath'),
        icon: ClipboardDocumentIcon,
        run: () => copy(items.length ? items.map((item) => item.path).join('\n') : directory),
      });
    }
    return commands;
  },
} satisfies MenuPlugin;
