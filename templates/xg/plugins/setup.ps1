# Adds this folder to FL Studio's plugin search paths (HKCU, no admin rights). Run by "1 Setup.bat".
param([string]$Key='HKCU:\Software\Image-Line\Shared\Plugin search paths\List')
$ErrorActionPreference='Stop'; $dir=$PSScriptRoot.TrimEnd('\')+'\'
function Stop-Setup($m){ Write-Host "`n$m" -ForegroundColor Yellow; exit 1 }
if(Get-Process FL64,FL -ErrorAction SilentlyContinue){ Stop-Setup 'FL Studio is open. Save your work, close it, and run this again.' }
foreach($f in 'syxg50_sysex.dll','xg_panel.dll','xg-setup.txt'){ if(-not (Test-Path -LiteralPath ($dir+$f))){ Stop-Setup "$f is missing. Unzip the whole kit first, then run the Setup in the unzipped folder." } }
$syn=$dir+'syxg50.dll'; $up=(Split-Path $dir.TrimEnd('\'))+'\syxg50.dll'
if(-not (Test-Path -LiteralPath $syn) -and (Test-Path -LiteralPath $up)){ Copy-Item -LiteralPath $up -Destination $syn }
if(-not (Test-Path -LiteralPath $syn)){ Stop-Setup "Yamaha's synth is not here yet.`nDownload S-YXG50 Portable VSTi from https://veg.by/en/projects/syxg50/`nand put its syxg50.dll in this folder:`n  $dir`nThen run this again." }
if((Get-Item -LiteralPath $syn).Length -lt 1MB){ Stop-Setup "$syn looks too small to be the real synth. Please copy it again." }
if(-not (Test-Path -LiteralPath $Key)){ Stop-Setup "FL Studio's plugin folder list was not found. Start FL Studio once, close it, and run this again.`nOr add this folder yourself in Options > Manage plugins:`n  $dir" }
$n=[int](Get-ItemProperty -LiteralPath $Key).Count; $have=$null; $others=@()
for($i=0;$i -lt $n;$i++){ if(-not (Test-Path -LiteralPath "$Key\$i")){continue}; $p=(Get-ItemProperty -LiteralPath "$Key\$i").path; if(-not $p){continue}
  if($p.TrimEnd('\') -eq $dir.TrimEnd('\')){$have=$i} elseif((Test-Path -LiteralPath ($p.TrimEnd('\')+'\syxg50_sysex.dll') -ErrorAction SilentlyContinue)){$others+=$p} }
if($others){ Write-Host "`nNote: another copy of the kit is already in FL Studio's list, and FL may use that one:" -ForegroundColor Yellow; $others | ForEach-Object { "  $_" } }
if($null -ne $have){ Write-Host "`nThis folder is already in FL Studio's list." }
else{
  $null=New-Item -Path "$Key\$n"
  Set-ItemProperty -LiteralPath "$Key\$n" -Name path -Value $dir -Type String
  foreach($v in @{custom=1;plugclass=0;selected=1}.GetEnumerator()){ Set-ItemProperty -LiteralPath "$Key\$n" -Name $v.Key -Value $v.Value -Type DWord }
  Set-ItemProperty -LiteralPath $Key -Name Count -Value ($n+1) -Type DWord
  Write-Host "`nAdded to FL Studio's plugin folders:`n  $dir" -ForegroundColor Green
}
Write-Host "`nNow, once:`n  1. Start FL Studio and open Options > Manage plugins.`n  2. Click Find installed plugins and wait for it to finish.`n  3. Open 'project.flp'."
