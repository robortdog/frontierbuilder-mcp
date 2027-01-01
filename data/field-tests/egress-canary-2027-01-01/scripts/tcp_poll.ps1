param([int]$RootPid, [string]$OutFile, [string]$StopFile)
$seen = @{}
$known = @{}
while (-not (Test-Path $StopFile)) {
  $t0 = Get-Date
  $procs = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CreationDate
  $kids = @{}; foreach ($p in $procs) { $k=[int]$p.ParentProcessId; if (-not $kids.ContainsKey($k)) { $kids[$k] = New-Object System.Collections.ArrayList }; [void]$kids[$k].Add($p) }
  $tree = @{}; $q = New-Object System.Collections.Queue; $q.Enqueue($RootPid); foreach ($kp in @($known.Keys)) { $q.Enqueue($kp) }
  $names = @{}; foreach ($p in $procs) { $names[[int]$p.ProcessId] = $p.Name }
  while ($q.Count -gt 0) { $x = $q.Dequeue(); if ($tree.ContainsKey($x)) { continue }; if (-not $names.ContainsKey($x)) { continue }; $tree[$x] = $names[$x]; if ($kids.ContainsKey($x)) { foreach ($c in $kids[$x]) { if ($c.ProcessId -ne $x) { $q.Enqueue([int]$c.ProcessId) } } } }
  foreach ($tk in @($tree.Keys)) { if ($names.ContainsKey($tk)) { $known[$tk]=1 } }
  $pids = @($tree.Keys | Where-Object { $names.ContainsKey($_) })
  $conns = @(Get-NetTCPConnection -OwningProcess $pids -ErrorAction SilentlyContinue)
  $udp = @(Get-NetUDPEndpoint -OwningProcess $pids -ErrorAction SilentlyContinue)
  $ts = [double](Get-Date -UFormat %s)
  foreach ($c in $conns) {
    if ($c.RemoteAddress -in @('0.0.0.0','::')) { continue }
    $key = "$($c.OwningProcess)|$($c.LocalPort)|$($c.RemoteAddress)|$($c.RemotePort)"
    $rec = @{ t=$ts; pid=$c.OwningProcess; name=$tree[[int]$c.OwningProcess]; laddr=$c.LocalAddress; lport=$c.LocalPort; raddr=$c.RemoteAddress; rport=$c.RemotePort; state="$($c.State)"; first=(-not $seen.ContainsKey($key)) }
    $seen[$key] = 1
    if ($rec.first) { ($rec | ConvertTo-Json -Compress) | Add-Content -Path $OutFile -Encoding utf8 }
  }
  foreach ($u in $udp) {
    $key = "udp|$($u.OwningProcess)|$($u.LocalAddress)|$($u.LocalPort)"
    if (-not $seen.ContainsKey($key)) { $seen[$key]=1; (@{ t=$ts; pid=$u.OwningProcess; name=$tree[[int]$u.OwningProcess]; udp_local="$($u.LocalAddress):$($u.LocalPort)"; first=$true } | ConvertTo-Json -Compress) | Add-Content -Path $OutFile -Encoding utf8 }
  }
  $tp = @{ t=$ts; tree_snapshot=($tree.GetEnumerator() | ForEach-Object { "$($_.Key):$($_.Value)" }) -join ',' }
  if (-not $seen.ContainsKey("tree|$($tp.tree_snapshot)")) { $seen["tree|$($tp.tree_snapshot)"]=1; ($tp | ConvertTo-Json -Compress) | Add-Content -Path $OutFile -Encoding utf8 }
  $el = ((Get-Date) - $t0).TotalMilliseconds
  if ($el -lt 1000) { Start-Sleep -Milliseconds (1000 - $el) }
}
$ips = @{}; foreach ($k in $seen.Keys) { $p = $k.Split('|'); if ($p.Length -eq 4 -and $p[0] -ne 'udp' -and $p[0] -ne 'tree') { $ips[$p[2]] = 1 } }
$cache = @(Get-DnsClientCache -ErrorAction SilentlyContinue)
foreach ($ip in $ips.Keys) {
  $names = @($cache | Where-Object { $_.Data -eq $ip } | ForEach-Object { $_.Entry } | Sort-Object -Unique)
  (@{ dns_ip=$ip; names=$names } | ConvertTo-Json -Compress) | Add-Content -Path $OutFile -Encoding utf8
}
