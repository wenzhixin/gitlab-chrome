<template>
  <div>
    <Header
      :tabs="enabledTabs"
      :active-role="activeRole"
      :data="data"
      @change="handleTabChange"
    />

    <Toolbar
      :filter="settings.filter"
      :query="settings.query"
      :unread-count="unreadCount"
      @filter-change="handleFilterChange"
      @query-change="handleQueryChange"
      @mark-all-read="markAllRead"
      @refresh="refresh"
    />

    <List
      :merge-requests="filteredMergeRequests"
      :unread-list="currentData.unreadList"
      :error="currentData.error"
      @mark-read="markRead"
      @retry="refresh"
    />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import Utils from '@/utils'
import { FILTER_OPTIONS, READ_LIST_LIMIT, isMergeableMR } from '@/utils/gitlab'
import { sendMessage } from '@/utils/messaging'
import Header from '@/components/popup/Header.vue'
import Toolbar from '@/components/popup/Toolbar.vue'
import List from '@/components/popup/List.vue'

const options = ref({})
const data = ref({})
const settings = ref({ filter: 'all', query: '', role: 'assignee' })

const enabledTabs = computed(() => (options.value.tabs || []).filter(tab => tab.enabled))

const activeRole = computed(() => {
  const tabs = enabledTabs.value
  const role = settings.value.role
  const found = tabs.find(tab => tab.role === role)

  return (found || tabs[0] || {}).role || ''
})

const currentData = computed(() => {
  const roleData = data.value[activeRole.value] || {}

  return {
    error: false,
    mergeRequests: [],
    readList: [],
    total: 0,
    unreadList: [],
    ...roleData
  }
})

const unreadCount = computed(() => currentData.value.unreadList.length)

const sortedMergeRequests = computed(() => [...currentData.value.mergeRequests]
  .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)))

const filteredMergeRequests = computed(() => {
  const filter = settings.value.filter
  const query = (settings.value.query || '').trim().toLowerCase()

  return sortedMergeRequests.value.filter(mr => {
    if (filter === 'mergeable' && !isMergeableMR(mr)) {
      return false
    }
    if (filter === 'unresolved' && !mr.hasUnresolved) {
      return false
    }
    if (filter === 'conflicts' && !mr.hasConflicts) {
      return false
    }
    if (filter === 'pipeline_failed' && mr.pipeline?.status !== 'FAILED') {
      return false
    }
    if (filter === 'draft' && !mr.draft) {
      return false
    }
    if (filter === 'unread' && !currentData.value.unreadList.includes(mr.key)) {
      return false
    }
    if (query && !mr.title.toLowerCase().includes(query)) {
      return false
    }

    return true
  })
})

const saveSettings = async () => {
  await Utils.setStorage('popup_settings', {
    filter: settings.value.filter,
    query: settings.value.query,
    role: settings.value.role
  })
}

const countUnread = () => {
  const keys = new Set()

  for (const tab of enabledTabs.value) {
    for (const key of data.value[tab.role]?.unreadList || []) {
      keys.add(key)
    }
  }

  return keys.size
}

const persistData = async () => {
  const count = countUnread()

  // Update badge before awaiting storage, popup may close right after the click
  Utils.setBadgeText(count > 0 ? `${count}` : '')
  await Utils.setStorage('data', data.value)
}

const handleTabChange = async role => {
  settings.value.role = role
  await saveSettings()
}

const handleFilterChange = async value => {
  settings.value.filter = value
  await saveSettings()
}

const handleQueryChange = value => {
  settings.value.query = value
  saveSettings()
}

const markRead = async key => {
  if (!key) {
    return
  }

  for (const tab of enabledTabs.value) {
    const roleData = data.value[tab.role]

    if (!roleData) {
      continue
    }

    const unreadList = roleData.unreadList || []
    const belongsToTab = unreadList.includes(key) ||
      (roleData.mergeRequests || []).some(mr => mr.key === key)

    if (!belongsToTab) {
      continue
    }

    roleData.unreadList = unreadList.filter(item => item !== key)

    const readList = (roleData.readList || []).filter(item => item !== key)

    readList.push(key)
    roleData.readList = readList.slice(-READ_LIST_LIMIT)
  }

  await persistData()
}

const markAllRead = async () => {
  const roleData = data.value[activeRole.value]

  if (!roleData) {
    return
  }

  roleData.unreadList = []
  roleData.readList = []
  roleData.lastRead = Date.now()

  await persistData()
}

const refresh = async () => {
  try {
    await sendMessage('REFRESH')
  } catch (error) {
    console.error('Failed to refresh:', error)
  }
}

const applySavedSettings = savedSettings => {
  settings.value = {
    filter: FILTER_OPTIONS.includes(savedSettings?.filter) ? savedSettings.filter : 'all',
    query: savedSettings?.query || '',
    role: savedSettings?.role || 'assignee'
  }

  if (!enabledTabs.value.some(tab => tab.role === settings.value.role)) {
    settings.value.role = (enabledTabs.value[0] || {}).role || ''
  }
}

onMounted(async () => {
  const [savedOptions, savedData, savedSettings] = await Promise.all([
    Utils.getStorage('options'),
    Utils.getStorage('data'),
    Utils.getStorage('popup_settings')
  ])

  options.value = savedOptions || {}
  data.value = savedData || {}
  applySavedSettings(savedSettings)

  chrome.storage?.onChanged?.addListener(changes => {
    if (changes.data) {
      data.value = JSON.parse(changes.data.newValue || '{}')
    }

    if (changes.options) {
      options.value = JSON.parse(changes.options.newValue || '{}')

      if (!enabledTabs.value.some(tab => tab.role === settings.value.role)) {
        settings.value.role = (enabledTabs.value[0] || {}).role || ''
      }
    }
  })

  // The network may be back, retry instead of keeping the badge on "x" until the next alarm
  if (enabledTabs.value.some(tab => data.value[tab.role]?.error)) {
    refresh()
  }
})
</script>
