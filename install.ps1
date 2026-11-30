# Local Agent Society — Windows installer (docs/WINDOWS.md).
#
#   First time, from PowerShell in the folder where the repo should live:
#     git clone https://github.com/josetabuyo/local-agent-society.git
#     cd local-agent-society
#     powershell -ExecutionPolicy Bypass -File install.ps1 -EnvName joel-win
#
#   After that, `las update` runs it again (-Update) after every pull.
#
# Idempotent: every step checks before it acts. Nothing needs Administrator.
# -EnvName names this machine in the society (unique, e.g. "joel-win"). It is
# only used the first time, to create vortexia.env with a fresh Nostr identity.
param(
    [string]$EnvName = "",
    [switch]$Update
)
# Not "Stop": Windows PowerShell 5.1 turns any stderr line of a native program
# (pip's warnings, npm's notices) into a terminating error. Exit codes decide.
$ErrorActionPreference = "Continue"
$ProgressPreference = "SilentlyContinue"
$Repo = $PSScriptRoot
$Root = Split-Path $Repo -Parent
$Vortexia = Join-Path $Root "vortexia"
$Venv = Join-Path $Repo "backend\.venv"
$LasBin = Join-Path $env:USERPROFILE ".las\bin"
$env:PYTHONUTF8 = "1"

function Step($n, $text) { Write-Host "[ $n ] $text" }
function Check($what) { if ($LASTEXITCODE -ne 0) { Write-Host "ERROR: $what failed (exit $LASTEXITCODE)"; exit 1 } }
function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Refresh-Path {
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}
function Install-From($url, $file, $arguments) {
    $dest = Join-Path $env:TEMP $file
    Invoke-WebRequest $url -OutFile $dest
    Start-Process $dest -ArgumentList $arguments -Wait
    Refresh-Path
}
function Node-Ok {
    if (-not (Have node)) { return $false }
    $v = (node -p "process.versions.node").Split(".") | ForEach-Object { [int]$_ }
    return ($v[0] -gt 22) -or ($v[0] -eq 22 -and $v[1] -ge 12)
}

Write-Host "Local Agent Society - installing (Windows)"
Write-Host "  Directory : $Repo"

