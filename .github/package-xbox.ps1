param([Parameter(Mandatory)][string]$Version)

$ErrorActionPreference = 'Stop'
$output = Join-Path $env:RUNNER_TEMP 'uwp-output'
$packages = @(Get-ChildItem $output -Recurse -File -Include *.appx,*.msix |
    Where-Object { $_.FullName -notmatch '[\\/]Dependencies[\\/]' })
if ($packages.Count -ne 1) { throw "Esperado um pacote principal, encontrados $($packages.Count)." }

$sdk = "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.0.22621.0\x64"
$signTool = Join-Path $sdk 'signtool.exe'
$makeAppx = Join-Path $sdk 'makeappx.exe'
$unpacked = Join-Path $env:RUNNER_TEMP 'uwp-unpacked'
$stage = Join-Path $env:RUNNER_TEMP 'Bloom-Xbox'
$null = New-Item -ItemType Directory -Path "$stage/Dependencies/x64" -Force
$package = $packages[0]
$certificate = New-SelfSignedCertificate -Type Custom -Subject 'CN=RetroHub' `
    -KeyUsage DigitalSignature -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}') `
    -CertStoreLocation 'Cert:\CurrentUser\My' -HashAlgorithm SHA256 -NotAfter (Get-Date).AddYears(3)
try {
    $cer = "$stage/Bloom.cer"
    $null = Export-Certificate -Cert $certificate -FilePath $cer
    $null = Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\LocalMachine\Root'
    & $signTool sign /fd SHA256 /sha1 $certificate.Thumbprint $package.FullName
    if ($LASTEXITCODE -ne 0) { throw 'Falha na assinatura do pacote.' }

    & $signTool verify /pa /v $package.FullName
    if ($LASTEXITCODE -ne 0) { throw 'A assinatura do pacote não passou na verificação.' }
} finally {
    Remove-Item "Cert:\LocalMachine\Root\$($certificate.Thumbprint)" -ErrorAction SilentlyContinue
    Remove-Item "Cert:\CurrentUser\My\$($certificate.Thumbprint)" -DeleteKey -ErrorAction SilentlyContinue
}

& $makeAppx unpack /p $package.FullName /d $unpacked
if ($LASTEXITCODE -ne 0) { throw 'MakeAppx não conseguiu validar e extrair o pacote.' }

[xml]$manifest = Get-Content "$unpacked/AppxManifest.xml" -Raw
$identity = $manifest.Package.Identity
if ($identity.Name -cne 'dev.pedrohper.retrohub' -or $identity.Publisher -cne 'CN=RetroHub' -or
    $identity.Version -ne $Version -or $identity.ProcessorArchitecture -ne 'x64') {
    throw 'A identidade, versão ou arquitetura do manifesto final diverge da configuração.'
}
$family = $manifest.Package.Dependencies.TargetDeviceFamily
if ($family.Name -ne 'Windows.Universal' -or $family.MinVersion -ne '10.0.19041.0') {
    throw 'A família e a versão mínima do Windows não correspondem ao projeto.'
}

$protocols = @($manifest.SelectNodes("//*[local-name()='Protocol']") | ForEach-Object { $_.Name })
$capabilities = @($manifest.SelectNodes("//*[local-name()='Capability']") | ForEach-Object { $_.Name })
$types = @($manifest.SelectNodes("//*[local-name()='FileType']") | ForEach-Object { $_.InnerText } | Sort-Object)
$expectedTypes = '.7z,.bin,.cdi,.cfg,.chd,.ciso,.cso,.cue,.fds,.gb,.gba,.gbc,.gcm,.gcz,.gdi,.gen,.iso,.jpg,.json,.m3u,.md,.n64,.nds,.nes,.part,.pbp,.png,.raw,.rvz,.sfc,.sgb,.smc,.smd,.sms,.srm,.unf,.unif,.v64,.wad,.wav,.wbfs,.webp,.xml,.z64,.zip' -split ',' | Sort-Object
if (($protocols -join ',') -cne 'retrohub' -or (($capabilities | Sort-Object) -join ',') -cne 'internetClient,packageQuery,privateNetworkClientServer,removableStorage' -or
    ($types -join ',') -cne ($expectedTypes -join ',')) {
    throw 'Os protocolos, recursos ou extensões declarados no manifesto diferem da configuração.'
}

foreach ($required in @('AppxSignature.p7x','RetroHub.Xbox.exe','Web/index.html','Web/app.js','Web/plus.js','Web/launch.js','Web/pad.js','Web/memories.js','Web/nativos.js', 'Web/lojas.js', 'Web/store.js', 'Web/guide.js','Web/favorites.js','Web/library.js','Web/score.js','Web/app.css','Web/party.svg')) {
    if (!(Test-Path "$unpacked/$required" -PathType Leaf)) { throw "Arquivo ausente do pacote: $required" }
}
foreach ($cue in @('move','open','back','star','tab')) {
    $sound = "Web/$cue.wav"
    $expected = (Get-FileHash "src/RetroHub.Xbox/$sound").Hash
    if ((Get-FileHash "$unpacked/$sound").Hash -ne $expected) { throw "Som divergente no pacote: $sound" }
}
if (Get-ChildItem $unpacked -Recurse -File -Include *.pfx,*.snk) { throw 'Chave privada encontrada no pacote.' }

$frameworks = @($manifest.Package.Dependencies.PackageDependency)
if (!($frameworks.Name -match '^Microsoft\.NET\.Native\.Runtime\.')) {
    throw 'A dependência .NET Native esperada não está no manifesto.'
}
$dependencies = @(Get-ChildItem "$($package.DirectoryName)/Dependencies/x64/*" -File -Include *.appx,*.msix)
$dependencyIdentities = foreach ($file in $dependencies) {
    $archive = [IO.Compression.ZipFile]::OpenRead($file.FullName)
    try {
        $reader = [IO.StreamReader]::new($archive.GetEntry('AppxManifest.xml').Open())
        try {
            [xml]$dependencyManifest = $reader.ReadToEnd()
            $id = $dependencyManifest.Package.Identity
            if ($id.ProcessorArchitecture -notin @('x64','neutral')) {
                throw "Arquitetura inesperada da dependência $($file.Name)."
            }
            $id
        } finally { $reader.Dispose() }
    } finally { $archive.Dispose() }
}
foreach ($framework in $frameworks) {
    if (!($dependencyIdentities | Where-Object {
        $_.Name -eq $framework.Name -and $_.Publisher -eq $framework.Publisher -and
        [version]$_.Version -ge [version]$framework.MinVersion
    })) { throw "Dependência ausente: $($framework.Name)." }
}

Copy-Item $package.FullName "$stage/Bloom-Xbox-${Version}-x64$($package.Extension)"
$dependencies | Copy-Item -Destination "$stage/Dependencies/x64"
Copy-Item .github/LEIA-ME.txt $stage
Write-Host "Manifesto validado: $($identity.Name) $($identity.Version) $($identity.ProcessorArchitecture)"
Write-Host "Protocolo: $protocols. Capacidade: $capabilities. Extensões: $($types -join ', ')."
Get-ChildItem $stage -Recurse -File | ForEach-Object { Write-Host "$($_.Name) ($($_.Length) bytes)" }
Compress-Archive -Path "$stage/*" -DestinationPath "$env:RUNNER_TEMP/Bloom-Xbox-$Version.zip"
