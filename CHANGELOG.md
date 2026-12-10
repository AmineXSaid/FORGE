# Changelog

## 0.1.1 (unreleased)

### A quieter welcome page

- The first-run page is flat, like Claude Code's and Codex's sign-in pages: a small "./<" and the name, one line saying what to do, one paragraph, and two compact buttons. The glowing burgundy plate, the glass card and the gradient button are gone.

### Fixed: a new conversation looked busy

- A new chat showed "Working on it…" and a stop button before anything was sent. The `kodact` CLI announces itself (`init`) as soon as it starts, and the chat read that as a turn starting. Now `init` only counts while a sent message is waiting for its answer.

### Velvet Bloom: a premium, smooth logo

- The "./<" mark is now drawn smooth: a round dot, a slash and a chevron with round caps, in a rose-to-burgundy gradient with a soft glow. 
- The wordmark is set in KodAct Sans: "Kod" plain, "Act" in the burgundy gradient, with a soft bloom behind it.
- The first-run welcome shows the mark glowing on a deep burgundy velvet plate, under a glass card and a gradient "Set up an endpoint" button. Its copy now says KodAct runs the `kodact` agent, not the `claude` CLI.
- The Marketplace icon is the glowing mark on a velvet tile, and the activity-bar, tab and command icons use the smooth mark.
- The terminal banner draws the mark smooth too, in quadrant blocks with the burgundy gradient, instead of square pixels.
- No more forge theme. The hammer above the opening tip is gone. The working indicator is now the "./<" mark, its dot, slash and chevron lighting in turn under a soft glow, still tinted by the permission mode. The send button is a clean rounded arrow on the brand gradient, without anvil sparks. The composer, the spinner verbs and KodAct's greeting no longer talk about iron, hammers or forging.

### The kodact TUI's colours and logo

- The brand is the kodact TUI's burgundy (from its `palette.rs`), in place of Pajamas purple: buttons, links, focus, the welcome panel and the hammer's accents. The primitives are in `kodact-burgundy.css`.
- The mark is the TUI's "./<" (a dot, a slash and a chevron, 20 by 12 pixels), and the welcome wordmark is its 8-bit "KodAct": "Kod" in paper, "Act" in the burgundy gloss, over a burgundy shadow. Both are copied from `brand.rs`.
- The new mark is in the activity bar, the command and tab icons, the Marketplace icon, the Settings sidebar and the terminal banner. The terminal status line uses the same burgundy.

### KodAct: a new name, a new mark, new artwork

Forge for VS Code is now **KodAct**, a new extension (`msaid.kodact`): every
`forge.*` setting and command is now `kodact.*`, with no migration.

- The mark is a K whose lower leg is the KodAct cube, kicked out of the
  letter. One geometry (`marks.ts`) draws it everywhere: the activity bar, the
  tab and command icons, the Marketplace icon, the wordmark ("odAct" after the
  mark) and the terminal banner's sprite.
- The welcome artwork is new: the K in three dimensions, code etched into its
  stem, its cube sending a trail of smaller cubes up and away. Drawn by
  `scripts/gen-welcome-art.mjs`, in a dark and a light cut.

### Two side bars

- KodAct opens in two side bars: your sessions on the left (the primary side
  bar), the chat on the right (the secondary one). `kodact.preferredLocation`
  now defaults to `secondary`; picking a session no longer closes the list, and
  **KodAct: Open in Side Bar** opens both. `panel` (the chat in an editor tab)
  and `primary` still work as before.
- The OpenAI wire keeps a user message's text blocks apart. A prompt sent right
  after a refused tool call reached the model glued to the refusal note
  ("…for tool use]run the tests").

### Only KodAct

KodAct needs no other CLI: it ships the `kodact` binary for Windows x64 and
Linux x64 in the one VSIX, and never runs `claude`.

- At startup the extension checks the binary it will run: the bundled one
  against the checksum written beside it at build time ("Reinstall KodAct" if
  it was damaged or replaced), and any one, bundled or set in
  `kodact.kodactPath`, against the oldest version this extension works with.