# ── 0. Prerequisites: Git, Python 3.12, Node >= 22.12 ─────────────────────────
Step "0/8" "Prerequisites"
if (-not (Have git)) {
    $rel = Invoke-RestMethod https://api.github.com/repos/git-for-windows/git/releases/latest
    $asset = $rel.assets | Where-Object name -like "Git-*-64-bit.exe" | Select-Object -First 1
    Install-From $asset.browser_download_url "git-setup.exe" "/VERYSILENT /NORESTART /NOCANCEL /SP-"
}
$py = Get-Command py -ErrorAction SilentlyContinue
if (-not ($py -and (& py -3.12 --version 2>$null))) {
    Install-From "https://www.python.org/ftp/python/3.12.10/python-3.12.10-amd64.exe" "python-setup.exe" "/quiet InstallAllUsers=0 PrependPath=1 Include_launcher=1 Include_test=0"
}
if (-not (Node-Ok)) {
    $idx = Invoke-RestMethod https://nodejs.org/dist/index.json
    $v = ($idx | Where-Object { $_.lts -and $_.version -like "v22.*" } | Select-Object -First 1).version
    Install-From "https://nodejs.org/dist/$v/node-$v-x64.msi" "node-setup.msi" "/qn /norestart"
    if (-not (Node-Ok)) {
        # msiexec needs the .msi as an argument, not as the program.
        Start-Process msiexec -ArgumentList "/i `"$env:TEMP\node-setup.msi`" /qn /norestart" -Wait
        Refresh-Path
    }
}
Write-Host "         git $(git --version) | python $(py -3.12 --version) | node $(node --version)"

# ── 1. vortexia (sibling repo, the message broker) ────────────────────────────
Step "1/8" "vortexia"
if (-not (Test-Path (Join-Path $Vortexia ".git"))) {
    git clone -q https://github.com/haciendo/vortexia.git $Vortexia
} elseif ($Update) {
    git -C $Vortexia pull -q --no-rebase --no-edit
}
Push-Location $Vortexia; npm install --no-audit --no-fund -q 2>&1 | Out-Null; Check "npm install (vortexia)"; Pop-Location

# ── 2. Python: one venv for the backend and the CLI ───────────────────────────
Step "2/8" "Python (backend + las CLI)"
if (-not (Test-Path (Join-Path $Venv "Scripts\python.exe"))) { py -3.12 -m venv $Venv }
$vpy = Join-Path $Venv "Scripts\python.exe"
& $vpy -m pip install -q --upgrade pip 2>&1 | Out-Null
& $vpy -m pip install -q -r (Join-Path $Repo "backend\requirements.txt") 2>&1 | Out-Null; Check "pip install (backend)"
& $vpy -m pip install -q -e $Repo 2>&1 | Out-Null; Check "pip install (las)"

# `las` on PATH: a copy of the console script, so `las update` never runs the
# file pip is about to rewrite (Windows locks a running .exe).
New-Item -ItemType Directory -Force $LasBin | Out-Null
$src = Join-Path $Venv "Scripts\las.exe"; $dst = Join-Path $LasBin "las.exe"
if (-not (Test-Path $dst) -or (Get-FileHash $src).Hash -ne (Get-FileHash $dst).Hash) {
    try { Copy-Item $src $dst -Force } catch { Write-Host "         las.exe in use - kept the current copy" }
}
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath -notlike "*\.las\bin*") { [Environment]::SetEnvironmentVariable("Path", "$LasBin;$userPath", "User") }
[Environment]::SetEnvironmentVariable("PYTHONUTF8", "1", "User")
$env:Path = "$LasBin;$env:Path"

# ── 3. Node packages: bridge + widget ─────────────────────────────────────────
Step "3/8" "Bridge and widget"
Push-Location (Join-Path $Repo "bridge"); npm install --no-audit --no-fund -q 2>&1 | Out-Null; Check "npm install (bridge)"; Pop-Location
$widget = Join-Path $Repo "widget-electron"
Push-Location $widget
npm install --no-audit --no-fund -q 2>&1 | Out-Null; Check "npm install (widget)"
# A running widget locks dist\win-unpacked: the caller stops it first.
npm run build:win 2>&1 | Out-Null
Pop-Location
if (Test-Path (Join-Path $widget "dist\win-unpacked\Local Agent Society.exe")) { Write-Host "         widget built" }
else { Write-Host "         WARNING: the widget build produced no .exe - see widget-electron\dist" }

# ── 4. Kokoro voice model (~350 MB, once) ─────────────────────────────────────
Step "4/8" "Kokoro voice model"
$kokoro = Join-Path $Repo "backend\data\kokoro"
New-Item -ItemType Directory -Force $kokoro | Out-Null
$base = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
$sizes = @{ "kokoro-v1.0.onnx" = 325532387; "voices-v1.0.bin" = 28214398 }
foreach ($f in $sizes.Keys) {
    $p = Join-Path $kokoro $f
    if (-not (Test-Path $p) -or (Get-Item $p).Length -ne $sizes[$f]) {
        Invoke-WebRequest "$base/$f" -OutFile "$p.part"
        Move-Item -Force "$p.part" $p
    }
}

# ── 5. Skills for Claude Code ─────────────────────────────────────────────────
Step "5/8" "Claude Code skills"
$skills = Join-Path $env:USERPROFILE ".claude\skills"
foreach ($s in "local-agent-voice", "local-agent-pronunciation", "local-agent-widget") {
    New-Item -ItemType Directory -Force (Join-Path $skills $s) | Out-Null
    (Get-Content -Raw -Encoding utf8 (Join-Path $Repo "skills\$s\SKILL.md")).Replace("INSTALL_DIR", $Repo.Replace("\", "/")) |
        Set-Content -Encoding utf8 (Join-Path $skills "$s\SKILL.md")
}
New-Item -ItemType Directory -Force (Join-Path $skills "las-agent") | Out-Null
Copy-Item -Force (Join-Path $Repo ".claude\skills\las-agent\SKILL.md") (Join-Path $skills "las-agent\SKILL.md")

# ── 6. This machine's identity in the society (first time only) ──────────────
Step "6/8" "Society identity"
$envFile = Join-Path $Vortexia "vortexia.env"
if (-not (Test-Path $envFile)) {
    if ($EnvName) {
        Push-Location $Vortexia
        $sk = node --input-type=module -e "import {generateSecretKey} from 'nostr-tools/pure'; console.log(Buffer.from(generateSecretKey()).toString('hex'))"
        $pk = node --input-type=module -e "import {getPublicKey} from 'nostr-tools/pure'; console.log(getPublicKey(Uint8Array.from(Buffer.from('$sk','hex'))))"
        Pop-Location
        @("# Local secrets - gitignored, never commit. See vortexia.env.example.",
          "VORTEXIA_ENV_NAME=$EnvName",
          "VORTEXIA_NOSTR_SECRET_KEY=$sk",
          "VORTEXIA_RELAY_ENV_NAMES=$EnvName",
          "VORTEXIA_NOSTR_RELAYS=wss://nos.lol,wss://relay.primal.net,wss://relay.snort.social") |
            Set-Content -Encoding ascii $envFile
        Write-Host "         this machine is '$EnvName' - public key (give it to whoever pairs with you):"
        Write-Host "         $pk"
    } else {
        Write-Host "         single-machine mode (run again with -EnvName NAME to join other machines)"
    }
}

# ── 7. Claude Code channel + end-of-turn hooks ────────────────────────────────
Step "7/8" "Claude Code integration"
if (Have claude) { las claude register | Out-Null } else { Write-Host "         Claude Code not found - install it: irm https://claude.ai/install.ps1 | iex ; then run 'las claude register'" }
las hook install | Out-Null

# ── 8. Services at logon + start ──────────────────────────────────────────────
Step "8/8" "Services"
& $vpy -c "from cli import winservice as w; w.install_task(); w.install_widget_task()" | Out-Null
if (-not $Update) { las start }

Write-Host ""
Write-Host "Ready. Open a NEW terminal (for the PATH), cd into a project folder, then:"
Write-Host "  las agent new MyAgent --locale es-MX    (once per agent folder)"
Write-Host "  las claude                              (Claude Code connected to the society)"
