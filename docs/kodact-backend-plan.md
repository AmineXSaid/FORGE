# KodAct on KodAct: plan for replacing the Claude Code CLI backend

**Status:** step 0 done (the four commits are on `ccr-6fb3cb53-hks5rs`: 155 test files pass, typecheck and build pass). Nothing else built yet. Written 2026-12-08.
**Decision:** KodAct for VS Code drops the Claude Code CLI (`claude.exe`) and runs
**KodAct** (`kodact`, the Rust CLI that was called KodAct) as its only backend.
This replaces `docs/kodact-desktop-plan.md` §3.1, which kept `claude` as the default
and called the switch "not decided".

---

## 0. Base branch: `claude/dazzling-cori-sdq7bx`, plus four commits

`claude/dazzling-cori-sdq7bx` (190 commits, 2026-10-08) holds every other KodAct
branch except these:

| Commit | Branch | What | Bring in? |
| --- | --- | --- | --- |
| `e646b77` | `ccr-6defd146-hqpzyo` | Open KodAct in Terminal is back on, no "(soon)" | **Yes.** One conflict in `ButtonArea.vue`: keep the Alpha mode row from HEAD, drop `soon: !TERMINAL_AVAILABLE` from the fast-mode rows |
| `8a1348f` | `ccr-6defd146-hqpzyo` | `docs/test-plan.md`, a test for every button | **Yes** |
| `3afcb6b` | `ccr-6defd146-hqpzyo` | Settings: remove "Login Method" and "API Key Helper" | **Yes.** On KodAct these two `claude` settings mean nothing anyway |
| `417350c` | `ccr-8d2fbeaa-673406` | `kodact-acceptance/make_fixtures.py` | **Yes**, it's the acceptance fixtures the proof step reuses |
| `94f307c` | `claude/clever-albattani-4zcxv8` | Earlier draft of the desktop plan's §3.1 | No. `b33e7ec` replaced it, and this plan replaces both |
| `e0db2d7` | `claude/pcap-analyzer-kodact-9oh1tz` | PCAP analyzer prompt | No, not KodAct |
| `4bb0d79` | `other-files` | Non-KodAct files | No |

Step 0 cherry-picks the four "Yes" commits onto `dazzling-cori` and confirms that
`pnpm test` and the e2e run still pass. That branch is the starting point for
everything below.

---

## 1. Architecture: keep the Agent SDK, change the binary it runs

```
webview (Vue)  ──►  extension host (Node)  ──►  @anthropic-ai/claude-agent-sdk  ──stream-json──►  kodact
                         │                                                                          │
                         └── endpoint relay (phase 1 only) ◄──────── KODACT_BASE_URL ───────────────┘
```

KodAct already starts the backend through the SDK's `pathToClaudeCodeExecutable`
(`ClaudeSdkService.ts:707`) and uses only the `Query` API, so pointing that option at
`kodact` is the smallest change. KodAct's 161 spec files, the parity harness and the e2e
scenarios keep testing the same surface.

**Rejected: KodAct writes its own transport straight to `kodact`.** That would remove the
SDK dependency, but it means rewriting the whole of `ClaudeSdkService` and
`ClaudeAgentService` (4,500 lines), with no oracle to test the rewrite against. That can
be considered once KodAct is the only backend and the SDK is the only thing still named
after Claude. It isn't part of this plan.

**What this costs:** KodAct has to answer **exactly** what the SDK sends. So the SDK
version is pinned (`0.3.274` exactly, not `^0.3.274`), and `test/protocolDrift.spec.ts`
fails when an upgrade adds a flag or control request that KodAct doesn't know.

---

## 2. The gap, measured on both repositories today

KodAct is at `d7a8aeb`. The desktop plan measured KodAct at `956d19a`. Since then
KodAct has added `stop_task`, `mcp_toggle`, `mcp_reconnect` and `get_context_usage`.

### 2.1 Launch flags: `kodact` exits on argument parsing today

