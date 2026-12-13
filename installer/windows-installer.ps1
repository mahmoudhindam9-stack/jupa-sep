Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

[System.Windows.Forms.Application]::EnableVisualStyles()

$InstallerDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Split-Path -Parent $InstallerDir
$AssetsDir = Join-Path $InstallerDir "assets"
$HeroImgPath = Join-Path $AssetsDir "splash-hero.png"
$SuiteImgPath = Join-Path $AssetsDir "splash-suite.png"
$IconPngPath = Join-Path $AssetsDir "restocash-icon.png"
$IconIcoPath = Join-Path $AssetsDir "restocash.ico"
$LogFile = Join-Path $InstallerDir "install-windows.log"

# Create sleek frameless dark-obsidian & gold splash installer window
$Form = New-Object System.Windows.Forms.Form
$Form.Text = "Restocash ERP — Automated Setup"
$Form.Size = New-Object System.Drawing.Size(820, 520)
$Form.StartPosition = "CenterScreen"
$Form.FormBorderStyle = "None"
$Form.BackColor = [System.Drawing.Color]::FromArgb(11, 18, 28)
$Form.TopMost = $true
if (Test-Path $IconIcoPath) {
  $Form.Icon = New-Object System.Drawing.Icon($IconIcoPath)
}

# Subtle gold border around frameless form
$Form.Add_Paint({
  param($s, $e)
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(196, 162, 95), 2)
  $e.Graphics.DrawRectangle($pen, 1, 1, $s.Width - 2, $s.Height - 2)
  $pen.Dispose()
})

# Hero Splash Image Banner
$SplashBox = New-Object System.Windows.Forms.PictureBox
$SplashBox.Location = New-Object System.Drawing.Point(2, 2)
$SplashBox.Size = New-Object System.Drawing.Size(816, 360)
$SplashBox.SizeMode = "Zoom"
$SplashBox.BackColor = [System.Drawing.Color]::FromArgb(10, 16, 26)
if (Test-Path $HeroImgPath) {
  $SplashBox.Image = [System.Drawing.Image]::FromFile($HeroImgPath)
}
$Form.Controls.Add($SplashBox)

# Bottom luxury dark control deck
$DeckPanel = New-Object System.Windows.Forms.Panel
$DeckPanel.Location = New-Object System.Drawing.Point(2, 362)
$DeckPanel.Size = New-Object System.Drawing.Size(816, 156)
$DeckPanel.BackColor = [System.Drawing.Color]::FromArgb(13, 21, 33)
$Form.Controls.Add($DeckPanel)

# Luxury Icon Badge inside deck
$LogoBox = New-Object System.Windows.Forms.PictureBox
$LogoBox.Location = New-Object System.Drawing.Point(24, 22)
$LogoBox.Size = New-Object System.Drawing.Size(64, 64)
$LogoBox.SizeMode = "Zoom"
$LogoBox.BackColor = [System.Drawing.Color]::Transparent
if (Test-Path $IconPngPath) {
  $LogoBox.Image = [System.Drawing.Image]::FromFile($IconPngPath)
}
$DeckPanel.Controls.Add($LogoBox)

# Brand Title
$TitleLabel = New-Object System.Windows.Forms.Label
$TitleLabel.Text = "RESTOCASH ERP  |  Enterprise Suite Installer"
$TitleLabel.Location = New-Object System.Drawing.Point(104, 22)
$TitleLabel.Size = New-Object System.Drawing.Size(560, 28)
$TitleLabel.Font = New-Object System.Drawing.Font("Segoe UI", 14, [System.Drawing.FontStyle]::Bold)
$TitleLabel.ForeColor = [System.Drawing.Color]::FromArgb(234, 206, 146)
$DeckPanel.Controls.Add($TitleLabel)

# Subtitle / Live Step Status
$StatusLabel = New-Object System.Windows.Forms.Label
$StatusLabel.Text = "Preparing system environment and verifying requirements..."
$StatusLabel.Location = New-Object System.Drawing.Point(104, 54)
$StatusLabel.Size = New-Object System.Drawing.Size(580, 24)
$StatusLabel.Font = New-Object System.Drawing.Font("Segoe UI", 10, [System.Drawing.FontStyle]::Regular)
$StatusLabel.ForeColor = [System.Drawing.Color]::FromArgb(212, 224, 238)
$DeckPanel.Controls.Add($StatusLabel)

