# KodAct in real VS Code: the whole checklist

Written 2026-12-10, for the build at the head of `ccr-6fb3cb53-hks5rs`. It replaces the checklists in
`docs/backend-wiring/results/final.md` (122 items, steps 01–34) and in steps 51–66. Those were written
before the extension switched to the `kodact` CLI on 2026-12-09, and many of them name `claude.exe`,
`~/.claude` or Anthropic models. Here every item is rewritten for the `kodact` backend, or dropped
with the reason at the end.

**None of these items has been run in real VS Code against the real `kodact` CLI.** The tests, the stub
host and the code-server kit cover the logic and the UI, not your machine. Tick an item only after you
run it, and report failures by number.

## Before you start

1. Install `kodact.vsix` (`code --install-extension kodact.vsix --force`), then **Developer: Reload Window**.
2. Have one working endpoint: a local Ollama, or a gateway such as omniroute. Some items need a second
   endpoint, or one that fails.
3. For items that read the log, open **KodAct: Show Logs**. For lines marked *trace*, set the KodAct
   output channel's log level to Trace (the gear on the Output panel).

**Where the files are.** The extension uses the same folders as the `kodact` CLI (`kodactPaths.ts`):

| Name in this list | Linux | macOS | Windows |
| --- | --- | --- | --- |
| `CONFIG` (settings.json, kodact.json, profiles, skills, agents) | `~/.config/kodact` | `~/Library/Application Support/kodact` | `%APPDATA%\kodact` |
| `SESSIONS` (one `.jsonl` per conversation, per project) | `~/.local/state/kodact/projects/<project>` | `~/Library/Application Support/kodact/projects/<project>` | `%LOCALAPPDATA%\kodact\projects\<project>` |
| `PROJECT` (in your workspace) | `.kodact/` | `.kodact/` | `.kodact\` |

`$KODACT_HOME`, when set, replaces `CONFIG` and puts `SESSIONS` under `$KODACT_HOME/state`. `<project>` is
the workspace path with every character that is not a letter or digit turned into `-`. If only an old
`forge` folder exists, it is used instead.

---

## A. Install, binary and first run

1. [ ] Open the KodAct output channel after the reload. **Expected:** the session runs the bundled
   binary `…/resources/native-binaries/<platform>/kodact` (`kodact.exe` on Windows), not `claude`, and
   there is no "not found" or "unsupported platform" line.
2. [ ] Run **KodAct: Run CLI Doctor**. **Expected:** it reports the `kodact` version, which is at
   least 0.1.0.
3. [ ] Damage the bundled binary: append one byte to it in the installed extension folder, then reload.
   **Expected:** an error saying the bundled binary "does not match its checksum … Reinstall KodAct",
   and no session starts. Reinstall afterwards.
4. [ ] Set `kodact.kodactPath` to a `kodact` you built yourself, then reload. **Expected:** that binary is
   used. Its version is checked; no checksum is needed. Clear the setting afterwards.
5. [ ] With no `kodact.endpoints` set, open KodAct. **Expected:** the first-run welcome: the "./<" mark
   glowing on the burgundy plate, "From code to impact, with any model.", and the buttons **Set up an
   endpoint** and **Use the terminal**.
6. [ ] Click **Set up an endpoint**. **Expected:** the "Add endpoint" picker opens at once, with
   "checking…" rows, and the button reads "Setting up your endpoint…".
7. [ ] With Ollama running (one chat model and one embedding model), continue. **Expected:** Ollama
   shows "running now"; you're asked for a name, then a model, never an address or a key; the embedding
   model is not offered.
8. [ ] Pick a chat model. **Expected:** a "Checking … on localhost:11434" notice, then "where to save",
   then a "… is ready" toast. `settings.json` has `kodact.endpoints.<name>` with `model`, and
   `kodact.endpointProfile: <name>`. The chat already shows the composer (don't click the toast).
9. [ ] Send "hi". **Expected:** an answer from your model. The relay line in the log names your model;
   no `claude-…` id reaches Ollama.
10. [ ] Close and reopen the panel, then reload the window, with and without an endpoint. **Expected:**
    the welcome page without one, the chat with one.
11. [ ] On the welcome page, click **$ kodact** in the card (or **Use the terminal**). **Expected:** a
    terminal named KodAct, running the `kodact` CLI.
12. [ ] Open a new conversation and send nothing. **Expected:** the composer reads "What are we building
    today?" with the send arrow. There is no "Working on it…", no stop button and no spinner (fixed
    today in `3043c8a`).
13. [ ] Open a workspace you have not trusted. **Expected:** the status bar says Restricted Mode and no
    "KodAct:" command is in the palette. After you trust it, the commands appear.

## B. The look (Velvet Bloom)

14. [ ] Check the activity bar, the editor-tab icon and the Extensions view. **Expected:** the smooth
    "./<" mark everywhere; the Marketplace icon is the glowing mark on a burgundy tile.
15. [ ] Open an empty conversation. **Expected:** the "KodAct" wordmark ("Kod" plain, "Act" in the
    burgundy gradient, with a soft bloom), then a tip, with no hammer above it.
16. [ ] Send a message and watch the line above the composer. **Expected:** the "./<" mark, its dot,
    slash and chevron lighting in turn, beside a verb such as "Cogitating…". In the mode menu, switch to
    Plan, then Edit automatically: the mark changes colour with the mode.
17. [ ] With reduced motion turned on in your OS, repeat item 16. **Expected:** the mark is still and
    fully lit.
18. [ ] Look at the send button in Manual mode with text typed. **Expected:** a rounded arrow on the
    burgundy gradient; on hover the arrow lifts slightly.
19. [ ] Read the composer while idle, and while a turn runs. **Expected:** none of "iron", "hammer",
    "spark" or "forge"; while working it reads "Working on it. Queue another message…".
20. [ ] Ask "who are you?". **Expected:** a one-line introduction as KodAct, not as Claude or Claude Code.
21. [ ] "/" → **Open KodAct in Terminal**. **Expected:** the banner draws the
    mark smoothly in the burgundy gradient (not square pixels), and the spinner words are calm ones
    (Thinking, Composing, Refining…), never Forging or Hammering.
22. [ ] Check items 14–21 in Dark, Light and High Contrast themes. **Expected:** everything stays legible;
    the welcome card is glass on dark themes and white on light ones.

## C. Panel and transcript

23. [ ] Open KodAct in the side bar at about 460px wide. **Expected:** the chat fills the panel, with no
    empty band on the right.
24. [ ] Open Past conversations (the clock) at ~460px and ~320px. **Expected:** the dropdown sits under the
    header, 16px from both edges, fully visible.
25. [ ] Look at the panel header. **Expected:** New session (pen in a square), then Session history (clock),
    as Claude Code's own glyphs, not codicons.
26. [ ] Ask for a long answer with a code block and a table. **Expected:** the text streams paragraph by
    paragraph; no half-written fence or table appears; both render once complete.
27. [ ] While it streams, stay at the bottom. **Expected:** the view follows. Scroll up mid-stream:
    **Expected:** it stays put.
28. [ ] Ask something that reads a file. **Expected:** the Read row appears once its input is complete,
    then shows its result.
29. [ ] With Thinking on, send a prompt (on a model that thinks). **Expected:** "Thinking..." while it
    streams, then a collapsed "Thought for Ns" or "Thinking" row.
30. [ ] Reload the conversation from history. **Expected:** the same transcript, with no duplicated or
    missing rows.
31. [ ] Ask it to run a shell command. **Expected:** the Bash row's dot blinks while running, then turns
    green.
32. [ ] Ask it to read a file that doesn't exist. **Expected:** that row's dot is red.
33. [ ] Ask a plain question with no tools. **Expected:** no dot on the text reply.
34. [ ] Start a tool that needs permission, then stop the turn. **Expected:** that row's dot is red, not
    blinking.
35. [ ] Reopen an older conversation. **Expected:** completed tools are green or red; nothing blinks.
36. [ ] Open the chat in a tab (Ctrl+Shift+Esc) and send a message. **Expected:** the tab's title becomes
    the conversation's summary; New session opens a second tab.
37. [ ] With focus in the side-bar chat, press Ctrl+Esc (⌘ Esc on macOS). **Expected:** focus returns to
    the editor; press it again to go back to the chat.
38. [ ] Select a line in an editor and press Alt+K. **Expected:** `@<file>#L<n>-<n>` in the composer.

