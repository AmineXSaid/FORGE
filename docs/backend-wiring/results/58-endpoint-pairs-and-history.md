# 58: endpoint and model pairs, the setup flow, and the history side bar

2026-09-23, branch `claude/endpoint-model-health-ebc111`, on top of `9a8745c`.
Plan: `~/.claude/plans/piped-hugging-dusk.md`.

Asked for:
- **Left side bar.** "Still having trouble with the window close up of the left side window, the purple button for creating new conv sucks."
- **No Anthropic defaults.** "Remove anthropic defaults models. [The] user must set an endpoint and a model together like genesis."
- **Setup.** "Fix endpoints setup issues." Asked which ones, the user answered: all four (the first message fails; the endpoint is not active after setup; local-server problems; models dead or the wrong list).

Decided with the user: switching the pair mid-conversation takes effect from the next message.

## Result

| row | request | host result | UI effect | verdict |
| --- | --- | --- | --- | --- |
| Chat model menu | `get_claude_state`, `sdk_probe` | one row per endpoint profile (`pairRow`); CLI table and `unavailable_models` never served; `[]` with no profile | pairs only, each "model / endpoint · host · last check" | **works**: harness and isolated VS Code |
| Pick a pair | `set_model {value: <profile>}` | writes `kodact.endpointProfile` (`selection.ts`), no channel needed, never `~/.claude/settings.json`; unknown name refused | pill shows the model; next message goes to it | **works**: real VS Code, next message sent `model=llama3.2` |
| Launch model | `launch_claude` | model = the pair's model; `relayEnvironment` sets `ANTHROPIC_MODEL`, the three `ANTHROPIC_DEFAULT_*_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL` | first message answered | **works**: real VS Code, only `qwen3-coder` reached the stub |
| Endpoint that cannot start | (launch) | `EndpointUnavailableError`; no fallback to api.anthropic.com | error in the chat | **spec only** (not driven in VS Code) |
| Switch mid-conversation | config change | channels not mid-turn closed; mid-turn ones retired after `result`; webview resumes with `--resume` | same conversation continues on the new pair | **works**: real VS Code |
| Add endpoint (local runtime) | `run_endpoint_action add` | start picker detects it; name, then model (embeddings dropped); pair checked; saved and selected | chat replaces the welcome page | **works**: real VS Code, 4 of 4 symptoms |
| Add endpoint (gateway) | same | name, URL, API, key, then model listed *with* the key, ids probed, answering first; check; save | same | **spec** (`endpointSetupFlow.spec.ts`); not driven against a live gateway |
| Another model from an endpoint | same | copies address and `${secret:…}` ref; asks model and name; saves beside it | second pair in the menu | **works**: real VS Code (`ollama-llama3.2`) |
| Anthropic-wire URLs | relay, probes, listing | one builder (`urls.ts`), both base spellings; `anthropic-version` on probes and listing; `modelMap` applied; `chatPath` only for messages | health checks match what the chat hits | **spec** (`endpointUrls.spec.ts`) |
| Health sweep | `sync_endpoint_health`, schedule | one probe per endpoint (its model), no listing; `syncDue` runs one pass at a time; picker refreshed on change | "answered in …" / "did not answer: …" on each row | **spec**; the real-VS-Code rows showed "answered in 130ms" |
| Select Endpoint command | `kodact.selectEndpoint` | pairs only, no "Default (Anthropic)"; written via `selectEndpointProfile` | | **spec** (selection target); not driven |
| Detect capabilities | `kodact.detectCapabilities` | writes back to the scope that owns the profile | | **not run** (code change only) |
| History: open a row | `reveal_chat {sessionId, fromView}` | id validated (B3); `ui_command open_session` | chat opens that conversation; bar closes | **works**: real VS Code |
| History: reopen | `visibility_changed` (host push) | sent from `onDidChangeVisibility` / `onDidChangeViewState` | view comes back usable (opacity 1, clickable) | **works**: real VS Code and harness |
| History: New session / Back to chat | `reveal_chat` | new conversation / reveal only; editor-tab page never closes a side bar | | **works**: harness (payloads), real VS Code (row) |
| History: look | (none) | | official "New session" row, back glyph, plain empty text | **0 structural diffs**, 19/19 clean (`probe-oracle.js`, `.fg-sessions__root`) |
| Settings > Models | `sdk_probe`, `set_model`, `update_extension_config` | | pairs, In use, Use, hide switch, effort for the pair in use, limits | **works**: harness screenshot |
| Memory tab | `open_config_file` | `user-/project-/local-claude-md` map to the CLI's CLAUDE.md files, created empty when missing; unknown types refused | agents rows link to the Agents tab | **spec** (`openConfigHelp.spec.ts`) |

