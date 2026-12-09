<template>
  <Form v-if="step === 0">
    <FormGroup :label="t('gitlab_url')">
      <FormInput
        v-model="options.url"
        placeholder="https://gitlab.scutech.com"
      />
    </FormGroup>
    <FormGroup
      :label="t('access_token')"
      has-description-slot
    >
      <FormInput
        v-model="options.token"
        type="password"
      />
      <template #description>
        <a
          :href="tokenHelpUrl"
          target="_blank"
        >{{ t('token_help') }}</a>
      </template>
    </FormGroup>
    <FormGroup>
      <Button
        type="primary"
        icon="fa fa-arrow-right"
        :disabled="!options.url || !options.token"
        :loading="loading"
        @click="onNext"
      >
        {{ t('step_next') }}
      </Button>
      <span
        v-if="error"
        class="text-danger ml10"
      >{{ error }}</span>
    </FormGroup>
  </Form>

  <Form v-else>
    <FormGroup :label="t('gitlab_url')">
      <FormInput
        v-model="options.url"
        disabled
      />
      <span
        v-if="username"
        class="form-text"
      >{{ t('connected_as', { name: username }) }}</span>
    </FormGroup>

    <FormGroup :label="t('tab_order')">
      <div
        v-for="(tab, index) in tabs"
        :key="tab.role"
        class="options-tab-row"
      >
        <div class="options-tab-name">
          <FormCheckbox
            v-model="tab.enabled"
            :label="t(`tab_${tab.role}`)"
          />
        </div>
        <div class="options-tab-order">
          <button
            type="button"
            :title="t('move_up')"
            :disabled="index === 0"
            @click="moveTab(index, -1)"
          >
            <i class="fas fa-arrow-up" />
          </button>
          <button
            type="button"
            :title="t('move_down')"
            :disabled="index === tabs.length - 1"
            @click="moveTab(index, 1)"
          >
            <i class="fas fa-arrow-down" />
          </button>
        </div>
        <select
          v-model="tab.state"
          class="form-select form-select-sm"
          :title="t('tab_state')"
        >
          <option
            v-for="state in states"
            :key="state"
            :value="state"
          >
            {{ t(`state_${state}`) }}
          </option>
        </select>
        <select
          v-model="tab.first"
          class="form-select form-select-sm"
          :title="t('tab_number')"
        >
          <option
            v-for="first in firstValues"
            :key="first"
            :value="first"
          >
            {{ first }}
          </option>
        </select>
        <input
          v-model="tab.projectsText"
          class="form-control form-control-sm options-tab-projects"
          :placeholder="t('tab_projects_placeholder')"
          :title="t('tab_projects')"
        >
      </div>
    </FormGroup>

    <FormGroup :label="t('interval')">
      <select
        v-model="options.interval"
        class="form-select"
      >
        <option
          v-for="minute in intervals"
          :key="minute"
          :value="minute"
        >
          {{ minute }} {{ t('minutes') }}
        </option>
      </select>
    </FormGroup>

    <FormGroup :label="t('notify_states')">
      <template #label>
        <FormCheckbox
          v-model="options.notify"
          :label="t('desktop_notify')"
        />
      </template>
      <label
        v-for="state in notifyStates"
        :key="state"
        class="form-check form-check-inline"
      >
        <input
          class="form-check-input"
          :value="state"
          :checked="options.notifyStates.includes(state)"
          :disabled="!options.notify"
          type="checkbox"
          @change="toggleNotifyState(state, $event.target.checked)"
        >
        <span class="form-check-label">{{ t(`state_${state}`) }}</span>
      </label>
    </FormGroup>

    <FormGroup>
      <Button
        class="mr10"
        icon="fa fa-arrow-left"
        @click="step = 0"
      >
        {{ t('step_previous') }}
      </Button>
      <Button
        type="primary"
        icon="fa fa-save"
        :loading="saving"
        @click="save"
      >
        {{ t('save') }}
      </Button>
      <span
        v-if="message"
        class="ml10"
        :class="messageType"
      >{{ message }}</span>
    </FormGroup>
  </Form>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Utils from '@/utils'
import { ALLOWED_FIRST, ALLOWED_STATES, MAX_FIRST_TOTAL, firstTotal, testConnection } from '@/utils/gitlab'
import { sendMessage } from '@/utils/messaging'

const { t } = useI18n()

const DEFAULT_TABS = [
  { enabled: true, first: 25, projects: [], role: 'assignee', state: 'opened' },
  { enabled: true, first: 25, projects: [], role: 'reviewer', state: 'opened' },
  { enabled: true, first: 25, projects: [], role: 'author', state: 'opened' }
]
const INTERVALS = [1, 5, 10, 20, 30, 60]
const NOTIFY_STATES = ['opened', 'merged', 'closed']

