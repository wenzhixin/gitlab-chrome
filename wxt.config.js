import { defineConfig } from 'wxt'

// See https://wxt.dev/api/config.html
export default defineConfig({
  manifest: () => ({
    name: 'GitLab Notification',
    description: 'Show assigned, review-requested and authored merge requests from GitLab',
    permissions: ['alarms', 'notifications', 'storage', 'tabs'],
    host_permissions: ['http://*/*', 'https://*/*'],
    action: {
      default_icon: {
        16: 'icon-128.png',
        32: 'icon-128.png',
        48: 'icon-128.png',
        128: 'icon-128.png'
      },
      default_title: 'GitLab Notification'
    }
  }),
  srcDir: 'src',
  outDir: 'output',
  modules: [
    '@wxt-dev/module-vue'
  ],
  imports: {
    eslintrc: {
      enabled: 9
    }
  }
})