## D. Editor context and attachments

39. [ ] Click into a file without selecting anything. **Expected:** a chip above the composer showing the
    file name.
40. [ ] Ask "what file am I seeing?". **Expected:** it names the file.
41. [ ] Switch to another file and ask again, without touching the chat. **Expected:** it names the new
    file.
42. [ ] Select a few lines. **Expected:** the chip reads "N lines selected", and the model quotes the
    selection.
43. [ ] Focus an Output channel or a diff pane. **Expected:** the chip does not change to it.
44. [ ] Drag a `.ts` file onto the composer. **Expected:** it attaches and the model can read it.
45. [ ] Drag a `.zip`. **Expected:** no chip, and a warning naming the file.
46. [ ] Attach a file with accented or non-Latin text. **Expected:** it comes through intact.
47. [ ] Type `@` and part of a file name. **Expected:** matching files are listed; at Trace, the log has
    no `rg` spawn error.

## E. Messages while it works

48. [ ] During a long turn ("read every file in src and summarise them"), type "also list the tests" and
    press Enter. **Expected:** it appears in the transcript at once, exactly once, and the model takes it
    into account.
49. [ ] During a turn, with the box empty, look at the send button. **Expected:** Stop. Type a letter:
    it turns into Send.
50. [ ] During a turn, press Escape. **Expected:** the turn stops and the cursor is back in the composer.
    With the "/" menu open, Escape closes only the menu and the turn keeps going.
