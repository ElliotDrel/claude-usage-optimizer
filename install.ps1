# Schedules send.mjs four times a day on Windows. Run it again to change the time or settings.
param(
    [datetime]$Start = "05:05",
    [ValidateSet("claude", "codex")][string[]]$Only
)
$ErrorActionPreference = "Stop"

$node = (Get-Command node.exe).Source
$script = Join-Path $PSScriptRoot "send.mjs"
# conhost --headless keeps a console window from popping up.
$action = New-ScheduledTaskAction -Execute "conhost.exe" -Argument "--headless `"$node`" `"$script`" $Only"
# 5 hours and 1 minute apart, so each send lands just after the last window ends.
$triggers = 0..3 | ForEach-Object { New-ScheduledTaskTrigger -Daily -At $Start.AddMinutes(301 * $_) }
# PowerShell stores these as UTC, which would shift every send by an hour at clock changes.
$triggers | ForEach-Object { $_.StartBoundary = ([datetime]$_.StartBoundary).ToString("s") }
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask -TaskName "UsageWindowSender" -Action $action -Trigger $triggers -Settings $settings -Force | Out-Null
"Scheduled daily at: " + (($triggers | ForEach-Object { ([datetime]$_.StartBoundary).ToString("HH:mm") }) -join ", ")
