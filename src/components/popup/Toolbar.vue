<template>
  <div class="gl-toolbar">
    <select
      :value="filter"
      class="form-select form-select-sm"
      @change="$emit('filter-change', $event.target.value)"
    >
      <option
        v-for="item in filters"
        :key="item"
        :value="item"
      >
        {{ t(`filter_${item}`) }}
      </option>
    </select>

    <input
      :value="query"
      class="form-control form-control-sm gl-search"
      :placeholder="t('search_placeholder')"
      type="search"
      @input="$emit('query-change', $event.target.value)"
    >

    <button
      v-if="unreadCount > 0"
      class="gl-icon-btn"
      :title="t('mark_all_read')"
      type="button"
      @click="$emit('mark-all-read')"
    >
      <i class="fas fa-check-double" />
    </button>
    <button
      class="gl-icon-btn"
      :title="t('refresh')"
      type="button"
      @click="$emit('refresh')"
    >
      <i class="fas fa-rotate" />
    </button>
  </div>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import { FILTER_OPTIONS } from '@/utils/gitlab'

const { t } = useI18n()

defineProps({
  filter: {
    type: String,
    default: 'all'
  },
  query: {
    type: String,
    default: ''
  },
  unreadCount: {
    type: Number,
    default: 0
  }
})

defineEmits(['filter-change', 'query-change', 'mark-all-read', 'refresh'])

const filters = FILTER_OPTIONS
</script>
