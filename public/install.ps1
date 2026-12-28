# Install Underleaf (Windows):
#
#   powershell -c "irm https://underleaf.xyz/install.ps1 | iex"
#
# Downloads the desktop app and the `underleaf` command line from the latest
# GitHub release, checks both against the release's SHA256SUMS, installs the
# app into %LOCALAPPDATA%\Programs\Underleaf with a Start menu entry (it opens
# .uleaf files) and the command line into %USERPROFILE%\.underleaf\bin, which
# is added to the user PATH. The app keeps itself up to date.
#
# Environment: UNDERLEAF_VERSION, UNDERLEAF_INSTALL_DIR, UNDERLEAF_NO_MODIFY_PATH=1,
# UNDERLEAF_NO_APP=1, UNDERLEAF_NO_CLI=1, UNDERLEAF_APP_DIR, UNDERLEAF_RELEASES_URL
# (same meaning as install.sh).
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
# Windows PowerShell 5.1 may default to old TLS versions that GitHub refuses.
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}

$releases = if ($env:UNDERLEAF_RELEASES_URL) { $env:UNDERLEAF_RELEASES_URL.TrimEnd("/") } else { "https://github.com/underleafapp/underleaf/releases" }
$installDir = if ($env:UNDERLEAF_INSTALL_DIR) { $env:UNDERLEAF_INSTALL_DIR } else { Join-Path $HOME ".underleaf\bin" }
$appParent = if ($env:UNDERLEAF_APP_DIR) { $env:UNDERLEAF_APP_DIR } else { Join-Path $env:LOCALAPPDATA "Programs" }

$arch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
if ($arch -ne "X64") { throw "Underleaf has no Windows build for $arch yet." }

# The latest version, read two independent ways so one failing does not stop the install: the
# GitHub API (no redirects involved), then the Location header of /releases/latest. Neither
# depends on how Windows PowerShell 5.1 or PowerShell 7 expose the final address of a redirect.
function Get-LatestVersion($releases) {
  $version = $null
  $repo = ($releases -replace "^https?://github\.com/", "") -replace "/releases$", ""
  try {
    $api = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/latest" -UseBasicParsing -Headers @{ "User-Agent" = "underleaf-installer"; "Accept" = "application/vnd.github+json" }
    if ($api.tag_name) { $version = ([string]$api.tag_name).TrimStart("v") }
  } catch {}
  if ($version) { return $version }
  try {
    $location = $null
    try {
      $r = Invoke-WebRequest -Uri "$releases/latest" -UseBasicParsing -MaximumRedirection 0 -ErrorAction Stop
      $location = $r.Headers["Location"]
    } catch {
      $resp = $_.Exception.Response
      if ($resp) {
        if ($resp.Headers -and $resp.Headers.Location) { $location = [string]$resp.Headers.Location }
        elseif ($resp.Headers) { $location = [string]$resp.Headers["Location"] }
      }
    }
    if ($location -is [array]) { $location = $location[0] }
    if ($location -and ([string]$location) -match "/tag/v?([^/?#]+)") { $version = $Matches[1] }
  } catch {}
  return $version
}
$version = if ($env:UNDERLEAF_VERSION) { $env:UNDERLEAF_VERSION.TrimStart("v") } else { Get-LatestVersion $releases }
if (-not $version -or $version -like "*/*") { throw "Could not read the latest Underleaf version from $releases. Set UNDERLEAF_VERSION (for example 0.4.7) to install a specific one." }
$base = "$releases/download/v$version"

# Output, drawn like install.sh's: a heading, one line per finished step and the next steps.
# Glyphs are written as code points so the script reads the same in any encoding.
$check = [string][char]0x2713; $leaf = [string][char]0x2767; $dot = [string][char]0x00B7
function Write-Step($label, $detail) {
  Write-Host "  $check " -ForegroundColor Green -NoNewline
  Write-Host ("{0,-14} " -f $label) -NoNewline
  Write-Host $detail -ForegroundColor DarkGray
}
function Write-Wrapped($indent, $text, $color) {
  # At most 80 columns; a double-quoted run (a path with spaces) is never split.
  $width = 80
  try { $width = [Math]::Min(80, $Host.UI.RawUI.WindowSize.Width) } catch {}
  if ($width -lt 40) { $width = 80 }
  $words = New-Object System.Collections.Generic.List[string]
  $word = ""; $open = $false
  foreach ($w in ($text -split " ")) {
    $word = if ($word) { "$word $w" } else { $w }
    if ((($w.ToCharArray() | Where-Object { $_ -eq '"' }).Count % 2) -eq 1) { $open = -not $open }
    if (-not $open) { $words.Add($word); $word = "" }
  }
  if ($word) { $words.Add($word) }
  $line = ""
  foreach ($w in $words) {
    if ($line -and ($indent.Length + $line.Length + 1 + $w.Length) -gt $width) {
      if ($color) { Write-Host "$indent$line" -ForegroundColor $color } else { Write-Host "$indent$line" }
      $line = $w
    } else { $line = if ($line) { "$line $w" } else { $w } }
  }
  if ($line) { if ($color) { Write-Host "$indent$line" -ForegroundColor $color } else { Write-Host "$indent$line" } }
}
Write-Host ""
Write-Host "  $leaf " -ForegroundColor DarkYellow -NoNewline
Write-Host "Underleaf $version  " -NoNewline
Write-Host "Windows on x64" -ForegroundColor DarkGray
Write-Host ""

