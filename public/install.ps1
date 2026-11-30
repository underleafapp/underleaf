# Install the Underleaf CLI (Windows):
#
#   powershell -c "irm https://underleaf.xyz/install.ps1 | iex"
#
# Downloads the self-contained executable from the npm registry, checks it
# against the registry's sha512 checksum, installs it to
# %USERPROFILE%\.underleaf\bin, adds that folder to the user PATH, and connects
# Claude / Codex (`underleaf setup`). It also installs the desktop app (a
# GitHub release asset, checked against the release's SHA256SUMS) into
# %LOCALAPPDATA%\Programs\Underleaf with a Start menu entry and opens .uleaf
# files with it; the app runs the installed CLI and keeps both up to date.
#
# Environment: UNDERLEAF_VERSION, UNDERLEAF_INSTALL_DIR, UNDERLEAF_NO_MODIFY_PATH=1,
# UNDERLEAF_NO_SETUP=1, UNDERLEAF_NO_APP=1, UNDERLEAF_APP_DIR, UNDERLEAF_TOOLS=core,
# UNDERLEAF_NPM_REGISTRY, UNDERLEAF_RELEASES_URL (same meaning as install.sh).
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$registry = if ($env:UNDERLEAF_NPM_REGISTRY) { $env:UNDERLEAF_NPM_REGISTRY.TrimEnd("/") } else { "https://registry.npmjs.org" }
$installDir = if ($env:UNDERLEAF_INSTALL_DIR) { $env:UNDERLEAF_INSTALL_DIR } else { Join-Path $HOME ".underleaf\bin" }
$releases = if ($env:UNDERLEAF_RELEASES_URL) { $env:UNDERLEAF_RELEASES_URL.TrimEnd("/") } else { "https://github.com/underleafapp/underleaf/releases/download" }
$appParent = if ($env:UNDERLEAF_APP_DIR) { $env:UNDERLEAF_APP_DIR } else { Join-Path $env:LOCALAPPDATA "Programs" }

$arch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
if ($arch -ne "X64") { throw "Underleaf has no Windows build for $arch yet." }
$package = "underleaf-windows-x64"

# This platform's own latest: it can be downloaded even while npm is still processing a newer release.
$version = if ($env:UNDERLEAF_VERSION) { $env:UNDERLEAF_VERSION } else { (Invoke-RestMethod "$registry/$package/latest").version }
if (-not $version) { throw "Could not read the latest Underleaf version from $registry." }
$manifest = Invoke-RestMethod "$registry/$package/$version"
$tarball = $manifest.dist.tarball
$integrity = $manifest.dist.integrity
if (-not $tarball -or -not $integrity) { throw "The registry has no verifiable download for $package@$version." }