- New skills, agents and slash commands go to `kodact`'s folders: its user
  config folder, and `.kodact/<kind>` in the project. Output styles go to
  `.kodact/output-styles`. Items made for Claude Code in `~/.claude` and
  `.claude` still show in Settings and still load.
- Worktrees made by `kodact --worktree` (`.kodact/worktrees/<name>`) are
  recognised in the sessions list.
- The README, the guide and every error say "the kodact CLI".
- Hermes agents now live in `.kodact/hermes-agents` (`kodact.agentsDir` still
  moves them). `.kodact/agents` is where `kodact` reads its subagents, and with
  both kinds in one folder a subagent was listed, and run, as a Hermes agent.
- Effort reaches a model through the relay: the profile's `effortLevels` are
  passed to `kodact` (`KODACT_EFFORT_LEVELS`), which sent no effort for a model
  outside its own table. The model pill and the effort menu now agree with what
  is sent.
- In Manual and Plan, `touch`, `mkdir`, `cp`, `sed -i` and other commands that
  create or change files ask, as an edit does. With
  `kodact.autoApproveSafeCommands` on (the default) they ran unasked.
- The notes `kodact` adds for the model (the mode switched, a change went
  unchecked) no longer show as your messages, so "Rewind code to here" on your
  last message rewinds what it changed.
- While the endpoint is down, the chat says "Endpoint error 502. Retrying 3/10…"
  instead of "not responding": `kodact` now reports the status and the number of
  tries, and keeps trying (about 7 minutes) until the endpoint is back or you
  press Stop.
- The terminal banner's tagline is KodAct's own.

### Settings, permission rules and MCP servers on kodact

Effort, Ultracode, output style, the permission-rule menu and MCP servers added
from the IDE now work against `kodact` in a running conversation. Every settings
file the extension reads or writes is `kodact`'s own: its user folder (for
example `~/.config/kodact/settings.json` on Linux), `.kodact/` in the project,
and `KODACT.md` for memory. Settings left in `~/.claude` are no longer read by
the extension.

### Endpoints without the relay

An OpenAI-compatible endpoint, or a Messages API endpoint with a plain key, is
now reached by the KodAct CLI directly, with no relay in between, when the
profile uses nothing only the relay can do (a token exchange, TLS or proxy
settings, a transform, extra body fields, a model map, forced tool use, or
reading pictures out for a model without vision). "KodAct: Show Endpoint Status"
shows the route, and the output channel says why a profile keeps the relay.
`route: relay` in a profile keeps it on the relay.

### History, fork and the doctor on kodact

The sessions list, opening a past conversation, rename, "Fork conversation",
a sub-agent's transcript and "Open in Terminal" now work on `kodact`'s own
history, in its state folder (`kodact config paths` shows where). Conversations
saved by Claude Code in `~/.claude/projects` are no longer listed. An imported
chat can now be resumed and forked. "KodAct: Check CLI health" runs
`kodact doctor` with the same endpoint and key a conversation uses, and lists
MCP servers too.

### Alpha mode is removed

The "/" menu's **Alpha mode** switch is gone, with everything behind it: the
`set_alpha_mode` request, the `alphaMode` setting in `~/.kodact.json` (now
ignored), the Alpha working rules, Alpha's 60-step cap for every model and its
e2e scenarios. Guards still follow the endpoint profile's level: strict keeps
its checks, working rules and 60-step cap. Cut-off tool calls are still never
run.

### The backend is the KodAct CLI

Conversations now run on `kodact`, not the `claude` binary. The extension
uses `kodact.kodactPath` when it is set, else the `kodact` bundled with the
extension, else `kodact` on PATH. If none is found, the chat says how to
install it. The endpoint reaches `kodact` as `KODACT_BASE_URL`,
`KODACT_AUTH_TOKEN` and `KODACT_MODEL`.

### Small models: fewer invented tools, no endless loops

On an endpoint profile KodAct now guards small self-hosted models (the
`guards` setting: `strict` by default on OpenAI-wire profiles, `standard` or
`off` to relax it). See `docs/backend-wiring/47-small-model-guards.md`.

- A gateway that silently cuts the start of the prompt (Ollama's default
  context) is detected, and KodAct says how to fix it. Endpoint Diagnostics
  gains a "Context window" check.
