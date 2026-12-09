param([ValidateSet('menu','enable','disable','now','status')][string]$Action = 'menu')
$ErrorActionPreference = 'Stop'
try {
    $app = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\Before the Sign Goes Up.html')).Path
    $digest = [System.Security.Cryptography.SHA256]::Create()
    try {
        $id = ([BitConverter]::ToString($digest.ComputeHash([Text.Encoding]::UTF8.GetBytes($app.ToLowerInvariant())))).Replace('-','').Substring(0,12)
    } finally { $digest.Dispose() }
    $taskName = "Weekly cafe permit check - $id"
    $parentFolder = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Before the Sign Goes Up'
    $folder = Join-Path $parentFolder $id
    $launcher = Join-Path $folder 'Weekly cafe check.html'
    function Get-CurrentTask {
        Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
    }
    function Write-Launcher {
        [void][IO.Directory]::CreateDirectory($folder)
        $uri = [Uri]::new($app).AbsoluteUri
        $jsUrl = (ConvertTo-Json -InputObject $uri -Compress) -replace '<','\u003c' -replace '>','\u003e' -replace '&','\u0026'
        $href = [Net.WebUtility]::HtmlEncode($uri + '#weekly-check')
        $html = '<!doctype html><meta charset="utf-8"><title>Weekly cafe check</title><script>location.replace(' + $jsUrl + '+"#weekly-check-"+Date.now());</script><p>Opening <a href="' + $href + '">Before the Sign Goes Up</a>...</p>'
        [IO.File]::WriteAllText($launcher,$html,[Text.UTF8Encoding]::new($false))
    }
    function Remove-Launcher {
        if (Test-Path -LiteralPath $launcher) { Remove-Item -LiteralPath $launcher -Force -ErrorAction SilentlyContinue }
        if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder -Recurse -Force -ErrorAction SilentlyContinue }
        if ((Test-Path -LiteralPath $parentFolder) -and -not (Get-ChildItem -LiteralPath $parentFolder -Force | Select-Object -First 1)) {
            Remove-Item -LiteralPath $parentFolder -Force -ErrorAction SilentlyContinue
        }
    }
    if ($Action -eq 'menu') {
        Write-Host 'Weekly cafe permit check'
        if (Get-CurrentTask) { Write-Host 'Schedule enabled for Mondays at 9 AM, local time.' }
        else { Write-Host 'Schedule is off.' }
        Write-Host '1. Enable a weekly check in the default browser'
        Write-Host '2. Open a check now'
        Write-Host '3. Disable the Windows schedule'
        Write-Host '4. Exit'
        $choice = Read-Host 'Choose an option'
        if ($choice -notin @('1','2','3')) { return }
        $Action = @{'1'='enable';'2'='now';'3'='disable'}[$choice]
        if (!$Action) { return }
    }
    switch ($Action) {
        'status' { if (Get-CurrentTask) { Write-Output 'Enabled' } else { Write-Output 'Off' } }
        'now' { Write-Launcher; Start-Process -FilePath $launcher }
        'enable' {
            Write-Launcher
            $launch = New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'explorer.exe') -Argument ('"' + $launcher + '"')
            $trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday -At '09:00'
            $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
            $principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
            Register-ScheduledTask -TaskName $taskName -Action $launch -Trigger $trigger -Principal $principal -Settings $settings -Description 'Open the local cafe permit explorer and refresh the weekly lead digest.' -Force | Out-Null
            if (!(Get-CurrentTask)) { throw 'Windows did not confirm task registration.' }
            Write-Host 'Enabled. On Mondays at 9 AM, Windows opens your explorer in the default browser and checks DataSF. Missed runs catch up when you sign in.'
            Write-Host 'Note: .html files must open in a web browser (not a code editor) for automatic checks to run.'
        }
        'disable' {
            if (Get-CurrentTask) { Unregister-ScheduledTask -TaskName $taskName -TaskPath '\' -Confirm:$false }
            Remove-Launcher
            Write-Host 'Windows schedule is off and the local launcher file was removed. You can manage the in-app alert separately in the explorer.'
        }
    }
} catch {
    [Console]::Error.WriteLine('Error: ' + $_.Exception.Message)
    exit 1
}
