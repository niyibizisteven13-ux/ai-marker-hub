@echo off
rem Fidxtrade setup for MetaTrader 5 on Windows. You can read all of it here.
rem It copies the Fidxtrade add-on into your MetaTrader, builds it with MetaTrader's own editor, and restarts MetaTrader with it running.
rem It needs no administrator rights, never asks for a password and downloads nothing. Your key is inside, so do not share this file.
title Fidxtrade
set "FIDX_SELF=%~f0"
powershell -NoProfile -Command "$p = [regex]::Split([IO.File]::ReadAllText($env:FIDX_SELF), '(?m)^#(?:PS|MQ)#\r?$'); $mq = $p[2].TrimStart(); & ([scriptblock]::Create($p[1]))"
set "FIDX_CODE=%ERRORLEVEL%"
if not defined FIDX_YES pause
exit /b %FIDX_CODE%
#PS#
$ErrorActionPreference = 'Stop'
$site = '__ADDRESS__'; $trade = '__TRADE__' -eq 'yes'; $want = '__BROKER__'; $quiet = [bool]$env:FIDX_YES
function Say($text, $color = 'White') { Write-Host "  $text" -ForegroundColor $color }
function Stop-Here($text) { Write-Host ''; Say $text 'Yellow'; Write-Host ''; exit 1 }
function Read-Text($file) { try { [IO.File]::ReadAllText($file) } catch { '' } }

