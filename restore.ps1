$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Restore-ViewerLibrary([string]$Name,[string]$Version,[string]$Digest) {
    $root = Join-Path $PSScriptRoot "vendor\$Name"
    New-Item -ItemType Directory -Path $root -Force | Out-Null
    if ($Name -eq 'webview') {
        $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$Version/microsoft.web.webview2.$Version.nupkg"
        $archive = Join-Path $root 'pkg.zip'
        $options = @()
    } else {
        $prefix=if($Name -in 'vector-tile','point-geometry'){'@mapbox/'}else{''}
        $url = "https://registry.npmjs.org/$prefix$Name/-/$Name-$Version.tgz"
        $archive = Join-Path $root 'pkg.tgz'
        $options = @('--strip-components','1')
    }
    if (!(Test-Path -LiteralPath $archive)) {
        curl.exe -fsSL --retry 2 $url -o $archive
        if ($LASTEXITCODE) { throw "Download failed for $Name" }
    }
    if ((Get-FileHash -LiteralPath $archive).Hash -ne $Digest) { throw "Unexpected hash for $Name" }
    tar.exe -xf $archive -C $root @options
    if ($LASTEXITCODE) { throw "Extraction failed for $Name" }
}
Restore-ViewerLibrary fflate 0.8.3 38C2CD824402407B43153C782274AEC2EA83EA688E4AA0B743C5F2C305857D92
Restore-ViewerLibrary leaflet 1.9.4 84C65A256E50657896F54C33BD857B6849EBE94C817803BE818BF32A3DDE0B77
Restore-ViewerLibrary lucide 0.468.0 CAB2924552D273DA12DE0BEAB51D81EF2E2D397B0AC0EEF010EAA02FD4AE5764
Restore-ViewerLibrary playwright-core 1.56.1 FA648E5442796D4160C68DCFC3914ED5224F147852264993E6376E29F0228238
Restore-ViewerLibrary webview 1.0.3537.50 5EA526BBD728ADDA0DA4D31219267E96460494A427E4894C4E09D9F320F4B9AA
Restore-ViewerLibrary pbf 3.2.1 8E4A1F324F4ABF96CA22BC1F8AACC7BD3DE3F827108F7ED9C1FF4182F2A977D5
Restore-ViewerLibrary vector-tile 1.3.1 C302D0529DF2189E82EDF0E1EF50BE6786DD3AF6CC19E2873E80D74325416BAC
Restore-ViewerLibrary point-geometry 0.1.0 C41636A57118B2CB611DFBC87580388F179DBAA7CA5677F92C10C0FC38473755
Restore-ViewerLibrary ieee754 1.2.1 8EF14B9B397E339DB89DB97881FB714F49319D8F0EB1275901F45567B28F9DAC
Restore-ViewerLibrary earcut 2.2.4 6DB1957D339D2DB7187C55B14CBB0E3FE2BC78F0458CFB947F7E62113CB8D6CB
Restore-ViewerLibrary geotiff 3.0.5 9B3628C4FD2357CDDEF76A511FC4DF3C054AD3A2A9393A0D79797A052F888355
npm ci --ignore-scripts --no-audit --no-fund
if ($LASTEXITCODE) { throw 'Unable to restore the GeoParquet reader' }
