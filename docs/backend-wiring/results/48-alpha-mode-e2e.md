# KodAct end to end: 2026-10-06T15:38:00.203Z

- Host: code-server (linux-x64)
- Gateway: stub-gateway, model `qwen3-coder`
- VSIX: `kodact.vsix`
- Isolated root: `/tmp/claude-0/e2e/run2`

**pass 3 · partial 0 · fail 0 · unverified 0 · skipped 0**

| # | Scenario | Verdict | Evidence |
| --- | --- | --- | --- |
| 2 | First message: a streamed reply from the endpoint, recorded in the session .jsonl | pass | sent "hello from e2e 1791301028916"; assistant row shows the stub reply; gateway saw 1 request(s), model ids: qwen3-coder, streamed: true; session file: .claude/projects/-tmp-claude-0-e2e-run2-workspace/61e8cfe4-f8d3-4cee-aa1b-185b37f81c19.jsonl; ~/.claude/settings.json still absent after the first turn |
| 15 | Restricted Mode: KodAct stays off until the workspace is trusted, then activates | pass | status bar: Restricted Mode; palette: no KodAct command in Restricted Mode (untrustedWorkspaces.supported: false); no KodAct webview in Restricted Mode; trusted through the Workspace Trust editor (real click); palette: KodAct commands present once trusted |
| 35 | 48a: a Write cut off by the output token limit is never run, and the model is told why | pass | cutoff-1791301033237.ts is byte-for-byte unchanged after the cut-off Write; the next request's tool result carries: "Hint: nothing was written to /tmp/claude-0/e2e/run2/workspace/cutoff-1791301033237." |

Rows 36–38 (48b, Alpha mode) were removed with the feature on 2026-12-08.
