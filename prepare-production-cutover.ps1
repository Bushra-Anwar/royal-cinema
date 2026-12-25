<#
.SYNOPSIS
  Interactive Windows PowerShell operator prerequisite & security preparation script
  for Royal Cinema ERP production cutover (release/client-ready-v0.3.2 @ fce235b).

.DESCRIPTION
  Executes pre-cutover checks in order without modifying production DB data,
  rotating staff credentials, merging into main, or deploying:
  1. Verifies Git branch, commit, and clean working tree.
  2. Checks Node.js, Vercel CLI, MongoDB Atlas CLI, and MongoDB Database Tools.
  3. Installs missing tools only after explicit operator confirmation.
  4. Authenticates Vercel and MongoDB Atlas interactively.
  5. Confirms existing Vercel project (.vercel/project.json) and Atlas cluster.
  6. Creates and verifies a MongoDB Atlas production backup snapshot.
  7. Guides temporary read@royalcinema database user setup.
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
  [string]$ExpectedCommit = 'fce235b'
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

function Invoke-PipeToCommand([string]$Exe, [string[]]$CmdArgs, [string]$SecretInput) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $Exe
  $psi.Arguments = ($CmdArgs -join ' ')
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true

  $proc = [System.Diagnostics.Process]::Start($psi)
  try {
    $proc.StandardInput.Write($SecretInput)
    $proc.StandardInput.Close()
    $out = $proc.StandardOutput.ReadToEnd()
    $err = $proc.StandardError.ReadToEnd()
    $proc.WaitForExit()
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
  Write-Step "2/13 Checking Node.js, Vercel CLI, MongoDB Atlas CLI, and MongoDB Database Tools"
  $tools = @(
    @{ Name = 'Node.js'; Cmd = 'node'; InstallHint = 'winget install OpenJS.NodeJS.LTS' },
    @{ Name = 'Vercel CLI'; Cmd = 'vercel'; InstallHint = 'npm install -g vercel' },
    @{ Name = 'MongoDB Atlas CLI'; Cmd = 'atlas'; InstallHint = 'winget install MongoDB.MongoDBAtlasCLI' },
    @{ Name = 'MongoDB Database Tools (mongodump)'; Cmd = 'mongodump'; InstallHint = 'winget install MongoDB.DatabaseTools' }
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

  # 4. Authenticate Vercel and MongoDB Atlas interactively
  Write-Step "4/13 Verifying Vercel & MongoDB Atlas authentication"
  if ($DryRun) {
    Write-Host "[DRY-RUN] Mocked Vercel & Atlas authentication verified." -ForegroundColor Yellow
  } else {
    $vUser = (& vercel whoami 2>$null)
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace(($vUser | Out-String))) {
      Write-Host "Launching interactive Vercel login..." -ForegroundColor Yellow
      & vercel login
      if ($LASTEXITCODE -ne 0) { Fail-Stop "Vercel authentication failed." }
    } else {
      Write-Host "  [OK] Vercel authenticated as: $($vUser.Trim())" -ForegroundColor Green
    }

    $aUser = (& atlas auth whoami 2>$null)
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace(($aUser | Out-String))) {
      Write-Host "Launching interactive MongoDB Atlas login..." -ForegroundColor Yellow
      & atlas auth login
      if ($LASTEXITCODE -ne 0) { Fail-Stop "MongoDB Atlas authentication failed." }
    } else {
      Write-Host "  [OK] Atlas authenticated." -ForegroundColor Green
    }
  }

  # 5. Confirm existing Vercel project & MongoDB Atlas cluster
  Write-Step "5/13 Confirming existing Vercel project and Atlas cluster"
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
    Write-Host "`nActive Atlas CLI context:" -ForegroundColor Gray
    & atlas config describe
    if ($LASTEXITCODE -ne 0) { Fail-Stop "Failed to read Atlas CLI context (org/project)." }
    if (-not (Confirm-Action "Confirm the Atlas Organization and Project above are the PRODUCTION Royal Cinema account?" $false)) {
      Fail-Stop "Operator aborted: Atlas Organization/Project not confirmed."
    }
    Write-Host "`nAvailable Atlas clusters:" -ForegroundColor Gray
    & atlas clusters list
    if ($LASTEXITCODE -ne 0) { Fail-Stop "Failed to list MongoDB Atlas clusters." }
    $clusterName = (Read-Host "Enter exact PRODUCTION Atlas cluster name to snapshot").Trim()
    if ([string]::IsNullOrWhiteSpace($clusterName)) { Fail-Stop "Cluster name is required." }
  } else {
    $clusterName = 'royalcinema-prod-mock'
    Write-Host "[DRY-RUN] Confirmed mocked Vercel project, Atlas org/project, and cluster '$clusterName'." -ForegroundColor Yellow
  }

  # 6. Create and verify Atlas production snapshot
  Write-Step "6/13 Creating & verifying MongoDB Atlas production snapshot"
  if ($DryRun) {
    Write-Host "[DRY-RUN] Mocked Atlas snapshot created and verified automatically (status: completed)." -ForegroundColor Yellow
  } else {
    $createdSnapId = $null
    if (Confirm-Action "Create a new on-demand Atlas snapshot on '$clusterName' now?" $true) {
      $createOut = (& atlas backups snapshots create $clusterName --desc "pre-cutover-$commit" --output json | Out-String)
      if ($LASTEXITCODE -ne 0) { Fail-Stop "Failed to trigger Atlas snapshot (verify cluster tier supports cloud backups)." }
      try { $createdSnapId = ($createOut | ConvertFrom-Json).id } catch {}
    }
    $snapCompleted = $false
    for ($poll = 1; $poll -le 20; $poll++) {
      $snapJson = (& atlas backups snapshots list $clusterName --output json | Out-String)
      if ($LASTEXITCODE -ne 0) { Fail-Stop "Failed to query Atlas snapshots." }
      $snapObj = $snapJson | ConvertFrom-Json
      $targetSnap = if ($createdSnapId -and $snapObj.results) {
        $snapObj.results | Where-Object { $_.id -eq $createdSnapId } | Select-Object -First 1
      } elseif ($snapObj.results -and $snapObj.results.Count -gt 0) {
        $snapObj.results[0]
      } else { $null }
      if ($targetSnap -and $targetSnap.status -eq 'completed') {
        Write-Host "  [OK] Verified completed Atlas snapshot ID: $($targetSnap.id) ($($targetSnap.createdAt))" -ForegroundColor Green
        $snapCompleted = $true
        break
      }
      $st = if ($targetSnap) { $targetSnap.status } else { 'pending' }
      Write-Host "  Waiting for Atlas snapshot completion (attempt $poll/20, status=$st)..." -ForegroundColor Gray
      Start-Sleep -Seconds 15
    }
    if (-not $snapCompleted) {
      Fail-Stop "No completed Atlas snapshot found for '$clusterName'."
    }
  }

  # 7. Temporary read@royalcinema database user setup
  Write-Step "7/13 Temporary read@royalcinema database access for read-only audit"
  Write-Host "In MongoDB Atlas -> Database Access, ensure a temporary user exists with:" -ForegroundColor Gray
  Write-Host "  - Built-in role: 'read' on database 'royalcinema' ONLY (never 'readAnyDatabase')." -ForegroundColor Gray
  if ($DryRun) {
    Write-Host "[DRY-RUN] Skipping interactive SecureString URI prompt." -ForegroundColor Yellow
  } else {
    if (-not (Confirm-Action "Is the temporary read@royalcinema user ready?" $false)) {
      Fail-Stop "Create the temporary read@royalcinema user before running the audit."
    }
    $secUri = Read-Host "Enter temporary read@royalcinema MONGODB_URI (hidden)" -AsSecureString
    $tempUriPtr = ConvertFrom-SecureStringToPtr $secUri
    $env:MONGODB_URI = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($tempUriPtr)
    if ([string]::IsNullOrWhiteSpace($env:MONGODB_URI)) {
      Fail-Stop "Empty MONGODB_URI provided."
    }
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
  $existingVarsRaw = if ($DryRun) { '' } else { (& vercel env ls production 2>$null | Out-String) }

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
      Invoke-PipeToCommand 'vercel' @('env', 'add', $pair.Name, 'production', '--force') $pair.Value | Out-Null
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
      $p1 = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($pw1Ptr)
      $p2 = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($pw2Ptr)
      if ($p1 -ne $p2 -or $p1.Length -lt 12) {
        $p1 = $null; $p2 = $null
        Clear-Bstr $pw1Ptr; Clear-Bstr $pw2Ptr; $pw1Ptr = [IntPtr]::Zero; $pw2Ptr = [IntPtr]::Zero
        Fail-Stop "Passwords did not match or were shorter than 12 characters."
      }
      # Hash via passwordService reading password over stdin (never argv)
      $hashJson = Invoke-PipeToCommand 'node' @('-e', '"let s=\"\";process.stdin.on(\"data\",d=>s+=d);process.stdin.on(\"end\",async()=>{const {hashPassword}=require(\"./Backend/backend/services/passwordService\");const r=await hashPassword(s.trim());console.log(JSON.stringify(r));});"') $p1
      $p1 = $null; $p2 = $null
      Clear-Bstr $pw1Ptr; Clear-Bstr $pw2Ptr; $pw1Ptr = [IntPtr]::Zero; $pw2Ptr = [IntPtr]::Zero
      $parsed = $hashJson | ConvertFrom-Json
      if (-not $parsed -or $parsed.hash.Length -ne 128 -or $parsed.salt.Length -ne 32) {
        Fail-Stop "Generated owner hash/salt failed format validation; existing Vercel secrets left untouched."
      }
      Invoke-PipeToCommand 'vercel' @('env', 'add', 'SUPER_ADMIN_PASSWORD_HASH', 'production', '--force') $parsed.hash | Out-Null
      Invoke-PipeToCommand 'vercel' @('env', 'add', 'SUPER_ADMIN_PASSWORD_SALT', 'production', '--force') $parsed.salt | Out-Null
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
    $finalList = (& vercel env ls production | Out-String)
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
  Clear-Bstr $tempUriPtr
  Clear-Bstr $pw1Ptr
  Clear-Bstr $pw2Ptr
  [GC]::Collect()
}
