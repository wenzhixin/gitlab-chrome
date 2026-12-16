# GitLab Notification

基于 WXT + Vue 3 + Bootstrap 5 的 Chrome 扩展（MV3），在 popup 中按 GitLab MR 列表页的样式展示三类合并请求：

- **指派给我**（`assignedMergeRequests`）
- **我作为 Reviewer**（`reviewRequestedMergeRequests`）
- **作者是我**（`authoredMergeRequests`）

按 `updatedAt` 倒序，展示状态、Pipeline、未解决评论、合并冲突四类指标，并对新 MR 弹桌面通知、在扩展图标上显示未读数。

## 1. 项目结构

```text
gitlab-chrome/
├── public/
│   └── icon-128.png              # 扩展图标（action / 通知共用）
├── src/
│   ├── entrypoints/
│   │   ├── background.js         # Service Worker：alarm 轮询、数据落库、未读/通知/badge
│   │   ├── options/
│   │   │   ├── App.vue           # Options 页外壳（Header + Form + Footer）
│   │   │   ├── index.html        # open_in_tab
│   │   │   └── main.js
│   │   └── popup/
│   │       ├── App.vue           # 600px 容器 + 未配置引导
│   │       ├── index.html
│   │       └── main.js
│   ├── components/
│   │   ├── components/           # 通用组件（Button/Form*/ListGroup/Toast…）
│   │   ├── options/              # Options.vue（两步向导）、Header、Footer
│   │   └── popup/
│   │       ├── MergeRequests.vue # 数据编排：Tab/过滤/搜索/已读
│   │       ├── Header.vue        # 三 Tab + 总数 + 未读徽标
│   │       ├── Toolbar.vue       # 过滤、搜索、全部已读、刷新
│   │       ├── List.vue          # MR 行渲染
│   │       └── common/           # Tabs / Tab 导航组件
│   ├── css/
│   │   ├── base.css              # 原子类（间距/字号等）
│   │   └── gitlab.css            # GitLab 设计 token 与 MR 行/徽标/头像/Tab 样式
│   ├── i18n/                     # en.js / zh_CN.js（键集合一致）
│   ├── plugins/index.js          # 样式引入顺序（见第 4 节）
│   └── utils/
│       ├── index.js              # storage / badge / getUUID / escapeHtml / copyRef
│       ├── gitlab.js             # GraphQL 客户端、normalizeMR、状态与图标映射
│       ├── app.js                # createAppWithI18n + dayjs relativeTime
│       └── messaging.js          # OPTIONS_SAVED / REFRESH 消息
├── eslint.config.js
├── wxt.config.js
└── package.json
```

## 2. 数据获取与展示逻辑

**一次 GraphQL 请求覆盖三个 Tab 与全部指标**（不使用 REST，也就不存在 REST 无 `head_pipeline`、`scope=reviewer` 返回 400 的问题）。三个 Tab 对应 `currentUser` 下三个连接：

| role | GraphQL 连接 | 变量 | 说明 |
|---|---|---|---|
| `assignee` | `assignedMergeRequests` | `$assigneeState` / `$assigneeFirst` | 指派给我 |
| `reviewer` | `reviewRequestedMergeRequests` | `$reviewerState` / `$reviewerFirst` | 我作为 Reviewer |
| `author` | `authoredMergeRequests` | `$authorState` / `$authorFirst` | 作者是我 |

- 只为 `enabled` 的 Tab 生成别名与变量，未启用的 Tab 不写进 query（否则 GraphQL 会报未使用变量）。
- `state` 仅允许 `opened|merged|closed|all`；`first` 仅允许 `10|25|50`，启用 Tab 合计 ≤150。
- 返回 `count` 与 `nodes`；`count` 是当前查询范围的总数，Tab 标题括号内优先用它，配置了项目范围过滤时改用过滤后条数。
- 请求带 `AbortController` 30 秒超时；HTTP 非 2xx、`errors` 非空、`currentUser` 为 `null` 都转成可读错误。

数据落 `chrome.storage.local`（JSON 字符串），每个 role 一份：

```js
{
  assignee: {
    mergeRequests: [],   // normalizeMR 结果，updatedAt 倒序
    total: 0,            // 连接 count（有项目范围过滤时为过滤后条数）
    unreadList: [],      // 未读 key
    readList: [],        // 已读 key，LRU 裁剪到 200
    lastRead: 0,         // 毫秒时间戳
    lastNotified: 0,     // 毫秒时间戳
    error: false
  }
}
```