try {
  Write-Host ''; Say 'Fidxtrade'; Write-Host ''

  # Every MetaTrader 5 on this computer. MetaTrader writes where it is installed next to its own files.
  $found = @(Get-ChildItem (Join-Path $env:APPDATA 'MetaQuotes\Terminal\*\origin.txt') -ErrorAction SilentlyContinue | ForEach-Object {
    $app = (Read-Text $_.FullName).Trim(); $data = $_.DirectoryName; $exe = Join-Path $app 'terminal64.exe'; $editor = Join-Path $app 'metaeditor64.exe'
    if ($app -and (Test-Path -LiteralPath $exe) -and (Test-Path -LiteralPath $editor) -and (Test-Path -LiteralPath (Join-Path $data 'MQL5'))) {
      $ini = Join-Path $data 'config\common.ini'; $server = [regex]::Match((Read-Text $ini), '(?m)^Server=(.+?)\r?$').Groups[1].Value.Trim()
      [pscustomobject]@{ Name = (Split-Path $app -Leaf); Server = $server; Exe = $exe; Editor = $editor; Data = $data; Used = $(if (Test-Path -LiteralPath $ini) { (Get-Item -LiteralPath $ini).LastWriteTime } else { [datetime]::MinValue }) }
    }
  } | Sort-Object Used -Descending)
  if (-not $found.Count) { Stop-Here 'No MetaTrader 5 found. Install it, open it once, sign in to your broker, then open this file again.' }

  # The broker picked on the site, found by the name of its MetaTrader or of its server
  $here = @($found | Where-Object { $m = $_; $want -and @(@($m.Name, $m.Server) | Where-Object { ("$_" -replace '[^A-Za-z0-9]', '') -match ('(?<![A-Za-z])' + [regex]::Escape($want)) }).Count }); $signin = $want -and -not $here.Count
  if ($here.Count) { $found = $here } elseif ($want) { Say "$want was not found on this computer. Here is what is:" 'Yellow'; Write-Host '' }
  $mt = $found[0]
  if ($found.Count -gt 1 -and -not $quiet) {
    Say 'Which broker?'; Write-Host ''
    for ($i = 0; $i -lt $found.Count; $i++) { Say ("{0}  {1}  {2}" -f ($i + 1), $found[$i].Name, $found[$i].Server) }
    Write-Host ''
    do { $pick = (Read-Host "  Number, 1 to $($found.Count)").Trim() } until ($pick -match '^\d{1,2}$' -and [int]$pick -ge 1 -and [int]$pick -le $found.Count)
    $mt = $found[[int]$pick - 1]
  }
  Say ("{0}  {1}" -f $mt.Name, $mt.Server); Write-Host ''
  if ($trade) { Say 'You chose to trade from Fidxtrade. You confirm every order there.'; Say 'This turns on Algo Trading for every add-on in this MetaTrader.' 'Yellow' }
  else { Say 'You chose to watch. Fidxtrade cannot trade.' }
  $running = { @(Get-Process terminal64 -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $mt.Exe }) }
  if ((& $running).Count) { Say 'MetaTrader will close and open again. Open trades stay open at your broker.' }
  if (-not $quiet) { Write-Host ''; if ((Read-Host '  Press Enter to go on, or type N to stop') -match '^\s*n') { Stop-Here 'Stopped. Nothing was changed.' } }

  # The add-on, built by MetaTrader's own editor
  $experts = Join-Path $mt.Data 'MQL5\Experts'; New-Item -ItemType Directory -Force $experts | Out-Null
  $code = Join-Path $experts 'Fidxtrade.mq5'; $built = Join-Path $experts 'Fidxtrade.ex5'; $log = Join-Path $env:TEMP 'fidxtrade-build.log'
  [IO.File]::WriteAllText($code, $mq, [Text.Encoding]::ASCII)
  Remove-Item -LiteralPath $built, $log -Force -ErrorAction SilentlyContinue
  Start-Process -FilePath $mt.Editor -ArgumentList "/compile:`"$code`"", "/log:`"$log`"" -Wait
  if (-not (Test-Path -LiteralPath $built)) { (Read-Text $log) -split "`r?`n" | Where-Object { $_ -match 'error' } | Select-Object -First 5 | ForEach-Object { Say $_ 'DarkGray' }; Stop-Here 'MetaTrader could not build the add-on. Update MetaTrader (Help, Check for Updates) and open this file again.' }
  Say 'Added' 'Green'

  # MetaTrader reads how to start only when it starts, so it has to be closed first. It is asked to close, never forced.
  foreach ($p in (& $running)) { [void]$p.CloseMainWindow() }
  for ($i = 0; (& $running).Count; $i++) { if ($i -eq 20) { Say 'Close MetaTrader yourself to go on.' 'Yellow' }; if ($i -gt 300) { Stop-Here 'MetaTrader is still open. Close it and open this file again.' }; Start-Sleep 1 }

  # A market this broker really has, under the name it uses: the one on the person's own last chart
  $symbol = 'EURUSD'
  foreach ($f in (Get-ChildItem (Join-Path $mt.Data 'MQL5\Profiles\Charts\*\*.chr'), (Join-Path $mt.Data 'profiles\charts\*\*.chr') -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)) { $s = [regex]::Match((Read-Text $f.FullName), '(?m)^symbol=(.+?)\r?$').Groups[1].Value.Trim(); if ($s) { $symbol = $s; break } }
  $start = Join-Path $env:TEMP 'fidxtrade-start.ini'
  $lines = @('[Experts]', 'Enabled=1') + $(if ($trade) { 'AllowLiveTrading=1' }) + @('[StartUp]', 'Expert=Fidxtrade', "Symbol=$symbol", 'Period=M15')
  [IO.File]::WriteAllText($start, ($lines -join "`r`n") + "`r`n", [Text.Encoding]::Unicode)
  Start-Process -FilePath $mt.Exe -ArgumentList "/config:`"$start`""
  Say "Started on $symbol" 'Green'

  try { Set-Clipboard -Value $site } catch { }
  Write-Host ''; Say 'One last step, in MetaTrader. It asks you to do this yourself, once.'; Write-Host ''
  Say '1  Press Ctrl+O and open Expert Advisors'; Say '2  Tick Allow WebRequest'; Say "3  Double-click the empty line, paste $site and press OK"
  if ($signin) { Write-Host ''; Say "Not signed in to $want yet? File, Open an Account, type $want, and sign in there. Never here." 'Yellow' }
  Write-Host ''; Say 'The address is already copied. Then look at Fidxtrade: your account appears by itself.'; Say 'You can delete this file now.' 'DarkGray'; Write-Host ''
} catch { Stop-Here "It stopped: $($_.Exception.Message)" }
#MQ#
__ADDON__
