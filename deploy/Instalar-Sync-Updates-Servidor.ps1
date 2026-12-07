param(
  [string]$Repo = 'dealerbotai/omnicanal-pos',
  [string]$PublicUrl = 'http://100.87.226.30:4580',
  [string]$InstallDir = 'C:\OmnicanalServer',
  [string]$TaskName = 'Omnicanal Updates Sync',
  [int]$IntervalMinutes = 15
)

$ErrorActionPreference = 'Stop'

$scriptsDir = Join-Path $InstallDir 'scripts'
$destination = Join-Path $InstallDir 'app-updates'
$logPath = Join-Path $InstallDir 'logs\updates-github-sync.log'
$workerSource = Join-Path $PSScriptRoot 'Sincronizar-Updates-Desde-GitHub.ps1'
$worker = Join-Path $scriptsDir 'Sincronizar-Updates-Desde-GitHub.ps1'

if (-not (Test-Path -LiteralPath $workerSource)) {
  throw "No se encontro $workerSource"
}

New-Item -ItemType Directory -Path $scriptsDir -Force | Out-Null
New-Item -ItemType Directory -Path $destination -Force | Out-Null
Copy-Item -LiteralPath $workerSource -Destination $worker -Force

$argLine = '-NoProfile -ExecutionPolicy Bypass -File "' + $worker + '" -Repo "' + $Repo + '" -PublicUrl "' + $PublicUrl + '" -Destination "' + $destination + '" -LogPath "' + $logPath + '"'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $argLine
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes) -RepetitionDuration (New-TimeSpan -Days 3650)
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1) `
  -MultipleInstances IgnoreNew `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries

$existingTask = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existingTask -and $existingTask.State -eq 'Running') {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 500
}
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
Write-Host "Tarea programada creada: $TaskName (cada $IntervalMinutes min, usuario SYSTEM)." -ForegroundColor Green

& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $worker -Repo $Repo -PublicUrl $PublicUrl -Destination $destination -LogPath $logPath

Write-Host "Verificar: $PublicUrl/app-updates/latest.yml" -ForegroundColor Green