- Tool calls a small model gets slightly wrong are repaired before Claude Code
  rejects them: misspelled tool names, malformed or misnamed arguments, and
  calls written as text in the model's own markup.
- Tool errors come back with the fix: "did you mean…", the parameters a tool
  takes, the closest line for an edit that did not match, and the real file
  name for a path that does not exist.
- A model that repeats the same steps is warned, and the turn is stopped if it
  goes on. A reply that keeps repeating the same text is cut short. Each
  message gets at most 60 steps.
- A summary that claims edits or passing tests with no tool call to back them
  is sent back to the model once, before the turn ends.
- An edit that breaks the file is reported to the model, from VS Code's own
  language servers.
- Opt-in `capabilities.forceToolUse`: the model can only answer through tools,
  on servers that enforce `tool_choice`.
- **The same guards in the terminal.** "Open KodAct in Terminal" now gets them
  too: the CLI reaches them through its own HTTP hooks, answered by the
  extension (a loopback server, one token per terminal). The step cap counts
  every attempted call there, since the CLI's `--max-turns` works only with
  `--print`. A guard that stops a turn in the terminal shows a VS Code warning.
- A model that keeps retrying a call the repeat guard refused is now warned and
  stopped like any other loop, instead of running until the step cap.
- The guards moved into `src/kodact-sdk`, a layer with no VS Code in it that the
  chat and the terminal both build on.

### Fixes

- A KodAct panel whose files cannot be read no longer stays blank. On Windows,
  both the side bar and the editor tab were empty. VS Code could not read
  `dist/media/main.js` and `style.css` from the installed folder, although the
  VSIX carries both. Now:
  - the host checks for the two files before it builds a panel; when they are
    missing, the panel lists them and says how to reinstall, and the KodAct
    output log records the same;
  - a file that fails to load after that is reported in the page, as is a
    startup error, in the official `#claude-error` sentinel.
- The version is now 0.1.1, so this build installs into a new
  `msaid.kodact-0.1.1` folder and never reuses a damaged `0.1.0` one.
- Every model behind `gpt.technica-engineering.net` follows strict rules,
  whatever the profile is called and whatever the URL's path. The rules ship
  with KodAct (`resources/endpoint-rules/gpt.technica-engineering.net.md`) and
  are added to Claude Code's system prompt for sessions on that host:
  - answer directly and briefly, and stop when done;
  - use Read, Grep and Glob, not `cat`/`grep`/`find` in Bash;
  - run one command per call, with no subagents unless asked;
  - never repeat a read, a search or a failing call.
  To cover another gateway, add a file named after its host.
- Loops are stopped, not only discouraged. Within one answer, the same tool
  call with identical input may succeed twice; the third is refused, and the
  model is told to use the result it already has. A file edit resets the
  count, because reading again after a change is right. Polling and `sleep`
  commands are never counted.
- New, opt-in: `kodact.autoApproveSafeCommands`. When it's on, in Edit
  automatically, shell commands that KodAct's risk check finds harmless run
  without asking: reads, searches, `git log`, `git diff`, `git show`, alone or
  chained. Anything that deletes or overwrites, uses `sudo`, rewrites or
  pushes git history, publishes a package or pipes a download into a shell
  still asks. Manual always asks, and Plan is unchanged. KodAct also follows
  the session's current mode for this, not the mode it launched in. Editing
  gets a green pass, deleting never does: a redirect into a project file
  (`> file`, `sed -i`) runs, while `rm`, `git rm`, `mv`, `truncate` and
  `find -delete` always ask.
- In Edit automatically, deleting a file now asks first, whatever
  `kodact.autoApproveSafeCommands` says. Claude Code itself runs `rm` on a
  project file without asking in this mode, because it auto-accepts file
  commands inside the project. So the rule above only held for commands the CLI
  asked about. KodAct now answers the CLI's PreToolUse hook with `ask` for any
  command that deletes or moves files (`rm`, `rmdir`, `git rm`, `mv`,
  `truncate`, `find -delete`, `git clean`), or that rewrites or pushes git
  history. Reads and edits run as before.
