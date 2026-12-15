import Utils from '@/utils'

const REQUEST_TIMEOUT = 30000

export const ALLOWED_FIRST = [10, 25, 50]

export const ALLOWED_STATES = ['opened', 'merged', 'closed', 'all']

export const MAX_FIRST_TOTAL = 150

export const READ_LIST_LIMIT = 200

export const ROLE_FIELDS = {
  assignee: 'assignedMergeRequests',
  author: 'authoredMergeRequests',
  reviewer: 'reviewRequestedMergeRequests'
}

export const MR_STATE = {
  CLOSED: 'closed',
  LOCKED: 'locked',
  MERGED: 'merged',
  OPENED: 'opened'
}

export const PIPELINE_STATUS = {
  CANCELED: 'CANCELED',
  FAILED: 'FAILED',
  MANUAL: 'MANUAL',
  PENDING: 'PENDING',
  RUNNING: 'RUNNING',
  SKIPPED: 'SKIPPED',
  SUCCESS: 'SUCCESS',
  WARNING: 'WARNING'
}

export const PIPELINE_STATUS_ICONS = {
  [PIPELINE_STATUS.SUCCESS]: { color: '#2ecc40', icon: 'fas fa-circle-check' },
  [PIPELINE_STATUS.FAILED]: { color: '#dd2b0e', icon: 'fas fa-circle-xmark' },
  [PIPELINE_STATUS.RUNNING]: { color: '#1f75cb', icon: 'fas fa-circle-notch fa-spin' },
  [PIPELINE_STATUS.PENDING]: { color: '#737278', icon: 'fas fa-circle' },
  [PIPELINE_STATUS.CANCELED]: { color: '#737278', icon: 'fas fa-ban' },
  [PIPELINE_STATUS.SKIPPED]: { color: '#737278', icon: 'fas fa-forward' },
  [PIPELINE_STATUS.MANUAL]: { color: '#ab6100', icon: 'fas fa-hand' },
  [PIPELINE_STATUS.WARNING]: { color: '#ab6100', icon: 'fas fa-triangle-exclamation' }
}

// WARNING / SKIPPED 在 GitLab 中同样允许合并
export const PIPELINE_PASSED_STATUSES = [
  PIPELINE_STATUS.SUCCESS,
  PIPELINE_STATUS.WARNING,
  PIPELINE_STATUS.SKIPPED
]

export const MR_STATE_ICONS = {
  [MR_STATE.OPENED]: { color: '#2ecc40', icon: 'fas fa-code-merge' },
  [MR_STATE.MERGED]: { color: '#6666c4', icon: 'fas fa-code-merge' },
  [MR_STATE.LOCKED]: { color: '#6666c4', icon: 'fas fa-code-merge' },
  [MR_STATE.CLOSED]: { color: '#dd2b0e', icon: 'fas fa-code-merge' }
}

export const FILTER_OPTIONS = ['all', 'mergeable', 'unresolved', 'conflicts', 'pipeline_failed', 'draft', 'unread']

export const baseUrl = url => (url || '').trim().replace(/\/+$/, '')

export const clampFirst = first => {
  const value = Number(first)

  return ALLOWED_FIRST.includes(value) ? value : 25
}

export const enabledTabs = tabs => (Array.isArray(tabs) ? tabs : []).filter(tab => tab.enabled)

export const firstTotal = tabs => enabledTabs(tabs).reduce((sum, tab) => sum + clampFirst(tab.first), 0)

export const isPipelinePassed = mr => !mr.pipeline || PIPELINE_PASSED_STATUSES.includes(mr.pipeline.status)

export const isMergeableMR = mr =>
  mr.state === MR_STATE.OPENED &&
  !mr.draft &&
  !mr.hasConflicts &&
  !mr.hasUnresolved &&
  isPipelinePassed(mr)

const buildTabsQuery = tabs => {
  const fields = []
  const params = {}
  const variables = []
  let total = 0

  for (const tab of tabs) {
    const field = ROLE_FIELDS[tab.role]

    if (!field) {
      continue
    }

    const first = clampFirst(tab.first)

    total += first

    if (total > MAX_FIRST_TOTAL) {
      throw new Error(`Total first must not exceed ${MAX_FIRST_TOTAL}`)
    }

    variables.push(`$${tab.role}State: MergeRequestState, $${tab.role}First: Int`)
    fields.push(`${tab.role}: ${field}(state: $${tab.role}State, sort: UPDATED_DESC, first: $${tab.role}First) { count nodes { ...MR } }`)
    params[`${tab.role}State`] = ALLOWED_STATES.includes(tab.state) ? tab.state : 'opened'
    params[`${tab.role}First`] = first
  }

  return { fields, params, variables }
}