Counts: 18 rows. 10 verified in the harness or in the isolated VS Code. 7 verified by spec only. 1 not run.

Deliberately left out:
- Anthropic direct, with no endpoint. The user asked for no Anthropic defaults, so `api.anthropic.com` is reachable only as an endpoint profile with a key.
- Free-standing custom models. A model is added together with the endpoint that serves it.

## Gates

- `pnpm test`: 1854 passed, 8 skipped.
- `pnpm run typecheck:all`: clean.
- `pnpm run lint:kodact`: clean.
- Builds: `pnpm run build:webview` and `pnpm run build:extension`.

## Checklist for your VS Code (unverified until you run it)

1. Install the build, reload, and open KodAct with no `kodact.endpoints` set.
   - Expected: the welcome page. The model pill has no Claude tiers (the menu is empty).
2. Start Ollama with at least one chat model and one embedding model, then click **Set up an endpoint**.
   - Expected: Ollama shows "running now".
   - Picking it asks for a name, then the model. It never asks for an address or a key.
   - The embedding model is not offered.
3. Pick a chat model.
   - Expected: a "Checking … on localhost:11434" notification, then "where to save". After you answer, a "… is ready" toast.
   - `settings.json` has `kodact.endpoints.<name>` with `model` and `kodact.endpointProfile: <name>`.
   - Do not click the toast: the chat must already show the composer.
4. Send "hi".
   - Expected: an answer.
   - In the KodAct output channel, the relay line names your model, and no `claude-…` id reaches Ollama.
5. Run **KodAct: Add Endpoint Profile**, choose "Another model from <name>" and pick a second model.
   - Expected: a second entry `<name>-<model>`, selected.
6. In the open conversation, switch the model menu back to the first pair and send a message.
   - Expected: the reply comes from that model, in the same conversation.
7. Add your omniroute gateway as a gateway: base URL `http://localhost:20128/v1`, bearer key.
   - Expected: the model list loads (the key was asked before it). Answering models are listed first, with their timing, and `auto` is among them.
   - After saving, a message is answered.
8. Open Past Conversations in the left bar and click a conversation.
   - Expected: the chat opens that conversation, and the left bar closes.
   - Reopen the left bar: it shows its list and responds to clicks (it used to come back blank).
9. Open **KodAct: Past Conversations** as an editor tab and click "New session".
   - Expected: a new conversation in the chat. Explorer (or whatever is in the left bar) stays open.
10. In Settings > Endpoints, point `kodact.endpointProfile` at a name that does not exist, then send a message.
    - Expected: an error in the chat saying KodAct could not find that endpoint. Nothing is sent to Anthropic.

## Addendum: "please login", bypass permissions, and the hand-off

Asked for after the above:
- "When chatting with the extension I got the msg please login", then "maybe opening the cli can trigger this issue please verify".
- "The button 'by pass permission' cant be selected, please make it selectable and the logic behind it must be there."
- "Speed up the closing of the left window to move to the right windows (right window must also appear with premium transition not from the no where and it must be fast)."

Root causes:
- **Login.** Reproduced with the bundled CLI. "Open KodAct in Terminal" started the CLI with no endpoint environment, and a CLI with no key and no relay answers "Not logged in · Please run /login". Separately, a custom `ANTHROPIC_API_KEY` in `kodact.environmentVariables` was applied after the relay's token and replaced it.
- **Bypass.** KodAct had no `allowDangerouslySkipPermissions` setting and never passed the SDK option of that name (sdk.d.ts:1894). It had not ported the official launch downgrade either. The CLI refused the switch and the menu snapped back.