const step = ref(0)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const message = ref('')
const messageType = ref('text-success')
const username = ref('')
const options = ref({
  interval: 10,
  notify: true,
  notifyStates: ['opened'],
  token: '',
  url: 'https://gitlab.scutech.com'
})
const tabs = ref([])

const states = ALLOWED_STATES
const firstValues = ALLOWED_FIRST
const intervals = INTERVALS
const notifyStates = NOTIFY_STATES

const tokenHelpUrl = computed(() => {
  const url = (options.value.url || '').trim().replace(/\/+$/, '')

  return `${url}/-/user_settings/personal_access_tokens`
})

const toEditable = tab => ({
  enabled: tab.enabled !== false,
  first: ALLOWED_FIRST.includes(Number(tab.first)) ? Number(tab.first) : 25,
  projectsText: (Array.isArray(tab.projects) ? tab.projects : []).join(', '),
  role: tab.role,
  state: ALLOWED_STATES.includes(tab.state) ? tab.state : 'opened'
})

const normalizeTabs = savedTabs => {
  const saved = Array.isArray(savedTabs) ? savedTabs : []
  const order = saved.map(tab => tab.role).filter(role => DEFAULT_TABS.some(def => def.role === role))
  const roles = [...new Set([...order, ...DEFAULT_TABS.map(def => def.role)])]

  return roles.map(role => {
    const def = DEFAULT_TABS.find(item => item.role === role)
    const item = saved.find(tab => tab.role === role) || {}

    return toEditable({ ...def, ...item, role })
  })
}

const parseProjects = text => text
  .split(',')
  .map(item => item.trim().replace(/\/+$/, ''))
  .filter(Boolean)

const moveTab = (index, offset) => {
  const target = index + offset

  if (target < 0 || target >= tabs.value.length) {
    return
  }

  const list = [...tabs.value]
  const current = list[index]

  list[index] = list[target]
  list[target] = current
  tabs.value = list
}

const toggleNotifyState = (state, checked) => {
  const list = options.value.notifyStates.filter(item => item !== state)

  if (checked) {
    list.push(state)
  }

  options.value.notifyStates = list
}

const onNext = async () => {
  loading.value = true
  error.value = ''

  try {
    const user = await testConnection({
      token: options.value.token.trim(),
      url: options.value.url.trim()
    })

    username.value = user.name || user.username
    step.value = 1
  } catch (e) {
    console.error(e)
    error.value = `${t('test_failed')}: ${e.message}`
  }

  loading.value = false
}

const validate = config => {
  if (!config.tabs.some(tab => tab.enabled)) {
    return t('error_no_tab')
  }

  if (config.notify && !config.notifyStates.length) {
    return t('error_notify_states')
  }

  if (firstTotal(config.tabs) > MAX_FIRST_TOTAL) {
    return t('error_first_total', { n: MAX_FIRST_TOTAL })
  }

  return ''
}

const save = async () => {
  message.value = ''

  const config = {
    interval: Number(options.value.interval),
    notify: options.value.notify,
    notifyStates: options.value.notifyStates,
    tabs: tabs.value.map(tab => ({
      enabled: tab.enabled,
      first: Number(tab.first),
      projects: parseProjects(tab.projectsText),
      role: tab.role,
      state: tab.state
    })),
    token: options.value.token.trim(),
    url: options.value.url.trim().replace(/\/+$/, '')
  }
  const invalid = validate(config)

  if (invalid) {
    messageType.value = 'text-danger'
    message.value = invalid
    return
  }

  saving.value = true

  try {
    await Utils.setStorage('options', config)

    const response = await sendMessage('OPTIONS_SAVED')

    if (!response?.success) {
      throw new Error(response?.error || 'OPTIONS_SAVED failed')
    }

    messageType.value = 'text-success'
    message.value = t('save_success')
  } catch (e) {
    console.error(e)
    messageType.value = 'text-danger'
    message.value = t('save_error')
  }

  saving.value = false
}

onMounted(async () => {
  const saved = await Utils.getStorage('options') || {}

  options.value.url = saved.url || options.value.url
  options.value.token = saved.token || ''
  options.value.interval = INTERVALS.includes(Number(saved.interval)) ? Number(saved.interval) : 10
  // `??` keeps an explicit `false` instead of falling back to the default
  options.value.notify = saved.notify ?? true
  options.value.notifyStates = Array.isArray(saved.notifyStates) && saved.notifyStates.length ?
    saved.notifyStates :
    ['opened']
  tabs.value = normalizeTabs(saved.tabs)

  if (saved.url && saved.token) {
    loading.value = true

    try {
      const user = await testConnection({ token: options.value.token, url: options.value.url })

      username.value = user.name || user.username
      step.value = 1
    } catch (e) {
      console.error(e)
      error.value = `${t('test_failed')}: ${e.message}`
    }

    loading.value = false
  }
})
</script>
