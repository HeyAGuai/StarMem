# StarMem UI Prototype Handoff

This document describes the interactive design prototype in this directory and the implementation boundary for the product UI.

For the production UI implementation, real-API acceptance results, and remaining differences, see [原型交互落地与验收](../../docs/UI_INTERACTION_ACCEPTANCE.md). This directory remains a fixture-based design reference.

## Open the prototype

Run `bun run design/prototype/build.ts`, then serve `design/prototype/` as static files. The generated `prototype.js` is a build artifact. The prototype uses local demo state only; it does not call the StarMem API.

Useful review URLs:

| Scenario | URL query |
| --- | --- |
| Unauthenticated local workspace | `?mode=local&auth=0&view=private&scenario=ready` |
| Local workspace with team account | `?mode=local&auth=1&view=shared&scenario=ready` |
| Team console | `?mode=team&auth=1&view=shared&scenario=ready` |
| Team console sign-in | `?mode=team&auth=0&view=shared&scenario=ready` |
| Loading, offline, permission, or slow state | Set `scenario=loading`, `offline`, `forbidden`, `expired`, or `slow` |

The prototype review bar can switch local/team mode, role, loading/error scenario, the next mutation failure, and the feature map. Sign-in and sign-out use their product dialogs. The failure toggle affects one operation only, so retry works without closing the dialog or changing the toggle. These controls are design-review tools, not product controls.

For the Chinese interaction specification, action inventory, and acceptance checklist, see [INTERACTION_SPEC.md](./INTERACTION_SPEC.md).

## Product boundary

| Surface | Purpose | Data boundary |
| --- | --- | --- |
| Local workspace | Private memory, local model configuration, usage, and the upload queue | Private memory remains on this device. Signing in only reveals the account's authorized project memories and sync actions. |
| Team console | Project-shared memory, repositories, members, conflict review, work items, integrations, devices, audit, and project settings | Requires a team account. It reads and changes team data only; it must never read local private memories or local model configuration. |

On local sign-out, remove team-visible data from the UI and return to private memory without deleting local private data. On team-console sign-out, return to the team sign-in screen. Project membership and server authorization are authoritative; hiding a button is not authorization.

## Current API mapping

Routes below are implemented in `src/local/app.ts` and `src/server/app.ts`. Use the server response as the source of truth for IDs, authorization, and state.

| UI area/action | Existing endpoint(s) |
| --- | --- |
| Local status, memories, activity, file freshness, handoff | `GET /api/local/state`; `GET /api/local/memories`; `GET /api/local/memories/:id/activity`; `POST /api/local/memories/:id/check-files`; `GET /api/local/handoff` |
| Add/review/retract private memory, process/retry queue, local config and locale | `POST /api/local/memories`; `PUT /api/local/memories/:id/review`; `POST /api/local/memories/:id/retract`; `POST /api/local/process`; `POST /api/local/memories/:id/retry`; `PUT /api/local/config`; `PATCH /api/local/locale` |
| Team sign-in, session, projects, project settings | `POST /api/auth/setup`; `POST /api/auth/login`; `POST /api/auth/logout`; `GET /api/me`; `GET/POST /api/projects`; `PATCH /api/projects/:id` |
| Shared memories, activity, sources, handoff, review, retract | `GET /api/projects/:id/memories`; `GET /api/memories/:id/activity`; `GET /api/memories/:id/sources`; `GET /api/projects/:id/handoff`; `PUT /api/memories/:id/review`; `POST /api/memories/:id/retract` |
| Members and team accounts | `GET/POST /api/projects/:id/members`; `DELETE /api/projects/:id/members/:userId`; `GET/POST /api/users`; `PATCH /api/users/:id` |
| Repositories and proxy settings | `GET/POST /api/projects/:id/repos`; `PUT /api/projects/:id/repos/proxy`; `DELETE /api/projects/:id/repos` |
| Devices and audit | `GET/POST /api/devices`; `POST /api/devices/:id/revoke`; `GET /api/projects/:id/audit` |
| Conflicts, work items, Git integrations | `GET /api/projects/:id/conflicts`; `PATCH /api/conflicts/:id`; `GET/POST /api/projects/:id/work-items`; `PATCH/DELETE /api/work-items/:id`; `GET /api/projects/:id/integrations`; `POST /api/projects/:id/integrations/commit` |

The current prototype includes design-only fields and actions. Before implementation, reconcile them with these API contracts:

