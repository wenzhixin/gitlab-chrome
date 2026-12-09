import { createApp } from 'vue'
import { createI18n } from 'vue-i18n'
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import 'dayjs/locale/zh-cn'
import 'dayjs/locale/en'
import Utils from '@/utils'
import Components from '@/components/components'
import messages from '@/i18n'

dayjs.extend(relativeTime)

export const createAppWithI18n = async (AppComponent, mountSelector = '#app') => {
  const storedLocale = await Utils.getStorage('locale')

  window.locale = storedLocale || Utils.getBrowserLanguage()
  dayjs.locale(window.locale === 'zh_CN' ? 'zh-cn' : 'en')

  const app = createApp(AppComponent)
  const i18n = createI18n({
    fallbackLocale: 'en',
    locale: window.locale,
    messages
  })

  app.use(i18n)

  for (const [key, value] of Object.entries(Components)) {
    app.component(key, value)
  }

  app.mount(mountSelector)

  return app
}
