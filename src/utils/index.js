import i18n from '@/i18n'

export default {
  setBadgeText (text) {
    chrome.action.setBadgeText({ text })
  },

  async getBadgeText () {
    if (chrome?.action) {
      return chrome.action.getBadgeText({})
    }
    return ''
  },

  async setStorage (key, value) {
    const data = JSON.stringify(value)

    if (chrome?.storage?.local) {
      try {
        await chrome.storage.local.set({ [key]: data })
      } catch (error) {
        console.error('Chrome storage set error:', error)
        localStorage[key] = data
      }
    } else {
      localStorage[key] = data
    }
  },

  async getStorage (key = 'options') {
    try {
      if (chrome?.storage?.local) {
        const res = await chrome.storage.local.get([key])

        if (!res[key]) {
          return null
        }

        try {
          return JSON.parse(res[key])
        } catch (parseError) {
          console.error('Storage parse error:', parseError, 'key:', key)
          // Keep `data` so a broken options payload does not wipe the cache
          if (key === 'options') {
            chrome.storage.local.remove([key]).catch(() => {})
          }
          return null
        }
      }

      if (!localStorage[key]) {
        return null
      }

      try {
        return JSON.parse(localStorage[key])
      } catch (parseError) {
        console.error('localStorage parse error:', parseError, 'key:', key)
        if (key === 'options') {
          delete localStorage[key]
        }
        return null
      }
    } catch (error) {
      console.error('Storage get error:', error)
      return null
    }
  },

  // Key changes whenever the MR is updated, so an update makes it unread again
  getUUID (mr) {
    return `${mr.project?.fullPath}!${mr.iid}${new Date(mr.updatedAt).getTime()}`
  },

  escapeHtml (text) {
    if (!text) {
      return ''
    }

    return `${text}`
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#x27;')
  },

  getBrowserLanguage () {
    const browserLanguage = chrome?.i18n?.getUILanguage?.() || navigator.language || ''
    const primary = browserLanguage.split('-')[0]
    const code = Object.keys(i18n).find(item => item.split('_')[0] === primary)

    return code || 'zh_CN'
  },

  async copyRef (iid) {
    const text = `!${iid}`

    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const textarea = document.createElement('textarea')

      textarea.value = text
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)
    }
  }
}
