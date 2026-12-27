param([switch]$TestBuild)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
node bundle.cjs
if ($LASTEXITCODE) { throw 'Bundle failed' }
Add-Type -AssemblyName System.Drawing
$bitmap = [Drawing.Bitmap]::new(64,64)
$g = [Drawing.Graphics]::FromImage($bitmap)
$g.SmoothingMode = 'AntiAlias'
$blue = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(33,101,237))
$g.FillRectangle($blue,2,16,60,32)
$g.FillRectangle($blue,16,2,32,60)
foreach ($x in 2,34) { foreach ($y in 2,34) { $g.FillEllipse($blue,$x,$y,28,28) } }
$g.FillPolygon([Drawing.Brushes]::White,[Drawing.Point[]]@([Drawing.Point]::new(11,30),[Drawing.Point]::new(53,11),[Drawing.Point]::new(34,53),[Drawing.Point]::new(30,34)))
$icon = [Drawing.Icon]::FromHandle($bitmap.GetHicon())
$stream = [IO.File]::Create((Join-Path $PSScriptRoot 'build\icon.ico'))
$icon.Save($stream)
$stream.Dispose()
$icon.Dispose()
$blue.Dispose()
$g.Dispose()
$bitmap.Dispose()
$lib = 'vendor\webview\lib\net462'
$flags = @('/nologo','/optimize+','/codepage:65001','/target:winexe','/platform:x64','/win32manifest:src\app.manifest','/win32icon:build\icon.ico','/resource:build\desktop.html,index.html','/resource:build\runtime.js,runtime.js','/resource:vendor\webview\runtimes\win-x64\native\WebView2Loader.dll,WebView2Loader.dll')
foreach ($dll in 'Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll') {
  $flags += "/reference:$lib\$dll","/resource:$lib\$dll,$dll"
}
if ($TestBuild) { $flags += '/define:TEST','/out:build\test.exe' }
else { $flags += '/out:KMZViewer-1.34.exe' }
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" @flags src\Desktop.cs
if ($LASTEXITCODE) { throw 'Compilation failed' }
