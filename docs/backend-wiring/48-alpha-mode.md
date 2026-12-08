# Step 48: cut-off tool calls that are never run

**Group:** 8 (small models)  **Branch:** `ultimate_02`

Asked for on 2026-10-06: what from AlphaCode can KodAct add as an **"Alpha
mode" toggle beside "Thinking"** in the composer's "/" menu, focusing on what
KodAct misses and what is effective. Added to scope by the user on 2026-10-06
(`CLAUDE.md`, "Reliability"). Two parts, each accepted or rejected on its own:

- **48a: cut-off tool calls are never run.** Always on, relay-only, every guard
  level. A data-loss defect on OpenAI-wire profiles.
- **48b: Alpha mode.** Built on 2026-10-06, then **removed by the user on
  2026-12-08**: the "/" switch, `set_alpha_mode`, the `alphaMode` setting, the
  Alpha working rules (`_alpha.md`) and the e2e scenarios 36–38 are gone. The
  guard levels (strict / standard / off) are unchanged.


## 48a: never run a tool call that was cut off

**The defect (read, not run):** `jsonRepair.ts` closed a string the model was
cut off in, `toolRepair.ts` accepted the result, and `fromOpenAI.ts` reported
`stop_reason: tool_use` even on `finish_reason: length`. So
`{"file_path":"x.ts","content":"line1\nli` ran as a two-line Write over the
whole file, and `{"command":"rm -rf /tmp/build/cac` ran as its prefix. The model
was never told.

**The fix:** `repairJsonDetailed()` keeps only the complete top-level pairs when
the input ends inside a value and reports `cutOff` (AlphaCode's
`try_recover_truncated_object` semantics). The required field that was cut is
absent, so the CLI answers with its own `InputValidationError` and nothing runs.
The relay records the cut-off call by `tool_use` id, and `errorHints.ts` turns
that validation error into AlphaCode's `truncated_body_error`, worded per tool
family and per `finish_reason`, escalating on a repeat of the same
`(tool, target)`.

`repairJson` keeps its old behaviour (its own spec rows still close `"a.t`).

**Trade-off:** a model that forgets a closing `"}` on an otherwise complete call
now gets a validation error plus the hint instead of a silent repair. A call cut
off only in an optional trailing field still runs without it, as in AlphaCode.
A cut-off Write to a new file is refused too.

### 48a results

| Row | Where | Host result | Model effect | Verdict |
|---|---|---|---|---|
| Trim a cut-off call to its complete fields | `jsonRepair.ts` `repairJsonDetailed`, `toolRepair.ts` | `{"file_path":"a.ts","content":"half` → `{file_path}`, `cutOff`; double-encoded and JSON-in-a-string values marked at any depth | the CLI refuses the call (`content` missing); nothing is written | **works** (spec + real CLI 2.1.274 and 2.1.291: file byte-for-byte unchanged) |
| Register the cut-off id | `cutOffCalls.ts`, from `fromOpenAI.ts` (stream) and `anthropicServer.ts` (non-stream) | `{tool, target, finish_reason}` by `tool_use` id, bounded | — | **works** (spec, both paths) |
| Say why | `errorHints.ts` `cutOffHint` | per tool family, worded by `finish_reason`; escalates on the 2nd cut-off of the same `(tool, target)`; own cache key, so a gateway reusing `call_0` cannot get another call's hint | "Hint: nothing was written to …" in the next request's tool result | **works** (spec + real CLI) |
| e2e scenario 35 | stub `cutwrite` | file unchanged on disk; gateway log `lastTool` carries the hint | — | **works** (real extension in code-server 4.105.1, packaged VSIX) |

MultiEdit: the string is present in the 2.1.274 binary; whether it is still an
offered tool was not confirmed. The hint covers it either way.

## VS Code checklist (48a)

1. On an OpenAI-wire profile with a small `max_tokens`, ask for a rewrite of a
   large existing file in one Write. Expected: the file untouched, the output
   channel logs "arguments were cut off; kept 1 complete field(s)", and the
   model retries in pieces.
