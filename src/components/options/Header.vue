<template>
  <Row>
    <Cols :cols="7">
      <h3>
        {{ t('app_name') }}
        <span class="version ml5">v{{ version }}</span>
      </h3>
    </Cols>

    <Cols :cols="5">
      <div class="d-flex align-items-center justify-content-end">
        <i class="fa fa-globe mr5" />
        <span class="mr10 text-nowrap">{{ t('language') }}</span>
        <select
          v-model="language"
          class="form-select"
          @change="updateLanguage"
        >
          <option
            v-for="locale in locales"
            :key="locale.value"
            :value="locale.value"
          >
            {{ locale.text }}
          </option>
        </select>
      </div>
    </Cols>
  </Row>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Utils from '@/utils'
import languages, { languageCodeToKey } from '@/i18n'

const { t } = useI18n()

const version = browser.runtime.getManifest().version
const language = ref(Utils.getBrowserLanguage())

const locales = Object.keys(languages).map(code => ({
  text: t(languageCodeToKey[code]),
  value: code
}))

const updateLanguage = async () => {
  await Utils.setStorage('locale', language.value)
  location.reload()
}

onMounted(async () => {
  const savedLocale = await Utils.getStorage('locale')

  if (savedLocale) {
    language.value = savedLocale
  }
})
</script>
