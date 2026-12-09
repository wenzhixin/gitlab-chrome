<template>
  <div class="mr-list">
    <Toast
      ref="toast"
      :message="t('copy_success')"
    />

    <div
      v-if="error"
      class="gl-error-bar"
    >
      <i class="fas fa-triangle-exclamation" />
      <span>{{ t('request_error') }}</span>
      <button
        class="btn btn-sm btn-outline-danger ms-auto"
        type="button"
        @click="$emit('retry')"
      >
        {{ t('retry') }}
      </button>
      <a
        class="btn btn-sm btn-outline-secondary"
        href="options.html"
        target="_blank"
      >{{ t('go_settings') }}</a>
    </div>

    <div
      v-if="!mergeRequests.length && !error"
      class="gl-empty"
    >
      {{ t('no_data') }}
    </div>

    <div
      v-for="mr in mergeRequests"
      :key="mr.key"
      class="mr-row"
      :class="{ unread: isUnread(mr) }"
      @click="markRead(mr)"
    >
      <span
        v-if="isUnread(mr)"
        class="mr-unread-dot"
      />

      <div class="mr-status">
        <i
          :class="statusIcon(mr).icon"
          :style="{ color: statusIcon(mr).color }"
        />
        <i
          v-if="mr.hasConflicts"
          class="fas fa-triangle-exclamation mr-conflict-icon"
        />
      </div>

      <div class="mr-main">
        <div class="mr-title-line">
          <a
            :href="mr.webUrl"
            class="mr-title"
            target="_blank"
          >
            <span
              v-if="mr.draft && !isDraftTitle(mr.title)"
              class="mr-draft"
            >{{ t('draft') }}: </span>{{ mr.title }}
          </a>
          <span
            v-for="label in mr.labels"
            :key="label.title"
            class="gl-label"
            :style="{ backgroundColor: label.color, color: label.textColor }"
          >{{ label.title }}</span>
        </div>
        <div class="mr-meta">
          <span>{{ mr.sourceBranch }} → {{ mr.targetBranch }}</span>
          <span>·</span>
          <span>{{ mr.project.fullPath }}!{{ mr.iid }}</span>
          <span>·</span>
          <span>by {{ mr.author.name }}</span>
          <span>·</span>
          <span>{{ t('updated') }} {{ fromNow(mr.updatedAt) }}</span>
        </div>
      </div>

      <div
        class="mr-badges"
        @click.stop
      >
        <div class="mr-badge-row">
          <span
            class="gl-badge"
            :class="stateBadgeClass(mr)"
          >{{ stateLabel(mr) }}</span>
          <span
            v-if="mr.pipeline"
            class="gl-badge"
            :class="pipelineBadgeClass(mr)"
            :title="`${t('pipeline')}: ${mr.pipeline.text}`"
          >
            <i :class="pipelineIcon(mr).icon" /> {{ mr.pipeline.text }}
          </span>
        </div>

        <div class="mr-badge-row">
          <span
            v-if="mr.totalDiscussions > 0"
            class="gl-badge"
            :class="{ 'gl-badge-warning': mr.hasUnresolved }"
            :title="t('unresolved_count', { n: mr.unresolvedDiscussions })"
          >
            <i class="far fa-comments" /> {{ mr.unresolvedDiscussions }} of {{ mr.totalDiscussions }}
          </span>
          <span
            v-if="mr.hasConflicts"
            class="gl-badge gl-badge-danger"
          >{{ t('conflicts') }}</span>
        </div>

        <div class="mr-badge-row">
          <span
            v-if="mr.approvedBy.length || mr.approved"
            class="approved-avatars"
          >
            <template v-if="mr.approvedBy.length">
              <template
                v-for="(user, index) in mr.approvedBy"
                :key="user.username"
              >
                <img
                  v-if="index < 3 && !avatarError[user.username]"
                  class="gl-avatar-s16"
                  :src="user.avatarUrl"
                  :title="approvedName(user)"
                  @click="openUrl(mr.webUrl)"
                  @error="avatarError[user.username] = true"
                >
                <span
                  v-else-if="index < 3"
                  class="gl-avatar-fallback"
                  :style="{ backgroundColor: avatarColor(user.username) }"
                  :title="approvedName(user)"
                  @click="openUrl(mr.webUrl)"
                >{{ initial(user) }}</span>
              </template>
              <span
                v-if="mr.approvedBy.length > 3"
                class="approved-more"
                :title="approvedTitle(mr)"
                @click="toggleApproved(mr.key)"
              >+{{ mr.approvedBy.length - 3 }}</span>
            </template>
            <i
              v-else
              class="fas fa-user-check"
              :title="t('approved_by')"
            />
          </span>

          <span
            v-if="mr.userNotesCount > 0"
            class="mr-note-count"
            :title="t('comments')"
          >
            <i class="far fa-comment" /> {{ mr.userNotesCount }}
          </span>

          <button
            v-if="isUnread(mr)"
            class="gl-icon-btn mr-mark-read"
            :title="t('mark_read')"
            :aria-label="t('mark_read')"
            type="button"
            @click="markRead(mr)"
          >
            <i class="fas fa-envelope-open" />
          </button>
          <button
            class="gl-icon-btn"
            :title="t('copy_reference')"
            type="button"
            @click="copyReference(mr, $event)"
          >
            <i class="fas fa-copy" />
          </button>
          <button
            class="gl-icon-btn"
            :title="t('open_in_new_tab')"
            type="button"
            @click="openUrl(mr.webUrl)"
          >
            <i class="fas fa-arrow-up-right-from-square" />
          </button>
        </div>

        <div
          v-if="expandedKey === mr.key"
          class="approved-popover"
        >
          <div
            v-for="user in mr.approvedBy"
            :key="`popover-${user.username}`"
          >
            {{ approvedName(user) }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import dayjs from 'dayjs'
import { reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Utils from '@/utils'
import { MR_STATE_ICONS, PIPELINE_STATUS_ICONS } from '@/utils/gitlab'

const { t } = useI18n()

const props = defineProps({
  mergeRequests: {
    type: Array,
    required: true
  },
  unreadList: {
    type: Array,
    default: () => []
  },
  error: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['mark-read', 'retry'])

const toast = ref()
const expandedKey = ref('')
const avatarError = reactive({})

const FALLBACK_ICON = { color: '#737278', icon: 'fas fa-circle' }

const isUnread = mr => props.unreadList.includes(mr.key)

// GitLab already includes the "Draft:" prefix in the title of draft MRs
const isDraftTitle = title => /^draft:/i.test(title)

const fromNow = date => dayjs(date).fromNow()

const pipelineIcon = mr => PIPELINE_STATUS_ICONS[mr.pipeline?.status] || FALLBACK_ICON

const statusIcon = mr => {
  if (mr.pipeline) {
    return pipelineIcon(mr)
  }

  if (mr.draft) {
    return { color: '#737278', icon: 'fas fa-pen' }
  }

  return MR_STATE_ICONS[mr.state] || FALLBACK_ICON
}

const stateLabel = mr => t(`state_${mr.state === 'locked' ? 'merged' : mr.state}`)

const stateBadgeClass = mr => ({
  'gl-badge-info': mr.state === 'opened',
  'gl-badge-danger': mr.state === 'closed',
  'gl-badge-success': ['merged', 'locked'].includes(mr.state)
})

const pipelineBadgeClass = mr => {
  const status = mr.pipeline?.status

  if (status === 'SUCCESS') {
    return 'gl-badge-success'
  }
  if (status === 'FAILED') {
    return 'gl-badge-danger'
  }
  if (['MANUAL', 'WARNING'].includes(status)) {
    return 'gl-badge-warning'
  }

  return ''
}

const approvedName = user => `${t('approved_by')}: ${user.name} (@${user.username})`

const approvedTitle = mr => mr.approvedBy.map(user => approvedName(user)).join(', ')

const initial = user => (user.name || user.username || '?').charAt(0)

const avatarColor = name => {
  let hash = 0

  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash)
  }

  return `hsl(${Math.abs(hash) % 360}, 60%, 45%)`
}

const toggleApproved = key => {
  expandedKey.value = expandedKey.value === key ? '' : key
}

const openUrl = url => window.open(url, '_blank')

const markRead = mr => {
  if (isUnread(mr)) {
    emit('mark-read', mr.key)
  }
}

const copyReference = async (mr, event) => {
  await Utils.copyRef(mr.iid)
  toast.value.show(event)
}
</script>