51. [ ] Send `/effort high` while a turn runs (on a model with effort). **Expected:** after that turn,
    the pill shows High.
52. [ ] Send `/compact` with lines selected. **Expected:** the selection is not attached to it.
53. [ ] Start a long turn, send a second message, and switch the endpoint in the model menu before it
    finishes. **Expected:** the second message still gets its answer; the next one goes to the new
    endpoint.

## F. Endpoints and the model picker

54. [ ] Run **KodAct: Add Endpoint Profile**, choose "Another model from <name>" and pick a second model.
    **Expected:** a second entry `<name>-<model>`, selected.
55. [ ] In the open conversation, switch back to the first model and send a message. **Expected:** that
    model replies, in the same conversation.
56. [ ] Add a gateway (e.g. omniroute: `http://localhost:20128/v1`, bearer key). **Expected:** the key is
    asked before the model list loads; models that answer come first with their timing; after saving, a
    message is answered.
57. [ ] Open the model picker. **Expected:** each endpoint whose model answers has a ping chip (green under
    1s, grey under 3s, orange above). Hover a chip: "Answered a check in … N min ago".
58. [ ] Click the refresh (the circular arrows beside "Select a model"). **Expected:** it spins, the menu
    stays open, the list updates when the check ends; the log shows `[sync_endpoint_health] sweeping every
    profile` and one `[health] sweeping "<name>"` per endpoint.
59. [ ] Tab to the refresh and press Enter. **Expected:** it checks again without picking the highlighted
    model.
60. [ ] Add an endpoint whose model doesn't exist (or stop the server it uses). **Expected:** within 5
    minutes, or at once with refresh, it leaves the picker. Settings → Models still lists it.
61. [ ] Select an endpoint, then stop its server and refresh. **Expected:** the pill still names it; the
    picker shows it greyed, "did not answer: …", and it can't be clicked. Restart and refresh: it's
    listed again with a ping.
