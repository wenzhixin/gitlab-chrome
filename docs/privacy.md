# Privacy Policy

GitLab Notification is a Chrome extension that shows assigned, review-requested and authored merge requests from the GitLab instance you configure.

## Data Collection

The extension does not collect, transmit or sell any personal data to the developer. All requests go directly from your browser to the GitLab server you configure; nothing is sent to any third party.

## Data Stored on Your Device

Settings and cached data are kept in `chrome.storage.local` and never synced to the cloud:

- Your GitLab server URL and personal access token (PAT)
- The merge request data returned by your GitLab server
- Read/unread state, notification timestamps and display preferences

The PAT is stored as plain text in the extension's local storage so that the background worker can query your GitLab instance. It is only ever sent to the GitLab server URL you configured, and it is removed when you uninstall the extension or clear its data.

## Permissions

| Permission | Why it is needed |
|---|---|
| `alarms` | Schedule the periodic refresh of merge requests at the interval you choose |
| `notifications` | Show desktop notifications when a merge request is updated |
| `storage` | Save your configuration, cached merge requests and read state locally |
| `tabs` | Open the options page on first run and open merge requests in a new tab |
| Host permissions (`http://*/*`, `https://*/*`) | The GitLab server address is user-configurable, so the extension must be able to reach any host you enter |

## Data Retention

Cached data stays on your device until the extension is uninstalled or the extension data is cleared in Chrome. No copy is kept anywhere else.

## Analytics

The extension contains no analytics, tracking pixels, telemetry or advertising code.

## Contact

Questions or requests: https://github.com/wenzhixin/gitlab-chrome/issues
