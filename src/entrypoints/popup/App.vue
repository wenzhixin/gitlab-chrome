<template>
  <div class="popup-container">
    <div
      v-if="!loaded"
      class="p15"
    />

    <div
      v-else-if="!options.url || !options.token"
      class="p15 tc"
    >
      <a
        href="options.html"
        target="_blank"
      >
        {{ t('not_configured') }}
      </a>
    </div>

    <MergeRequests v-else />
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Utils from '@/utils'
import MergeRequests from '@/components/popup/MergeRequests.vue'

const { t } = useI18n()

const loaded = ref(false)
const options = ref({})

onMounted(async () => {
  options.value = await Utils.getStorage('options') || {}
  loaded.value = true
})
</script>

<style scoped>
.popup-container {
  width: 600px;
}
</style>
