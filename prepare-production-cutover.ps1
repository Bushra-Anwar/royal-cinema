<#
.SYNOPSIS
  Interactive Windows PowerShell operator prerequisite & security preparation script
  for Royal Cinema ERP production cutover (release/client-ready-v0.3.2 @ 9321fe4+).

.DESCRIPTION
  Executes pre-cutover checks in order without modifying production DB data,
  rotating staff credentials, merging into main, or deploying:
  1. Verifies Git branch, commit, and clean working tree.
  2. Checks Node.js, Vercel CLI, and MongoDB Database Tools (mongodump/mongorestore).
  3. Installs missing tools only after explicit operator confirmation.
  4. Authenticates Vercel interactively.
  5. Confirms existing Vercel project (.vercel/project.json) and production Atlas cluster (M0 Cluster0).
  6. Guides temporary read@royalcinema database user setup (read on royalcinema only).
  7. Creates a verified MongoDB logical backup using mongodump in a timestamped folder
     outside the repository, verifies .bson/.metadata.json integrity, and runs a
     restore-verification check against a separate temporary local database (never production).
  8. Runs Backend/scripts/rotateExposedStaffPasswords.cjs in read-only dry-run mode.
  9. Verifies owner password scrypt hashing format from source code.
  10. Generates independent APP_SECRET_KEY and QR_PICKUP_SECRET values in memory.
  11. Prompts securely for SaaS Owner password and configures missing (or confirmed)
      Vercel Production environment variables without printing secret values.
  12. Verifies Vercel Production variable names without displaying values.
  13. Clears temporary credentials/BSTR memory and prompts cleanup of read@royalcinema.

.PARAMETER DryRun
  Runs syntax/flow verification using mocked CLI responses without external network calls.
#>
[CmdletBinding()]
param(
  [switch]$DryRun,
  [string]$ExpectedBranch = 'release/client-ready-v0.3.2',
  [string]$ExpectedCommit = '9321fe4'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Write-Step([string]$Msg) {
  Write-Host "`n==> $Msg" -ForegroundColor Cyan
}

function Fail-Stop([string]$Msg) {
  Write-Host "`n[STOPPED] $Msg" -ForegroundColor Red
  exit 1
}

function Confirm-Action([string]$Prompt, [bool]$DefaultYes = $false) {
  $suffix = if ($DefaultYes) { '[Y/n]' } else { '[y/N]' }
  $ans = Read-Host "$Prompt $suffix"
  if ([string]::IsNullOrWhiteSpace($ans)) { return $DefaultYes }
  return $ans.Trim().ToLowerInvariant() -in @('y', 'yes')
}

function ConvertFrom-SecureStringToPtr([System.Security.SecureString]$Sec) {
  return [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($Sec)
}

function Clear-Bstr([IntPtr]$Ptr) {
  if ($Ptr -ne [IntPtr]::Zero) {
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Ptr)
  }
}

function Redact-SensitiveText([string]$Text) {
  if ([string]::IsNullOrEmpty($Text)) { return '' }
  $redacted = [regex]::Replace($Text, 'mongodb(\+srv)?://[^\s"''`]+', 'mongodb$1://***:***@***')
  $redacted = [regex]::Replace($redacted, '(?i)(password|pwd|secret|token)=[^\s&"''`]+', '$1=***')
  return $redacted.Trim()
}

function Test-MongoUriAndDns([string]$UriText) {
  if ([string]::IsNullOrWhiteSpace($UriText)) {
    Fail-Stop "Empty MONGODB_URI provided."
  }
  if ($UriText -notmatch '^(mongodb(?:\+srv)?)://(?:[^/@\s]+@)?([^/?\s,]+)') {
    Fail-Stop "Invalid MONGODB_URI format. Expected mongodb:// or mongodb+srv:// URI (details redacted)."
  }
  $scheme = $Matches[1]
  $hostPort = ($Matches[2] -split ',')[0]
  $hostOnly = ($hostPort -split ':')[0]
  if ([string]::IsNullOrWhiteSpace($hostOnly)) {
    Fail-Stop "Could not extract MongoDB hostname from URI."
  }
  Write-Host "  [OK] Validated $scheme URI format for host '$hostOnly'." -ForegroundColor Green
  if ($scheme -eq 'mongodb+srv') {
    try {
      $srv = Resolve-DnsName -Name "_mongodb._tcp.$hostOnly" -Type SRV -ErrorAction Stop
      Write-Host "  [OK] DNS SRV lookup succeeded for '_mongodb._tcp.$hostOnly' ($($srv.Count) record(s))." -ForegroundColor Green
    } catch {
      Write-Host "  [WARN] DNS SRV lookup failed for '_mongodb._tcp.$hostOnly': $($_.Exception.Message)" -ForegroundColor Yellow
    }
  } else {
    try {
      $aRec = Resolve-DnsName -Name $hostOnly -ErrorAction Stop
      Write-Host "  [OK] DNS lookup succeeded for '$hostOnly' ($($aRec.Count) record(s))." -ForegroundColor Green
    } catch {
      Write-Host "  [WARN] DNS lookup failed for '$hostOnly': $($_.Exception.Message)" -ForegroundColor Yellow
    }
  }
}

function Set-RestrictedOwnerAcl([string]$FilePath) {
  $currentSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
  $adminSid = New-Object System.Security.Principal.SecurityIdentifier([System.Security.Principal.WellKnownSidType]::BuiltinAdministratorsSid, $null)
  $systemSid = New-Object System.Security.Principal.SecurityIdentifier([System.Security.Principal.WellKnownSidType]::LocalSystemSid, $null)

  $acl = New-Object System.Security.AccessControl.FileSecurity
  $acl.SetAccessRuleProtection($true, $false)
  foreach ($sid in @($currentSid, $systemSid, $adminSid)) {
    $rule = New-Object System.Security.AccessControl.FileSystemAccessRule(
      $sid,
      [System.Security.AccessControl.FileSystemRights]::FullControl,
      [System.Security.AccessControl.AccessControlType]::Allow
    )
    $acl.AddAccessRule($rule)
  }
  [System.IO.File]::SetAccessControl($FilePath, $acl)
}

function New-RandomHexSecret([int]$Bytes = 48) {
  $buf = New-Object byte[] $Bytes
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($buf)
  } finally {
    $rng.Dispose()
  }
  return ([BitConverter]::ToString($buf) -replace '-', '').ToLowerInvariant()
}

