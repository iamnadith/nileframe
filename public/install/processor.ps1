param([Parameter(Mandatory=$true)][string]$PanelUrl, [Parameter(Mandatory=$true)][string]$Code, [Parameter(Mandatory=$true)][Guid]$Instance)
$ErrorActionPreference='Stop'
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
$principal=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Open PowerShell as Administrator, then run the setup command again.' }
$origin=[Uri]$PanelUrl
if ($origin.Scheme -ne 'https' -or $origin.UserInfo -or $origin.AbsolutePath -ne '/' -or $origin.Query -or $origin.Fragment) { throw 'Use the HTTPS Panel URL.' }
if ($Code -notmatch '^[A-Za-z0-9_-]{43}$') { throw 'Invalid setup code.' }
if ([Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne [Runtime.InteropServices.Architecture]::X64) { throw 'This installer requires Windows x64.' }
$cache=Join-Path $env:ProgramFiles 'Nileframe\Runtime'
New-Item -ItemType Directory -Path $cache -Force | Out-Null
$sums=(Invoke-WebRequest -UseBasicParsing -Uri 'https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt').Content
$line=($sums -split "`n" | Where-Object { $_ -match '^[a-fA-F0-9]{64}\s+node-v22\.\d+\.\d+-win-x64\.zip\s*$' } | Select-Object -First 1).Trim()
if (-not $line) { throw 'Could not find the Node.js LTS runtime.' }
$parts=$line -split '\s+'
$expected=$parts[0].ToLowerInvariant()
$archive=$parts[1]
$version=($archive -split '-')[1]
$folder=Join-Path $cache ($archive -replace '\.zip$','')
$node=Join-Path $folder 'node.exe'
if (-not (Test-Path -LiteralPath $node)) {
  $stage=Join-Path $cache ('.download-'+[Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $stage | Out-Null
  try {
    $zip=Join-Path $stage 'node.zip'
    Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/$version/$archive" -OutFile $zip
    if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected) { throw 'Node.js integrity check failed.' }
    Expand-Archive -LiteralPath $zip -DestinationPath $stage
    $extracted=Join-Path $stage ($archive -replace '\.zip$','')
    if (-not (Test-Path -LiteralPath $node)) { Move-Item -LiteralPath $extracted -Destination $folder }
  } finally {
    $resolvedStage=[IO.Path]::GetFullPath($stage)
    $resolvedCache=[IO.Path]::GetFullPath($cache)+[IO.Path]::DirectorySeparatorChar
    if (-not $resolvedStage.StartsWith($resolvedCache,[StringComparison]::OrdinalIgnoreCase)) { throw 'Unsafe temporary path.' }
    Remove-Item -LiteralPath $resolvedStage -Recurse -Force
  }
}
$env:PATH=$folder+';'+$env:PATH
$bootstrap=Join-Path ([IO.Path]::GetTempPath()) ('processor-bootstrap-'+[Guid]::NewGuid().ToString('N')+'.mjs')
try {
  Invoke-WebRequest -UseBasicParsing -Uri ($origin.GetLeftPart([UriPartial]::Authority)+'/install/processor-bootstrap.mjs') -OutFile $bootstrap
  & $node $bootstrap --panel ($origin.GetLeftPart([UriPartial]::Authority)) --code $Code --instance $Instance.ToString()
  if ($LASTEXITCODE -ne 0) { throw 'Processor setup did not complete. Retry the command or generate a new one if it expired.' }
} finally { Remove-Item -LiteralPath $bootstrap -Force -ErrorAction SilentlyContinue }