- New welcome artwork: the block figure swinging the hammer at the KodAct cube,
  at night. The drawing has black outlines and white fill, so the same image
  reads on dark and light themes. Its source is `assets/welcome-art-source.png`,
  and `scripts/gen-welcome-art.py` now also takes a transparent source.
- KodAct opens like Claude Code. The chat now opens as an editor tab in a
  column of its own, beside your code, at half the editor's width, instead of
  in the narrow right-hand side bar. Opening a conversation from Past
  Conversations (the KodAct icon in the activity bar) opens it in that tab and
  leaves the history on the left. The tab is reused for the next conversation,
  so moving from the history to the chat takes about 30 ms once the tab is
  open (it was 0.7–0.8 s, a new tab each time); only the first open, which
  builds the tab, takes about half a second. This is Claude Code's default
  (`claudeCode.preferredLocation: "panel"`), and it is now KodAct's:
  `kodact.preferredLocation` gains `panel`, its new default. Set it to
  `secondary` to keep the chat in the right-hand side bar.
- A new welcome page. The chat's header is gone from it, as the official
  login page has none, and the page follows one design in all five states:
  the art on its panel, a card with the headline, and two actions at the
  foot (a filled pill and a square). On first run it says what KodAct adds and
  which local runtimes it finds; once endpoints exist it shows one large
  count (endpoints before a check, models checked while one runs, models
  that answered after), a bar with one tick per model, and a chip per
  endpoint. "Check health" is now **Check models** (**Check again** after a
  check), "Use the terminal" replaces the terminal line, and the endpoint
  table is gone.
- Checking endpoints is faster. Endpoints are checked side by side, so a
  check takes as long as the slowest one rather than all of them in a row,
  and each one's result shows as it lands. An unreachable host is given up on
  after 4 seconds instead of 15 (measured: 15.5s before, 4.5s after, per
  host). When you press the check, a remote model has 10 seconds to answer
  instead of 20; local runtimes keep 20, since they load the model on the
  first request, and scheduled checks are unchanged.
- New: edits show as they happen (`kodact.followEdits`, on by default). When
  Claude edits or writes a file, the file opens beside the chat, or comes to
  the front if it is already open, without taking focus from the chat. The
  changed lines scroll into view and are highlighted for a moment; a new file
  opens at its top. It works in every mode, and only for edits that were
  applied, so a refused or failed edit opens nothing. This is KodAct's own: the
  official extension shows a diff only for an edit it asks you about.
- In a Dev Container that runs as root, bypass permissions no longer stops
  every session from launching. Claude Code refuses bypass as root unless
  `IS_SANDBOX=1`, and it refuses the "allow bypass" option alone, in any mode.
  KodAct now applies the same rule (ported from the CLI). There it ignores
  `kodact.allowDangerouslySkipPermissions`, leaves the Bypass row out, and
  explains why instead of turning the setting on.
- A model that delegates to subagents no longer fills the chat with the
  prompts it wrote for them, drawn as if you had typed them. A message carries
  its `parent_tool_use_id` again, as the official keeps it. A subagent's
  prompt and tool results draw no row of their own: its prompt still shows
  under the Agent tool's "IN". It is also left out of the rewind list, and in
  Focus view it neither starts a turn nor counts as the answer.
- Running `vsce package` directly makes a complete VSIX. The build used to
  live only in `pnpm run package`, so a plain `vsce package` zipped 24 files
  (5.7 MB). That VSIX had no `dist/media`, which gave the blank panel, and no
  Claude Code binary ("Unsupported platform: win32-x64"). The build is now
  `vscode:prepublish`, which vsce runs before every package.

## 0.1.0 (test build)

First packaged build: **one VSIX for Windows x64 and Linux x64** (glibc),
carrying both platforms' Claude Code binary and ripgrep.

### Safety

- KodAct no longer writes `~/.claude/settings.json` at startup. Its defaults
  (attribution off, `skipWebFetchPreflight`, three environment variables) reach
  only the sessions KodAct launches, through `~/.claude/kodact.json` and the
  launch environment, and only for keys none of your settings set.