# Percent Indicator
$PctLabel = New-Object System.Windows.Forms.Label
$PctLabel.Text = "5%"
$PctLabel.Location = New-Object System.Drawing.Point(700, 50)
$PctLabel.Size = New-Object System.Drawing.Size(90, 28)
$PctLabel.TextAlign = "MiddleRight"
$PctLabel.Font = New-Object System.Drawing.Font("Segoe UI", 13, [System.Drawing.FontStyle]::Bold)
$PctLabel.ForeColor = [System.Drawing.Color]::FromArgb(52, 211, 153)
$DeckPanel.Controls.Add($PctLabel)

# Custom Luxury Progress Track & Bar
$TrackPanel = New-Object System.Windows.Forms.Panel
$TrackPanel.Location = New-Object System.Drawing.Point(24, 102)
$TrackPanel.Size = New-Object System.Drawing.Size(768, 12)
$TrackPanel.BackColor = [System.Drawing.Color]::FromArgb(29, 41, 59)
$DeckPanel.Controls.Add($TrackPanel)

$FillPanel = New-Object System.Windows.Forms.Panel
$FillPanel.Location = New-Object System.Drawing.Point(0, 0)
$FillPanel.Size = New-Object System.Drawing.Size(38, 12)
$FillPanel.BackColor = [System.Drawing.Color]::FromArgb(212, 175, 55)
$TrackPanel.Controls.Add($FillPanel)

# Footer hint
$FooterLabel = New-Object System.Windows.Forms.Label
$FooterLabel.Text = "Offline-First Architecture  •  Automatic Cloud Sync  •  Desktop App Ready"
$FooterLabel.Location = New-Object System.Drawing.Point(24, 124)
$FooterLabel.Size = New-Object System.Drawing.Size(768, 20)
$FooterLabel.Font = New-Object System.Drawing.Font("Segoe UI", 8.5, [System.Drawing.FontStyle]::Regular)
$FooterLabel.ForeColor = [System.Drawing.Color]::FromArgb(148, 163, 184)
$DeckPanel.Controls.Add($FooterLabel)

# Rotate splash slides smoothly every 4 seconds during installation
$script:SlideIndex = 0
$SlideTimer = New-Object System.Windows.Forms.Timer
$SlideTimer.Interval = 4200
$SlideTimer.Add_Tick({
  try {
    if ($script:SlideIndex -eq 0 -and (Test-Path $SuiteImgPath)) {
      $SplashBox.Image = [System.Drawing.Image]::FromFile($SuiteImgPath)
      $script:SlideIndex = 1
    } elseif (Test-Path $HeroImgPath) {
      $SplashBox.Image = [System.Drawing.Image]::FromFile($HeroImgPath)
      $script:SlideIndex = 0
    }
  } catch {}
})

function Set-InstallUI([string]$Message, [int]$Percent) {
  if ($Form.InvokeRequired) {
    $Form.Invoke([Action[string,int]]{
      param($m, $p)
      $StatusLabel.Text = $m
      $PctLabel.Text = "$p%"
      $FillPanel.Width = [Math]::Max(12, [int](($TrackPanel.Width * $p) / 100))
    }, $Message, $Percent)
  } else {
    $StatusLabel.Text = $Message
    $PctLabel.Text = "$Percent%"
    $FillPanel.Width = [Math]::Max(12, [int](($TrackPanel.Width * $p) / 100))
  }
}

$Worker = New-Object System.ComponentModel.BackgroundWorker
$Worker.WorkerReportsProgress = $false
$script:InstallError = $null

