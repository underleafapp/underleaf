# Install the Underleaf CLI (Windows):
#
#   powershell -c "irm https://underleaf.xyz/install.ps1 | iex"
#
# Downloads the self-contained executable from the npm registry, checks it
# against the registry's sha512 checksum, installs it to
# %USERPROFILE%\.underleaf\bin, adds that folder to the user PATH, and connects
# Claude Code / Codex (`underleaf setup`).
#
# Environment: UNDERLEAF_VERSION, UNDERLEAF_INSTALL_DIR, UNDERLEAF_NO_MODIFY_PATH=1,
# UNDERLEAF_NO_SETUP=1, UNDERLEAF_TOOLS=core, UNDERLEAF_NPM_REGISTRY (same meaning as install.sh).
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$registry = if ($env:UNDERLEAF_NPM_REGISTRY) { $env:UNDERLEAF_NPM_REGISTRY.TrimEnd("/") } else { "https://registry.npmjs.org" }
$installDir = if ($env:UNDERLEAF_INSTALL_DIR) { $env:UNDERLEAF_INSTALL_DIR } else { Join-Path $HOME ".underleaf\bin" }

$arch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
if ($arch -ne "X64") { throw "Underleaf has no Windows build for $arch yet." }
$package = "underleaf-win32-x64"

$version = if ($env:UNDERLEAF_VERSION) { $env:UNDERLEAF_VERSION } else { (Invoke-RestMethod "$registry/underleaf/latest").version }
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
  Invoke-WebRequest -Uri $tarball -OutFile $archive -UseBasicParsing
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

if ($env:UNDERLEAF_NO_SETUP -ne "1") {
  Write-Host "Connecting your AI agents..."
  if ($env:UNDERLEAF_TOOLS -eq "core") { & $target setup --tools core } else { & $target setup }
  if ($LASTEXITCODE -ne 0) { Write-Host "'underleaf setup' did not finish; run it again later." }
}
Write-Host ""
Write-Host "Done. Try: underleaf --help"