| Flag the SDK or KodAct passes | Who passes it | KodAct today |
| --- | --- | --- |
| `--output-format stream-json --input-format stream-json --verbose` | SDK, always | done |
| `--permission-prompt-tool stdio`, `--include-partial-messages`, `--replay-user-messages`, `--resume`, `--fork-session`, `--model`, `--fallback-model`, `--permission-mode`, `--settings`, `--setting-sources`, `--debug`, `--add-dir`, `--plugin-dir`, `--mcp-config`, `--append-system-prompt`, `--max-turns` | SDK / `kodactBaseCliArgs` | done |
| `--thinking adaptive\|disabled`, `--max-thinking-tokens <n>`, `--thinking-display <mode>` | SDK, from `Options.thinking` (`ClaudeSdkService.ts:456`) | **missing** |
| `--await-initialize` | SDK, whenever in-process hooks are set, and KodAct always sets them | **missing** |
| `--debug-to-stderr` | `kodactBaseCliArgs` (`cliArgs.ts:175`) | **missing** |

### 2.2 Control requests: what KodAct calls, and what KodAct answers

| Request | KodAct call sites | KodAct today | What breaks without it |
| --- | --- | --- | --- |
| `initialize` with **SDK callback hooks** | 1 (13 hook entries, `ClaudeSdkService.ts:537-668`) | **partial**: hooks are ignored | Every KodAct guard: loop, repeat, stop gate, edit diagnostics, the risk check |
| `hook_callback` (CLI → host) | (answered by the SDK) | **missing** | Same as above: it's how the hooks are called |
| `apply_flag_settings` | 5 | **missing** | Effort, Ultracode, settings applied live |
| `get_settings` | 6 | **missing** | Settings page, effort badge |
| `update_settings` | 1 | **missing** | Settings page writes |
| `list_permission_rules` | 7 | **missing** | The permission-rule menu |
| `mcp_set_servers` | 3 | **missing** | MCP edits from the UI, the Chrome MCP |
| `interrupt`, `set_permission_mode`, `set_model`, `set_max_thinking_tokens`, `mcp_status`, `rewind_files`, `stop_task` | 9, 7, 3, 4, 3, 4, 3 | done | Check the shapes against the SDK's types (§4, K9) |

### 2.3 Storage and environment

| KodAct assumes | KodAct does | Effect |
| --- | --- | --- |
| Sessions in `~/.claude/projects/<key>/*.jsonl`, read by the SDK's `listSessions`, `forkSession`, `renameSession` and `getSubagentMessages` without running a CLI | `$KODACT_HOME/state` (falling back to `~/.kodact/state`), its own project key (contract C5) | The sessions list, history, fork and rename all show nothing |
| Settings in `~/.claude/settings.json`, `.claude/settings*.json` (`settingsWhitelist.ts`, `settingsPageWrites.ts`) | `~/.kodact/settings.json`, `.kodact/settings*.json` | The settings page writes files KodAct never reads |
| `--settings ~/.claude/kodact.json` | Reads any `--settings` path | Works, but the file should move to `~/.kodact/kodact.json` |
| `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_*_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL` (`endpointService.ts:78`) | `KODACT_BASE_URL`, `KODACT_API_KEY`, `KODACT_AUTH_TOKEN`, its own model settings | Custom endpoints miss the relay |
| `CLAUDE_CODE_*` variables (ENTRYPOINT ×6, TOOLS ×3, MAX_CONTEXT_TOKENS, ENABLE_TASKS, BUBBLEWRAP and 5 others) | `KODACT_*` | Each one either needs a `KODACT_` equivalent or gets dropped |
| `claude` in a terminal (`terminalLaunch.ts`), `claude doctor` (`doctor.ts`) | `kodact`, `kodact doctor` (if it exists) | Open in Terminal and the health check run the wrong binary |

---

## 3. Design decisions

1. **KodAct only, no `kodact.cliBackend` setting.** While the migration runs, `claude`
   stays reachable through one hidden setting, `kodact.dev.referenceCli`, used only by
   `protocolDrift.spec.ts` as the oracle. Phase 5 removes it.
2. **KodAct stops reading KodAct's files; KodAct answers for them.** Sessions and settings
   go through KodAct, not through file paths KodAct would have to keep in step with:
   - Settings through `get_settings` / `update_settings` / `apply_flag_settings` (§2.2).
     `settingsWhitelist.ts` becomes a filter on what the page may send, not a file writer.
   - Sessions, which have to work with no session running, through a new subcommand:
     `kodact sessions list|show|rename|fork|subagent --json --cwd <dir>`. KodAct's
     `ClaudeSessionService` calls it in place of the SDK utilities.

   KodAct then owns its own storage format, and KodAct never parses it.
