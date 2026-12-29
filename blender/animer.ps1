# Régénère les personnages animés (public/models/*.glb) à partir des modèles d'origine.
# Utilisation, depuis le dossier du projet :
#   powershell -ExecutionPolicy Bypass -File blender\animer.ps1            (tous les personnages)
#   powershell -ExecutionPolicy Bypass -File blender\animer.ps1 hugues     (un seul)
# Ajoute -Planches pour obtenir aussi des images de contrôle dans blender\rendus\.

param([string[]]$Personnages = @('hugues', 'arthur', 'gaspouille', 'victor', 'julien', 'mael'), [switch]$Planches)

$racine = Split-Path $PSScriptRoot -Parent
# Fichiers d'origine (jamais modifiés : on en fait une copie de travail)
$sources = @{ hugues = 'Hugues3D.glb'; arthur = 'Arthur3D.jpeg'; gaspouille = 'Gaspouille3D.jpeg'
              victor = 'Victor3D.glb'; julien = 'Julien3D.glb'; mael = 'Mael3D.glb' }

# Blender : version installée normalement, ou version du Microsoft Store (lanceur)
$blender = (Get-Command blender -ErrorAction SilentlyContinue).Source
if (-not $blender) { $blender = "$env:LOCALAPPDATA\Microsoft\WindowsApps\blender-launcher.exe" }
if (-not (Test-Path $blender)) { throw "Blender introuvable." }

$travail = Join-Path $env:TEMP 'escarpouche-blender'
New-Item -ItemType Directory -Force $travail | Out-Null
$rendus = Join-Path $PSScriptRoot 'rendus'
if ($Planches) { New-Item -ItemType Directory -Force $rendus | Out-Null }

foreach ($nom in $Personnages) {
  $copie = Join-Path $travail "$nom.glb"                     # les .jpeg sont en réalité des .glb
  Copy-Item (Join-Path $racine $sources[$nom]) $copie -Force
  $articulations = [IO.Path]::ChangeExtension((Join-Path $racine $sources[$nom]), 'json')   # Victor, Julien et Mael
  if (Test-Path $articulations) { Copy-Item $articulations (Join-Path $travail "$nom.json") -Force }
  $sortie = Join-Path $racine "public\models\$nom.glb"
  $journal = Join-Path $travail "$nom.log"
  Remove-Item $journal -ErrorAction SilentlyContinue
  $args = @('-b', '--factory-startup', '--python', "`"$PSScriptRoot\animer_personnages.py`"", '--', "`"$copie`"", "`"$sortie`"", "`"$journal`"")
  if ($Planches) { $args += "`"$rendus`"" }
  Write-Host "== $nom"
  Start-Process -FilePath $blender -ArgumentList $args -WindowStyle Hidden | Out-Null
  # Le lanceur du Store rend la main tout de suite : on attend la fin du journal
  for ($i = 0; $i -lt 300; $i++) {
    Start-Sleep 1
    if ((Test-Path $journal) -and ((Get-Content $journal -Raw) -match 'FIN')) { break }
  }
  Get-Content $journal -Encoding UTF8
}