$Worker.Add_DoWork({
  try {
    Set-Location $RootDir
    "=== Restocash ERP Windows Setup Started: $(Get-Date) ===" | Out-File $LogFile -Encoding UTF8

    # Step 1: Verify / Install Node.js LTS automatically
    Set-InstallUI "Step 1/6: Checking Node.js runtime requirements..." 10
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if (-not $nodeCmd) {
      Set-InstallUI "Step 1/6: Installing Node.js LTS automatically (please wait)..." 16
      $winget = Get-Command winget -ErrorAction SilentlyContinue
      if ($winget) {
        & winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements --silent >> $LogFile 2>&1
      } else {
        $msiUrl = "https://nodejs.org/dist/v22.14.0/node-v22.14.0-x64.msi"
        $msiPath = Join-Path $env:TEMP "restocash-node-lts.msi"
        Invoke-WebRequest -Uri $msiUrl -OutFile $msiPath -UseBasicParsing
        Start-Process "msiexec.exe" -ArgumentList "/i `"$msiPath`" /qn /norestart" -Wait
      }
      # Refresh PATH from Machine & User registry
      $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
      if (Test-Path "C:\Program Files\nodejs") {
        $env:Path = "C:\Program Files\nodejs;" + $env:Path
      }
    }

    $nodeCheck = Get-Command node -ErrorAction SilentlyContinue
    if (-not $nodeCheck) {
      throw "Node.js could not be located automatically. Please install Node.js LTS from https://nodejs.org and re-run Setup for Windows."
    }

    # Step 2: Install npm dependencies
    Set-InstallUI "Step 2/6: Installing Restocash ERP modules & dependencies..." 32
    & npm install --no-audit --no-fund >> $LogFile 2>&1
    if ($LASTEXITCODE -ne 0) {
      throw "Failed to install application dependencies. See installer\install-windows.log for details."
    }

    # Step 3: Build offline-capable production bundle
    Set-InstallUI "Step 3/6: Building offline-ready production application..." 58
    & npm run build >> $LogFile 2>&1
    if ($LASTEXITCODE -ne 0) {
      throw "Application build failed. See installer\install-windows.log for details."
    }

    # Step 4: Install standalone browserless Desktop Engine (Electron) so Windows needs NO browser
    $DesktopShellDir = Join-Path $InstallerDir "desktop-shell"
    if (Test-Path (Join-Path $DesktopShellDir "package.json")) {
      Set-InstallUI "Step 4/6: Installing standalone Desktop App Engine (no browser needed)..." 78
      Push-Location $DesktopShellDir
      try {
        & npm install --no-audit --no-fund >> $LogFile 2>&1
      } finally {
        Pop-Location
      }
    }

    # Step 5: Create luxury Desktop & Start Menu shortcuts & keep root clean
    Set-InstallUI "Step 5/6: Creating Desktop & Start Menu shortcuts..." 92
    $WshShell = New-Object -ComObject WScript.Shell
    $LauncherVbs = Join-Path $InstallerDir "launch-windows.vbs"

    $DesktopPath = [Environment]::GetFolderPath("Desktop")
    $DesktopShortcut = $WshShell.CreateShortcut((Join-Path $DesktopPath "Restocash ERP.lnk"))
    $DesktopShortcut.TargetPath = "wscript.exe"
    $DesktopShortcut.Arguments = "`"$LauncherVbs`""
    $DesktopShortcut.WorkingDirectory = $RootDir
    $DesktopShortcut.Description = "Restocash ERP — Standalone Desktop Suite (Offline + Cloud Sync)"
    if (Test-Path $IconIcoPath) {
      $DesktopShortcut.IconLocation = "$IconIcoPath,0"
    }
    $DesktopShortcut.Save()

    $StartMenuPrograms = [Environment]::GetFolderPath("Programs")
    $StartShortcut = $WshShell.CreateShortcut((Join-Path $StartMenuPrograms "Restocash ERP.lnk"))
    $StartShortcut.TargetPath = "wscript.exe"
    $StartShortcut.Arguments = "`"$LauncherVbs`""
    $StartShortcut.WorkingDirectory = $RootDir
    $StartShortcut.Description = "Restocash ERP — Standalone Desktop Suite (Offline + Cloud Sync)"
    if (Test-Path $IconIcoPath) {
      $StartShortcut.IconLocation = "$IconIcoPath,0"
    }
    $StartShortcut.Save()

    # Step 6: Launch standalone application immediately
    Set-InstallUI "Step 6/6: Installation complete! Launching standalone Restocash ERP..." 100
    Start-Sleep -Milliseconds 1000
    Start-Process "wscript.exe" -ArgumentList "`"$LauncherVbs`""
  } catch {
    $script:InstallError = $_.Exception.Message
    "ERROR: $($_.Exception.Message)" | Out-File $LogFile -Append -Encoding UTF8
  }
})

$Worker.Add_RunWorkerCompleted({
  $SlideTimer.Stop()
  if ($script:InstallError) {
    $Form.TopMost = $false
    [System.Windows.Forms.MessageBox]::Show(
      "Setup encountered an issue:`r`n`r`n$($script:InstallError)`r`n`r`nLog saved to: $LogFile",
      "Restocash ERP Setup",
      [System.Windows.Forms.MessageBoxButtons]::OK,
      [System.Windows.Forms.MessageBoxIcon]::Error
    ) | Out-Null
  }
  $Form.Close()
})

$Form.Add_Shown({
  $SlideTimer.Start()
  $Worker.RunWorkerAsync()
})

[void]$Form.ShowDialog()
