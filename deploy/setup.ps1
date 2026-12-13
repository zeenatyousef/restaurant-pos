<#
.SYNOPSIS
    One-click Windows setup script for Khan Dera Restaurant POS.
.DESCRIPTION
    Windows PowerShell 5.1 compatible installer that validates prerequisites,
    creates and initializes the PostgreSQL database, generates backend\.env,
    runs all database migrations in docs\migrations\, builds the frontend, creates initial
    admin and cashier users, registers the NSSM Windows service, and sets up
    the Chrome cashier shortcut.
#>
[CmdletBinding()]
param(
    [string]$InstallDir = "",
    [string]$DbName = "restaurant_pos",
    [int]$PgPort = 5432,
    [switch]$SkipService,
    [switch]$SkipBuild,
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$ScriptDir = $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($InstallDir)) {
    $InstallDir = Split-Path -Parent $ScriptDir
}
$InstallDir = [System.IO.Path]::GetFullPath($InstallDir)
$LogPath = Join-Path (Join-Path $InstallDir "deploy") "setup-log.txt"

function Write-Log {
    param(
        [Parameter(Mandatory = $true)][string]$Message,
        [ValidateSet('INFO', 'WARN', 'ERROR', 'OK', 'DRYRUN')][string]$Level = 'INFO'
    )
    $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    $line = "[$ts] [$Level] $Message"
    switch ($Level) {
        'ERROR'  { Write-Host $line -ForegroundColor Red }
        'WARN'   { Write-Host $line -ForegroundColor Yellow }
        'OK'     { Write-Host $line -ForegroundColor Green }
        'DRYRUN' { Write-Host $line -ForegroundColor Cyan }
        default  { Write-Host $line }
    }
    if (-not $DryRun) {
        $logParent = Split-Path -Parent $LogPath
        if (Test-Path $logParent) {
            [System.IO.File]::AppendAllText($LogPath, $line + [Environment]::NewLine, (New-Object System.Text.UTF8Encoding($false)))
        }
    }
}

function Invoke-Step {
    param(
        [Parameter(Mandatory = $true)][int]$Number,
        [Parameter(Mandatory = $true)][string]$Title,
        [Parameter(Mandatory = $true)][scriptblock]$Action
    )
    Write-Log ("=== Step {0}: {1} ===" -f $Number, $Title)
    try {
        & $Action
    } catch {
        Write-Log ("Step {0} ({1}) failed: {2}" -f $Number, $Title, $_.Exception.Message) -Level 'ERROR'
        throw
    }
}

function ConvertFrom-SecureStringPlain {
    param([Parameter(Mandatory = $true)][System.Security.SecureString]$SecureValue)
    $bstr = [IntPtr]::Zero
    try {
        $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecureValue)
        return [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    } finally {
        if ($bstr -ne [IntPtr]::Zero) {
            [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
        }
    }
}

function Read-ConfirmedPassword {
    param([Parameter(Mandatory = $true)][string]$Label)
    while ($true) {
        $sec1 = Read-Host "$Label password (min 8 characters)" -AsSecureString
        $p1 = ConvertFrom-SecureStringPlain -SecureValue $sec1
        if ($p1.Length -lt 8) {
            $p1 = $null
            Write-Host "Password must be at least 8 characters. Please try again." -ForegroundColor Yellow
            continue
        }
        $sec2 = Read-Host "Confirm $Label password" -AsSecureString
        $p2 = ConvertFrom-SecureStringPlain -SecureValue $sec2
        if ($p1 -cne $p2) {
            $p1 = $null
            $p2 = $null
            Write-Host "Passwords did not match. Please try again." -ForegroundColor Yellow
            continue
        }
        $p2 = $null
        return $sec1
    }
}

function New-JwtSecretHex {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
    } finally {
        $rng.Dispose()
    }
    $sb = New-Object System.Text.StringBuilder 64
    foreach ($b in $bytes) {
        [void]$sb.Append($b.ToString('x2'))
    }
    return $sb.ToString()
}

function Find-HighestPgBin {
    $root = "C:\Program Files\PostgreSQL"
    if (-not (Test-Path $root)) {
        return $null
    }
    $candidates = Get-ChildItem -Path $root -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        $binDir = Join-Path $_.FullName "bin"
        $psqlExe = Join-Path $binDir "psql.exe"
        $createdbExe = Join-Path $binDir "createdb.exe"
        if ((Test-Path $psqlExe) -and (Test-Path $createdbExe)) {
            $verNum = 0
            if ($_.Name -match '^(\d+)') {
                $verNum = [int]$Matches[1]
            }
            [PSCustomObject]@{
                Version = $verNum
                FolderName = $_.Name
                BinDir = $binDir
            }
        }
    } | Sort-Object -Property Version -Descending

    return ($candidates | Select-Object -First 1)
}

