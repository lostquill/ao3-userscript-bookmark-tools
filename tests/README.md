# Tests

Simulated tests of the userscript. Nothing here talks to AO3: each suite is a small fake AO3 page with a fake `fetch()`, run in a headless browser. They check what the script would send, not how AO3 answers, so a real try on AO3 is still needed after a change to the requests.

## Running them

On Windows, with PowerShell 7 and Edge or Chrome installed:

```powershell
pwsh tests/run.ps1
```

Each suite prints `PASS` or `FAIL`, with the first lines that differ. After a change that is meant to alter the output, check the differences, then accept them:

```powershell
pwsh tests/run.ps1 -Update
```

## How a suite is built

`run.ps1` glues three pieces into one page: a `*.head.html` (the fake page and the fake `fetch`), the userscript, and a `*.tail.html` (the scenario). The scenario clicks the script's buttons and dialogs, logs what happens, and writes that log in the page. The log is compared with the file of the same name in `expected/`.

| Suite | Checks |
| --- | --- |
| `dialogs` | Settings dialog, navigation bar entry, whole-list dialog in both directions, dry run |
| `privacy` | Selecting bookmarks, making them private or public |
| `limits` | Maximum per run, stopping, AO3 refusing requests (403, repeated 429), buttons on the list of all bookmarks |
| `work` | The button on a work's page, in every combination of work status and collections |

In the fake pages, time does not pass: the pauses between requests are skipped, so the suites do not measure the real pace.