3. **The relay stays in phase 1.** It handles auth exchange, mTLS, proxies, header
   injection and image budgets, which KodAct doesn't do for an arbitrary profile. KodAct
   points `KODACT_BASE_URL` at the relay, using the Anthropic wire. Phase 4 then sends
   profiles that KodAct can serve itself (OpenAI-compatible, Gemini, Anthropic with a
   plain key) straight to KodAct, and leaves the relay only to the profiles that need it.
4. **KodAct's guards and KodAct's failure recovery must not both act on the same
   failure.** KodAct already repairs tool calls (`kodact-api/src/repair.rs`), refuses
   cut-off tool calls, and runs its own loop guards. Once callback hooks work (K2),
   each KodAct guard is compared with KodAct's equivalent on the eval subset. Each one is
   either kept, or dropped because KodAct already does it (§6, F9).

---

## 4. Work in KodAct (`AmineXSaid/KodAct`)

Every item follows `KODACT.md`:
- `Goals: compatibility / <metric>`
- a `docs/PARITY.md` row, with a test that drives it through `kodact` with stream-json
  and that fails without the change
- an eval task in `evals/tasks/`
- an `OWED.md` row wherever `kodact-eval` can't run

The wire shapes come from the SDK's `sdk.d.ts` and `sdk.mjs` at 0.3.274. Use the exact
names the SDK sends, never a KodAct rename, and keep them in `kodact-api/src/messages.rs`
or the host module, as the naming rule requires.

| # | Item | Effect for a KodAct user | Test from the entry point |
| --- | --- | --- | --- |
| K1 | Accept `--thinking`, `--max-thinking-tokens`, `--thinking-display`, `--debug-to-stderr`. Map them onto KodAct's existing thinking settings | Any SDK host can start `kodact`, not just KodAct | `e2e::sdk_launch_line_is_accepted`: the exact argv the SDK builds |
| K2 | `--await-initialize`, plus **SDK callback hooks** in `initialize`: store each `{event, matcher, callback_ids}`, and when an event matches, send a `hook_callback` control request to the host and apply its `SyncHookJSONOutput` exactly like a command hook's JSON (C11) | An IDE can make policy decisions in-process, with no shell scripts | `e2e::host_hook_blocks_a_tool_call`: the host's PreToolUse callback denies a Bash call, and the turn goes on without running it |
| K3 | `get_settings`, `update_settings`, `apply_flag_settings` (flag layer, highest priority, lost when the process ends) | Settings change live from any host | `e2e::host_changes_effort_mid_session` |
| K4 | `list_permission_rules` (rules with their source), in the SDK's `SDKControlPermissionRulesState` shape | A host can show and edit rules | `e2e::host_lists_rules_by_source` |
| K5 | `mcp_set_servers` (add, replace or remove servers by scope, then reconnect) | MCP servers can be managed from the IDE | `e2e::host_adds_an_mcp_server_and_uses_it` |
| K6 | `kodact sessions list\|show\|rename\|fork\|subagent --json` | Scripts and IDEs can browse sessions with no session running | `cli::sessions_json_round_trip` |
| K7 | `KODACT_ENTRYPOINT` (tags sessions and telemetry with `kodact-vscode`), and an audit of the `CLAUDE_CODE_*` names KodAct sets: each gets a `KODACT_` equivalent or is listed as dropped | — | unit + e2e |
| K8 | `kodact doctor --json` (version, endpoint, auth, MCP), if it doesn't exist yet | `doctor.ts` reports real health | `cli::doctor_json` |
| K9 | Fixture pass: record the SDK's actual traffic against `kodact` for every subtype in §2.2, and mark the rows `observed` instead of `inferred` | The protocol rows stop being guesses | the fixtures themselves |

**Order:** K1 → K2 → K3 → K4 → K5 → K6 → K7/K8 → K9. K1 and K2 come first because
without them `kodact` won't start under the SDK, or KodAct's guards won't run.
Starting from K3, each item turns on one KodAct feature that phase 2 can test.

