# API v2 profile follow-up

The student and lecturer profile opens over the current workspace. It reads the signed-in account from the existing session. Opening the dialog does not fetch another account record.

The items below are open. Priorities describe the suggested order of follow-up work. Any change to a shared API or data model needs review by the backend owners and affected consumers.

## P1 · Account data and actions

- [ ] **PF-01 · Email availability** — Auth and frontend

  Confirm whether the signed-in account may expose an email address and how missing values are represented. Check sign-in, session refresh and tab restoration for both roles. Show the same address on each path when supplied. Keep the translated missing-value label otherwise. Never derive an address from a username.
- [ ] **PF-02 · Edit profile** — Auth and frontend

  Agree on editable fields, validation and how saved account changes reach an active session. Keep Edit disabled until supported. Verify that saving updates the header and sidebar, cancel preserves the original values, and a failed save retains the draft. Role and student ID must remain read-only.
- [ ] **PF-03 · Change password** — Auth and frontend

  Confirm the supported verification flow, failure responses and session policy. The current control only explains that the action is unavailable. Once supported, test success, rejection, expiry and duplicate submission with synthetic accounts. Do not store or log passwords.
- [ ] **PF-04 · Persistent profile photos** — Account storage and frontend

  Confirm upload, replacement and removal behavior, accepted formats, size limits and access rules. The current photo is a temporary preview cleared by reload or logout. Verify that an accepted photo survives a new session, a rejected upload preserves the previous photo and a different account never sees the preview.

## P2 · Preferences and performance

- [ ] **PF-05 · Preference scope** — Product and frontend

  Language and time zone currently belong to the browser and can carry over to another account on the same device. Decide whether they should follow the account. Check shared-device sign-in, unavailable storage and automatic time zone changes. Preserve the UTC instant of existing deadlines and the time zone of an edit in progress.
- [ ] **PF-06 · Bundle size** — Frontend

  Both Cloudflare builds report chunks over 500 kB. Measure initial workspace and editor downloads separately. Verify that opening Profile never loads the problem or solution editor. Compare compressed sizes and first-open time before changing how these chunks load.

## Review checks

- [ ] **PF-07 · Hosted integration** — Frontend and QA

  When an authorized test environment is available, check both roles with synthetic accounts. Cover sign-in, refresh, missing email, student ID visibility, logout with an unsaved draft, and a deadline crossing midnight. Compare the saved UTC instant with the reviewed local time. Local browser validation used intercepted responses and does not cover a hosted session.
