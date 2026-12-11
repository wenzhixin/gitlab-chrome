import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import 'dayjs/locale/zh-cn'
import 'dayjs/locale/en'
import Utils from '@/utils'
import {
  ALLOWED_FIRST,
  ALLOWED_STATES,
  MAX_FIRST_TOTAL,
  READ_LIST_LIMIT,
  fetchMergeRequests
} from '@/utils/gitlab'
import { onMessage } from '@/utils/messaging'

dayjs.extend(relativeTime)

const DEFAULT_TABS = [
  { enabled: true, first: 25, projects: [], role: 'assignee', state: 'opened' },
  { enabled: true, first: 25, projects: [], role: 'reviewer', state: 'opened' },
  { enabled: true, first: 25, projects: [], role: 'author', state: 'opened' }
]
const MAX_NOTIFICATIONS = 4

const setDayjsLocale = locale => {
  dayjs.locale(locale === 'zh_CN' ? 'zh-cn' : 'en')
}

const normalizeTab = tab => ({
  enabled: tab.enabled !== false,
  first: ALLOWED_FIRST.includes(Number(tab.first)) ? Number(tab.first) : 25,
  projects: Array.isArray(tab.projects) ? tab.projects : [],
  role: tab.role,
  state: ALLOWED_STATES.includes(tab.state) ? tab.state : 'opened'
})

const normalizeTabs = tabs => {
  const saved = Array.isArray(tabs) ? tabs.filter(tab => DEFAULT_TABS.some(def => def.role === tab.role)) : []
  const result = saved.map(normalizeTab)

  for (const def of DEFAULT_TABS) {
    if (!result.some(tab => tab.role === def.role)) {
      result.push(normalizeTab(def))
    }
  }

  const total = result.filter(tab => tab.enabled).reduce((sum, tab) => sum + tab.first, 0)

  if (total > MAX_FIRST_TOTAL) {
    // Keep the single request within the instance complexity budget
    for (const tab of result) {
      if (tab.enabled) {
        tab.first = 25
      }
    }
  }

  return result
}

const trimReadList = readList => readList.slice(-READ_LIST_LIMIT)

const filterByProjects = (mergeRequests, projects) => {
  const paths = (projects || []).filter(Boolean)

  if (!paths.length) {
    return mergeRequests
  }

  return mergeRequests.filter(mr => paths.some(path => mr.project.fullPath === path || mr.project.fullPath.startsWith(`${path}/`)))
}

const sortByUpdatedAt = mergeRequests => [...mergeRequests].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))

const mergeRequestState = mr => mr.state === 'locked' ? 'merged' : mr.state

class Background {
  constructor () {
    this.unreadCount = 0
    this.keepAliveIntervalId = null
    this.alarmListener = null

    this.init()
  }

  async init () {
    try {
      if (!await this.initOptions()) {
        return
      }

      this.alarmListener = alarm => {
        if (alarm.name === 'refreshAlarm') {
          this.initRequest().catch(error => {
            console.error('Error in initRequest from alarm:', error)
          })
        }
      }
      chrome.alarms.onAlarm.addListener(this.alarmListener)

      await this.ensureAlarm()
      this.startAlarmKeepAlive()

      await this.initRequest()
    } catch (error) {
      console.error('Error initializing background:', error)
    }
  }

  async ensureAlarm () {
    const alarms = await chrome.alarms.getAll()
    const refreshAlarm = alarms.find(alarm => alarm.name === 'refreshAlarm')
    const interval = this.options?.interval || 10

    if (!refreshAlarm) {
      chrome.alarms.create('refreshAlarm', { periodInMinutes: interval })
    } else if (refreshAlarm.periodInMinutes !== interval) {
      await chrome.alarms.clear('refreshAlarm')
      chrome.alarms.create('refreshAlarm', { periodInMinutes: interval })
    }
  }

  startAlarmKeepAlive () {
    this.keepAliveIntervalId = setInterval(() => {
      this.ensureAlarm().catch(error => {
        console.error('Error in alarm keep-alive check:', error)
      })
    }, 60000)
  }

  async initOptions () {
    this.options = await Utils.getStorage('options')

    if (!this.options?.url || !this.options?.token) {
      chrome.runtime.openOptionsPage().catch(error => {
        console.error('Failed to open options page:', error)
      })
      return false
    }

    setDayjsLocale(await Utils.getStorage('locale') || Utils.getBrowserLanguage())

    this.options.tabs = normalizeTabs(this.options.tabs)

    if (!this.options.interval || this.options.interval < 1 || this.options.interval > 60) {
      this.options.interval = 10
    }

    if (this.options.notify === undefined || this.options.notify === null) {
      this.options.notify = true
    }

    if (!Array.isArray(this.options.notifyStates) || !this.options.notifyStates.length) {
      this.options.notifyStates = ['opened']
    }

    this.data = await Utils.getStorage('data') || {}

    return true
  }

  getEnabledTabs () {
    return (this.options?.tabs || []).filter(tab => tab.enabled)
  }

  getUnreadCount (data = this.data, tabs = this.getEnabledTabs()) {
    const keys = new Set()

    for (const tab of tabs) {
      const unreadList = data?.[tab.role]?.unreadList || []

      for (const key of unreadList) {
        keys.add(key)
      }
    }

    return keys.size
  }

  hasError (data = this.data, tabs = this.getEnabledTabs()) {
    return tabs.some(tab => data?.[tab.role]?.error)
  }