62. [ ] Settings → `kodact.endpointHealth.syncIntervalMinutes`. **Expected:** the default is 5, and the
    description says twelve 4-token requests an hour per endpoint.
63. [ ] Leave VS Code open 11 minutes with the log visible. **Expected:** a `[health] sweeping` line about
    every 5 minutes.
64. [ ] Set the interval to `0`. **Expected:** the log says periodic sweeps are off, and no sweep runs
    until you press a button. Set it back afterwards.
65. [ ] Settings → Endpoints on an aggregating gateway, press **Sync**. **Expected:** `checked / total`
    counts up (at most 60 probed), then Healthy reads `n / m` with a median ping.
66. [ ] Pick each model the picker offers in turn and send "hi". **Expected:** every one replies.
67. [ ] Expand that row in Settings. **Expected:** failed ids are listed with ✗ and their reason.
68. [ ] Stop the gateway and press **Sync all**. **Expected:** Healthy `0 / …`, status *unreachable*; the
    picker empties; a new conversation shows the welcome page with **Set up an endpoint**, **Check
    health** and **Skip to chat**. **Skip to chat** shows the composer; sending fails with a real error.
69. [ ] Start the gateway and press **Check health** on that page. **Expected:** the page goes away by
    itself as soon as a model answers, with no reload.
70. [ ] Change a profile's `baseUrl` and reload. **Expected:** its results are discarded and it reads
    *never checked*.
71. [ ] Break a profile's key and press **Sync**. **Expected:** the row keeps its previous healthy models
    and says *Last sweep could not run. <message>*; the picker does not empty.
72. [ ] Point `kodact.endpointProfile` at a name that doesn't exist and send a message. **Expected:** an
    error in the chat saying KodAct couldn't find that endpoint; nothing is sent anywhere.
73. [ ] In a new conversation, pick another model before typing, then send. **Expected:** the reply
    comes from the model you picked, with no "No conversation found with session ID" error.
74. [ ] Settings → Endpoints: click each button (Select, Add, Open settings.json, Diagnostics, Probe,
    List models, Show output). **Expected:** each does what it says: a picker, the add flow,
    `settings.json` at `kodact.endpoints`, the diagnostics run, the capability probe, the model list,
    the output channel.

## G. Settings writes, effort and thinking

75. [ ] Note `CONFIG/settings.json`. Pick an effort level in the model menu (on a model that offers
    effort). **Expected:** `"effortLevel"` is written, two-space indented with a trailing newline; no other
    key changes.
76. [ ] Put a `// comment` in `CONFIG/settings.json`, reload and pick an effort. **Expected:** an error
    notice, and the file is byte-for-byte unchanged.
77. [ ] Delete `CONFIG/settings.json` and start VS Code. **Expected:** the file is not re-created;
    `CONFIG/kodact.json` exists with KodAct's own keys.
78. [ ] Make a profile `CONFIG/settings.<profile>.json` with `"effortLevel": "low"` and switch to it.
    **Expected:** `CONFIG/kodact.json` has no `effortLevel`; the profile's other keys are there.
79. [ ] With that profile active, pick High and restart VS Code. **Expected:** effort is still High; the
    profile doesn't override your choice.
80. [ ] Pick Low and send a turn that uses a tool. **Expected:** at Trace, the log's
    `[Hook] PreToolUse: … (effort: low)` line, and `/status`, both say low; after a reload the pill still
    shows Low.
81. [ ] On a model that lists `xhigh`, pick the Ultracode notch. **Expected:** the pill reads "…
    Ultracode"; the file has `"effortLevel": "xhigh"` and no `ultracode` key; the hook line says
    `effort: xhigh`. Pick High: Ultracode is off.
82. [ ] Set `"maxEffortLevel": "medium"` and `"effortLevel": "high"`, then reload. **Expected:** the pill
    shows Medium; the hook line says `effort: medium`.
