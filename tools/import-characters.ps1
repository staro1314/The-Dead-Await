$ErrorActionPreference = 'Stop'
$base = 'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master'
$dest = Join-Path $PSScriptRoot '../public/assets/humans'
New-Item -ItemType Directory -Force $dest | Out-Null
foreach ($id in @('Female_Adult_01','Female_Adult_03','Male_Adult_01','Male_Adult_07')) {
  $dir = Join-Path $dest $id
  New-Item -ItemType Directory -Force $dir | Out-Null
  $url = "$base/Assets/Avatars/Adults/$id"
  if (-not (Test-Path -LiteralPath "$dir/$id.fbx")) { Invoke-WebRequest "$url/Export/$id.fbx" -OutFile "$dir/$id.fbx" }
  $html = (Invoke-WebRequest "https://github.com/microsoft/Microsoft-Rocketbox/tree/master/Assets/Avatars/Adults/$id/Textures").Content
  $files = [regex]::Matches($html,'"name":"([^"]+\.tga)"') | ForEach-Object {$_.Groups[1].Value} | Select-Object -Unique
  foreach ($f in $files) {
    if ($f -notmatch '(body|head|opacity)_(color|normal)\.tga$') { continue }
    $png = [IO.Path]::ChangeExtension($f,'.png')
    if (Test-Path -LiteralPath "$dir/$png") { continue }
    $tmp = Join-Path $dir $f
    Invoke-WebRequest "$url/Textures/$f" -OutFile $tmp
    python -c 'from PIL import Image; import sys; im=Image.open(sys.argv[1]); im.thumbnail((1024,1024)); im.save(sys.argv[2])' $tmp "$dir/$png"
    Remove-Item -LiteralPath $tmp
  }
  Write-Output "Prepared $id"
}
$anim = Join-Path $dest 'animations'; New-Item -ItemType Directory -Force $anim | Out-Null
foreach ($sex in @('f','m')) {
  foreach ($pair in @(@('idle_breathe_01','static'),@('walk_neutral_01','xy'),@('run_neutral_01','xy'),@('sit_chair_idle_neutral_01','static'))) {
    $name = $sex + '_' + $pair[0] + '.max.fbx'
    $file = Join-Path $anim $name
    if (-not (Test-Path -LiteralPath $file)) { Invoke-WebRequest "$base/Assets/Animations/all_animations_max_motextr_$($pair[1])/$name" -OutFile $file }
  }
}
Invoke-WebRequest "$base/LICENSE.md" -OutFile "$dest/LICENSE.txt"