- **未读判定**：`updatedAt > lastRead && !readList.includes(key)`；`key = project.fullPath + '!' + iid + 更新时间`，MR 一旦更新 key 变化，重新变为未读。
- **首轮不打扰**：某 role 首次加载（无 `lastRead`）先写入 `Date.now()` 并跳过该 role 的通知，避免存量 MR 全部弹窗。
- **通知**：仅 `updatedAt > lastNotified` 且状态在 `notifyStates` 内的 MR 才通知，单次刷新跨 Tab 最多 4 条，5 秒后自动关闭；即使通知关闭也会推进 `lastNotified`，重新开启时不会补发旧通知。
- **badge**：把已启用 Tab 的 `unreadList` 合并后按 key 去重计数；请求失败显示 `x`。popup 打开时若缓存带有失败标记会自动重试一次，恢复网络后无需等到下一个 alarm。
- **已读**：点击整行或未读行右侧的“标记已读”按钮，把 key 从包含该 MR 的启用 role 的 `unreadList` 移除并写入各自 `readList`（不改 `lastRead`），不包含该 MR 的 Tab 保持不变。“全部已读”清空 `unreadList`/`readList` 并把 `lastRead` 置为当前时间。
- **过滤**：`all / mergeable / unresolved / conflicts / pipeline_failed / draft / unread`，与标题搜索可组合。「可合并」是四个问题过滤的逻辑与非：仅 `state === 'opened'` 且非 Draft、无冲突、无未解决评论、Pipeline 通过（无 pipeline 或 SUCCESS/WARNING/SKIPPED）时命中；RUNNING/PENDING/MANUAL/CANCELED 既不算通过也不算失败，只出现在「全部」。子条件部分满足时按各自命中的问题过滤展示（可同时命中多个），「可合并」与四个问题过滤两两互斥；下拉中「可合并」紧跟「全部」，默认选中仍是「全部」，历史存储里的非法过滤值回退为「全部」。
- 同一个 MR 可以同时出现在两个 Tab（例如既是作者又是指派人），各 Tab 忠实展示，只有 badge 去重。
- Service Worker 由 `alarms` 定时刷新，并有每分钟的 alarm keep-alive；配置保存后发 `OPTIONS_SAVED` 重建后台实例，popup 的刷新按钮发 `REFRESH`。

## 3. 字段映射

| GraphQL 字段 | 指标 | GitLab MR 列表元素 | 插件呈现 |
|---|---|---|---|
| `state` | MR 状态 | 左侧状态圆图标 | 状态徽标 + 无 pipeline 时的左图标 |
| `draft` | 草稿 | 标题前缀 `Draft:` | 标题内 `Draft:` 前缀（标题已含时不重复） |
| `headPipeline.status` / `detailedStatus` | Pipeline | `li.issuable-pipeline-status > a.ci-icon-*` | 左图标优先取 pipeline 状态；右侧徽标显示 `detailedStatus.text`（如 `Passed`） |
| `resolvableDiscussionsCount - resolvedDiscussionsCount` | 未解决评论 | 评论线程徽标 `8 of 10` | `unresolved of total` 徽标，未解决数 > 0 时琥珀色 |
| `conflicts` / `detailedMergeStatus === 'CONFLICT'` | 合并冲突 | 冲突警告 | 左侧警告图标 + 红色“存在冲突”徽标 |
| `approved` / `approvedBy { nodes }` | 审批 | 审批徽标与头像 | 重叠头像组（16px、-4px 重叠、最多 3 枚 + `+N` 折叠+气泡），空头像回退首字母色块 |
| `labels { nodes }` | 标签 | 标题后的标签 pill | 用后端 `color` / `textColor` 渲染 |
| `project.fullPath` + `iid` | 项目与编号 | `fullPath!iid` | meta 行，可复制 `!iid` |
| `sourceBranch` / `targetBranch` | 分支 | `source → target` | meta 行 |
| `author` | 作者 | `by xxx` | meta 行 `by author.name` |
| `updatedAt` | 更新时间 | `updated 1 hour ago` | meta 行相对时间（dayjs，跟随语言） |
| `userNotesCount` | 评论数 | 评论计数 | 右列评论计数 |
| `webUrl` | 链接 | 标题链接 | 标题新标签打开 |

