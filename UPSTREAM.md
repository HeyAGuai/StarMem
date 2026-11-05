# Upstream

StarMem is an independent derivative of Claude-Mem, not an official release.

- Source: https://github.com/thedotmack/claude-mem
- Version: 15.9.0
- Commit: `d8bf121ae98063e5e3158befff33a9d635c0246b`
- Copyright: 2026 Alex Newman
- License: Apache-2.0 (see LICENSE and NOTICE)

Reused files:

- `src/sdk/parser.ts` -> `src/vendor/claude-mem/parser.ts`. Modified imports to use the fixed code mode and disabled worker logging; observation and summary parsing is retained.
- `plugin/modes/code.json` -> `src/vendor/claude-mem/code.json`. Original attribution and prompts are retained internally. StarMem replaces the observer name at runtime.

The local observer follows the upstream event -> model -> XML observation /
progress summary -> local storage flow. StarMem adds its own privacy checks,
independent storage, project membership, classification, outbox, team API and UI.
It does not read upstream user data or copy the installed worker, credentials,
configuration, telemetry, cloud sync, or user modifications.