$sumsText = (Invoke-WebRequest -Uri "$base/SHA256SUMS" -UseBasicParsing).Content
if ($sumsText -is [byte[]]) { $sumsText = [System.Text.Encoding]::UTF8.GetString($sumsText) }
$sumsText = [string]$sumsText
function Get-Expected($name) {
  foreach ($line in ($sumsText -split "`n")) {
    $parts = $line.Trim() -split "\s+"
    if ($parts.Count -ge 2 -and ($parts[1] -eq $name -or $parts[1] -eq "*$name")) { return $parts[0].ToLower() }
  }
  return $null
}

$cliInstalled = $false
if ($env:UNDERLEAF_NO_CLI -ne "1") {
  $name = "underleaf-cli-win32-x64.exe"
  $expected = Get-Expected $name
  if ($expected) {
    $tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("underleaf-" + [System.Guid]::NewGuid())
    New-Item -ItemType Directory -Path $tmp | Out-Null
    try {
      $file = Join-Path $tmp $name
      Invoke-WebRequest -Uri "$base/$name" -OutFile $file -UseBasicParsing
      if (([string](Get-FileHash $file -Algorithm SHA256).Hash).ToLower() -ne $expected) { throw "The download does not match its checksum." }
      New-Item -ItemType Directory -Force -Path $installDir | Out-Null
      $target = Join-Path $installDir "underleaf.exe"
      if (Test-Path $target) {
        # A running .exe cannot be overwritten, but it can be renamed out of the way.
        $old = Join-Path $installDir "underleaf.old.exe"
        Remove-Item $old -Force -ErrorAction SilentlyContinue
        Move-Item $target $old -Force
      }
      Move-Item $file $target -Force
      Write-Step "Command line" "$target $dot $([Math]::Round((Get-Item $target).Length / 1MB, 1)) MB"
      $cliInstalled = $true
    } finally {
      Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
}

$pathAdded = $false
if ($cliInstalled -and $env:UNDERLEAF_NO_MODIFY_PATH -ne "1") {
  # A user with no PATH of their own has none to read: that comes back as null, not "".
  $userPath = [string][Environment]::GetEnvironmentVariable("Path", "User")
  if (-not (($userPath -split ";") -contains $installDir)) {
    [Environment]::SetEnvironmentVariable("Path", ((@($userPath.TrimEnd(";"), $installDir) | Where-Object { $_ }) -join ";"), "User")
    Write-Step "PATH" "added to your user PATH"
    $pathAdded = $true
  }
  $env:Path = "$installDir;$env:Path"
}

$appInstalled = $false
if ($env:UNDERLEAF_NO_APP -ne "1") {
  $asset = "underleaf-desktop-win32-x64.zip"
  $appTmp = Join-Path ([System.IO.Path]::GetTempPath()) ("underleaf-app-" + [System.Guid]::NewGuid())
  New-Item -ItemType Directory -Path $appTmp | Out-Null
  try {
    $expected = Get-Expected $asset
    if (-not $expected) {
      Write-Host "  ! Underleaf $version has no desktop app for Windows." -ForegroundColor Yellow
    } else {
      $zip = Join-Path $appTmp $asset
      Invoke-WebRequest -Uri "$base/$asset" -OutFile $zip -UseBasicParsing
      if (([string](Get-FileHash $zip -Algorithm SHA256).Hash).ToLower() -ne $expected) { throw "The app download does not match its checksum." }
      & (Join-Path $env:SystemRoot "System32\tar.exe") -xf $zip -C $appTmp
      if ($LASTEXITCODE -ne 0) { throw "Could not unpack the Underleaf app." }

      Get-Process -Name "Underleaf" -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$appParent*" } | Stop-Process -Force
      New-Item -ItemType Directory -Force -Path $appParent | Out-Null
      $appDir = Join-Path $appParent "Underleaf"
      if (Test-Path $appDir) { Remove-Item $appDir -Recurse -Force }
      Move-Item (Join-Path $appTmp "Underleaf") $appDir
      $exe = Join-Path $appDir "Underleaf.exe"

      # Start menu entry.
      $shell = New-Object -ComObject WScript.Shell
      $link = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath("Programs")) "Underleaf.lnk"))
      $link.TargetPath = $exe
      $link.WorkingDirectory = $appDir
      $link.Description = "Underleaf"
      $link.Save()

      # Open .uleaf and .underleaf files with the app (per user, no administrator rights needed). The app
      # also registers these, its Explorer thumbnails and its notifications at each start (file-types.ts).
      $classes = "HKCU:\Software\Classes"
      New-Item -Force -Path "$classes\.underleaf" | Out-Null
      Set-Item -Path "$classes\.underleaf" -Value "Underleaf.Document"
      New-Item -Force -Path "$classes\.uleaf" | Out-Null
      Set-Item -Path "$classes\.uleaf" -Value "Underleaf.Document"
      New-Item -Force -Path "$classes\Underleaf.Document\DefaultIcon" | Out-Null
      Set-Item -Path "$classes\Underleaf.Document" -Value "Underleaf Document"
      Set-Item -Path "$classes\Underleaf.Document\DefaultIcon" -Value "`"$exe`",0"
      New-Item -Force -Path "$classes\Underleaf.Document\shell\open\command" | Out-Null
      Set-Item -Path "$classes\Underleaf.Document\shell\open\command" -Value "`"$exe`" `"%1`""

      $appInstalled = $true
      Write-Step "App" "$appDir $dot $([Math]::Round((Get-Item $zip).Length / 1MB, 1)) MB"
    }
  } catch {
    Write-Host "  ! The app was not installed: $($_.Exception.Message)" -ForegroundColor Yellow
  } finally {
    Remove-Item $appTmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

if (-not $appInstalled -and -not $cliInstalled) { throw "Nothing was installed." }
Write-Host ""
if ($appInstalled) {
  Write-Host "  Underleaf is ready."
  Write-Host "  Open it from the Start menu."
} else {
  Write-Host "  The Underleaf command line is ready."
  Write-Host "  Try " -NoNewline; Write-Host "underleaf --help" -ForegroundColor DarkYellow -NoNewline; Write-Host "."
}
if ($pathAdded) { Write-Host "  Open a new terminal first so it finds underleaf." -ForegroundColor DarkGray }
# The setup prompt (src/lib/agent-setup-prompt.ts, same words): the agent connects itself to Underleaf.
if ($cliInstalled) {
  $docs = Join-Path $env:APPDATA "Underleaf\Documents"
  $cli = Join-Path $installDir "underleaf.exe"
  try { & $cli skill install 2>$null | Out-Null } catch {}
  New-Item -ItemType Directory -Force -Path $docs | Out-Null
  $prompt = "Connect yourself to Underleaf, my document editor, so you can read, edit and print my Underleaf documents as PDFs. Underleaf is a local MCP server that talks over stdin and stdout. The whole line is: `"$cli`" mcp serve --root `"$docs`". Add it to your own app's MCP settings, for every project, under the name `"underleaf`", the way your app normally adds MCP servers (its own command, or its MCP config file). Keep every other server and setting exactly as it is. Then tell me to restart you so the Underleaf tools load."
  # The prompt also goes to the clipboard, so it is one paste away.
  $copied = $false
  try { Set-Clipboard -Value $prompt -ErrorAction Stop; $copied = $true } catch {
    try { $prompt | & (Join-Path $env:SystemRoot "System32\clip.exe"); if ($LASTEXITCODE -eq 0) { $copied = $true } } catch {}
  }
  Write-Host ""
  Write-Host "  Use it from your agent"
  if ($copied) {
    Write-Host "  Paste this into Claude, Codex, Cursor or any other agent. " -NoNewline
    Write-Host "It is on your clipboard." -ForegroundColor Green
  } else {
    Write-Host "  Paste this into Claude, Codex, Cursor or any other agent:"
  }
  Write-Host ""
  Write-Wrapped "    " $prompt
  Write-Host ""
  Write-Wrapped "  " "Or add it yourself as a local (stdio) MCP server, as in ChatGPT's desktop app under Settings > MCP servers:" "DarkGray"
  Write-Host ""
  Write-Host "    `"$cli`" mcp serve --root `"$docs`"" -ForegroundColor DarkYellow
}
Write-Host ""
