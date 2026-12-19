import { defineConfig } from 'vitepress';

const githubRepoUrl = 'https://github.com/CorrectRoadH/NextExplorer';
const base = process.env.DOCS_BASE || '/';

export default defineConfig({
  base,
  lang: 'en-US',
  title: 'NextExplorer',
  description: 'Modern, self-hosted file explorer',
  head: [['link', { rel: 'icon', href: `${base}images/logo.png` }]],
  themeConfig: {
    logo: '/images/logo.png',
    search: {
      provider: 'local',
    },
    socialLinks: [{ icon: 'github', link: githubRepoUrl }],
    editLink: {
      pattern: `${githubRepoUrl}/blob/main/docs/:path`,
      text: 'View this page on GitHub',
    },
    nav: [
      {
        text: 'Quick Start',
        items: [
          { text: 'Home', link: '/' },
          { text: 'Quick Launch Overview', link: '/quick-launch/overview' },
          { text: 'Visual Tour', link: '/quick-launch/visual-tour' },
        ],
      },
      {
        text: 'Guide',
        items: [
          { text: 'Deployment', link: '/installation/deployment' },
          {
            text: 'Reverse Proxy & Networking',
            link: '/installation/reverse-proxy',
          },
          { text: 'Experience', link: '/experience/features' },
          { text: 'User Workflows', link: '/experience/workflows' },
          { text: 'Debian and NixOS', link: '/experience/native-packages' },
          { text: 'Plugin sources', link: '/experience/plugin-sources' },
          { text: 'Background tasks', link: '/experience/file-jobs' },
          { text: 'Context menu plugins', link: '/experience/menu-plugins' },
          {
            text: 'Personal user folders',
            link: '/configuration/personal-folders',
          },
          { text: 'Admin & Access', link: '/admin/guide' },
          { text: 'User volumes', link: '/admin/user-volumes' },
          { text: 'Trash', link: '/admin/trash' },
          { text: 'File versions', link: '/admin/versions' },
          { text: 'OIDC', link: '/integrations/oidc' },
          { text: 'Authelia', link: '/integrations/authelia' },
          { text: 'ONLYOFFICE', link: '/integrations/onlyoffice' },
          { text: 'Collabora', link: '/integrations/collabora' },
        ],
      },
      {
        text: 'Settings',
        items: [
          { text: 'Environment Reference', link: '/configuration/environment' },
          { text: 'Runtime Settings', link: '/configuration/settings' },
        ],
      },
      {
        text: 'Help & FAQ',
        items: [
          { text: 'HTTP API', link: '/reference/api' },
          { text: 'API explorer', link: '/reference/api-explorer' },
          { text: 'Troubleshooting', link: '/reference/troubleshooting' },
          { text: 'CORS errors', link: '/reference/cors' },
          { text: 'Contributing', link: '/reference/contributing' },
          { text: 'FAQ', link: '/reference/faq' },
        ],
      },

      { text: 'Releases', link: '/reference/releases' },
    ],
    sidebar: [
      {
        text: 'Quick Launch',
        items: [
          { text: 'Overview', link: '/quick-launch/overview' },
          { text: 'Visual Tour', link: '/quick-launch/visual-tour' },
        ],
      },
      {
        text: 'Installation & Deployment',
        items: [
          { text: 'Deployment', link: '/installation/deployment' },
          {
            text: 'Reverse Proxy & Networking',
            link: '/installation/reverse-proxy',
          },
        ],
      },
      {
        text: 'Configuration & Settings',
        items: [
          { text: 'Environment Reference', link: '/configuration/environment' },
          { text: 'Runtime Settings', link: '/configuration/settings' },
        ],
      },
      {
        text: 'Experience',
        items: [
          { text: 'Features', link: '/experience/features' },
          { text: 'User Workflows', link: '/experience/workflows' },
          { text: 'Debian and NixOS', link: '/experience/native-packages' },
          { text: 'Plugin sources', link: '/experience/plugin-sources' },
          { text: 'Background tasks', link: '/experience/file-jobs' },
          { text: 'Context menu plugins', link: '/experience/menu-plugins' },
          {
            text: 'Personal user folders',
            link: '/configuration/personal-folders',
          },
        ],
      },
      {
        text: 'Admin & Access',
        items: [
          { text: 'Administrator Guide', link: '/admin/guide' },
          { text: 'User volumes', link: '/admin/user-volumes' },
          { text: 'Trash', link: '/admin/trash' },
          { text: 'File versions', link: '/admin/versions' },
        ],
      },
      {
        text: 'Integrations',
        items: [
          { text: 'OIDC', link: '/integrations/oidc' },
          { text: 'Authelia', link: '/integrations/authelia' },
          { text: 'ONLYOFFICE', link: '/integrations/onlyoffice' },
          { text: 'Collabora', link: '/integrations/collabora' },
        ],
      },
      {
        text: 'Help & FAQ',
        items: [
          { text: 'HTTP API', link: '/reference/api' },
          { text: 'API explorer', link: '/reference/api-explorer' },
          { text: 'Troubleshooting', link: '/reference/troubleshooting' },
          { text: 'CORS errors', link: '/reference/cors' },
          { text: 'Contributing', link: '/reference/contributing' },
          { text: 'FAQ', link: '/reference/faq' },
        ],
      },
      { text: 'Releases', link: '/reference/releases' },
    ],
    outline: [2, 3],
  },
});