---

## 5. Work in KodAct (this repository)

| # | Item | Files |
| --- | --- | --- |
| F0 | Step 0: cherry-pick the four commits, pin the SDK at exactly `0.3.274` | `package.json`, `ButtonArea.vue` |
| F1 | `findKodactBinary`: `kodact.kodactPath`, else `kodact` on `PATH`, else the binary bundled with the extension. Show an error that says what's missing and how to install it (`cargo install kodact-cli`, or the release download) | `cliLaunch.ts` (renamed `backendLaunch.ts`), `ClaudeSdkService.ts:672,707,934` |
| F2 | Environment mapping: `relayEnvironment` sets `KODACT_BASE_URL` / `KODACT_AUTH_TOKEN` and KodAct's model variables, and `CLAUDE_CODE_*` become the K7 names | `endpointService.ts`, `ClaudeSdkService.ts`, `stopGate.ts`, `agents/scope.ts` |
| F3 | `kodact.json` and every settings path move to `~/.kodact/` and `.kodact/`. The settings page reads through `getSettings()` and writes through `updateSettings()` | `settingsWhitelist.ts`, `settingsPageWrites.ts`, `claudeSettings.ts`, `settingsFile.ts` |
| F4 | `ClaudeSessionService` calls `kodact sessions … --json` instead of the SDK's utilities and `~/.claude/projects` | `ClaudeSessionService.ts`, `sessionList.ts`, `forkConversation.ts`, `sessionStoreWatcher.ts` (watches `$KODACT_HOME/state`) |
| F5 | Terminal and doctor run `kodact`. "Open KodAct in Terminal" runs `kodact --resume <id>` | `terminalLaunch.ts`, `terminalBrand.ts`, `doctor.ts` |
| F6 | `cliArgs.ts`: the `SDK_DERIVED_FLAGS`, `PROTOCOL_FLAGS` and `SETTING_OWNED_FLAGS` lists, checked against KodAct's `--help` | `cliArgs.ts`, `test/cliArgs*.spec.ts` |
| F7 | Bundle `kodact` in the `.vsix` per platform (win32-x64, darwin-arm64/x64, linux-x64), with a checksum and a minimum-version check at activation | `esbuild.ts`, `scripts/`, `.vscodeignore` |
| F8 | Text and UI: wherever the UI says "Claude Code CLI", say "KodAct". The `package.json` descriptions and the README's "built on Claude Code" change. `CLAUDE.md` changes in **phase 1**, not last: its opening line ("the Claude Code CLI as the backend"), B6 (settings layers under `~/.claude`) and B8 ("against the real CLI" now means `kodact`) | `CLAUDE.md`, `package.json`, `README.md`, webview strings |
| F9 | Guard dedupe (decision 4): for each guard in `src/kodact-sdk/guards/`, run the eval subset with and without it on KodAct. Keep a guard only if it measurably helps | `kodact-sdk/guards/*`, a report in `docs/` |
| F10 | Phase 5: remove `kodact.dev.referenceCli`, the SDK session-utility imports and every `~/.claude` path. Rename `services/backend/` to `services/backend/` | everything above |

---

## 6. Phases and how each one is proved

| Phase | Contents | Done when |
| --- | --- | --- |
| **1. Boots** | K1, K2; F0, F1, F2 | Chat, tool calls, permission prompts and every guard work in the extension on `kodact`; `protocolDrift.spec.ts` passes against both binaries |
| **2. Controls** | K3, K4, K5; F3, F6 | Effort, Ultracode, the settings page, the permission-rule menu and MCP edits work. The ui-parity harness passes |
| **3. Sessions** | K6, K7, K8; F4, F5 | History, resume, fork, rename, subagent transcripts, Open in Terminal and doctor all work. The e2e scenarios pass, including the code-server run from step 48 |
| **4. Endpoints native** | F2 extended: OpenAI-compatible, Gemini and plain-key Anthropic profiles skip the relay | The same e2e run passes on a relay profile and a native profile. `kodact-eval compare` shows native is no worse |
| **5. Only KodAct** | K9; F7, F8, F9, F10 | No `claude` binary on the test machine and everything passes. The `.vsix` installs and works on a clean Windows machine |

