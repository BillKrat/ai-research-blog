# Run after dotnet test test/LocalReview.Tests. No model request or credentials required.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$previous = $env:CODEX_THREAD_ID
Push-Location (Join-Path $PSScriptRoot '../..')
try {
    $env:CODEX_THREAD_ID = $null
    $tool = 'tools/LocalReview/bin/Debug/net10.0/LocalReview.dll'
    if (!(Test-Path $tool)) { throw 'Build LocalReview in Debug first.' }
    $ErrorActionPreference = 'Continue' # Windows PowerShell treats redirected native stderr as an error.
    $bad = {
        'What changed?'
        'Example.cs:7'
    } | dotnet $tool codex 2>&1
    if ($LASTEXITCODE -ne 1 -or "$bad" -notmatch 'first line') { throw "Expected a blank question diagnostic. Got $bad" }
    $good = & {
        'What changed?'
        'Example.cs:7'
    } | dotnet $tool codex 2>&1
    if ($LASTEXITCODE -ne 1 -or "$good" -notmatch 'CODEX_THREAD_ID') { throw "Expected session selection. Got $good" }
    $unknown = 'What changed?' | dotnet $tool missing 2>&1
    if ($LASTEXITCODE -ne 1 -or "$unknown" -notmatch 'Unknown provider') { throw "Expected provider selection. Got $unknown" }
    Write-Output 'PowerShell pipeline checks passed.'
}
finally {
    $env:CODEX_THREAD_ID = $previous
    Pop-Location
}