83. [ ] Set `"disableWorkflows": true` and reload. **Expected:** no Ultracode notch.
84. [ ] Send `/effort low`. **Expected:** the pill shows Low when the turn ends.
85. [ ] Pick a model that reports no effort support. **Expected:** no effort in the pill and no Effort row
    in either menu.
86. [ ] "/" → Thinking off, send a turn. **Expected:** no thinking block; the setting survives a reload.
87. [ ] Thinking on. **Expected:** a thinking block on a model that thinks.
88. [ ] Toggle Thinking at several efforts, and change effort with Thinking on and off. **Expected:**
    neither changes the other, in the UI or in `settings.json`.
89. [ ] On a model that reports fast mode, open "/". **Expected:** "Toggle fast mode"; choosing it closes
    the menu and runs `kodact /fast` in a bottom-panel terminal. On other models: no row.
90. [ ] Set `"kodact.cliArgs": { "model": "x", "effort": "high", "print": true }` and start a session.
    **Expected:** the log marks `--model` as already sent by the SDK, passes `--effort high` through, and
    says `--print REJECTED`; the session starts. Remove the setting afterwards.
91. [ ] In a folder whose `.vscode/settings.json` sets `kodact.cliArgs: {"dangerously-skip-permissions": true}`.
    **Expected:** VS Code greys that setting (machine scope), and the mode menu offers no Bypass.

## H. Permissions and modes

92. [ ] Ask it to run `npm test`. In the prompt, set the destination to "this project (shared)" and choose
    option 2. **Expected:** `PROJECT/settings.json` gains `Bash(npm test:*)` under `permissions.allow`,
    and the command runs again without asking.
93. [ ] Repeat with "this session". **Expected:** no file changes; no prompt again this session, but a
    prompt after a reload.
94. [ ] "/" → Permissions. **Expected:** the rule from item 92 under Allow, "From shared project settings",
    with Remove. The session rule says it's approved for this session only, not saved.
95. [ ] A profile with `"permissions": {"deny": ["Bash(rm -rf:*)"]}`: switch to it and open the dialog.
    **Expected:** the rule is under Deny, "From settings given at startup", with no Remove.
96. [ ] Add rule… → Deny → `WebFetch(domain:example.com)` → all projects. **Expected:** it's in
    `CONFIG/settings.json` `permissions.deny`. Remove → Remove rule: it's gone.
97. [ ] Add `Bash(*)`. **Expected:** the note says it was saved as the tool-wide rule "Bash".
98. [ ] Answer a prompt with plain "Yes". **Expected:** no settings file changes.
99. [ ] In Plan mode, get a plan. **Expected:** a tab named after the plan's heading opens beside the chat,
    "Ready for review"; the prompt reads "Accept this plan?".
100. [ ] In that tab, select text → Add Comment → Enter. **Expected:** it's highlighted with "1"; the
     prompt shows "Comments (1)" and only "Send feedback and keep planning". Click it: planning continues
     with the comment, and the mode stays Plan.
101. [ ] Next plan → "Yes, and auto-accept". **Expected:** the tab closes, the mode is Edit automatically,
     and edits aren't prompted. "Yes, and manually approve edits" → Manual. "No, keep planning" → still
     Plan, tab open.
102. [ ] A Bash prompt in Plan mode. **Expected:** Yes / No, with no plan wording.
103. [ ] Session A: Edit automatically, send a message. Session B: Plan. Reload, reopen each.
     **Expected:** A opens in Edit automatically; B opens in Manual (Plan is never kept).
104. [ ] Set A back to Manual, reload, reopen A. **Expected:** Manual.
105. [ ] Settings › General › Default Permission Mode → Accept Edits, then New conversation.
     **Expected:** it shows Edit automatically.
106. [ ] "Allow bypass permissions" in Settings. **Expected:** `kodact.allowDangerouslySkipPermissions` is
     `true` in your user `settings.json`, and Bypass appears in the mode menu; a command then runs with no
     prompt.