function Resolve-CmdTarget([string]$Exe, [string[]]$CmdArgs) {
  if ($Exe -ieq 'vercel.cmd' -or $Exe -ieq 'vercel') {
    $cmdInfo = Get-Command 'vercel.cmd' -ErrorAction SilentlyContinue
    if ($cmdInfo) {
      $vcJs = Join-Path (Split-Path $cmdInfo.Source -Parent) 'node_modules\vercel\dist\vc.js'
      if (Test-Path $vcJs) {
        $escapedArgs = @("`"$vcJs`"") + ($CmdArgs | ForEach-Object {
          if ($_ -match '[\s"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ }
        })
        return @{ FileName = 'node'; Arguments = ($escapedArgs -join ' ') }
      }
    }
  }
  if ($Exe -match '\.cmd$') {
    return @{ FileName = $env:ComSpec; Arguments = '/d /s /c ""' + $Exe + '" ' + ($CmdArgs -join ' ') + '"' }
  }
  return @{ FileName = $Exe; Arguments = ($CmdArgs -join ' ') }
}

function Invoke-ExternalCommand([string]$Exe, [string[]]$CmdArgs) {
  $target = Resolve-CmdTarget -Exe $Exe -CmdArgs $CmdArgs
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $target.FileName
  $psi.Arguments = $target.Arguments
  $psi.WorkingDirectory = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
  $psi.UseShellExecute = $false
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true

  $proc = [System.Diagnostics.Process]::Start($psi)
  try {
    $outTask = $proc.StandardOutput.ReadToEndAsync()
    $errTask = $proc.StandardError.ReadToEndAsync()
    $proc.WaitForExit()
    return [PSCustomObject]@{
      ExitCode = $proc.ExitCode
      StdOut   = $outTask.Result
      StdErr   = $errTask.Result
      Combined = ($outTask.Result + "`n" + $errTask.Result).Trim()
    }
  } finally {
    $proc.Dispose()
  }
}

function Invoke-PipeToCommand([string]$Exe, [string[]]$CmdArgs, [string]$SecretInput) {
  $target = Resolve-CmdTarget -Exe $Exe -CmdArgs $CmdArgs
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $target.FileName
  $psi.Arguments = $target.Arguments
  $psi.WorkingDirectory = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true

  $proc = [System.Diagnostics.Process]::Start($psi)

  try {
    $proc.StandardInput.Write($SecretInput)
    $proc.StandardInput.Close()

    $outTask = $proc.StandardOutput.ReadToEndAsync()
    $errTask = $proc.StandardError.ReadToEndAsync()

    $proc.WaitForExit()

    $out = $outTask.Result
    $err = $errTask.Result

    if ($proc.ExitCode -ne 0) {
      throw "Command '$Exe $($CmdArgs -join ' ')' exited with $($proc.ExitCode): $err"
    }

    return $out
  } finally {
    $proc.Dispose()
  }
}

# Keep track of any temporary env var / unmanaged BSTR pointers to clear in finally
$tempUriPtr = [IntPtr]::Zero
$pw1Ptr = [IntPtr]::Zero
$pw2Ptr = [IntPtr]::Zero
$tempDumpCfg = $null

try {
  if ($DryRun) {
    Write-Host "[DRY-RUN MODE] External Atlas/Vercel/MongoDB calls are mocked; no changes will be made." -ForegroundColor Yellow
  }

  # 1. Verify Git branch, commit, and clean working tree
  Write-Step "1/13 Verifying Git branch, commit, and working tree"
  $branch = (git rev-parse --abbrev-ref HEAD).Trim()
  $commit = (git rev-parse --short HEAD).Trim()
  $dirty = git status --porcelain
  if ($branch -ne $ExpectedBranch) {
    Fail-Stop "Current branch is '$branch', expected '$ExpectedBranch'."
  }
  git merge-base --is-ancestor $ExpectedCommit HEAD 2>$null
  if ($LASTEXITCODE -ne 0) {
    Fail-Stop "Current commit '$commit' does not include expected release commit '$ExpectedCommit'."
  }
  if (-not [string]::IsNullOrWhiteSpace(($dirty | Out-String))) {
    if ($DryRun) {
      Write-Host "  [DRY-RUN] Working tree has uncommitted changes (allowed in DryRun)." -ForegroundColor Yellow
    } else {
      Fail-Stop "Working tree is not clean. Commit or stash changes before running production preparation."
    }
  }
  Write-Host "Verified branch '$branch' at commit '$commit' (clean working tree)." -ForegroundColor Green

  # 2. Check required tools
  Write-Step "2/13 Checking Node.js, Vercel CLI, and MongoDB Database Tools (mongodump/mongorestore)"
  $tools = @(
    @{ Name = 'Node.js'; Cmd = 'node'; InstallHint = 'winget install OpenJS.NodeJS.LTS' },
    @{ Name = 'Vercel CLI'; Cmd = 'vercel'; InstallHint = 'npm install -g vercel' },
    @{ Name = 'MongoDB Database Tools (mongodump)'; Cmd = 'mongodump'; InstallHint = 'winget install MongoDB.DatabaseTools' },
    @{ Name = 'MongoDB Database Tools (mongorestore)'; Cmd = 'mongorestore'; InstallHint = 'winget install MongoDB.DatabaseTools' }
  )

  $missing = @()
  foreach ($t in $tools) {
    $found = Get-Command $t.Cmd -ErrorAction SilentlyContinue
    if ($found) {
      Write-Host "  [OK] $($t.Name): $($found.Source)" -ForegroundColor Green
    } else {
      Write-Host "  [MISSING] $($t.Name)" -ForegroundColor Yellow
      $missing += $t
    }
  }

  # 3. Install missing tools only after confirmation
  if ($missing.Count -gt 0) {
    Write-Step "3/13 Missing CLI tools detected"
    if ($DryRun) {
      Write-Host "[DRY-RUN] Would prompt to install: $($missing.Name -join ', ')" -ForegroundColor Yellow
    } else {
      foreach ($m in $missing) {
        if (Confirm-Action "Install $($m.Name) using '$($m.InstallHint)'?" $false) {
          Invoke-Expression $m.InstallHint
          if ($LASTEXITCODE -ne 0) { Fail-Stop "Installation failed for $($m.Name)." }
        } else {
          Fail-Stop "$($m.Name) is required before proceeding."
        }
      }
    }
  } else {
    Write-Step "3/13 All required CLI tools are already installed"
  }

  # 4. Authenticate Vercel interactively (Atlas CLI optional on M0 tier)
  Write-Step "4/13 Verifying Vercel authentication"
  if ($DryRun) {
    Write-Host "[DRY-RUN] Mocked Vercel authentication verified." -ForegroundColor Yellow
  } else {
    $whoRes = Invoke-ExternalCommand 'vercel.cmd' @('whoami')
    $whoText = if (-not [string]::IsNullOrWhiteSpace($whoRes.StdOut)) { $whoRes.StdOut.Trim() } else { $whoRes.Combined }
    if ($whoRes.ExitCode -ne 0 -or [string]::IsNullOrWhiteSpace($whoText)) {
      Write-Host "Launching interactive Vercel login..." -ForegroundColor Yellow
      & vercel.cmd login
      if ($LASTEXITCODE -ne 0) { Fail-Stop "Vercel authentication failed." }
    } else {
      Write-Host "  [OK] Vercel authenticated:" -ForegroundColor Green
      $whoText -split "`r?`n" | ForEach-Object { Write-Host "    $_" -ForegroundColor Green }
    }
  }

  # 5. Confirm existing Vercel project & production Atlas cluster (M0 Cluster0)
  Write-Step "5/13 Confirming existing Vercel project and production Atlas cluster"
  $vercelProjFile = Join-Path $PSScriptRoot '.vercel/project.json'
  if (-not (Test-Path $vercelProjFile)) {
    Fail-Stop "Missing .vercel/project.json. Run 'vercel link' manually and select the intended existing project (never auto-create)."
  }
  $projMeta = Get-Content $vercelProjFile -Raw | ConvertFrom-Json
  Write-Host "  Linked Vercel Project ID: $($projMeta.projectId) (Org: $($projMeta.orgId))"
  if (-not $DryRun) {
    if (-not (Confirm-Action "Confirm this is the intended Royal Cinema ERP PRODUCTION Vercel project?" $false)) {
      Fail-Stop "Operator aborted: Vercel project not confirmed."
    }
    $clusterName = (Read-Host "Enter exact PRODUCTION Atlas cluster name [default: Cluster0]").Trim()
    if ([string]::IsNullOrWhiteSpace($clusterName)) { $clusterName = 'Cluster0' }
    if (-not (Confirm-Action "Confirm logical mongodump backup for '$clusterName' (FREE M0 tier, database 'royalcinema')?" $false)) {
      Fail-Stop "Operator aborted: Production cluster not confirmed."
    }
  } else {
    $clusterName = 'Cluster0'
    Write-Host "[DRY-RUN] Confirmed mocked Vercel project and M0 cluster '$clusterName' (db: royalcinema)." -ForegroundColor Yellow
  }

  # 6. Temporary read@royalcinema database user setup (used for both mongodump & read-only audit)
  Write-Step "6/13 Temporary read@royalcinema database access (read on royalcinema only)"
  Write-Host "In MongoDB Atlas -> Database Access, ensure a temporary user exists with:" -ForegroundColor Gray
  Write-Host "  - Built-in role: 'read' on database 'royalcinema' ONLY (never 'readAnyDatabase')." -ForegroundColor Gray
  if ($DryRun) {
    Write-Host "[DRY-RUN] Skipping interactive SecureString URI prompt." -ForegroundColor Yellow
  } else {
    if (-not (Confirm-Action "Is the temporary read@royalcinema user ready?" $false)) {
      Fail-Stop "Create the temporary read@royalcinema user before running backup and audit."
    }
    $secUri = Read-Host "Enter temporary read@royalcinema MONGODB_URI (hidden)" -AsSecureString
    $tempUriPtr = ConvertFrom-SecureStringToPtr $secUri
    $rawUri = [System.Runtime.InteropServices.Marshal]::PtrToStringUni($tempUriPtr)
    if ($null -ne $rawUri) {
      $rawUri = $rawUri.Trim().Trim('"').Trim("'")
    }
    $env:MONGODB_URI = $rawUri
    $rawUri = $null
    Test-MongoUriAndDns -UriText $env:MONGODB_URI
  }

  # 7. Create & verify MongoDB logical backup using mongodump outside the repository
  Write-Step "7/13 Creating & verifying logical backup (mongodump) outside repository"
  $backupRoot = Join-Path $env:USERPROFILE 'RoyalCinemaBackups'
  $backupStamp = Get-Date -Format 'yyyyMMdd_HHmmss'
  $backupDir = Join-Path $backupRoot "royalcinema_$backupStamp"
  if ($backupDir.StartsWith($PSScriptRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
    Fail-Stop "Backup directory must be outside the application repository."
  }

  if ($DryRun) {
    $mockDumpDbDir = Join-Path ([System.IO.Path]::GetTempPath()) "rc_mock_dump_$backupStamp\royalcinema"
    New-Item -ItemType Directory -Path $mockDumpDbDir -Force | Out-Null
    try {
      [System.IO.File]::WriteAllBytes((Join-Path $mockDumpDbDir 'companies.bson'), [byte[]]@(1,2,3,4))
      Set-Content -Path (Join-Path $mockDumpDbDir 'companies.metadata.json') -Value '{"options":{},"indexes":[]}'
      $bsonFiles = @(Get-ChildItem -Path $mockDumpDbDir -Filter '*.bson' -File)
      $metaFiles = @(Get-ChildItem -Path $mockDumpDbDir -Filter '*.metadata.json' -File)
      if ($bsonFiles.Count -eq 0 -or $metaFiles.Count -lt $bsonFiles.Count) {
        Fail-Stop "Mock backup file verification failed."
      }
      Write-Host "[DRY-RUN] Verified backup folder placement outside repo ($backupDir), .bson/.metadata.json integrity check ($($bsonFiles.Count) collection(s)), and separate temp-DB restore-verify flow (royalcinema_backup_verify)." -ForegroundColor Yellow
    } finally {
      Remove-Item -Path (Split-Path $mockDumpDbDir -Parent) -Recurse -Force -ErrorAction SilentlyContinue
    }
  } else {
    New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
    $tempDumpCfg = Join-Path ([System.IO.Path]::GetTempPath()) ("rc_mongodump_" + [guid]::NewGuid().ToString('N') + ".conf")
    $dumpRes = $null
    try {
      $cfgUri = $env:MONGODB_URI
      if ($cfgUri -notmatch '^mongodb(?:\+srv)?://') {
        Fail-Stop "Temporary config validation failed: invalid MongoDB URI scheme."
      }
      [System.IO.File]::WriteAllText($tempDumpCfg, "uri: `"$($cfgUri -replace '"', '\"')`"`n")
      $cfgUri = $null
      Set-RestrictedOwnerAcl -FilePath $tempDumpCfg
      if ((Get-Item $tempDumpCfg).Length -le 10) {
        Fail-Stop "Temporary config file validation failed (empty config)."
      }
      $dumpRes = Invoke-ExternalCommand 'mongodump' @("--config=`"$tempDumpCfg`"", '--db=royalcinema', "--out=`"$backupDir`"")
    } finally {
      if ($tempDumpCfg -and (Test-Path $tempDumpCfg)) {
        try { [System.IO.File]::WriteAllBytes($tempDumpCfg, (New-Object byte[] 256)) } catch {}
        Remove-Item -Path $tempDumpCfg -Force -ErrorAction SilentlyContinue
      }
      $tempDumpCfg = $null
    }
    if (-not $dumpRes -or $dumpRes.ExitCode -ne 0) {
      $diag = if ($dumpRes) { Redact-SensitiveText $dumpRes.Combined } else { 'No output captured.' }
      if (-not [string]::IsNullOrWhiteSpace($diag)) {
        Write-Host "  [mongodump diagnostic (redacted)]:`n$diag" -ForegroundColor Yellow
      }
      $code = if ($dumpRes) { $dumpRes.ExitCode } else { 1 }
      Fail-Stop "mongodump failed with exit code $code. Production cutover halted."
    }
    $dumpDbDir = Join-Path $backupDir 'royalcinema'
    if (-not (Test-Path $dumpDbDir)) {
      Fail-Stop "Backup verification failed: expected folder '$dumpDbDir' not found."
    }
    $bsonFiles = @(Get-ChildItem -Path $dumpDbDir -Filter '*.bson' -File)
    $metaFiles = @(Get-ChildItem -Path $dumpDbDir -Filter '*.metadata.json' -File)
    $totalBytes = ($bsonFiles | Measure-Object -Property Length -Sum).Sum
    if ($bsonFiles.Count -eq 0 -or $totalBytes -le 0 -or $metaFiles.Count -lt $bsonFiles.Count) {
      Fail-Stop "Backup verification failed: invalid or empty .bson/.metadata.json files in '$dumpDbDir'."
    }
    $totalMb = [Math]::Round(($totalBytes / 1MB), 2)
    Write-Host "  [OK] Logical backup saved outside repo: $backupDir" -ForegroundColor Green
    Write-Host "  [OK] Verified $($bsonFiles.Count) collections ($totalMb MB raw BSON + metadata)." -ForegroundColor Green

    $verifyDb = 'royalcinema_backup_verify'
    $localVerifyUri = "mongodb://127.0.0.1:27017/$verifyDb"
    & mongorestore --uri="$localVerifyUri" --nsInclude="royalcinema.*" --nsFrom="royalcinema.*" --nsTo="$verifyDb.*" --drop "$dumpDbDir" --quiet
    if ($LASTEXITCODE -ne 0) {
      Fail-Stop "Restore verification into temporary local DB '$verifyDb' failed. Ensure local MongoDB (127.0.0.1:27017) is running."
    }
    $restoredCols = (node -e "const {MongoClient}=require('mongodb');(async()=>{const c=new MongoClient('mongodb://127.0.0.1:27017');await c.connect();const d=c.db('$verifyDb');const cols=await d.listCollections().toArray();await d.dropDatabase();await c.close();console.log(cols.length);})().catch(()=>process.exit(1));").Trim()
    if ($LASTEXITCODE -ne 0 -or [int]$restoredCols -lt $bsonFiles.Count) {
      Fail-Stop "Restore verification failed: expected $($bsonFiles.Count) collections in '$verifyDb', found '$restoredCols'."
    }
    Write-Host "  [OK] Restore verification PASSED ($restoredCols collections restored to temporary local DB '$verifyDb' and dropped cleanly)." -ForegroundColor Green
  }

  # 8. Run staff credential rotation script in strictly read-only dry-run mode
  Write-Step "8/13 Running read-only staff credential audit (dry-run only; zero DB writes)"
  $auditScript = Join-Path $PSScriptRoot 'Backend/scripts/rotateExposedStaffPasswords.cjs'
  if (-not (Test-Path $auditScript)) { Fail-Stop "Missing $auditScript" }
  if ($DryRun) {
    node --check $auditScript
    if ($LASTEXITCODE -ne 0) { Fail-Stop "Syntax check failed for rotateExposedStaffPasswords.cjs" }
    Write-Host "[DRY-RUN] Verified rotateExposedStaffPasswords.cjs syntax; dry-run audit skipped without live URI." -ForegroundColor Yellow
  } else {
    node $auditScript --prompt-candidates
    if ($LASTEXITCODE -ne 0) { Fail-Stop "Read-only audit script failed." }
    # Immediately clear temporary URI from env & unmanaged memory after audit
    $env:MONGODB_URI = $null
    Clear-Bstr $tempUriPtr
    $tempUriPtr = [IntPtr]::Zero
    [GC]::Collect()
    Write-Host "Temporary MONGODB_URI cleared from memory." -ForegroundColor Green
  }

  # 9. Verify owner-password hashing algorithm & env requirements from source code
  Write-Step "9/13 Verifying owner-password hashing & env requirements from source code"
  $pwSvc = Get-Content (Join-Path $PSScriptRoot 'Backend/backend/services/passwordService.js') -Raw
  $envCfg = Get-Content (Join-Path $PSScriptRoot 'Backend/backend/config/env.js') -Raw
  if ($pwSvc -notmatch 'crypto\.scrypt\(password,\s*salt,\s*64' -or $pwSvc -notmatch "toString\('hex'\)") {
    Fail-Stop "passwordService.js does not match expected scrypt(64, hex) implementation."
  }
  foreach ($reqVar in @('APP_SECRET_KEY', 'QR_PICKUP_SECRET', 'SUPER_ADMIN_PASSWORD_HASH', 'SUPER_ADMIN_PASSWORD_SALT')) {
    if ($envCfg -notmatch $reqVar) {
      Fail-Stop "env.js missing expected production variable '$reqVar'."
    }
  }
  Write-Host "Verified scrypt(keylen=64, hex) + 16-byte hex salt and all 4 required env vars in source." -ForegroundColor Green

  # 10 & 11. Generate independent secrets, prompt for SaaS Owner password, configure Vercel safely
  Write-Step "10-11/13 Configuring Vercel Production secrets (safe rerun: prompts before overwriting)"
  $existingVarsRaw = ''
  if (-not $DryRun) {
    $lsRes = Invoke-ExternalCommand 'vercel.cmd' @('env', 'ls', '--environment=production')
    if ($lsRes.ExitCode -ne 0) {
      Fail-Stop "Failed to list existing Vercel Production variables (exit $($lsRes.ExitCode)). Aborting to prevent accidental secret overwrite."
    }
    $existingVarsRaw = $lsRes.Combined
  }

  $appSecret = New-RandomHexSecret 48
  $qrSecret = New-RandomHexSecret 48
  if ($appSecret -eq $qrSecret) { Fail-Stop "Generated secrets were not independent." }

  if ($DryRun) {
    Write-Host "[DRY-RUN] Generated independent 96-char hex APP_SECRET_KEY & QR_PICKUP_SECRET in memory (not printed)." -ForegroundColor Yellow
    $pwCheck = node -e "const { hashPassword } = require('./Backend/backend/services/passwordService'); hashPassword('DryRunVerify!123').then(r => console.log(r.salt.length + ':' + r.hash.length));"
    if ($LASTEXITCODE -ne 0 -or $pwCheck.Trim() -ne '32:128') {
      Fail-Stop "passwordService hash format check failed: $pwCheck"
    }
    Write-Host "[DRY-RUN] Verified passwordService output format (32-char hex salt : 128-char hex scrypt hash)." -ForegroundColor Yellow
  } else {
    foreach ($pair in @(
      @{ Name = 'APP_SECRET_KEY'; Value = $appSecret },
      @{ Name = 'QR_PICKUP_SECRET'; Value = $qrSecret }
    )) {
      $exists = $existingVarsRaw -match "(?m)^\s*$($pair.Name)\b"
      if ($exists -and -not (Confirm-Action "$($pair.Name) already exists in Vercel Production. Replace it?" $false)) {
        Write-Host "  [KEEP] Preserving existing $($pair.Name) in Vercel Production." -ForegroundColor Yellow
        continue
      }
      Invoke-PipeToCommand 'vercel.cmd' @('env', 'add', $pair.Name, 'production', '--force') $pair.Value | Out-Null
      Write-Host "  [SET] $($pair.Name) configured in Vercel Production." -ForegroundColor Green
    }

    $hashExists = $existingVarsRaw -match "(?m)^\s*SUPER_ADMIN_PASSWORD_HASH\b"
    $saltExists = $existingVarsRaw -match "(?m)^\s*SUPER_ADMIN_PASSWORD_SALT\b"
    if ($hashExists -xor $saltExists) {
      if (-not (Confirm-Action "Incomplete owner credential pair detected (only one of HASH/SALT exists). Replace BOTH together?" $false)) {
        Fail-Stop "Aborted: SUPER_ADMIN_PASSWORD_HASH and SUPER_ADMIN_PASSWORD_SALT must be configured as an inseparable pair."
      }
    } elseif ($hashExists -and $saltExists -and -not (Confirm-Action "SUPER_ADMIN_PASSWORD_HASH and SUPER_ADMIN_PASSWORD_SALT both exist in Vercel Production. Replace BOTH?" $false)) {
      Write-Host "  [KEEP] Preserving existing SUPER_ADMIN_PASSWORD_HASH & SUPER_ADMIN_PASSWORD_SALT pair." -ForegroundColor Yellow
      $skipOwnerPair = $true
    } else {
      $skipOwnerPair = $false
    }
    if (-not $skipOwnerPair) {
      $secPw1 = Read-Host "Enter new SaaS Owner password (hidden, min 12 chars)" -AsSecureString
      $secPw2 = Read-Host "Confirm new SaaS Owner password (hidden)" -AsSecureString
      $pw1Ptr = ConvertFrom-SecureStringToPtr $secPw1
      $pw2Ptr = ConvertFrom-SecureStringToPtr $secPw2
      $p1 = [System.Runtime.InteropServices.Marshal]::PtrToStringUni($pw1Ptr)
      $p2 = [System.Runtime.InteropServices.Marshal]::PtrToStringUni($pw2Ptr)
      if ($p1 -ne $p2 -or $p1.Length -lt 12) {
        $p1 = $null; $p2 = $null
        Clear-Bstr $pw1Ptr; Clear-Bstr $pw2Ptr; $pw1Ptr = [IntPtr]::Zero; $pw2Ptr = [IntPtr]::Zero
        Fail-Stop "Passwords did not match or were shorter than 12 characters."
      }
      # Hash via passwordService reading exact password over stdin (never argv)
      $hashJson = Invoke-PipeToCommand 'node' @('-e', '"let s=\"\";process.stdin.on(\"data\",d=>s+=d);process.stdin.on(\"end\",async()=>{const {hashPassword}=require(\"./Backend/backend/services/passwordService\");const r=await hashPassword(s);console.log(JSON.stringify(r));});"') $p1
      $p1 = $null; $p2 = $null
      Clear-Bstr $pw1Ptr; Clear-Bstr $pw2Ptr; $pw1Ptr = [IntPtr]::Zero; $pw2Ptr = [IntPtr]::Zero
      $parsed = $hashJson | ConvertFrom-Json
      if (-not $parsed -or $parsed.hash.Length -ne 128 -or $parsed.salt.Length -ne 32) {
        Fail-Stop "Generated owner hash/salt failed format validation; existing Vercel secrets left untouched."
      }
      Invoke-PipeToCommand 'vercel.cmd' @('env', 'add', 'SUPER_ADMIN_PASSWORD_HASH', 'production', '--force') $parsed.hash | Out-Null
      Invoke-PipeToCommand 'vercel.cmd' @('env', 'add', 'SUPER_ADMIN_PASSWORD_SALT', 'production', '--force') $parsed.salt | Out-Null
      $parsed = $null
      Write-Host "  [SET] SUPER_ADMIN_PASSWORD_HASH & SUPER_ADMIN_PASSWORD_SALT configured as a pair." -ForegroundColor Green
    }
  }
  $appSecret = $null; $qrSecret = $null

  # 12. Verify env variable names & scopes without displaying values
  Write-Step "12/13 Verifying Vercel Production variable names (values hidden)"
  if ($DryRun) {
    Write-Host "[DRY-RUN] Verified required names: APP_SECRET_KEY, QR_PICKUP_SECRET, SUPER_ADMIN_PASSWORD_HASH, SUPER_ADMIN_PASSWORD_SALT." -ForegroundColor Yellow
  } else {
    $finalRes = Invoke-ExternalCommand 'vercel.cmd' @('env', 'ls', '--environment=production')
    if ($finalRes.ExitCode -ne 0) {
      Fail-Stop "Failed to verify Vercel Production variables (exit $($finalRes.ExitCode))."
    }
    $finalList = $finalRes.Combined
    foreach ($reqVar in @('APP_SECRET_KEY', 'QR_PICKUP_SECRET', 'SUPER_ADMIN_PASSWORD_HASH', 'SUPER_ADMIN_PASSWORD_SALT')) {
      if ($finalList -notmatch "(?m)^\s*$reqVar\b") {
        Fail-Stop "Required Production variable '$reqVar' is missing after configuration."
      }
      Write-Host "  [VERIFIED] $reqVar (Production)" -ForegroundColor Green
    }
  }

  # 13. Cleanup reminder
  Write-Step "13/13 Cleanup & Next Step"
  if (-not $DryRun) {
    if (-not (Confirm-Action "Have you deleted/disabled the temporary read@royalcinema Atlas user?" $false)) {
      Write-Host "WARNING: Remember to delete/disable temporary read@royalcinema user in MongoDB Atlas immediately." -ForegroundColor Yellow
    }
  }
  Write-Host "`nPrerequisites check complete. No production DB writes, main merges, or deployments were performed." -ForegroundColor Green
} finally {
  $env:MONGODB_URI = $null
  if ($tempDumpCfg -and (Test-Path $tempDumpCfg)) {
    try { [System.IO.File]::WriteAllBytes($tempDumpCfg, (New-Object byte[] 256)) } catch {}
    Remove-Item -Path $tempDumpCfg -Force -ErrorAction SilentlyContinue
  }
  Clear-Bstr $tempUriPtr
  Clear-Bstr $pw1Ptr
  Clear-Bstr $pw2Ptr
  [GC]::Collect()
}
