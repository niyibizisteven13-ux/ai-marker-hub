# Installs MetaTrader 5 from MetaQuotes and runs the setup on it, as a person would. For a throwaway Windows machine only.
$ErrorActionPreference = 'Stop'; $here = Split-Path $MyInvocation.MyCommand.Path; $failed = 0
function Check($name, $good, $more = '') { if ($good) { Write-Host "PASS $name" } else { Write-Host "FAIL $name $more"; $script:failed++ } }
function Text($f) { try { $s = [IO.File]::Open($f, 'Open', 'Read', 'ReadWrite'); $r = New-Object IO.StreamReader($s, [Text.Encoding]::Unicode, $true); $r.ReadToEnd(); $r.Close() } catch { '' } }
$work = Join-Path $env:TEMP "it's fidx"; New-Item -ItemType Directory -Force $work | Out-Null; $cmd = Join-Path $work 'Fidxtrade-Setup.cmd'
$env:FIDX_YES = '1'
node (Join-Path $here 'make.mjs') $cmd 'https://trader.bwenge.space'; $out = (& cmd /c "`"$cmd`"" 2>&1 | Out-String); Check 'without MetaTrader it says so and stops' (($LASTEXITCODE -eq 1) -and ($out -match 'No MetaTrader 5 found')) $out
$exe = Join-Path $work 'mt5setup.exe'; Invoke-WebRequest 'https://download.mql5.com/cdn/web/metaquotes.software.corp/mt5/mt5setup.exe' -OutFile $exe -UseBasicParsing
Check 'the installer is signed by MetaQuotes' ((Get-AuthenticodeSignature $exe).SignerCertificate.Subject -match 'MetaQuotes'); if ($failed) { exit 1 }
$app = Join-Path $env:ProgramFiles 'MetaTrader 5\terminal64.exe'; $setup = Start-Process $exe -ArgumentList '/auto' -PassThru
for ($i = 0; $i -lt 80 -and -not ((Test-Path $app) -and (Test-Path ($app -replace 'terminal64', 'metaeditor64'))); $i++) { Start-Sleep 3 }
Start-Sleep 10; if (-not (Get-Process terminal64 -ErrorAction SilentlyContinue) -and (Test-Path $app)) { Start-Process $app } # the installer does not always open it
$glob = Join-Path $env:APPDATA 'MetaQuotes\Terminal\*\origin.txt'
for ($i = 0; $i -lt 40 -and -not ((Get-ChildItem $glob -ErrorAction SilentlyContinue) -and (Get-Process terminal64 -ErrorAction SilentlyContinue)); $i++) { Start-Sleep 3 }
if (-not (Get-ChildItem $glob -ErrorAction SilentlyContinue)) { Write-Host 'MetaTrader did not start here.'; Get-ChildItem "$env:ProgramFiles\MetaTrader*", (Join-Path $env:APPDATA 'MetaQuotes') -Recurse -Depth 2 -ErrorAction SilentlyContinue | Select-Object -First 40 | ForEach-Object { Write-Host $_.FullName }; Get-Process | Where-Object { $_.Name -match 'mt5|terminal|meta' } | ForEach-Object { Write-Host "running: $($_.Name) $($_.MainWindowTitle)" }; exit 1 }
Start-Sleep 25; $data = (Get-ChildItem $glob | Select-Object -First 1).DirectoryName; Write-Host "Data: $data"
foreach ($reach in 'watch', 'trade') {
  node (Join-Path $here 'make.mjs') $cmd 'https://trader.bwenge.space' $reach $(if ($reach -eq 'trade') { 'XM' } else { '' })
  $job = Start-Job { param($c) $env:FIDX_YES = '1'; cmd /c "`"$c`"" 2>&1 | Out-String; "code $LASTEXITCODE" } -ArgumentList $cmd
  # MetaTrader opens a window about accounts at its first start and does not close on its own then. The setup asks the person to close it, so after a while this does what they would.
  for ($i = 0; $i -lt 90 -and $job.State -eq 'Running'; $i++) { Start-Sleep 2; if ($i -ge 25 -and (Test-Path (Join-Path $data 'MQL5\Experts\Fidxtrade.ex5')) -and (Get-Process terminal64 -ErrorAction SilentlyContinue) -and -not $closed) { $closed = $true; Write-Host 'note: MetaTrader was closed by hand, as the setup asks'; Get-Process terminal64 | Stop-Process -Force } }
  $closed = $false
  $out = Receive-Job $job | Out-String; Write-Host $out
  Check "${reach}: it says when the picked broker is not here" (($out -match 'Not signed in to XM yet') -eq ($reach -eq 'trade'));
  Check "${reach}: the setup finishes" ($out -match 'code 0'); Check "${reach}: the add-on is built" (Test-Path (Join-Path $data 'MQL5\Experts\Fidxtrade.ex5'))
  Check "${reach}: trading is set as chosen" ([IO.File]::ReadAllText((Join-Path $data 'MQL5\Experts\Fidxtrade.mq5')) -match $(if ($reach -eq 'trade') { 'AllowTrading\s*= true;' } else { 'AllowTrading\s*= false;' }))
  Start-Sleep 25; Check "${reach}: MetaTrader is open again" ([bool](Get-Process terminal64 -ErrorAction SilentlyContinue))
  $said = (Get-ChildItem (Join-Path $data 'logs\*.log'), (Join-Path $data 'MQL5\Logs\*.log') -ErrorAction SilentlyContinue | ForEach-Object { Text $_.FullName }) -join "`n"
  Write-Host (($said -split "`n" | Select-Object -Last 25) -join "`n")
  if ($said -match 'expert Fidxtrade') { Check "${reach}: MetaTrader starts the add-on by itself" ($said -match 'expert Fidxtrade[^\n]*loaded successfully') } else { Write-Host "NOT CHECKED ${reach}: MetaTrader started no add-on here (there is no broker account on this machine)" }
}
Get-Content (Join-Path $env:TEMP 'fidxtrade-build.log') -ErrorAction SilentlyContinue | Select-Object -Last 5
exit $failed