const MR_FRAGMENT = `fragment MR on MergeRequest {
  iid
  reference
  title
  webUrl
  state
  draft
  approved
  mergeable
  detailedMergeStatus
  conflicts
  headPipeline { status detailedStatus { icon text group } }
  resolvableDiscussionsCount
  resolvedDiscussionsCount
  userNotesCount
  approvedBy { nodes { username name avatarUrl webUrl } }
  labels { nodes { title color textColor } }
  project { fullPath }
  sourceBranch
  targetBranch
  author { username name avatarUrl webUrl }
  updatedAt
  createdAt
}`

const request = async ({ token, url }, query, variables) => {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT)

  try {
    const response = await fetch(`${baseUrl(url)}/api/graphql`, {
      body: JSON.stringify({ query, variables }),
      headers: {
        'Content-Type': 'application/json',
        'PRIVATE-TOKEN': token
      },
      method: 'POST',
      signal: controller.signal
    })

    if (!response.ok) {
      const hint = [401, 403].includes(response.status) ? ' (invalid token or insufficient scope)' : ''

      throw new Error(`HTTP ${response.status}${hint}`)
    }

    const json = await response.json()

    if (json.errors?.length) {
      throw new Error(json.errors.map(error => error.message).join('; '))
    }

    return json.data
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error(`Request timeout after ${REQUEST_TIMEOUT / 1000} seconds`)
    }
    throw error
  } finally {
    clearTimeout(timeoutId)
  }
}

export const testConnection = async options => {
  const data = await request(options, `query {
  currentUser { id username name avatarUrl }
}`)

  if (!data?.currentUser) {
    throw new Error('currentUser is null (invalid token)')
  }

  return data.currentUser
}

const absoluteUrl = (base, url) => url && url.startsWith('/') ? `${base}${url}` : url

export const normalizeMR = (node, { base }) => {
  const pipeline = node.headPipeline ?
    {
      group: node.headPipeline.detailedStatus?.group || '',
      icon: node.headPipeline.detailedStatus?.icon || '',
      status: node.headPipeline.status,
      text: node.headPipeline.detailedStatus?.text || node.headPipeline.status
    } :
    null
  const unresolvedDiscussions = Math.max(0, (node.resolvableDiscussionsCount || 0) - (node.resolvedDiscussionsCount || 0))
  const mr = {
    approved: node.approved,
    approvedBy: (node.approvedBy?.nodes || []).map(user => ({ ...user, avatarUrl: absoluteUrl(base, user.avatarUrl) })),
    author: { ...node.author, avatarUrl: absoluteUrl(base, node.author?.avatarUrl) },
    conflicts: node.conflicts,
    createdAt: node.createdAt,
    detailedMergeStatus: node.detailedMergeStatus,
    draft: node.draft,
    hasConflicts: node.conflicts === true || node.detailedMergeStatus === 'CONFLICT',
    hasUnresolved: unresolvedDiscussions > 0,
    iid: node.iid,
    labels: node.labels?.nodes || [],
    mergeable: node.mergeable,
    pipeline,
    project: node.project || { fullPath: '' },
    reference: node.reference,
    resolvedDiscussions: node.resolvedDiscussionsCount || 0,
    sourceBranch: node.sourceBranch,
    state: node.state,
    targetBranch: node.targetBranch,
    title: node.title,
    totalDiscussions: node.resolvableDiscussionsCount || 0,
    unresolvedDiscussions,
    updatedAt: node.updatedAt,
    userNotesCount: node.userNotesCount || 0,
    webUrl: node.webUrl
  }

  mr.key = Utils.getUUID(mr)

  return mr
}

export const fetchMergeRequests = async (options, tabs) => {
  const enabled = enabledTabs(tabs)
  const base = baseUrl(options.url)
  const { fields, params, variables } = buildTabsQuery(enabled)

  if (!fields.length) {
    return {}
  }

  const query = `query MRs(${variables.join(', ')}) {
  currentUser {
    ${fields.join('\n    ')}
  }
}

${MR_FRAGMENT}`

  const data = await request(options, query, params)

  if (!data?.currentUser) {
    throw new Error('currentUser is null (invalid token)')
  }

  return enabled.reduce((result, tab) => {
    const connection = data.currentUser[tab.role]

    result[tab.role] = {
      mergeRequests: (connection?.nodes || []).map(node => normalizeMR(node, { base })),
      total: connection?.count ?? 0
    }

    return result
  }, {})
}