function Find-NssmPath {
    if (Test-Path "C:\tools\nssm.exe") {
        return "C:\tools\nssm.exe"
    }
    $cmd = Get-Command "nssm.exe" -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $cmd2 = Get-Command "nssm" -ErrorAction SilentlyContinue
    if ($cmd2) { return $cmd2.Source }
    return $null
}

function Find-ChromePath {
    $paths = @(
        (Join-Path $env:ProgramFiles "Google\Chrome\Application\chrome.exe"),
        (Join-Path ${env:ProgramFiles(x86)} "Google\Chrome\Application\chrome.exe")
    )
    foreach ($p in $paths) {
        if (-not [string]::IsNullOrWhiteSpace($p) -and (Test-Path $p)) {
            return $p
        }
    }
    return $null
}

function Test-IsAdministrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Escape-EnvCommentSafe {
    param([string]$Value)
    if ($null -eq $Value) { return "" }
    return $Value.Replace("`r", "").Replace("`n", "")
}

$ctx = [ordered]@{
    IsAdmin = $false
    NodeCmd = $null
    NpmCmd = $null
    NodeVersion = ""
    PgInfo = $null
    NssmPath = $null
    ChromePath = $null
    PgPasswordSec = $null
    CashierPrinter = ""
    KitchenPrintMode = "windows"
    KitchenPrinterIp = ""
    BackupDir = "C:\restaurant-pos-backups"
    WrittenEnvPath = ""
    MigrationsSummary = ""
    FrontendBuilt = $false
    ServiceConfigured = $false
    HealthStatus = "NOT_CHECKED"
    DesktopShortcut = ""
    StartupShortcut = ""
    FirewallAdded = $false
}

Write-Log "Khan Dera Restaurant POS Setup starting (InstallDir=$InstallDir, DbName=$DbName, PgPort=$PgPort, SkipService=$SkipService, SkipBuild=$SkipBuild, DryRun=$DryRun)"

if ($DbName -notmatch '^[a-zA-Z_][a-zA-Z0-9_]*$') {
    throw "Invalid DbName '$DbName'. Only letters, digits, and underscores (starting with a letter or underscore) are allowed."
}