`mergeStatus` 已废弃，不使用；`blocking_discussions_resolved` 在项目未开启“所有讨论必须解决”时恒为 true，也不使用。`mergeable === false` 在讨论未解决时同样为 false，因此冲突只由 `conflicts` / `detailedMergeStatus` 判定。

## 4. 样式对齐

样式引入顺序固定（`src/plugins/index.js`）：`base.css` → `bootstrap.min.css` → `fontawesome` → `gitlab.css`。`gitlab.css` 必须最后引入，否则 Bootstrap 会反向覆盖。

| 用途 | 取值 |
|---|---|
| 正文 | `#333238`（14px） |
| 次要信息 / meta | `#737278`（12px） |
| 链接 / 选中 Tab 下划线 | `#1f75cb` |
| 成功图标 | `#2ecc40`（文字 `#108069`） |
| 危险 | `#dd2b0e` |
| 警告 | `#ab6100` |
| 合并/锁定 | `#6666c4` |
| 边框 / hover 背景 | `#dcdcde` / `#f5f5f5` |

GitLab sprite 在扩展内不可直接引用，统一映射到 FontAwesome：

| GitLab 图标 | 插件图标 | 颜色 |
|---|---|---|
| `status_success` | `fa-circle-check` | `#2ecc40` |
| `status_failed` | `fa-circle-xmark` | `#dd2b0e` |
| `status_running` | `fa-circle-notch fa-spin` | `#1f75cb` |
| `status_pending` | `fa-circle` | `#737278` |
| `status_canceled` | `fa-ban` | `#737278` |
| `status_skipped` | `fa-forward` | `#737278` |
| `status_manual` | `fa-hand` | `#ab6100` |
| `status_warning` | `fa-triangle-exclamation` | `#ab6100` |
| `merge` / MR 状态 | `fa-code-merge` | opened 绿 / merged、locked 紫 / closed 红 |
| `draft` | `fa-pen` | `#737278` |

其他对齐点：MR 行三列 flex + 1px 底边框 + hover 浅灰；徽标为 GitLab `.gl-badge` 风格（小圆角、1px 边框、11px 字）；标签 pill 直接使用后端颜色；Tab 为文字 + 总数 + 未读徽标，选中项 2px 蓝色下划线。

## 5. 权限与 PAT

| 项 | 说明 |
|---|---|
| `permissions` | `alarms`（定时刷新）、`notifications`（桌面通知）、`storage`（配置与缓存） |
| `host_permissions` | `http://*/*`、`https://*/*`（GitLab 地址可配置）；固定域名时可收窄 |
| PAT scope | `read_api` 或 `api` |
| PAT 存储 | 明文保存在 `chrome.storage.local`，仅本机、不上传；不使用 URL query 传 token |

扩展没有 content script，不读取页面 Cookie / DOM；首次运行通过 `chrome.runtime.openOptionsPage()` 打开设置页，MR 链接直接用 `<a target="_blank">` 打开，均无需 `tabs` 权限。

## 6. 构建 / 调试 / 验证

```bash
cd gitlab-chrome
yarn install          # postinstall 会执行 wxt prepare
yarn build            # 产物在 output/chrome-mv3
yarn lint             # eslint src，零 error
```

调试：`chrome://extensions` 开启开发者模式 → “加载已解压的扩展程序” → 选择 `output/chrome-mv3`。修改代码后重新 `yarn build` 并在扩展页点“重新加载”。

验证要点：