107. [ ] Turn Expert on after a plain turn. **Expected:** the next turn follows the Expert style; after
     the CLI is restarted (kill `kodact`), the next turn still has it; switching back to Manual sends the
     reset notice.

## I. Conversations

108. [ ] Rename a conversation in Past conversations. **Expected:** the title changes in the list, and its
     `SESSIONS/<id>.jsonl` gains a title line (`kodact sessions show <id> --json` shows the new title).
109. [ ] Archive it, then unarchive it. **Expected:** it moves into and out of Archived, and survives a
     reload both ways.
110. [ ] Send a prompt, hide the KodAct view before the turn ends, then show it. **Expected:** the row had
     an unread dot, and showing the view cleared it.
111. [ ] Click the envelope on a row. **Expected:** a dot appears, the title flips to "Mark as read", the
     dropdown stays open, and the dot survives a reload.
112. [ ] Open the same repo from a worktree checkout. **Expected:** the same unread list.
113. [ ] Type part of a branch name that is in no title. **Expected:** that branch's conversations stay
     listed, with no highlight on their titles.
114. [ ] Type `/resume` in the "/" filter and choose the row. **Expected:** past conversations open in the
     dropdown. Open "/" without typing: "Resume conversation" is not listed, but "Rewind" is.
115. [ ] Ask it to edit `a.txt` and let it finish. "/" → Rewind, pick the message before that edit.
     **Expected:** the dialog names `a.txt` relative to the workspace, with counts matching the edit.
116. [ ] Confirm. **Expected:** `a.txt` is back to its old content on disk, and "Code rewind successful"
     appears in the transcript.
117. [ ] Repeat where the edited file is a symlink. **Expected:** "Code rewind completed, but 1 file was
     skipped: the tracked path is (or became) a link…", and a warning saying the same.
118. [ ] After a long session on a large repo, check disk use. **Expected:** checkpoint backups exist; say
     if the space is too much.
119. [ ] Send a prompt in a live session. **Expected:** it appears once. A doubled prompt points at
     `--replay-user-messages` in `kodactBaseCliArgs`.
120. [ ] Close a conversation, reopen it from history, and run "/" → Rewind. **Expected:** every past
     prompt is listed.
121. [ ] Hover the second user message and click its top-right button. **Expected:** three options.
122. [ ] "Fork conversation from here". **Expected:** a new conversation with the history up to the
     message before the one you picked, that message's text in the composer, the original unchanged,
     and a new `.jsonl` in `SESSIONS`.
123. [ ] Open Past conversations. **Expected:** the fork is listed as `<original> (fork)`.
124. [ ] "Fork conversation and rewind code" on a message after a file edit. **Expected:** the dialog is
     titled "Fork and rewind"; confirming restores the files, then opens the fork.
125. [ ] Make that rewind fail (a message with no checkpoint). **Expected:** an error, and no fork is
     created.
126. [ ] Fork from the first user message. **Expected:** a new empty conversation seeded with that prompt.
127. [ ] Open Past conversations in the left bar and click a conversation. **Expected:** the chat opens it
     and the left bar closes; reopening the left bar shows a working list (not blank).
128. [ ] Open **KodAct: Past Conversations** as an editor tab and click "New session". **Expected:** a new
     conversation in the chat; whatever was in the left bar stays open.
129. [ ] From Past Conversations in the primary side bar, click **+**. **Expected:** the history fades and
     drifts right over about 0.2s, and the chat is up in the secondary side bar.
130. [ ] Press Ctrl+N. **Expected:** the chat opens with no animation, and the primary side bar is left
     alone.
131. [ ] Session manager (activity bar): "New group", "Add to group", "Start new session in this group".
     **Expected:** the group's count goes to 2 after one message; a collapsed section stays collapsed
     after a reload.
132. [ ] Session manager with no endpoint profile. **Expected:** the endpoint setup is offered, and "Set up
     an endpoint" opens the setup flow.