# Step 1: Pre-checks
Invoke-Step -Number 1 -Title "Pre-checks" -Action {
    $ctx.IsAdmin = Test-IsAdministrator
    if (-not $SkipService -and -not $ctx.IsAdmin) {
        if ($DryRun) {
            Write-Log "Not running as Administrator (required for NSSM service install when -SkipService is not set)." -Level 'WARN'
        } else {
            throw "Please run this script as Administrator (right-click -> Run as administrator), or pass -SkipService."
        }
    }

    $nodeCmd = Get-Command "node.exe" -ErrorAction SilentlyContinue
    if (-not $nodeCmd) { $nodeCmd = Get-Command "node" -ErrorAction SilentlyContinue }
    if (-not $nodeCmd) { throw "Node.js not found on PATH. Install Node.js 22 LTS or newer first." }
    $ctx.NodeCmd = $nodeCmd.Source

    $nodeVerText = (& $ctx.NodeCmd -v).Trim()
    if ($nodeVerText -notmatch '^v?(\d+)\.') {
        throw "Could not parse Node.js version: $nodeVerText"
    }
    $majorVer = [int]$Matches[1]
    if ($majorVer -lt 22) {
        throw "Node.js >= 22 is required (found $nodeVerText)."
    }
    $ctx.NodeVersion = $nodeVerText

    $npmCmd = Get-Command "npm.cmd" -ErrorAction SilentlyContinue
    if (-not $npmCmd) { $npmCmd = Get-Command "npm" -ErrorAction SilentlyContinue }
    if (-not $npmCmd) { throw "npm not found on PATH." }
    $ctx.NpmCmd = $npmCmd.Source

    $pgInfo = Find-HighestPgBin
    if (-not $pgInfo) {
        throw "PostgreSQL bin folder not found under C:\Program Files\PostgreSQL\*\bin. Install PostgreSQL 18 or 19 first."
    }
    $ctx.PgInfo = $pgInfo

    if (-not $SkipService) {
        $nssm = Find-NssmPath
        if (-not $nssm) {
            if ($DryRun) {
                Write-Log "nssm.exe not found (C:\tools\nssm.exe or PATH); needed unless -SkipService is set." -Level 'WARN'
            } else {
                throw "nssm.exe not found at C:\tools\nssm.exe or on PATH. Download NSSM or pass -SkipService."
            }
        }
        $ctx.NssmPath = $nssm
    }

    $requiredPaths = @(
        (Join-Path $InstallDir "backend"),
        (Join-Path $InstallDir "backend\.env.example"),
        (Join-Path $InstallDir "backend\scripts\migrate.js"),
        (Join-Path $InstallDir "backend\scripts\create-user.js"),
        (Join-Path $InstallDir "backend\scripts\start-prod.bat"),
        (Join-Path $InstallDir "docs\schema.sql"),
        (Join-Path $InstallDir "docs\seed_menu.sql")
    )
    foreach ($reqPath in $requiredPaths) {
        if (-not (Test-Path $reqPath)) {
            throw "Missing required project file or directory: $reqPath"
        }
    }
    $hasFrontend = (Test-Path (Join-Path $InstallDir "frontend")) -or (Test-Path (Join-Path $InstallDir "frontend\dist\index.html"))
    if (-not $hasFrontend) {
        throw "Missing frontend directory (or frontend\dist\index.html) under $InstallDir"
    }

    $ctx.ChromePath = Find-ChromePath
    Write-Log ("Pre-checks OK: Node={0}, PostgreSQL={1} ({2}), Admin={3}, NSSM={4}, Chrome={5}" -f `
        $ctx.NodeVersion, $ctx.PgInfo.FolderName, $ctx.PgInfo.BinDir, $ctx.IsAdmin, `
        $(if ($ctx.NssmPath) { $ctx.NssmPath } else { "skipped/missing" }), `
        $(if ($ctx.ChromePath) { "found" } else { "not found" })) -Level 'OK'
}

if ($DryRun) {
    Write-Log "=== DRY-RUN PLAN (no files, databases, users, services, or shortcuts will be modified) ===" -Level 'DRYRUN'
    Write-Log ("[DRY-RUN] Step 2: Prompt for PostgreSQL 'postgres' password (secure), cashier Windows printer, single vs LAN kitchen printer, and BACKUP_DIR (default C:\restaurant-pos-backups).") -Level 'DRYRUN'
    Write-Log ("[DRY-RUN] Step 3: Refuse if DB '{0}' exists; otherwise createdb on 127.0.0.1:{1} and load docs\schema.sql + docs\seed_menu.sql via psql (-v ON_ERROR_STOP=1)." -f $DbName, $PgPort) -Level 'DRYRUN'
    Write-Log ("[DRY-RUN] Step 4: Generate backend\.env (or backend\.env.new if .env already exists) with NODE_ENV=production, ALLOW_SIGNUP=false, 64-hex JWT_SECRET, URL-encoded DATABASE_URL, CASHIER_PRINT_MODE=windows, OPEN_DRAWER=false, CUT_MODE=partial, PG_BIN={0}." -f $ctx.PgInfo.BinDir) -Level 'DRYRUN'
    $expectedMigrations = @(Get-ChildItem -Path (Join-Path $InstallDir "docs\migrations") -Filter "*.sql" -File).Count
    Write-Log ("[DRY-RUN] Step 5: Run npm install, node scripts\migrate.js, and verify node scripts\migrate.js --status reports {0} recorded / 0 pending." -f $expectedMigrations) -Level 'DRYRUN'
    if ($SkipBuild -or (Test-Path (Join-Path $InstallDir "frontend\dist\index.html"))) {
        Write-Log ("[DRY-RUN] Step 6: Frontend build would be skipped (-SkipBuild={0}, dist exists={1})." -f $SkipBuild, (Test-Path (Join-Path $InstallDir "frontend\dist\index.html"))) -Level 'DRYRUN'
    } else {
        Write-Log ("[DRY-RUN] Step 6: Run npm install and npm run build in frontend\ with VITE_USE_MOCK='false' for that process only.") -Level 'DRYRUN'
    }
    Write-Log ("[DRY-RUN] Step 7: Prompt for owner (admin) + 1 cashier (+ optional 2nd admin) with >= 8 char passwords and create via backend\scripts\create-user.js.") -Level 'DRYRUN'
    if ($SkipService) {
        Write-Log ("[DRY-RUN] Step 8: NSSM service setup skipped (-SkipService).") -Level 'DRYRUN'
    } else {
        Write-Log ("[DRY-RUN] Step 8: mkdir backend\logs and install/start NSSM service 'KhanDeraPOS' running backend\scripts\start-prod.bat.") -Level 'DRYRUN'
    }
    Write-Log ("[DRY-RUN] Step 9: Check http://localhost:4000/api/health for ok:true and db:connected.") -Level 'DRYRUN'
    Write-Log ("[DRY-RUN] Step 10: Offer Desktop shortcut 'Khan Dera POS' (--app=http://localhost:4000/pos), optional Startup copy, optional Private firewall rule on TCP 4000, and remind Sleep=Never.") -Level 'DRYRUN'
    Write-Log ("[DRY-RUN] Step 11: Print summary and Go-Live reminder checklist.") -Level 'DRYRUN'
    return
}

# Step 2: Gather configuration prompts
Invoke-Step -Number 2 -Title "Configuration Prompts" -Action {
    while ($true) {
        $pgSec = Read-Host "Enter PostgreSQL 'postgres' superuser password" -AsSecureString
        $plainCheck = ConvertFrom-SecureStringPlain -SecureValue $pgSec
        if ([string]::IsNullOrEmpty($plainCheck)) {
            Write-Host "PostgreSQL password cannot be empty." -ForegroundColor Yellow
            continue
        }
        $plainCheck = $null
        $ctx.PgPasswordSec = $pgSec
        break
    }

    # Printer selection
    $printers = @()
    try {
        $printers = @(Get-Printer -ErrorAction Stop | Select-Object -ExpandProperty Name)
    } catch {
        Write-Log "Could not list Windows printers (spooler may be unavailable): $($_.Exception.Message)" -Level 'WARN'
    }

    if ($printers.Count -gt 0) {
        Write-Host ""
        Write-Host "Installed Windows printers:"
        for ($i = 0; $i -lt $printers.Count; $i++) {
            Write-Host ("  [{0}] {1}" -f ($i + 1), $printers[$i])
        }
        Write-Host "  [0] Type a printer name manually (or leave blank to configure later)"
        $choice = (Read-Host "Select cashier printer number or type exact printer name").Trim()
        if ($choice -match '^\d+$') {
            $idx = [int]$choice
            if ($idx -ge 1 -and $idx -le $printers.Count) {
                $ctx.CashierPrinter = $printers[$idx - 1]
            } elseif ($idx -eq 0) {
                $ctx.CashierPrinter = (Read-Host "Enter exact Windows cashier printer name (leave blank to set later)").Trim()
            } else {
                $ctx.CashierPrinter = $choice
            }
        } else {
            $ctx.CashierPrinter = $choice
        }
    } else {
        $ctx.CashierPrinter = (Read-Host "Enter exact Windows cashier printer name (leave blank to configure later)").Trim()
    }

    $kitchenChoice = (Read-Host "Kitchen printer setup: [S] Single printer (share cashier Bixolon) or [L] Separate LAN printer? [S/L, default S]").Trim().ToUpperInvariant()
    if ($kitchenChoice -eq 'L') {
        $ctx.KitchenPrintMode = 'network'
        $ipInput = (Read-Host "Enter kitchen LAN printer IP (default 192.168.1.50)").Trim()
        if ([string]::IsNullOrWhiteSpace($ipInput)) {
            $ipInput = "192.168.1.50"
        }
        $ctx.KitchenPrinterIp = $ipInput
    } else {
        $ctx.KitchenPrintMode = 'windows'
        $ctx.KitchenPrinterIp = ''
    }

    Write-Host ""
    Write-Host "Backups can be stored locally (e.g. C:\restaurant-pos-backups) or inside a Google Drive for desktop folder (e.g. G:\My Drive\restaurant-pos-backups)."
    $backupInput = (Read-Host "Backup directory path (default C:\restaurant-pos-backups)").Trim()
    if ([string]::IsNullOrWhiteSpace($backupInput)) {
        $backupInput = "C:\restaurant-pos-backups"
    }
    $driveRoot = [System.IO.Path]::GetPathRoot($backupInput)
    if ([string]::IsNullOrWhiteSpace($driveRoot) -or -not (Test-Path $driveRoot)) {
        throw "Backup drive/root '$driveRoot' does not exist for path '$backupInput'."
    }
    if (-not (Test-Path $backupInput)) {
        New-Item -ItemType Directory -Force -Path $backupInput | Out-Null
    }
    $ctx.BackupDir = $backupInput

    Write-Log ("Configuration captured: CashierPrinter='{0}', KitchenMode={1}, KitchenIP='{2}', BackupDir='{3}'" -f `
        $(if ($ctx.CashierPrinter) { $ctx.CashierPrinter } else { "(unset)" }), `
        $ctx.KitchenPrintMode, `
        $ctx.KitchenPrinterIp, `
        $ctx.BackupDir) -Level 'OK'
}

# Step 3: Create and initialize database
Invoke-Step -Number 3 -Title "Database Creation & Seed" -Action {
    $psqlExe = Join-Path $ctx.PgInfo.BinDir "psql.exe"
    $createdbExe = Join-Path $ctx.PgInfo.BinDir "createdb.exe"
    $schemaFile = Join-Path $InstallDir "docs\schema.sql"
    $seedFile = Join-Path $InstallDir "docs\seed_menu.sql"

    try {
        $env:PGPASSWORD = ConvertFrom-SecureStringPlain -SecureValue $ctx.PgPasswordSec

        $existsOut = & $psqlExe -U postgres -h 127.0.0.1 -p $PgPort -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$DbName';" 2>&1
        if ($LASTEXITCODE -ne 0) {
            throw "Failed to connect to PostgreSQL on 127.0.0.1:$PgPort (check password/service). Detail: $($existsOut -join ' ')"
        }
        if (($existsOut | Out-String).Trim() -eq '1') {
            throw "Database '$DbName' already exists. Refusing to overwrite or drop existing data."
        }

        Write-Log "Creating database '$DbName' on 127.0.0.1:$PgPort..."
        & $createdbExe -U postgres -h 127.0.0.1 -p $PgPort $DbName
        if ($LASTEXITCODE -ne 0) {
            throw "createdb failed with exit code $LASTEXITCODE"
        }

        Write-Log "Loading docs\schema.sql..."
        & $psqlExe -U postgres -h 127.0.0.1 -p $PgPort -d $DbName -v ON_ERROR_STOP=1 -f $schemaFile | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw "Loading docs\schema.sql failed with exit code $LASTEXITCODE"
        }

        Write-Log "Loading docs\seed_menu.sql..."
        & $psqlExe -U postgres -h 127.0.0.1 -p $PgPort -d $DbName -v ON_ERROR_STOP=1 -f $seedFile | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw "Loading docs\seed_menu.sql failed with exit code $LASTEXITCODE"
        }

        Write-Log "Database '$DbName' created and seeded cleanly." -Level 'OK'
    } finally {
        Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    }
}

# Step 4: Write backend\.env (or .env.new)
$dbUrlForSetup = $null
try {
    Invoke-Step -Number 4 -Title "Write backend\.env" -Action {
        $plainPgPw = ConvertFrom-SecureStringPlain -SecureValue $ctx.PgPasswordSec
        $escapedPw = [System.Uri]::EscapeDataString($plainPgPw)
        $plainPgPw = $null

        $dbUrlForSetup = "postgres://postgres:${escapedPw}@127.0.0.1:${PgPort}/${DbName}"
        $jwtSecret = New-JwtSecretHex

        $envLines = @(
            "PORT=4000",
            "NODE_ENV=production",
            "DATABASE_URL=$dbUrlForSetup",
            "JWT_SECRET=$jwtSecret",
            "ALLOW_SIGNUP=false",
            "PRINT_MODE=file",
            "CASHIER_PRINT_MODE=windows",
            ("KITCHEN_PRINT_MODE={0}" -f $ctx.KitchenPrintMode),
            ("CASHIER_PRINTER={0}" -f (Escape-EnvCommentSafe $ctx.CashierPrinter)),
            "KITCHEN_PRINTER=",
            ("KITCHEN_PRINTER_IP={0}" -f (Escape-EnvCommentSafe $ctx.KitchenPrinterIp)),
            "KITCHEN_PRINTER_PORT=9100",
            "OPEN_DRAWER=false",
            "DRAWER_PIN=0",
            "DRAWER_PULSE_ON=25",
            "DRAWER_PULSE_OFF=250",
            "CUT_MODE=partial",
            "CUT_FEED_LINES=0",
            "PRINT_WIDTH_DOTS=",
            "SLIP_WIDTH=",
            "PRINTER_STATUS_CHECK=false",
            ("PG_BIN={0}" -f $ctx.PgInfo.BinDir),
            ("BACKUP_DIR={0}" -f $ctx.BackupDir),
            "BACKUP_HOUR=3"
        )
        $envContent = ($envLines -join [Environment]::NewLine) + [Environment]::NewLine

        $backendEnvPath = Join-Path $InstallDir "backend\.env"
        $backendEnvNewPath = Join-Path $InstallDir "backend\.env.new"
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)

        if (Test-Path $backendEnvPath) {
            [System.IO.File]::WriteAllText($backendEnvNewPath, $envContent, $utf8NoBom)
            $ctx.WrittenEnvPath = $backendEnvNewPath
            Write-Log "backend\.env already exists and was NOT overwritten. New config saved to backend\.env.new -- review and rename manually if intended." -Level 'WARN'
        } else {
            [System.IO.File]::WriteAllText($backendEnvPath, $envContent, $utf8NoBom)
            $ctx.WrittenEnvPath = $backendEnvPath
            Write-Log "Generated backend\.env cleanly (secrets omitted from logs)." -Level 'OK'
        }
    }

    # Step 5: Backend npm install & migrations
    Invoke-Step -Number 5 -Title "Backend Dependencies & Migrations" -Action {
        $backendDir = Join-Path $InstallDir "backend"
        Push-Location $backendDir
        try {
            $env:DATABASE_URL = $dbUrlForSetup

            if (-not (Test-Path (Join-Path $backendDir "node_modules"))) {
                Write-Log "Running npm install in backend\..."
                & $ctx.NpmCmd install
                if ($LASTEXITCODE -ne 0) {
                    throw "backend npm install failed with exit code $LASTEXITCODE"
                }
            } else {
                Write-Log "Running npm install in backend\ (verifying dependencies)..."
                & $ctx.NpmCmd install
                if ($LASTEXITCODE -ne 0) {
                    throw "backend npm install failed with exit code $LASTEXITCODE"
                }
            }

            Write-Log "Applying database migrations (npm run migrate)..."
            & $ctx.NpmCmd run migrate
            if ($LASTEXITCODE -ne 0) {
                throw "npm run migrate failed with exit code $LASTEXITCODE"
            }

            Write-Log "Checking migration status..."
            $statusLines = & $ctx.NodeCmd "scripts\migrate.js" "--status"
            if ($LASTEXITCODE -ne 0) {
                throw "migrate --status failed with exit code $LASTEXITCODE"
            }
            $statusText = ($statusLines | Out-String)
            $summaryLine = ("" + ($statusLines | Select-Object -Last 1)).Trim()
            Write-Log ("Migration check: " + $summaryLine)
            $migrationsDir = Join-Path $InstallDir "docs\migrations"
            $expectedCount = @(Get-ChildItem -Path $migrationsDir -Filter "*.sql" -File).Count
            if ($expectedCount -le 0) {
                throw "No migration files found in $migrationsDir"
            }
            $expectedSummary = "$expectedCount recorded, 0 pending"
            if ($statusText -notmatch "$expectedCount recorded,\s*0 pending") {
                throw "Expected '$expectedSummary' from migrate --status, got: $statusText"
            }
            $ctx.MigrationsSummary = $expectedSummary
            Write-Log "Migrations verified: $expectedSummary." -Level 'OK'
        } finally {
            Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
            Pop-Location
        }
    }

    # Step 6: Frontend build
    Invoke-Step -Number 6 -Title "Frontend Build" -Action {
        $frontendDir = Join-Path $InstallDir "frontend"
        $distIndex = Join-Path $frontendDir "dist\index.html"
        if ($SkipBuild -or (Test-Path $distIndex)) {
            $reason = if ($SkipBuild) { "-SkipBuild specified" } else { "frontend\dist\index.html already exists" }
            Write-Log "Skipping frontend build ($reason)." -Level 'INFO'
            $ctx.FrontendBuilt = (Test-Path $distIndex)
            return
        }

        Push-Location $frontendDir
        try {
            Write-Log "Running npm install in frontend\..."
            & $ctx.NpmCmd install
            if ($LASTEXITCODE -ne 0) {
                throw "frontend npm install failed with exit code $LASTEXITCODE"
            }

            $env:VITE_USE_MOCK = "false"
            Write-Log "Building frontend with VITE_USE_MOCK='false'..."
            & $ctx.NpmCmd run build
            if ($LASTEXITCODE -ne 0) {
                throw "frontend npm run build failed with exit code $LASTEXITCODE"
            }
            if (-not (Test-Path $distIndex)) {
                throw "Expected build output not found: $distIndex"
            }
            $ctx.FrontendBuilt = $true
            Write-Log "Frontend built cleanly ($distIndex)." -Level 'OK'
        } finally {
            Remove-Item Env:VITE_USE_MOCK -ErrorAction SilentlyContinue
            Pop-Location
        }
    }

    # Step 7: Create Owner (Admin), Cashier, and optional Backup Admin
    Invoke-Step -Number 7 -Title "Create Initial Users" -Action {
        $backendDir = Join-Path $InstallDir "backend"
        Push-Location $backendDir
        try {
            $env:DATABASE_URL = $dbUrlForSetup

            $newPosUser = {
                param([string]$RoleLabel, [string]$RoleValue, [string]$DefaultName, [string]$DefaultUsername)
                while ($true) {
                    $fullName = (Read-Host "$RoleLabel full name (default $DefaultName)").Trim()
                    if ([string]::IsNullOrWhiteSpace($fullName)) { $fullName = $DefaultName }
                    $uname = (Read-Host "$RoleLabel username (default $DefaultUsername)").Trim().ToLowerInvariant()
                    if ([string]::IsNullOrWhiteSpace($uname)) { $uname = $DefaultUsername }
                    $pwSec = Read-ConfirmedPassword -Label "$RoleLabel ($uname)"
                    $pwPlain = ConvertFrom-SecureStringPlain -SecureValue $pwSec
                    try {
                        & $ctx.NodeCmd "scripts\create-user.js" $fullName $uname $pwPlain $RoleValue
                    } finally {
                        $pwPlain = $null
                    }
                    if ($LASTEXITCODE -ne 0) {
                        Write-Host "User creation failed; please try again." -ForegroundColor Yellow
                        continue
                    }
                    Write-Log "Created $RoleValue user '$uname'." -Level 'OK'
                    break
                }
            }

            & $newPosUser "Owner (Admin)" "admin" "Owner" "admin"
            & $newPosUser "Cashier" "cashier" "Cashier" "cashier1"

            $addSecondAdmin = (Read-Host "Create a second backup admin account? [y/N]").Trim().ToUpperInvariant()
            if ($addSecondAdmin -eq 'Y') {
                & $newPosUser "Backup Admin" "admin" "Backup Admin" "admin2"
            }
        } finally {
            Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
            Pop-Location
        }
    }
} finally {
    $dbUrlForSetup = $null
    $ctx.PgPasswordSec = $null
}

# Step 8: Install and start NSSM service
Invoke-Step -Number 8 -Title "Windows Service Setup (NSSM)" -Action {
    if ($SkipService) {
        Write-Log "Skipping Windows service setup (-SkipService specified)." -Level 'INFO'
        return
    }

    $logsDir = Join-Path $InstallDir "backend\logs"
    New-Item -ItemType Directory -Force -Path $logsDir | Out-Null

    $serviceName = "KhanDeraPOS"
    $existingSvc = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
    if ($existingSvc) {
        $reconfigure = (Read-Host "Service '$serviceName' already exists (Status: $($existingSvc.Status)). Reconfigure and restart it? [y/N]").Trim().ToUpperInvariant()
        if ($reconfigure -ne 'Y') {
            Write-Log "Existing service '$serviceName' left unchanged." -Level 'INFO'
            $ctx.ServiceConfigured = $true
            return
        }
        if ($existingSvc.Status -ne 'Stopped') {
            & $ctx.NssmPath stop $serviceName | Out-Null
            Start-Sleep -Seconds 2
        }
    } else {
        $startBat = Join-Path $InstallDir "backend\scripts\start-prod.bat"
        & $ctx.NssmPath install $serviceName $startBat
        if ($LASTEXITCODE -ne 0) { throw "nssm install failed with exit code $LASTEXITCODE" }
    }

    $backendDir = Join-Path $InstallDir "backend"
    & $ctx.NssmPath set $serviceName AppDirectory $backendDir
    & $ctx.NssmPath set $serviceName DisplayName "Khan Dera POS Server"
    & $ctx.NssmPath set $serviceName Start SERVICE_AUTO_START
    & $ctx.NssmPath set $serviceName AppStdout (Join-Path $logsDir "service-out.log")
    & $ctx.NssmPath set $serviceName AppStderr (Join-Path $logsDir "service-err.log")
    & $ctx.NssmPath start $serviceName
    if ($LASTEXITCODE -ne 0) { throw "nssm start failed with exit code $LASTEXITCODE" }

    $ctx.ServiceConfigured = $true
    Write-Log "NSSM service '$serviceName' configured and started." -Level 'OK'
}

# Step 9: Health Check
Invoke-Step -Number 9 -Title "Backend Health Check" -Action {
    $healthUrl = "http://localhost:4000/api/health"
    if ($SkipService) {
        try {
            $res = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2
            if ($res.ok -eq $true -and $res.db -eq 'connected') {
                $ctx.HealthStatus = "PASS"
                Write-Log "Health check PASS ($healthUrl -> ok:true, db:connected)." -Level 'OK'
            } else {
                $ctx.HealthStatus = "FAIL"
                Write-Log "Health check returned unexpected response." -Level 'WARN'
            }
        } catch {
            $ctx.HealthStatus = "SKIPPED (-SkipService)"
            Write-Log "Server not running (-SkipService set); start backend manually and verify $healthUrl." -Level 'INFO'
        }
        return
    }

    $deadline = (Get-Date).AddSeconds(30)
    $passed = $false
    while ((Get-Date) -lt $deadline) {
        try {
            $res = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 3
            if ($res.ok -eq $true -and $res.db -eq 'connected') {
                $passed = $true
                break
            }
        } catch {
            Start-Sleep -Seconds 1
        }
    }

    if ($passed) {
        $ctx.HealthStatus = "PASS"
        Write-Log "Health check PASS: $healthUrl returned ok:true and db:connected." -Level 'OK'
    } else {
        $ctx.HealthStatus = "FAIL"
        throw "Health check FAIL: $healthUrl did not return ok:true and db:connected within 30 seconds."
    }
}

# Step 10: Chrome Shortcut, Startup Copy, Firewall & Sleep Reminder
Invoke-Step -Number 10 -Title "Chrome Shortcut, Firewall & Power Settings" -Action {
    if ($ctx.ChromePath) {
        $createDesktop = (Read-Host "Create Desktop shortcut 'Khan Dera POS' launching Chrome --app=http://localhost:4000/pos? [y/N]").Trim().ToUpperInvariant()
        if ($createDesktop -eq 'Y') {
            $desktopDir = [Environment]::GetFolderPath('Desktop')
            $lnkPath = Join-Path $desktopDir "Khan Dera POS.lnk"
            $wsh = New-Object -ComObject WScript.Shell
            $sc = $wsh.CreateShortcut($lnkPath)
            $sc.TargetPath = $ctx.ChromePath
            $sc.Arguments = "--app=http://localhost:4000/pos"
            $sc.WorkingDirectory = Split-Path -Parent $ctx.ChromePath
            $sc.Description = "Khan Dera Restaurant POS"
            $sc.Save()
            $ctx.DesktopShortcut = $lnkPath
            Write-Log "Created Desktop shortcut: $lnkPath" -Level 'OK'

            $copyStartup = (Read-Host "Copy 'Khan Dera POS' shortcut to Startup folder to auto-open on Windows login? [y/N]").Trim().ToUpperInvariant()
            if ($copyStartup -eq 'Y') {
                $startupDir = [Environment]::GetFolderPath('Startup')
                $startupLnk = Join-Path $startupDir "Khan Dera POS.lnk"
                Copy-Item -Path $lnkPath -Destination $startupLnk -Force
                $ctx.StartupShortcut = $startupLnk
                Write-Log "Copied shortcut to Startup folder: $startupLnk" -Level 'OK'
            }
        }
    } else {
        Write-Log "Chrome executable not found in standard Program Files folders; create Desktop shortcut manually after installing Chrome." -Level 'WARN'
    }

    $addFw = (Read-Host "Add Windows Firewall rule allowing TCP port 4000 on Private WiFi networks (for tablets/phones)? [y/N]").Trim().ToUpperInvariant()
    if ($addFw -eq 'Y') {
        if (-not $ctx.IsAdmin) {
            Write-Log "Skipping firewall rule (Administrator privileges required)." -Level 'WARN'
        } else {
            $ruleName = "Khan Dera POS (Port 4000)"
            $existingRule = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
            if (-not $existingRule) {
                New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort 4000 -Profile Private -Action Allow | Out-Null
            }
            $ctx.FirewallAdded = $true
            Write-Log "Windows Firewall Private rule for TCP port 4000 is configured." -Level 'OK'
        }
    }

    Write-Log "IMPORTANT: Set Windows Power & Sleep settings to Sleep = Never when plugged in (so tablets stay connected and 3:00 AM backups run)." -Level 'WARN'
}

# Step 11: Final Summary
Invoke-Step -Number 11 -Title "Summary & Next Steps" -Action {
    Write-Host ""
    Write-Log "================ SETUP COMPLETE ================" -Level 'OK'
    Write-Log ("Install Directory : {0}" -f $InstallDir)
    Write-Log ("Database          : {0} on 127.0.0.1:{1} ({2})" -f $DbName, $PgPort, $ctx.MigrationsSummary)
    Write-Log ("Env File Written  : {0}" -f $ctx.WrittenEnvPath)
    Write-Log ("Frontend Built    : {0}" -f $ctx.FrontendBuilt)
    Write-Log ("NSSM Service      : {0}" -f $ctx.ServiceConfigured)
    Write-Log ("Health Check      : {0}" -f $ctx.HealthStatus)
    Write-Log ("Backups Folder    : {0}" -f $ctx.BackupDir)
    Write-Log "POS Cashier URL   : http://localhost:4000/pos"
    Write-Log "Admin Panel URL   : http://localhost:4000/admin"
    Write-Log "Health API URL    : http://localhost:4000/api/health"
    Write-Host ""
    Write-Log "Remaining Manual Go-Live Steps (see docs\GO_LIVE_CHECKLIST.md):"
    Write-Log "  1. Log in to /admin -> Settings: confirm Tax = 0 and Service Charge = 0 (update later if needed)."
    Write-Log "  2. Enter real menu item prices in /admin -> Menu (unpriced items stay hidden on /pos)."
    Write-Log "  3. Test printing a cashier receipt and kitchen ticket on the Bixolon SRP-350plusIII (manual drawer)."
    Write-Log "  4. Click Admin -> Backup Now and confirm a .dump file appears in BACKUP_DIR / Google Drive."
    Write-Log "  5. Reboot Windows once to verify NSSM auto-start and Chrome /pos shortcut."
}