### Phase 1 status (2026-12-08)

Done and proved:

- **K1, K2** (KodAct `6447d08`): the SDK's launch line is accepted, and SDK callback
  hooks run through `hook_callback`. `e2e::sdk_launch_line_is_accepted` and
  `e2e::host_hook_blocks_a_tool_call` fail on the commit before.
- **F1, F2**: the extension finds `kodact` (`kodact.kodactPath`, the bundled
  binary, PATH; never `claude`), passes the relay as `KODACT_BASE_URL`,
  `KODACT_AUTH_TOKEN` and `KODACT_MODEL`, and the build bundles `kodact`.
- `test/kodactBackendE2E.spec.ts` (opt-in, `KODACT_CLI_E2E=1`) drives the SDK's
  `query()` into the real `kodact` through the relay: a streamed reply, a
  `can_use_tool` prompt before Bash, a UserPromptSubmit context and a PreToolUse
  deny. 3/3 pass; all three fail on `kodact` from before K1/K2.
- `test/hermesAgentE2E.spec.ts` on `kodact`: 4/4 pass.

Guards (`test/cliGuardsE2E.spec.ts` on `kodact`): **10 of 11 pass**. What closing the
other six took:

| Scenario | Cause | Fix |
| --- | --- | --- |
| a claim no tool call backs (SDK and CLI mode) | a Stop hook's `additionalContext` did not continue the turn; Stop input had no `last_assistant_message` | KodAct: both, `engine::stop_hook_context_continues_the_turn_and_sees_the_reply` |
| a model that repeats itself, CLI mode | KodAct ran only `type: "command"` hooks; the terminal's guards are HTTP hooks, so none ran and the run looped until killed (the memory exhaustion seen before) | KodAct: HTTP hooks, `e2e::http_hook_from_settings_blocks_a_tool_call` |
| 48a: a cut-off Write is not run | the relay recognised only the reference CLI's `InputValidationError` prefix; kodact says "The required parameter `content` is missing" | relay: `SCHEMA_ERROR` in `errorHints.ts`, specs in `toolErrorHints.spec.ts` |
| an Edit whose `old_string` is not in the file | kodact's Edit re-indents a tab/space mismatch and succeeds | spec: a truly absent `old_string`; kodact names the closest line itself |
| the gateway reads only the start of the prompt | kodact's prompt is smaller; 4,096 reported tokens is not under half of it | spec: report 1,024 |

48b (Alpha mode) was removed by the user on 2026-12-08, with its scenario; every
remaining scenario passes on kodact.

### Phase 2 status (2026-12-08)

| Item | What | Proof (fails on `kodact` before phase 2) |
| --- | --- | --- |
| K3 | `get_settings` (`effective`, `sources`, `applied`), `apply_flag_settings` (session-only flag layer, `null` clears, invalid values refused, effort / model / fast / thinking / output style applied live; `ultracode` runs effort `xhigh`), `update_settings` (`localSettings`, `outputStyle` only) | KodAct `e2e::host_changes_effort_mid_session`, `e2e::host_writes_output_style_to_local_settings`; here "changes effort through the flag layer" |
| K4 | `list_permission_rules` in the SDK's `SDKControlPermissionRulesState` shape, with `source` and `editability`; the hidden `kodact edit-permission-rules --json` the extension's `pe.edit` runs. Listing re-reads the rule files, so a rule the IDE saved is in effect at once | KodAct `e2e::host_lists_rules_by_source`; here "saves a rule with the extension's edit-permission-rules run" |
| K5 | `mcp_set_servers`: host servers (scope `dynamic`) started, restarted on a changed config, stopped when left out; their tools join the next turn | KodAct `mcp::host_adds_an_mcp_server_and_uses_it`; here "adds an MCP server to the running session" |
| F3 | Every settings path the host reads or writes is the CLI's (`kodactPaths.ts`): the user folder `$KODACT_HOME`, `$XDG_CONFIG_HOME/kodact` or the platform config folder; `.kodact/` in the project; `kodact.json` (the `--settings` file) and profiles beside the user settings; managed policy `/etc/kodact/managed-settings.json`; memory files `KODACT.md` | `test/kodactPaths.spec.ts`, and the updated `settingsFile`, `settingsSafety`, `openConfigHelp` specs |
| F6 | The launch gate's flags, run against `kodact` itself (hidden flags count). Seven SDK flags `kodact` lacks are listed with why: `channels`, `managed-settings`, `plugin-dir-no-mcp`, `resume-drops-turn`, `resume-session-at` (fork and rewind, phase 3), `session-mirror`, `task-budget`. KodAct's launches set none of their options | here "takes every flag the launch gate names" |