| row | request | host result | UI effect | verdict |
| --- | --- | --- | --- | --- |
| Open KodAct in Terminal | `open_claude_in_terminal` | the terminal gets the chat's relay address, token and model (`terminalEnvironment`); the user's own variables are kept, but never over the relay token; with no endpoint (always the case for the welcome page's `$ kodact`), it offers **Set up an endpoint** and opens the terminal on what the setup saves, and opens nothing when that is dismissed | a terminal that answers on the endpoint, never a login prompt | **spec** (`openClaudeInTerminal.spec.ts`, 53 passed); harness records the offer; not run in VS Code |
| Chat launch env | `launch_claude` | `mergeLaunchEnvironment`: the endpoint keys win over custom variables, the shadowed keys are logged by name, and the values are redacted | no "please login" from a stale custom key | **spec** (`cliLaunch.spec.ts`) |
| Bypass, setting off | `enable_bypass_permissions` | modal warning; on yes, `kodact.allowDangerouslySkipPermissions: true` at Global (machine scope); on no, nothing written | declined: stays Manual. Accepted: the pill reads "Bypass permissions" with the red composer border | **works**: harness (2 requests, decline then accept); spec 8/8 |
| Bypass, launch | `launch_claude` | SDK `allowDangerouslySkipPermissions: true` when allowed; a bypass launch while it is off becomes `default`, and the webview is told (`system/status`) | | **spec** (`bypassPermissions.spec.ts`) |
| Bypass, Shift+Tab | (none) | | the cycle includes bypass only when allowed: Manual → Edit automatically → Plan → Bypass → Manual | **works**: harness |
| Bypass, managed policy | `enable_bypass_permissions` | refused without asking | row hidden, cycle skips it | **works**: harness (`?bypassPolicy=disable`); spec |
| Mode menu look | (none) | | | **0 structural diffs**, 41/41 clean (`probe-oracle.js`, `.fg-menu__menuPopup`, bypass row present) |
| History exit | `reveal_chat {sessionId, fromView}` | the host waits `70 - elapsed` ms, then closes the side bar | fades out in 70ms (from a row: 0.76 at 29ms … 0 at 96ms) | **works**: harness, per frame. The row path used to start ~130ms late (the leaving view loaded the transcript); fixed in `SessionsPage.vue`. Sessions view with rows: 39/39 clean after removing a scoped override |
| Chat entrance | `ui_command arrive` (host push), then `visibility_changed` | `arrive` goes out before the reveal (spec: order) | held at its first frame while hidden; plays on show: 0.78 at 40ms, 0.94 at 70ms, done by 170ms | **works**: harness, per frame; `openConfigHelp.spec.ts` (order) |

Counts: 9 rows. 6 verified in the harness (and 3 of them by spec too). 3 by spec only. None of the 9 observed in real VS Code.

## Gates (after the addendum)

- `pnpm test`: 1868 passed, 8 skipped.
- `pnpm run typecheck:all`: clean.
- `pnpm run build`: passes (lint:brand, lint:tokens, lint:commands clean).

## Checklist, continued (unverified until you run it)

11. With an endpoint set, open the "/" menu and choose **Open KodAct in Terminal**, then type "hi".
    - Expected: the CLI answers from your endpoint's model. It never prints "Not logged in · Please run /login".
12. Remove every endpoint, then click `$ kodact` on the welcome page.
    - Expected: a notification, "The terminal runs on the same endpoint and model as the chat. Set one up first.", with **Set up an endpoint**.
    - Dismiss it: no terminal opens and no error appears.
    - Click it and finish the setup: the terminal opens and answers on the new endpoint. It never prints "Please run /login".
13. With `kodact.allowDangerouslySkipPermissions` unset, open the mode menu and choose **Bypass permissions**, then press Cancel.
    - Expected: a modal warning; after Cancel the mode stays as it was and user `settings.json` is unchanged.
14. Choose **Bypass permissions** again and accept, then ask for a command that would normally prompt (e.g. "run `ls`").
    - Expected: user `settings.json` has `"kodact.allowDangerouslySkipPermissions": true`, the composer has the red border, and the command runs with no permission prompt from the next message.
15. With the chat in the right side bar, open Past Conversations in the left bar and click a conversation.
    - Expected: the left bar is gone almost at once, and the chat slides in from the left with a short fade rather than appearing all at once. The chat shows that conversation.

## Recheck: every request in this session (2026-09-23)

Each message was pulled from the session transcript, including the ones sent
while work was running, and checked against the code as committed. "Harness"
means the ui-parity stub host in the Browser pane; "real VS Code" means the
isolated instance driven over CDP in an earlier pass.

| # | Request (abridged) | Where it lives | Evidence | Verdict |
| --- | --- | --- | --- | --- |
| 1 | Welcome page on the Pajamas palette: purple-500 `#7b58cf`, purple-400 `#9475db`, gray-950 `#18171d`, gray-900 `#28272d`, gray-50 `#ececef`; dark, light and high-contrast | `kodact-tokens.css` `--kodact-welcome-*`, `kodact-pajamas.css` | all five values match the primitives the welcome tokens use; `.vscode-high-contrast` and light scopes present | done |
| 2 | Keep the pixel-art illustration | `KodActWelcomeArt.vue` | harness screenshot | done |
| 3 | Headline, secondary line, question; `claude` and `settings.json` as code chips | `EndpointWelcome.vue` | harness screenshot | done |
| 4 | "Set up an endpoint" with hover, active, focus and loading states | `EndpointWelcome.vue` (`:hover`, `:active`, `:focus-visible`, `--busy` with `aria-busy`) | code | done |
| 5 | Provider chips; the keychain note on its own line with a lock | `EndpointWelcome.vue` | harness screenshot | done |
| 6 | Terminal card: `$ kodact` clickable, opening a terminal running kodact; same wording as the chat hint | `TerminalBanner.vue`, `handleOpenClaudeInTerminal` | **was broken by the "please login" fix** (it refused whenever there was no endpoint, which on the welcome page is always). Now it offers "Set up an endpoint" and opens the terminal on what the setup saves; dismissed, it opens nothing and reports nothing. `openClaudeInTerminal.spec.ts` 53/53; harness records the offer | fixed in this pass |
| 7 | Responsive, `prefers-reduced-motion` | `EndpointWelcome.vue` media queries | code | done |
| 8 | The setup button works from the first click; chat only with an endpoint, across close/reopen and reload; chat right after setup | welcome gate, `setupFlow.ts` | `firstRunFixes.spec.ts`; real VS Code (4 of 4 symptoms) | done |
| 9 | The line under the hammer changes on every new conversation, from the existing tips and cards, never the same twice | `RandomTip.vue`, `utils/tipRotation.ts` | `firstRunFixes.spec.ts` (rotation) | done |
| 10 | New Conversation resets messages, subtitle and input | `ChatPage.vue` `createNew` | harness (see results 59) | done |
| 11 | Past conversations never loads forever; empty and error states with Retry; refresh on create and delete | `SessionsPage.vue`, `session_store_changed` | `firstRunFixes.spec.ts` (7 cases); the empty state's button was later replaced, as asked, by the official "New session" row | done |
| 12 | Every row under the `[/]` button works; keyboard navigation | `ButtonArea.vue`, `CommandMenu.vue` | harness: all 18 rows clicked, each sends its request or opens its dialog or submenu (list below) | done |
| 13 | "Thinking option must be validated under [/]" | `toggle-thinking` row | harness: sends `set_thinking_level`, the menu stays open | done |
| 14 | Transitions when elements open and close | `kodact-design.css` (`kodact-pop`, hand-off, arrive) | measured per frame (kodact-design.md rows 32-33) | done |
| 15 | Anthropic design system with the Pajamas palette; the style reference | `Common/Button.vue`, tokens | measured: primary `0 0 8px 8px`, no shadow; secondary outlined 8px | done |
| 16 | Creating skills, MCP servers and agents must be simple | Settings Skills, Agents, MCP Servers, Slash Commands | each tab has its create action; `customizations.spec.ts` | done |
| 17 | Better buttons and a text-length limit in Settings | `SettingsCell.vue` (62ch), `Button.vue` | kodact-design.md row 23 | done |
| 18 | Settings: everything works, nothing "coming soon" or greyed out; consistent inputs | Settings tabs | grep: no "coming soon" and no dead disabled control; screenshots | done |
| 19 | Screenshots of the welcome page and Settings | (delivered) | | done |
| 20 | Official status-tooltip words; no em dash anywhere in the UI | `sessionStatusTooltip`, all UI strings | grep of UI strings: none left (two hits are a CLI-output regex and a model prompt) | done |
| 21 | A launch-gate test prompt | `docs/prompts/launch-gate-qa.md` | | done |
| 22 | Left bar closes badly; the purple new-conversation button | `SessionsPage.vue`, `App.vue` | rows 29-34 above; probe-oracle 39/39 | done |
| 23 | No Anthropic default models; endpoint and model together, as Genesis does | pairs | rows 1-7 above | done |
| 24 | Fix endpoint setup (all four symptoms) | `setupFlow.ts` | real VS Code | done |
| 25 | "Please login" while chatting; maybe from opening the CLI | `terminalEnvironment`, `mergeLaunchEnvironment` | addendum above | done |
| 26 | "Bypass permissions" selectable, with the logic behind it | addendum above | harness and spec | done |
| 27 | A faster left-bar close and a premium, fast entrance for the chat | addendum above | measured per frame | done |
| 28 | Messages sent while the model works, and how pending messages are treated | results 59 | spec and harness | done (see 59) |

The `[/]` rows as clicked in the harness: Attach file (file picker), Mention
file (`list_files_request`, inserts `@`), Rewind (dialog), Clear conversation
(dialog), Switch model (submenu, stays open), Effort (`apply_settings`, stays
open), Thinking (`set_thinking_level`, stays open), Output styles
(`get_output_style`, submenu), MCP servers, Hooks, Endpoints, Slash commands
and Manage plugins (`open_kodact_settings` with the matching tab), Permissions
(`list_permission_rules`, dialog), Open KodAct in Terminal
(`open_claude_in_terminal`), Focus view (`set_focus_view`, stays open), General
config (`open_config`), View help docs (`open_help`).