$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("underleaf-" + [System.Guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  Write-Host "Downloading Underleaf $version (win32-x64)..."
  $archive = Join-Path $tmp "package.tgz"
  # A fresh release can sit behind a cached 404 for a few minutes; the checksum below still applies to the retry.
  try { Invoke-WebRequest -Uri $tarball -OutFile $archive -UseBasicParsing }
  catch { Invoke-WebRequest -Uri "$($tarball)?t=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())" -OutFile $archive -UseBasicParsing }
  $sha = [System.Security.Cryptography.SHA512]::Create()
  $stream = [System.IO.File]::OpenRead($archive)
  try { $actual = "sha512-" + [Convert]::ToBase64String($sha.ComputeHash($stream)) } finally { $stream.Dispose() }
  if ($actual -ne $integrity) { throw "The download does not match the registry's sha512 checksum." }

  # tar.exe ships with Windows 10 1803 and later.
  tar -xzf $archive -C $tmp package/bin/underleaf.exe
  if ($LASTEXITCODE -ne 0) { throw "Could not unpack the Underleaf package." }

  New-Item -ItemType Directory -Force -Path $installDir | Out-Null
  $target = Join-Path $installDir "underleaf.exe"
  if (Test-Path $target) {
    # A running .exe cannot be overwritten, but it can be renamed out of the way.
    $old = Join-Path $installDir "underleaf.old.exe"
    Remove-Item $old -Force -ErrorAction SilentlyContinue
    Move-Item $target $old -Force
  }
  Move-Item (Join-Path $tmp "package\bin\underleaf.exe") $target -Force
  $installed = & $target --version
  Write-Host "Installed Underleaf $installed to $target"
} finally {
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

if ($env:UNDERLEAF_NO_MODIFY_PATH -ne "1") {
  $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
  if (-not (($userPath -split ";") -contains $installDir)) {
    [Environment]::SetEnvironmentVariable("Path", (($userPath.TrimEnd(";"), $installDir) -join ";").TrimStart(";"), "User")
    Write-Host "Added $installDir to your user PATH; open a new terminal to use 'underleaf'."
  }
  $env:Path = "$installDir;$env:Path"
}

$appInstalled = $false
if ($env:UNDERLEAF_NO_APP -ne "1") {
  $asset = "underleaf-desktop-win32-x64.zip"
  $appTmp = Join-Path ([System.IO.Path]::GetTempPath()) ("underleaf-app-" + [System.Guid]::NewGuid())
  New-Item -ItemType Directory -Path $appTmp | Out-Null
  try {
    $expected = $null
    try {
      $sums = (Invoke-WebRequest -Uri "$releases/cli-v$version/SHA256SUMS" -UseBasicParsing).Content
      if ($sums -is [byte[]]) { $sums = [System.Text.Encoding]::UTF8.GetString($sums) }
      foreach ($line in ($sums -split "`n")) {
        $parts = $line.Trim() -split "\s+"
        if ($parts.Count -ge 2 -and ($parts[1] -eq $asset -or $parts[1] -eq "*$asset")) { $expected = $parts[0].ToLower() }
      }
    } catch { $expected = $null }
    if (-not $expected) {
      Write-Host "Underleaf $version has no desktop app for Windows; installed the CLI only."
    } else {
      Write-Host "Downloading the Underleaf app..."
      $zip = Join-Path $appTmp $asset
      Invoke-WebRequest -Uri "$releases/cli-v$version/$asset" -OutFile $zip -UseBasicParsing
      if ((Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() -ne $expected) { throw "The app download does not match its checksum." }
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

      # Open .uleaf files with the app (per user, no administrator rights needed).
      $classes = "HKCU:\Software\Classes"
      New-Item -Force -Path "$classes\.uleaf" | Out-Null
      Set-Item -Path "$classes\.uleaf" -Value "Underleaf.Document"
      New-Item -Force -Path "$classes\Underleaf.Document\DefaultIcon" | Out-Null
      Set-Item -Path "$classes\Underleaf.Document" -Value "Underleaf Document"
      Set-Item -Path "$classes\Underleaf.Document\DefaultIcon" -Value "`"$exe`",0"
      New-Item -Force -Path "$classes\Underleaf.Document\shell\open\command" | Out-Null
      Set-Item -Path "$classes\Underleaf.Document\shell\open\command" -Value "`"$exe`" `"%1`""

      $appInstalled = $true
      Write-Host "Installed the Underleaf app to $appDir"
    }
  } catch {
    Write-Host "The Underleaf app was not installed: $($_.Exception.Message)"
  } finally {
    Remove-Item $appTmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

if ($env:UNDERLEAF_NO_SETUP -ne "1") {
  Write-Host "Connecting your AI agents..."
  if ($env:UNDERLEAF_TOOLS -eq "core") { & $target setup --tools core } else { & $target setup }
  if ($LASTEXITCODE -ne 0) { Write-Host "'underleaf setup' did not finish; run it again later." }
}
Write-Host ""
if ($appInstalled) { Write-Host "Done. Open Underleaf from the Start menu, or try: underleaf --help" } else { Write-Host "Done. Try: underleaf --help" }