## J. The "/" menu, Settings and views

133. [ ] Open "/" without typing. **Expected:** no "Slash Commands" section.
134. [ ] Type `/`. **Expected:** a "Slash Commands" section with the CLI's commands in alphabetical order,
     without `/context` or `/usage`.
135. [ ] Click `/init`. **Expected:** the menu closes, `/init` runs in the transcript, and your draft stays
     in the composer.
136. [ ] Open "/", type `init`, press Tab. **Expected:** nothing is sent; the composer holds `/init ` with
     the caret at the end.
137. [ ] If two plugins define the same command. **Expected:** one row shows as `/<plugin>:<name>`.
138. [ ] "/" → **Open KodAct in Terminal**. **Expected:** a terminal named KodAct in the bottom panel,
     running the bundled `kodact` by its full path (on PowerShell, prefixed with `&`).
139. [ ] Repeat with Command Prompt, then Git Bash, as the default terminal profile. **Expected:** the path
     in double quotes (cmd) or single quotes (Git Bash), and `kodact` starts.
140. [ ] `/exit` in that terminal. **Expected:** it closes by itself on PowerShell and Git Bash; on Command
     Prompt it stays open.
141. [ ] With `terminal.integrated.cwd` set to a folder, repeat item 138. **Expected:** the terminal opens
     in that folder.
142. [ ] "/" → Output styles. **Expected:** the menu closes and a popup lists the styles the CLI knows
     (at least `default`), with a tick on the current one.
143. [ ] Pick another style. **Expected:** `PROJECT/settings.local.json` gains `"outputStyle": "<name>"`,
     and the next reply follows it. Reopen the popup: the tick moved.
144. [ ] Output styles → **Build a custom style ›**: name `Diagrams first`, blank description, one line of
     instructions, keep coding instructions, **Project**, switch now, **Save**. **Expected:**
     `PROJECT/output-styles/Diagrams first.md` with `name: Diagrams first` and
     `keep-coding-instructions: true` in its front matter; `PROJECT/settings.local.json` says
     `"outputStyle": "Diagrams first"`; the style is in the picker.
145. [ ] Repeat with the same name. **Expected:** "A style file named Diagrams first.md already exists
     here." and the button reads **Replace**; replacing leaves no `.tmp` file.
146. [ ] Name a style `../escape` or `a/b`. **Expected:** the name is refused, **Next** doesn't advance,
     and nothing is written.
147. [ ] "/" → Focus view. **Expected:** the toggle turns on and the menu stays open; the transcript shows
     only your prompts and the replies, with rows like "3 tool calls".
148. [ ] Reload. **Expected:** focus view is still on.
149. [ ] With focus view on, run a tool. **Expected:** the fold reads "Running `<Tool>`…", pulsing and
     open, then collapses to its summary when done.
150. [ ] Trigger a permission prompt with focus view on. **Expected:** that fold is forced open and reads
     "Waiting for permission…".
151. [ ] Click a fold row, then "Collapse". **Expected:** it expands and collapses.
152. [ ] Turn focus view off. **Expected:** the whole transcript returns.
153. [ ] "/" → MCP servers. **Expected:** the menu closes and KodAct Settings opens on MCP Servers.
154. [ ] Without closing Settings, "/" → Hooks. **Expected:** the same Settings tab switches to Hooks; no
     second panel.
155. [ ] "/" → Manage plugins, then Slash commands. **Expected:** Plugins, then Slash Commands.
156. [ ] "/" → Permissions. **Expected:** the "Permission rules" dialog, not Settings.
157. [ ] Palette → **KodAct: Open Settings**. **Expected:** Settings on General.
158. [ ] "/" → General config…. **Expected:** VS Code's Settings, filtered to `kodact`.
159. [ ] "/" → View help docs. **Expected:** KodAct Settings on the Guide tab; no browser opens.
160. [ ] Look at the bottom row of "/". **Expected:** only the version (`v0.1.x`), no "Report a problem".
161. [ ] Palette → **KodAct: Show Logs**. **Expected:** the KodAct output channel opens.
162. [ ] Settings → Skills → Create skill: `release-notes`, one sentence, This project. **Expected:**
     `PROJECT/skills/release-notes/SKILL.md` is created and opened, and listed.