- Project/team role editing is not represented by a dedicated endpoint in the current UI. Keep roles read-only until the server contract supports role changes.
- Work-item ownership/date/priority/status controls must use fields accepted by the existing work-item schema; confirm supported PATCH fields before wiring each control.
- Device creation returns a real one-time secret. Never persist, log, or re-display it after the creation response is dismissed. The prototype uses a fixed non-secret placeholder.
- Queue progress, request-level usage details, cached-token calculations, and the team account creation flow need response contracts or polling/streaming behavior before being treated as live features.
- Repository credentials belong only in the server's protected storage and must never be returned to the browser. Show configured/not-configured state, not the credential.

## Interaction and state contract

For every network-backed view, implement these visible states: initial loading, ready, empty, request error with retry, offline, forbidden, expired session, and prolonged loading. Preserve active query/filter/form values on retry and mutation failure. Do not present an empty result as a network failure.

For mutations:

1. Validate locally and show field-level errors without sending a request.
2. Keep the initiating control in place, show a spinner, and disable duplicate submission.
3. On success, update from the server response or refetch the affected resource, then show a short confirmation.
4. On failure, keep the dialog open and retain user input. Show an actionable error and retry path.
5. Require a confirmation for destructive operations. State what is removed and what remains.
6. Treat permission errors and expired sessions as explicit states; never silently fall back to a broader data scope.

Navigation behavior:

- Local unauthenticated users can enter private memory and local settings. Shared memory and queue actions open sign-in.
- Local authenticated users can switch between private memory, account projects, and the queue.
- The team console starts at sign-in and only shows server-backed team data after authentication.
- Project switching resets project-scoped search and pagination and loads the selected project's data.
- Guard navigation away from dirty settings/forms and give the user a keep-editing or discard choice.

## Motion and loading tokens

The prototype tokens live in `catalog.ts`; CSS implementations live in `prototype.css`.

| Interaction | Prototype timing |
| --- | --- |
| Hover/focus response | 120 ms |
| Content-panel entrance | 180 ms |
| Drawer entrance | 240 ms |
| Dialog entrance | 200 ms |
| Dialog exit | 160 ms |
| Spinner | 800 ms per rotation |
| Skeleton shimmer | 1400 ms |
| Search debounce | 300 ms |
| Show loading affordance | After 150 ms to avoid flashing on fast responses |
| Toast | 3200 ms |

Use skeletons when the content shape is known, an inline spinner for a specific action, and progress only when the server reports meaningful progress. Respect `prefers-reduced-motion`: remove movement and looping animation while retaining clear state text and accessible status announcements. Keep layout dimensions stable during loading to prevent shifts.

## Prototype coverage

The feature map lists the current local and team areas, their primary actions, and the intended API family. The working prototype includes:

- Local: private memory list/detail, review, activity/evolution, file freshness, handoff, add note, model/team connection settings, usage/cache, and sync queue.
- Team: project list, shared memory, repositories/proxy, members/accounts, conflict comparison, tasks/risks, Git source lookup, device keys, audit, project settings, and handoff.
- Shared UI states: loading, empty, error, offline, forbidden, expired, slow request, mutation failure, destructive confirmation, success toast, light/dark theme, mobile navigation, and reduced-motion styling.

All displayed entities and network outcomes are fixtures. “Login”, “save”, “upload”, “revoke”, and similar actions mutate only in-memory demo state. A page being clickable does not mean the production API is wired.

## Design and interaction reference