1. `output/chrome-mv3/manifest.json` 含 `alarms/notifications/storage` 且不含 `tabs`，`action.default_popup` 为 `popup.html`，`options_ui.page` 为 `options.html` 且 `open_in_tab: true`，`background.service_worker` 存在。
2. 首次打开 Options 落在第一步，填地址 + PAT 点“下一步”应显示当前用户名；无效 token 会提示 HTTP 401/403。
3. popup 各 Tab 标题括号内的数字等于该查询范围的 `count`（配置项目范围时为过滤后条数），列表 `updatedAt` 倒序。
4. 点击未读行或行内“标记已读”按钮后蓝点与按钮消失、badge 减 1（“仅未读”过滤下该行同时消失）；不包含该 MR 的 Tab 未读数不变；“全部已读”后 badge 归 0；同一 MR 跨 Tab 只计 1 次。
5. 七种过滤与标题搜索可组合，顺序仍为 `updatedAt` 倒序；「可合并」选中的结果与四个问题过滤的结果无交集。
6. 把刷新间隔设为 1 分钟，更新一条指派给自己的 MR，下一个 alarm 应弹通知（5 秒后消失）；改坏 token 后刷新，popup 显示错误条、badge 显示 `x`。
7. 断网时等一次自动刷新（badge 显示 `x`），恢复网络后直接打开 popup：列表刷新、错误条消失、badge 恢复为未读数，无需等待下一个 alarm 或手动点刷新。
8. Service Worker 控制台无未处理异常；切换中英文后相对时间与通知文案同步。

## 7. 发布新版本

打包与提交走 WXT 的 `wxt submit`（底层 `publish-browser-extension`，使用 Chrome Web Store API v2，v1.1 已于 2026-10-15 停用）。API 只能更新已有扩展，不能新建商品；首次创建商品、填写商品详情与隐私权页面仍需在开发者信息中心手动完成。

**一次性配置（敏感凭据由发布者本人填写）：**

1. Google 账号开启两步验证；Google Cloud 控制台启用 Chrome Web Store API，配置 OAuth 同意屏幕。
2. 创建服务账号（Service Account），下载 JSON 密钥；在 Chrome 应用商店开发者信息中心 → 发布者设置中把该服务账号邮箱添加为 API 访问成员。
3. 复制 `.env.submit.example` 为 `.env.submit`（已 gitignore），填入：
   - `CHROME_PUBLISHER_ID`：开发者信息中心 URL `/devconsole/<publisher-id>` 中的那段
   - `CHROME_EXTENSION_ID`：扩展 ID，即商店详情页 URL 中的那段
   - `CHROME_SERVICE_ACCOUNT_CLIENT_EMAIL` / `CHROME_SERVICE_ACCOUNT_PRIVATE_KEY`：服务账号 JSON 密钥里的 `client_email` 与 `private_key`（保留 `\n` 原样，`wxt submit init` 会自动把 `\n` 转成真实换行）

`.env.submit` 也可用 `yarn wxt submit init` 交互式生成。

**每次发布：**

```bash
# 1. 先在 package.json 提升 version（manifest 版本号来自这里）
# 2. 打包并本地验证
yarn lint
yarn zip

# 3. 先用 dry-run 验证凭据与连通性（不上传、不提交审核）
yarn wxt submit --dry-run --chrome-zip output/*-chrome.zip

# 4. 正式上传并提交审核（审核通过后自动公开发布）
yarn release
```

`yarn release` 等于 `wxt submit --chrome-zip output/*-chrome.zip`。想只上传不打审核，设 `CHROME_SKIP_SUBMIT_REVIEW=true`；想审核通过后先暂存、稍后手动发布，设 `CHROME_PUBLISH_TYPE=STAGED_PUBLISH`。CI 中把 `.env.submit` 的各项作为 secrets 注入即可。

## 8. 已知限制

- **GraphQL 复杂度**：实例 `max_complexity = 300`，因此单 Tab 条数只提供 10/25/50，启用 Tab 合计 ≤150（保存时校验）；条数超限时请调小，不会拆成多次请求。
- **无 `totalCount`**：用连接上的 `count` 作为 Tab 总数，它代表当前 `state` 查询范围的总数，可能与 GitLab 页面 `Active 66` 这类跨范围计数不一致。
- **项目范围是客户端过滤**：`projects` 填 `project.fullPath` 或带 `/` 的前缀（`group/app` 不会匹配 `group/app2`），服务端仍按 `first` 取前 N 条，过滤后可能少于配置条数甚至为空；此时 Tab 数字显示过滤后的条数。
- **只支持 GraphQL**：需要 GitLab 13.x+ 与 `read_api`/`api` scope，不提供 REST 降级。
- **图标与徽标为近似对齐**：GitLab 前端 sprite 无法在扩展内复用，图标以 FontAwesome 近似映射（见第 4 节）。
- **通知不跨 Tab 去重**：同一个 MR 同时命中两个 Tab 时可能弹两次通知，但共享单次刷新 4 条的上限；badge 才会按 key 去重。