  updateBadge (count = this.getUnreadCount()) {
    this.unreadCount = count
    Utils.setBadgeText(this.error || this.hasError() ? 'x' : count > 0 ? `${count}` : '')
  }

  // The popup may be closed right after writing, so drive the badge from storage
  async syncBadgeFromStorage (rawData) {
    try {
      const data = JSON.parse(rawData || '{}')
      const options = this.options || await Utils.getStorage('options') || {}
      const tabs = (options.tabs || []).filter(tab => tab.enabled)

      this.error = tabs.some(tab => data?.[tab.role]?.error)
      this.data = data
      this.updateBadge(this.getUnreadCount(data, tabs))
    } catch (error) {
      console.error('Error syncing badge from storage:', error)
    }
  }

  async initRequest () {
    // Only the latest request may write, overlapping refreshes can finish out of order
    const requestId = this.requestId = (this.requestId || 0) + 1
    const isLatest = () => requestId === this.requestId

    try {
      this.error = false

      setDayjsLocale(await Utils.getStorage('locale') || Utils.getBrowserLanguage())

      this.data = await Utils.getStorage('data') || {}

      const result = await fetchMergeRequests(this.options, this.options.tabs)

      if (!isLatest()) {
        return
      }

      let notifyCount = 0

      for (const tab of this.getEnabledTabs()) {
        const connection = result[tab.role] || { mergeRequests: [], total: 0 }
        const mergeRequests = sortByUpdatedAt(filterByProjects(connection.mergeRequests, tab.projects))
        const previous = this.data[tab.role] || {}
        const readList = Array.isArray(previous.readList) ? previous.readList : []
        const wasLoaded = Boolean(previous.lastRead)
        const lastRead = previous.lastRead || Date.now()
        const lastNotified = previous.lastNotified || 0
        const unreadList = []
        let latestUpdatedAt = lastNotified

        for (const mr of mergeRequests) {
          const updatedAt = new Date(mr.updatedAt).getTime()

          if (updatedAt > lastRead && !readList.includes(mr.key)) {
            unreadList.push(mr.key)
          }

          if (updatedAt > latestUpdatedAt) {
            latestUpdatedAt = updatedAt
          }
        }

        // First load only primes the timestamps, otherwise history would notify
        if (wasLoaded && this.options.notify) {
          for (const mr of mergeRequests) {
            if (notifyCount >= MAX_NOTIFICATIONS) {
              break
            }

            const isNew = new Date(mr.updatedAt).getTime() > lastNotified

            if (isNew && this.options.notifyStates.includes(mergeRequestState(mr))) {
              this.showNotification(mr)
              notifyCount++
            }
          }
        }

        this.data[tab.role] = {
          error: false,
          lastNotified: latestUpdatedAt,
          lastRead,
          mergeRequests,
          readList: trimReadList(readList),
          total: tab.projects.length ? mergeRequests.length : connection.total,
          unreadList
        }
      }

      await Utils.setStorage('data', this.data)
    } catch (error) {
      console.error('Error in initRequest:', error)

      if (!isLatest()) {
        return
      }

      this.error = true

      // Another request may have replaced the cache meanwhile, so flag the current data
      this.data = await Utils.getStorage('data') || this.data || {}

      if (!isLatest()) {
        return
      }

      for (const tab of this.getEnabledTabs()) {
        this.data[tab.role] = {
          lastNotified: 0,
          lastRead: 0,
          mergeRequests: [],
          readList: [],
          total: 0,
          unreadList: [],
          ...this.data[tab.role],
          // Stale data is kept on failure, so the flag must survive the merge
          error: true
        }
      }

      await Utils.setStorage('data', this.data)
    } finally {
      if (isLatest()) {
        this.updateBadge()
      }
    }
  }

  showNotification (mr) {
    chrome.notifications.create(mr.key, {
      iconUrl: chrome.runtime.getURL('icon-128.png'),
      message: `${mr.project.fullPath} · ${mr.author.name} · ${dayjs(mr.updatedAt).fromNow()}`,
      title: `${mr.title} (${mr.reference})`,
      type: 'basic'
    }, id => {
      setTimeout(() => {
        chrome.notifications.clear(id, () => {})
      }, 5000)
    })
  }

  destroy () {
    if (this.alarmListener) {
      chrome.alarms.onAlarm.removeListener(this.alarmListener)
      this.alarmListener = null
    }

    if (this.keepAliveIntervalId !== null) {
      clearInterval(this.keepAliveIntervalId)
      this.keepAliveIntervalId = null
    }

    chrome.alarms.clearAll()
  }
}

export default defineBackground(() => {
  let background = new Background()

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.data) {
      background?.syncBadgeFromStorage(changes.data.newValue)
    }
  })

  self.addEventListener('unhandledrejection', event => {
    console.error('Background service worker unhandled rejection:', event.reason)
  })

  self.addEventListener('error', event => {
    console.error('Background service worker error:', event.error)
  })

  onMessage('OPTIONS_SAVED', async () => {
    try {
      background?.destroy()
      // Let storage settle before the new instance reads it
      await new Promise(resolve => setTimeout(resolve, 100))
      background = new Background()
      return { success: true }
    } catch (error) {
      console.error('Error handling OPTIONS_SAVED:', error)
      return { error: error.message, success: false }
    }
  })

  onMessage('REFRESH', async () => {
    try {
      await background.initRequest()
      return { success: true }
    } catch (error) {
      console.error('Error handling REFRESH:', error)
      return { error: error.message, success: false }
    }
  })

  return () => {
    background?.destroy()
  }
})