The companion [Figma file](https://www.figma.com/design/oXQ5D5F3tC6fc7V6O5BJdP/StarMem) contains separate local-client and server-team pages. The local page is `20:547`; the team page is `0:1`. Settings are split into independent, connected states: local model configuration `42:1710` and usage/cache `68:2204`; team project information `35:2417` and sharing rules `68:2338`. Active tabs use the primary button variant and inactive tabs use the neutral variant.

The Figma prototype now includes these connected flows:

- Local memory list to detail; content/activity/evolution tabs switch between dedicated frames with a 220 ms Smart Animate transition.
- Local file check to a loading frame and then the offline/error frame; the loading frame waits 1200 ms.
- Local private-memory creation to input → saving → either a retryable failure or a success confirmation; the saving state waits 1200 ms before success. The success action returns to the private-memory list.
- Local settings save to a dedicated saving state, a failure state that retains the configuration, or a success confirmation that returns to settings. The usage/cache view no longer presents a settings-save action.
- Local private/shared memory type and validity filters open menu states and navigate to separate result lists with matching rows and counts. Team memory includes type, validity, and list-tab result states.
- Nine team modules have dedicated role, configuration, type, connection, key, operation, or account-status filter results, including empty results.
- Local queue follows ready → classification → synchronization → completion; loading can branch to retained-record failure, whose retry restarts processing. Individual failed records can be requeued.
- Local project selection opens the account project menu. Other project fixtures show empty project data rather than reusing StarMem records.
- Local review to an editable review panel, saving state, success return, and a failure/retry branch. Click the pending “保存中…” control to demonstrate failure; otherwise the pending state advances to success.
- Local handoff summary to a copy-feedback state and back to detail.
- Local settings navigation and model/usage tabs.
- Team memory list to detail, review flow, handoff summary, prepared feedback, and retract confirmation.
- Team settings save to pending → timed success, with an optional failure branch and retry back to pending.
- Repository proxy and removal, and Git commit lookup and source inspection, use distinct controls.
- Task and risk details are separate. Every status option has pending, success, and retained-selection failure/retry states. Audit rows open the matching operation details.
- Conflict and audit refresh include two skeleton phases, success, and failure/retry while retaining the existing records.
- Team admin dialogs D01–D16 each retain the default → pending → success path. Their pending “处理中…” control can be clicked to demonstrate the failure state, whose retry returns to pending.

These are design walkthroughs with fixture states, not live API calls. The browser prototype remains the executable interaction reference for filter, search, form validation, queue, authentication, loading, retry, and mutation scenarios.

Use these timings when implementing the visual behavior:

| Interaction | Timing |
| --- | --- |
| Figma settings-tab navigation | Smart Animate, 220 ms, ease out |
| Figma detail/result navigation | Dissolve, 180 ms, ease out |
| File-check loading state | 1200 ms before the offline/error result |
| Browser content-panel entrance | 180 ms |
| Browser drawer entrance | 240 ms |
| Browser dialog entrance/exit | 200/160 ms |
| Browser spinner rotation | 800 ms |
| Browser skeleton shimmer | 1400 ms |

Figma provides editable screen and state designs; the browser prototype is the executable reference for arbitrary text input, combined filters, sorting, pagination, role changes, clipboard access, form validation, and complete in-memory CRUD. Figma filters demonstrate independent fixture states rather than preserving every combination of filters. Follow the browser behavior when implementing those combinations. Neither artifact defines a new API contract.

Recently verified interaction details:

- Task-detail status changes show an inline saving state. On simulated failure, the prior record remains unchanged, the attempted selection stays visible, and an explicit retry is available.
- Project-setting tabs animate their content panel on change.
- The browser preview serves its SVG favicon locally to avoid a misleading missing-resource error.
- Figma settings tabs switch between content-separated frames with selected/unselected variants; team save failure retains the edit path and retry reaches the success state.
- Figma local file-check click shows a loading frame before the offline/error frame.
- Figma private-memory save now has a success terminal state in addition to its input-retaining failure/retry branch; the saving frame auto-advances after 1200 ms and remains clickable to demonstrate failure.
- Figma local-settings save now has its own saving, retained-configuration failure, retry, and success states; the usage/cache page's nonfunctional save action is hidden.
- Figma local type menus are `118:2708`, `118:2871`, and `118:3042`; status menus are `128:4606`, `128:6783`, and `128:8984`. Team type/status menus are `119:1864` and `137:3666`. Options navigate to matching result states.
- The local project menu is `137:8479`. Queue phases are `136:4891`, `136:5000`, `136:5109`, `136:5218`, and `136:5327`.
- Team settings pending is `136:5480`; task/risk state menus are `138:3056` and `138:3246`.
- Ten local detail records now have their own activity, evolution, review, saving, and retry states. Their record title and private/shared scope remain consistent when switching tabs.
- Browser project resources and settings are isolated by project/local scope. Usage filters change totals and request rows, retaining filter selection while loading.
- Figma local review exposes separate default/saving/failure states with a retry path; the local handoff summary distinguishes private, non-uploaded content.
- Team handoff controls route to a project summary and prepared-feedback state; shared-memory retraction opens the existing confirmation flow.

## Verification

Build with:

```sh
bun run design/prototype/build.ts
```

The generated browser artifact is disposable; edit the TSX, CSS, catalog, or this handoff document instead.

Build and a dedicated strict TypeScript check of the prototype passed. Browser acceptance covers private-note save retry; team project, repository, member, account, device, and work creation; failed removals retaining records; retry and resulting removal/revocation; task status retry; date persistence; settings retry; project isolation; private activity labels; and queue failure/recovery. Additional state, viewport, and motion evidence is recorded in the Chinese specification. This validates fixture interactions only; production API integration, real authentication/authorization, concurrency, and deployment require separate implementation tests.
