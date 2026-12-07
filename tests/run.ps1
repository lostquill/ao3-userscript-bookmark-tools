# Runs the simulated tests of the userscript in a headless browser (Edge or Chrome)
# and compares what they print with the files in tests/expected.
#
#   pwsh tests/run.ps1            run every suite
#   pwsh tests/run.ps1 -Update    accept the current output as the new expected one
#
# Nothing here talks to AO3: each suite is a small fake page with a fake fetch().

param([switch]$Update)

$tests = $PSScriptRoot
$script = Join-Path (Split-Path $tests -Parent) 'ao3-bookmark-tools.user.js'

# suite name -> the two halves of its page; the userscript is inserted between them
$suites = [ordered]@{
  dialogs = 'lists.head.html', 'dialogs.tail.html'
  privacy = 'lists.head.html', 'privacy.tail.html'
  limits  = 'lists.head.html', 'limits.tail.html'
  work    = 'work.head.html',  'work.tail.html'
}

$browser = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) { Write-Error 'Edge or Chrome is needed to run the tests.'; exit 2 }

$work = Join-Path ([IO.Path]::GetTempPath()) "abt-tests-$PID"
New-Item -ItemType Directory -Force $work | Out-Null
$failed = 0

try {
  foreach ($name in $suites.Keys) {
    $head, $tail = $suites[$name]
    $page = Join-Path $work "$name.html"
    $parts = (Join-Path $tests $head), $script, (Join-Path $tests $tail) | ForEach-Object { Get-Content $_ -Raw -Encoding utf8 }
    Set-Content $page ($parts -join "`n") -Encoding utf8

    $url = 'file:///' + ($page -replace '\\', '/')
    # The browser is a windowed program: Start-Process is what makes PowerShell wait
    # for it and collect what it prints
    $dump = Join-Path $work "$name.dom.txt"
    $arguments = '--headless', '--disable-gpu', "--user-data-dir=`"$work\profile`"", '--virtual-time-budget=15000', '--dump-dom', "`"$url`""
    Start-Process $browser -ArgumentList $arguments -Wait -NoNewWindow -RedirectStandardOutput $dump -RedirectStandardError (Join-Path $work 'stderr.txt')
    $dom = Get-Content $dump -Raw -Encoding utf8

    # The tests write their log in <pre id="result">; the greedy start skips the same
    # text where it appears in the page's own source
    $actual = if ($dom -match '(?s).*<pre id="result">(.*?)</pre>') {
      [System.Net.WebUtility]::HtmlDecode($Matches[1]).Trim() -replace "`r`n", "`n"
    } else { 'NO RESULT: the page did not finish (syntax error in the script?)' }

    $expectedFile = Join-Path $tests "expected\$name.txt"
    if ($Update) {
      Set-Content $expectedFile $actual -Encoding utf8
      Write-Host "UPDATED  $name"
      continue
    }
    $expected = if (Test-Path $expectedFile) { (Get-Content $expectedFile -Raw -Encoding utf8).Trim() -replace "`r`n", "`n" } else { '' }
    if ($actual -ceq $expected -and $actual -notmatch 'TEST ERROR|ONERROR|NO RESULT') {
      Write-Host "PASS     $name"
    } else {
      $failed++
      Write-Host "FAIL     $name"
      Compare-Object ($expected -split "`n") ($actual -split "`n") |
        Select-Object -First 12 |
        ForEach-Object { '    ' + $(if ($_.SideIndicator -eq '<=') { 'expected: ' } else { 'actual:   ' }) + $_.InputObject } |
        Write-Host
    }
  }
} finally {
  Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}

exit $failed