- A settings file that does not parse (a comment, a trailing comma) is left
  exactly as it is and the write is refused, instead of being replaced.
  Settings writes are atomic.
- Requests from the webview are validated: no arbitrary command (`exec` is
  gone), web and mail links only, session ids and profile names checked before
  they become paths, the Settings page limited to the keys it owns, no network
  or device paths for file opens.
- `kodact.cliArgs`, `kodact.endpoints`, `kodact.environmentVariables` and
  `kodact.endpointProfilesDir` are machine settings a repository cannot set;
  bypass permissions can only be turned on by `kodact.allowDangerouslySkipPermissions`.
  KodAct does not run in Restricted Mode.

### Fixes

- Picking another model in a new conversation, before the first message, no
  longer fails with "No conversation found with session ID": the relaunch on
  the new endpoint starts the conversation fresh, since there is nothing on
  disk to resume.
- A launch that fails (no binary, wrong platform) or a CLI that stops mid-turn
  shows in the chat's error banner, with a link to the output logs.
- A permission prompt whose panel closes is answered as a denial, so the turn
  does not hang.
- Ctrl+Esc (blur) and Ctrl+N (new conversation) fire again, and Ctrl+Esc in
  the chat returns focus to the editor, as the official does.
- A message sent while the chat is still starting is no longer lost.
- Closing a KodAct tab ends its conversations' Claude Code processes, as the
  official does; they used to keep running.
- Alt+K ("Insert @-Mention Reference") puts the mention in the composer; a
  mention sent while the chat is hidden arrives when it shows (within 15 s).
- A damaged install on Windows says the Claude Code binary is missing, not
  "Unsupported platform: win32-x64".
- When Claude Code exits on launch, the chat says why, in the CLI's own last
  line (an unknown `kodact.cliArgs` flag, a refused bypass), not only the exit
  code.
- A message with an `@browser` tab that cannot be attached no longer vanishes:
  the chat says why (the browser server's own words, e.g. the Claude in Chrome
  extension is not connected) and the text goes back into the composer. The
  "install the extension" notification no longer holds the message up.
- Effort reaches an OpenAI-compatible endpoint as `reasoning_effort` (the CLI
  now sends it in `output_config`), and turning Thinking off sends the weakest
  rung instead of changing nothing.
- An open conversation between turns no longer gets a "this turn has produced
  no output" warning.
- Typing a full slash command and pressing Enter runs that command: the exact
  name ranks first ("/compact" no longer picks "/autocompact").
- Slash command descriptions keep Anthropic's product names ("the Claude
  API", not "the KodAct API").
- The chat view no longer shows three text-only title-bar actions over its
  header.
- "KodAct: Select Agent" works (its settings are declared).
- A chat in an editor tab is retitled after its conversation and opens new
  conversations as tabs; MCP server status and the KodAct mark come from the
  right place.
- `@` file search finds the bundled ripgrep.

### Added

- The model picker lists only the endpoints whose model answered its last
  check, each with its ping (green under 1 s, neutral under 3 s, orange above).
  The model in use stays, greyed with the reason, when it stops answering. A
  refresh button beside "Select a model" checks every endpoint now and keeps
  the menu open while the list updates. The check runs every 5 minutes by
  default (`kodact.endpointHealth.syncIntervalMinutes`, was 60); it used to skip
  every other tick, so the interval was really twice the setting.
- Bypass permissions shows in Pajamas deep red (the send button, the working
  indicator, the focus ring and the mode's glyph); `auto` keeps its colour.
- An **Expert** mode, first in the mode menu and in the Shift+Tab cycle, in
  gold: the `kodact:Expert` output style for this conversation only (the
  session's flag layer; no settings file changes), re-applied when the CLI
  relaunches. It asks before each edit, as Manual does.
- The left window is the official session manager: a collapsible "Session
  manager" section, "New session", and the full sessions list with **session
  groups** (new, rename, delete, collapse, add or remove sessions by menu or by
  dragging, "Start new session in this group"), Ungrouped and Archived
  sections, the status dot and unread, the status filter and "Active · N",
  multi-select, and a search that folds away. Groups and every collapsed
  section survive a reload. With no endpoint it shows the endpoint setup.