`test/kodactBackendE2E.spec.ts` on `kodact`: 7/7 pass; the three control tests fail on
`kodact` from before phase 2.

Not done in phase 2, and why:
- Customizations (skills, agents, commands) are still created under `~/.claude/<kind>` and
  `.claude/<kind>`; `kodact` reads both as aliases. Moving them is F10 (phase 5).
- `managedOnly` is always false: `kodact` has no `allowManagedPermissionRulesOnly`.
- Keys in the flag layer other than the six above are stored and reported, not acted on
  (`permissions` there does not change the rules).
- The ui-parity harness: no webview file changed. `drive-all.mjs --no-oracle` passes every
  row but the plan preview step (a script error in the step itself, not investigated); the
  oracle can't run here, as the official stylesheet is not in this container.
- Nothing was seen in desktop VS Code.

### Phase 3 status (2026-12-09)

| Item | What | Proof (fails without the change) |
| --- | --- | --- |
| K6 | `kodact sessions list\|show\|rename\|fork\|subagent --json`: SDKSessionInfo-shaped rows, the live chain's rows, a title row, a fork (whole or up to a message, file history copied), a sub-agent's rows. A bad id exits 1 with the reason | KodAct `e2e::sessions_json_round_trip` |
| K6+ | A transcript whose prompt is a bare string (an imported chat, or one the reference CLI wrote) loads; it was refused as a corrupt session file, so an imported chat could not be resumed or forked | KodAct `e2e::resume_reads_a_bare_string_prompt` |
| K7 | `KODACT_ENTRYPOINT` (`kodact-vscode` from the IDE) on every transcript row and on the endpoint user agent; `kodact` has no telemetry, so nothing else to tag. The audit of the launch variables is below | KodAct `e2e::entrypoint_tags_rows_and_user_agent`; here `modelMetadata` "carries the entrypoint", and the e2e reads `entrypoint` off the rows |
| K8 | `kodact doctor --json` (`{version, entrypoint, ok, checks}`), with a new `mcp` check (servers from the config files, none started) | KodAct `contract::doctor_json`; here `test/doctor.spec.ts` |
| F4 | `ClaudeSessionService` asks `kodact sessions … --json` (`kodactSessions.ts`) instead of the SDK's `listSessions` / `renameSession` / `forkSession` / `getSubagentMessages` and `~/.claude/projects`. `getProjectHistoryDir`, `findTranscriptFile`, `sessionTranscriptExists` and the store watcher use the CLI's state folder (`kodactStateDir`, `kodactProjectKey`, checked against the CLI with a 220-character path). An imported chat gets `kodact`'s title row | `test/kodactSessions.spec.ts`, `chatExport`, `resumeWithoutTranscript` |
| F5 | "Open in Terminal" already ran the bundled `kodact`; its variable is now `KODACT_CLI`. The doctor runs `kodact doctor --json` with the session's binary **and environment** (it used the host's), so it checks the endpoint and key the session uses | `test/doctor.spec.ts`, `openClaudeInTerminal`; the e2e runs the terminal's exact command line |

End to end (`KODACT_CLI_E2E=1`, `test/kodactBackendE2E.spec.ts`, 8/8): a real SDK session with a
sub-agent, resumed through the SDK; then the extension's services list it, read both turns,
rename it, read the sub-agent's transcript, fork it at the first answer (the copy stops
there), and the terminal's command line (`command "$KODACT_CLI" --settings … --resume <id>`)
resumes it; the doctor reports the relay's endpoint and an `ok` key.

Launch variables (K7 audit), what each became:

| Variable the extension set | Now |
| --- | --- |
| `CLAUDE_CODE_ENTRYPOINT=claude-vscode` | `KODACT_ENTRYPOINT=kodact-vscode`. The old one gated `unavailable_models`, which `kodact` doesn't send |
| `CLAUDE_CODE_ENABLE_TASKS=0` | Dropped: `TodoWrite` is `kodact`'s only todo tool |
| `MCP_CONNECTION_NONBLOCKING=true` | Dropped: `kodact` always connects MCP servers in the background |
| `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, `CLAUDE_CODE_ATTRIBUTION_HEADER`, `DISABLE_INSTALLATION_CHECKS` (the settings template's `env`) | No effect on `kodact` (it sends no such traffic or header). Still in the template; it goes with F10 (phase 5) |
| `CLAUDE_CODE_TERMINAL_TITLE`, `CLAUDE_CODE_BUBBLEWRAP` | Read by the extension itself, not sent; unchanged |

Not done in phase 3, and why:
- **The code-server run (step 48) was not run.** `pnpm run package` stages a `kodact` for
  every release target, and there is no Windows `kodact.exe` in this container. The e2e kit's
  scenarios also still read `~/.claude`; they move with the packaging work (phase 4).
- Sessions written by the reference CLI in `~/.claude/projects` are no longer listed. The
  read-only import in §7 is not built.
- `rewind_code` still goes through the SDK's `rewindFiles` control request (phase 2's
  `kodact` answers it); it was not re-verified here.
- Nothing was seen in desktop VS Code.

### Phase 4 status (2026-12-09)

A profile `kodact` can serve itself now skips the relay (`src/services/endpoints/native.ts`,
called first in `EndpointService.getEnvironment`). The relay stays for every profile that uses
something only it does, and the output channel says which reasons applied.

| Profile | Goes to `kodact` directly as | Keeps the relay when |
| --- | --- | --- |
| `wire: openai` | `KODACT_OPENAI_BASE_URL`, the key in `KODACT_OPENAI_API_KEY` (bearer) or in the header named by `KODACT_OPENAI_AUTH_HEADER` (`auth.kind: header`), `headers` in `KODACT_CUSTOM_HEADERS`, the reply cap the relay applied (`capabilities.maxOutputTokens`, default 4096) in `KODACT_MAX_OUTPUT_TOKENS`, a stated `contextWindow` in `KODACT_CONTEXT_WINDOW` | Anything in the list below |
| `wire: anthropic` with a plain key | `KODACT_BASE_URL` (a trailing `/v1` dropped: `kodact` adds `/v1/messages`), `x-api-key` in `KODACT_API_KEY` or a bearer in `KODACT_AUTH_TOKEN` | No key; a key in another header; a base ending in another version |
| Gemini | — | There is no Gemini wire in a profile. Google's OpenAI-compatible URL is an `openai` profile and goes direct |

Relay-only, each a reason: a `raw` wire or transform; a token exchange or helper command; TLS
settings; a proxy of the profile's own (or `useEnvironment: false` while proxy variables are
set); a query string; another chat path; `extraBody`; `modelMap`; HTTP/2; `forceToolUse`;
Anthropic caching on the OpenAI wire; pictures for a model without stated vision (the relay
reads them out with OCR) unless `ocr.engine: off`; `route: relay` (new profile field, `auto`
by default). Every endpoint variable `kodact` reads is set, unused ones empty, so a variable
left in the shell can't redirect the session.

Proof:
- `test/nativeRoute.spec.ts`: each route, each reason.
- `test/endpointPair.spec.ts` "sends a profile kodact can serve straight to it": the
  service starts no relay for a direct profile, starts one for `route: relay`, and stops it
  when switching back. It fails with the native branch removed.
- `test/kodactBackendE2E.spec.ts` now runs every scenario twice, on the same profile through
  the relay and directly: 16/16 pass on `kodact` (chat, a tool call with a permission prompt,
  host hooks, effort, permission rules, MCP, the flag gate, and the phase 3 history run).

Not done in phase 4, and why:
- **`kodact-eval compare` was not run**: no API key in this container. To run it: the same
  task subset with `KODACT_OPENAI_BASE_URL` pointed at the gateway directly, then at a relay
  (`route: relay`), and `kodact-eval compare` on the two runs. Until then "native is no worse"
  is unmeasured. What differs: the relay's tool-call, JSON and text-call repair, repetition and
  truncation handling are replaced by `kodact`'s own (`kodact-api/src/repair.rs`, cut-off call
  refusal); the KodAct guards (hooks) run on both.
- The code-server run: still not run (phase 3's reason).
- The key now reaches `kodact` as an environment variable of its process, where the relay
  kept it in the extension; anyone who can read that process's environment can read it.
- Nothing was seen in desktop VS Code.

### Phase 5 status (2026-12-09)

Every run below had no `claude` anywhere: not on `PATH`, and the Agent SDK's own bundled
`claude` binaries moved out of `node_modules` for the duration. The `.vsix` carries `kodact`
(Linux x64) and `kodact.exe` (Windows x64, cross-built with mingw), each with its `.sha256`.

| Item | What was done | Proof |
| --- | --- | --- |
| K9 | The SDK's real traffic against `kodact`, recorded as fixtures | `docs/fixtures/sdk-wire` (KodAct), `e2e::sdk_wire_fixtures_replay` |
| F7 | `kodact` bundled per platform, checksum and minimum version checked | VSIX listing; `pnpm test` with no `claude` |
| F8 | The UI says KodAct where it said Claude Code CLI | e.g. the missing-binary banner "KodAct CLI not found…" (scenario 17) |
| F10 | Every `~/.claude` path moved to kodact's own (`~/.config/kodact`, `~/.local/state/kodact`, `.kodact/`) | scenario 2: no `~/.claude` after a turn |
| F9 | Not run | needs model evals (`kodact-eval`), no API key here |

Found and fixed by the code-server run (code-server 4.105.1, VS Code 1.105, plus 4.106.3 for
the side bars):
- kodact echoed a prompt under a uuid of its own, so the chat showed it twice and a fork from
  that row failed (KodAct `dee2fde`: the host's uuid is stored and echoed).
- Sessions were listed under the IDE's `<ide_selection>` context instead of the prompt
  (KodAct `f2b4165`).
- A saved effort did not reach a new conversation's pill until a reload (later launches now
  refresh `claudeSettings`).
- "Browse the web" was offered, but kodact serves no browser MCP server: the row is hidden (B4).
- The relay glued back-to-back user messages ("…for tool use]run …"): text blocks now stay apart.
- Two side bars (the user, 2026-12-09): sessions on the left, the chat on the right, by default;
  picking a session no longer closes the list. Scenario 36 passes on VS Code 1.106. Below 1.106
  an extension cannot place a container in the secondary side bar, so the chat falls back to
  the left there, as the official's does.

code-server results, last run of each: 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 14, 15, 16, 17, 20, 21, 26,
28, 29, 36 pass. Scenarios not in these runs were not re-run in phase 5.

Not done in phase 5, and why:
- **A clean Windows machine**: none here. `kodact.exe` is in the VSIX but has not been run.
- **F9 and `kodact-eval`**: no API key.
- Nothing was seen in desktop VS Code.

KodAct's rules B1–B9 (`CLAUDE.md`) still apply to every KodAct item. B2's six places, B8's definition of done and B9's report table are the proof for each F item; the official extension stays the spec for **what** a request does, and KodAct is what answers it.

Each phase is a pull request in each repository. The KodAct PR merges first, then the
KodAct PR raises its minimum KodAct version.

---

## 7. Risks

| Risk | Mitigation |
| --- | --- |
| A new SDK version adds a flag or subtype | Pin the version; `protocolDrift.spec.ts` checks it against `kodact`; upgrade on purpose, together with a KodAct release |
| The `hook_callback` shape is inferred wrong, and the guards silently stop running | K2's test asserts that the callback **ran** (a denied call shows no `tool_result` from the tool), not just that the request was sent; K9 records the real traffic |
| Existing users lose their `claude` session history | The first run offers a read-only import of `~/.claude/projects` into KodAct (`kodact sessions import`), or shows the old sessions as read-only |
| KodAct's guards and KodAct's recovery act on the same failure twice | F9 measures each guard and drops the duplicates |
| The SDK's own name (`claude-agent-sdk`) stays a dependency | Accepted for now (§1). Dropping it is a separate decision, made after phase 5 |