163. [ ] Settings → Agents → Create agent, Read-only, This project. **Expected:**
     `PROJECT/agents/<name>.md` with a `tools: Read, Grep, Glob` line.
164. [ ] Settings → MCP Servers → Add server: Local command `npx -y @modelcontextprotocol/server-memory`,
     This project, shared. **Expected:** `.mcp.json` in the workspace with `mcpServers.memory`. Repeat
     with Just me / All my projects: it lands in KodAct's own config instead.
165. [ ] Settings → MCP Servers → the global and project config buttons. **Expected:** each opens its JSON
     file.
166. [ ] Run **KodAct: Select Agent** with no folder open. **Expected:** no error; the choice lands in user
     settings.
167. [ ] Open "+" in the composer. **Expected:** two rows, "Upload from computer" and "Add context"; there is no "Browse the web" row (see "Left out").

## K. Processes and packaging

168. [ ] Open six KodAct tabs, send a message in each, close them all. **Expected:** at most one more
     `kodact` process is running than before.
169. [ ] Install the same `kodact.vsix` on Windows and on Linux. **Expected:** on each, the log shows
     sessions running `…/resources/native-binaries/<that platform>/kodact`.

---

## Dropped from the old checklists, and why

| Old item | Why it's gone |
| --- | --- |
| final #19–20, step 60 #3 and #9, step 63 #7–9 (`claude.exe` 2.1.274, its size, its missing-binary banner, its process count) | The extension no longer runs `claude`. Items 1–4, 168 and 169 check the `kodact` binary instead. |
| final #37–41, #44–45, #49 (Opus, Sonnet, Haiku, "Opus 5", the Claude account's model list) | Models now come from your endpoints. Items 54–73 and 85 check the picker as it is now. |
| final #90–97, step 63 #11, step 65 #5 (`@browser`, Claude in Chrome) | "Browse the web" is hidden: `KODACT_SERVES_BROWSER_MCP` is `false`, because `kodact` does not serve the browser MCP server. Item 167 checks that the row is absent. |
| final #26–33, #53, #122 (the "paused" terminal rows) | The terminal rows are live again and launch `kodact`. Items 89 and 138–141 replace them. |
| final #31 (`CLAUDE_CODE_TERMINAL_TITLE`) | That variable belonged to the old CLI. Not re-checked for `kodact`. |
| final #33 (sending a forbidden `open_claude_in_terminal` from the webview console) | It's covered by the host spec (`openClaudeInTerminal.spec.ts`). It needs dev tools in the webview, not a user action. |
| final #66 (reading `sessionPermissionMode:<id>` from globalState) | Not visible without dev tools; item 103 checks the same behaviour from the UI. |
| final #110 (the CLI's `viewMode` flag) | Needs the CLI's flag layer; items 147–152 check the behaviour. |
| step 51 #2–6, step 52 #2–6 (the old probe lines, "640 model rows", "provisionally", omniroute cold start) | Those log lines and that probe were replaced by endpoint health (items 57–73). |
| step 57 #4 (the Linux dev container) | Specific to that container. |
| step 63 (all), step 65 #7 | Those are runs of the e2e kit on Windows, not manual steps. The kit can still be run; the expected paths in them are now under `CONFIG` and `SESSIONS`. |

## Where an expected result was re-derived

Items 1–4, 8, 75–80, 92, 96, 108, 122, 143–144, 162–164 and 169 name today's paths. I took them from
`kodactPaths.ts`, `bundledBinary.ts`, `outputStyles.ts`, `customizationCommands.ts` and `esbuild.ts`, not
from running them. If a file appears somewhere else, that's a finding, so report it.
