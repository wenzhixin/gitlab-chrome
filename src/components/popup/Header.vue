<template>
  <Tabs
    v-if="tabs.length"
    :model-value="activeIndex"
    hide-content
    class="gl-tabs"
    @click="handleClick"
  >
    <Tab
      v-for="tab in tabs"
      :key="tab.role"
      :title="tabTitle(tab.role)"
    />
  </Tabs>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import Tabs from '@/components/popup/common/Tabs.vue'
import Tab from '@/components/popup/common/Tab.vue'

const { t } = useI18n()

const props = defineProps({
  tabs: {
    type: Array,
    required: true
  },
  activeRole: {
    type: String,
    default: ''
  },
  data: {
    type: Object,
    required: true
  }
})

const emit = defineEmits(['change'])

const activeIndex = computed(() => {
  const index = props.tabs.findIndex(tab => tab.role === props.activeRole)

  return index === -1 ? 0 : index
})

const tabCount = role => {
  const roleData = props.data[role]

  return roleData?.total ?? roleData?.mergeRequests?.length ?? 0
}

const tabTitle = role => {
  const unread = props.data[role]?.unreadList?.length || 0
  const badge = unread > 0 ? ` <span class="tab-unread">${unread}</span>` : ''

  return `${t(`tab_${role}`)} <span class="tab-count">(${tabCount(role)})</span>${badge}`
}

const handleClick = index => {
  const tab = props.tabs[index]

  if (tab) {
    emit('change', tab.role)
  }
}
</script>
