#requires -Version 7
[CmdletBinding()]
param(
    [ValidateSet('both','python','cpp')][string]$Language='both',
    [switch]$Offline, [switch]$CheckJudge, [switch]$Gemini, [switch]$SelfTest, [switch]$CheckGeminiAccess
)
if ([int]$Offline.IsPresent + [int]$CheckJudge.IsPresent + [int]$Gemini.IsPresent + [int]$CheckGeminiAccess.IsPresent -gt 1){throw 'Chọn đúng một chế độ.'}
$ErrorActionPreference = 'Stop'
if($SelfTest -and !$Offline){throw 'SelfTest is offline only'}
$base = $PSScriptRoot
$repo = Split-Path -Parent (Split-Path -Parent $base)
$branch = git -C $repo branch --show-current
if($Gemini -and $branch -ne 'main'){throw 'Live demo requires reviewed main. Use -Offline on this branch.'}
$commit = git -C $repo rev-parse --short HEAD
Write-Host "Repo: $repo | $branch $commit"
$python = Join-Path $repo 'services/ai-harness/.venv/Scripts/python.exe'
$kit = Join-Path $repo 'contracts/ai-harness'
$Language=$Language.ToLowerInvariant()
$languages=if($Language -eq 'both'){'cpp','python'}else{$Language}
$approved = @{
    python=@('21038fff496373297466e6862dd2999d876baeb2e636888648d4fe98c854162a','f675cab403fcd241e5011db98266cde0aa78636726fbc30817cf93044e314bf9')
    cpp=@('1701b4222d1a001b3acdeaf585652e4c74dd0dee4b4fe2f3b8bdb17baf6efa3c','c1049b93682a71b006a84a44843eb5c8b07f9535d03d7d8fa75e5b8f4fbeb3df')
 }
$samples=[ordered]@{}
$hashes=[ordered]@{}
foreach($lang in $languages){
    $bytes=[IO.File]::ReadAllBytes((Join-Path $base "sample58-$lang.json"))
    $hashes[$lang]=$approved[$lang][0]
    if([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)) -ne $hashes[$lang]){
        throw "Mẫu $lang đã đổi. Dừng để duyệt lại."
    }
    $samples[$lang]=[Text.Encoding]::UTF8.GetString($bytes)
}
if((Get-FileHash "$kit/schemas/ai_assessment_request.schema.json").Hash -ne '85fa4c77d44bbf3f3630ec54b644e7074e4fa0fb2867a6d0cc0d616aeb89d9a0' -or
   (Get-FileHash "$kit/schemas/t6_evidence_snapshot.schema.json").Hash -ne '613c7524208d0e259490f1ab6dfeda63b5637f5d2568371327770a936c252c96'){throw 'Schema đã đổi, cần review lại.'}
$epoch=[guid]::NewGuid().ToString()
$key=[guid]::NewGuid().ToString('N')+[guid]::NewGuid().ToString('N')
$listener=[System.Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
$listener.Start()
$port=$listener.LocalEndpoint.Port
$listener.Stop()
function New-Demo53Process([string]$folder) {
    $psi=[Diagnostics.ProcessStartInfo]::new($python)
    $psi.WorkingDirectory=$folder
    $psi.UseShellExecute=$false
    $psi.CreateNoWindow=$true
    $psi.Environment.Clear()
    foreach($name in 'PATH','SYSTEMROOT','TMP','TEMP','USERPROFILE','LOCALAPPDATA','APPDATA','COMSPEC','PATHEXT','WINDIR','HOME'){
        $value=[Environment]::GetEnvironmentVariable($name)
        if($value){$psi.Environment[$name]=$value}
    }
    $psi.Environment['PYTHONUTF8']='1'
    $psi.Environment['AI_HARNESS_LOCAL_KEY']=$key
    $psi.Environment['AI_HARNESS_LOCAL_EPOCH']=$epoch
    $psi.Environment['PORT53']="$port"
    $psi.ArgumentList.Add('-B')
    return $psi
}
$h=New-Demo53Process "$repo/services/ai-harness"
$h.Environment['TV3_SCHEMA_DIR']="$kit/schemas"
$h.Environment['AI_HARNESS_MODE']='GEMINI'
$h.Environment['GEMINI_MODEL']='gemini-3.1-flash-lite'
$h.Environment['AI_HARNESS_SYNTHETIC_SHA256']=($languages | ForEach-Object { $approved[$_][1] }) -join ','
$project=$env:WEB58_PROJECT_ID
$projectNumber=$env:GEMINI_PROJECT_NUMBER
if(($Gemini -or $CheckGeminiAccess) -and ($project -cnotmatch '^[a-z][a-z0-9-]{4,28}[a-z0-9]$' -or $projectNumber -notmatch '^[0-9]{6,20}$')){throw 'Set WEB58_PROJECT_ID and GEMINI_PROJECT_NUMBER for the approved demo project.'}
$sa="mvp-gemini-verifier@$project.iam.gserviceaccount.com"
$gc=Join-Path $env:LOCALAPPDATA 'Google/Cloud SDK/google-cloud-sdk/bin/gcloud.cmd'
function Invoke-Demo53Cloud {
    if(!(Test-Path -LiteralPath $gc)){throw 'Không tìm thấy Google Cloud CLI trong LocalAppData.'}
    & $gc @args
    if($LASTEXITCODE -ne 0){throw 'gcloud thất bại. Xem lỗi phía trên. Chưa chấm bài.'}
}
function Get-Demo53VerifierToken {
    if(!(Test-Path -LiteralPath $gc)){throw 'Không tìm thấy Google Cloud CLI.'}
    $start=[Diagnostics.ProcessStartInfo]::new($env:ComSpec)
    $start.UseShellExecute=$false
    $start.CreateNoWindow=$true
    $start.RedirectStandardOutput=$true
    $start.RedirectStandardError=$true
    $start.RedirectStandardInput=$true
    $start.Environment['DEMO53_GCLOUD']=$gc
    foreach($var in 'GEMINI_API_KEY','GEMINI_VERIFY_TOKEN','AI_HARNESS_LOCAL_KEY'){
        [void]$start.Environment.Remove($var)
    }
    $start.Arguments='/d /s /c ""%DEMO53_GCLOUD%" auth print-access-token --quiet --project='+$project+' --impersonate-service-account='+$sa+' --lifetime=3600"'
    $proc=[Diagnostics.Process]::Start($start)
    try {
        $proc.StandardInput.Close()
        $outTask=$proc.StandardOutput.ReadToEndAsync()
        $errTask=$proc.StandardError.ReadToEndAsync()
        if(!$proc.WaitForExit(45000)){
            if(!$proc.HasExited){$proc.Kill($true)}
            throw 'TOKEN_TIMEOUT sau 45 giây. Chưa gọi Gemini. Kiểm tra kết nối tới Google Cloud.'
        }
        if($proc.ExitCode -ne 0){
            if($errTask.Result -match 'PERMISSION_DENIED'){throw 'TOKEN_PERMISSION_DENIED. Kiểm tra thời hạn quyền và tài khoản.'}
            if($errTask.Result -match 'invalid_grant|reauthentication|auth login'){throw 'TOKEN_LOGIN_REQUIRED. Kiểm tra đăng nhập gcloud.'}
            throw "TOKEN_FAILED (gcloud exit $($proc.ExitCode)). Chưa gọi Gemini."
        }
        $value=$outTask.Result.Trim()
        if(!$value -or $value -match '\s'){throw 'TOKEN_INVALID_OUTPUT'}
        return $value
    } finally {$proc.Dispose()}
}
. "$base/Access58.ps1"
if($Gemini -or $CheckGeminiAccess){
    Test-Access58 $project $sa
    if($CheckGeminiAccess){return}
}
if($Gemini -or $Offline){
    foreach($n in 3000,3308,6380,5191){
        if([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains $n){throw "Port $n đang dùng. Chưa khởi động web."}
    }
    if(!(Test-Path "$repo/apps/web/dist/index.html")){throw 'Cần build FE trước.'}
    $files=@{}
    foreach($lang in $languages){
        $data=$samples[$lang] | ConvertFrom-Json
        $ext=if($lang -eq 'python'){'py'}else{'cpp'}
        $files[$lang]=Join-Path $base "web58-sum.$ext"
        [IO.File]::WriteAllText($files[$lang],$data.source_code,[Text.UTF8Encoding]::new($false))
    }
}
if ($Gemini -or $CheckJudge) {
    if($SelfTest){throw 'Offline only'}
    if(!$env:WEB58_SSH_HOST){throw "Set WEB58_SSH_HOST first."}
    $tunnel=Get-NetTCPConnection -State Listen -LocalAddress 127.0.0.1 -LocalPort 8011 -ErrorAction SilentlyContinue
    if(!$tunnel){throw 'Mở SSH tunnel cổng 8011 và giữ cửa sổ SSH riêng.'}
    if((Get-Process -Id $tunnel.OwningProcess).ProcessName -ne 'ssh' -or !(Get-NetTCPConnection -State Established -RemoteAddress $env:WEB58_SSH_HOST -RemotePort 2223 -OwningProcess $tunnel.OwningProcess -ErrorAction SilentlyContinue)){throw 'Tunnel không khớp'}
    $origin="http://127.0.0.1:8011"
    if(!$origin){throw 'Thiếu JUDGE_URL. Nhờ Huy xác nhận Native Judge và đường kết nối riêng.'}
    if($origin -cnotmatch '^http://127\.0\.0\.1:[1-9][0-9]{0,4}$|^https://[a-z0-9.-]+(:[1-9][0-9]{0,4})?$' -or ([uri]$origin).GetLeftPart([UriPartial]::Authority) -cne $origin){
        throw 'Dùng origin HTTPS đã xác nhận hoặc http://127.0.0.1:PORT qua kết nối riêng của Huy. Không thêm đường dẫn.'
    }
    $judgeKey=$null
    if(!$judgeKey){$judgeKey=(Read-Host 'Khóa Native Judge của Huy (nhập ẩn)' -MaskInput).Trim()}
    if($judgeKey -cnotmatch '^[!-~]{16,256}$'){throw 'JUDGE_API_KEY không hợp lệ.'}
    $healthLog=Join-Path $base 'health58.status'
    "START $(Get-Date -Format s)" | Set-Content -LiteralPath $healthLog
    try{
        $liveCheck=Invoke-WebRequest -NoProxy -MaximumRedirection 0 -TimeoutSec 8 -Uri "$origin/health/live" -Headers @{'X-Internal-API-Key'=$judgeKey}
        if($liveCheck.StatusCode -ne 200){throw 'Live failed'}
        'live HTTP=200' | Tee-Object -FilePath $healthLog -Append
        $health=Invoke-RestMethod -NoProxy -MaximumRedirection 0 -TimeoutSec 8 -Uri "$origin/health/ready" -Headers @{'X-Internal-API-Key'=$judgeKey} -StatusCodeVariable readyCode
    }catch{throw 'Không kết nối được Judge hoặc chưa được phép. Kiểm tra VM, endpoint và khóa với Huy.'}
    if($readyCode -ne 200 -or $health.status -cne 'ready'){throw 'Judge chưa sẵn sàng.'}
    'ready HTTP=200','NATIVE_JUDGE_PRECHECK=PASS' | Add-Content -LiteralPath $healthLog
    Write-Host 'ready HTTP=200. Judge ready. Phiên bản native chỉ xác nhận được sau khi chấm.'
    if($CheckJudge){return}
}
foreach($file in $python,"$kit/prompts/v3.effective.md","$repo/apps/backend/prisma/schema_bootstrap_REVIEW.sql","$base/worker_web58.py","$base/diagnose53.py","$base/offline_web58.py"){
    if(!(Test-Path -LiteralPath $file)){throw "Thiếu $file"}
}
& docker image inspect mysql@sha256:32e5836cf9530d670b55a27114f647c7d6bca27efacb87b47f83b41e7362c378 redis:7.4-alpine --format '{{.Id}}' | Out-Null
if($LASTEXITCODE -ne 0){throw 'Kiểm tra Docker và hai image local MySQL, Redis.'}
& $python -B "$base/test_sample58.py"
if($LASTEXITCODE -ne 0){throw 'Kiểm tra đối chiếu Web58 thất bại.'}
& $python -B "$base/test58.py"
if($LASTEXITCODE -ne 0){throw 'Kiểm tra mẫu thất bại.'}
if(!$Gemini -and !$Offline){Write-Host 'LOCAL OK | Chưa kiểm tra VM hoặc gọi Gemini. Dùng -Offline, -CheckJudge hoặc -Gemini.';return}
if($Gemini){
    $actualNumber=Invoke-Demo53Cloud projects describe $project '--format=value(projectNumber)'
    if($actualNumber -cne $projectNumber){throw 'GEMINI_PROJECT_NUMBER khác dự án demo.'}
    $h.Environment['GEMINI_PROJECT_NUMBER']=$projectNumber
    $keyId=$env:GEMINI_KEY_ID
    if(!$keyId){
        Write-Host 'Thiếu GEMINI_KEY_ID. Đang tìm khóa tên aa.'
        $names=@(Invoke-Demo53Cloud services api-keys list "--project=$project" '--filter=displayName=aa' '--format=value(name)')
        if($names.Count -ne 1 -or $names[0] -notmatch "^projects/$projectNumber/locations/global/keys/([a-zA-Z0-9_-]{1,128})$"){throw 'Không tìm được đúng một khóa aa. Đặt GEMINI_KEY_ID của khóa mới rồi chạy lại.'}
        $keyId=$Matches[1]
    }
    $h.Environment['GEMINI_KEY_ID']=$keyId
    Write-Host 'Đang lấy token ngắn hạn của verifier cho riêng Harness.'
    $tokenEnd=[DateTimeOffset]::UtcNow.AddHours(1)
    $token=Get-Demo53VerifierToken
    if(!$token -or $token -isnot [string]){throw 'Không lấy được GEMINI_VERIFY_TOKEN.'}
    $h.Environment['GEMINI_VERIFY_TOKEN']=$token.Trim()
    $apiKey=$null
    if(!$apiKey -or $apiKey.Length -lt 20 -or $apiKey -cnotmatch '^[!-~]+$'){
        $apiKey=(Read-Host 'Thiếu GEMINI_API_KEY. Dán khóa chưa từng lộ bằng Ctrl+V rồi Enter' -MaskInput).Trim()
    }
    if($apiKey.Length -lt 20 -or $apiKey -cnotmatch '^[!-~]+$'){throw 'Chưa nhập đủ GEMINI_API_KEY.'}
    $h.Environment['GEMINI_API_KEY']=$apiKey
    $h.ArgumentList.Add("$base/diagnose53.py")
    Write-Host 'GEMINI THẬT | 3 bài synthetic mỗi đề | Native Judge + Static trên VM, Similarity MOCK | Chỉ công bố thủ công trong DB tạm.' -ForegroundColor Yellow
    Write-Host 'Xem mẫu và profile trước khi duyệt. Harness xác minh Billing và key trước mỗi lượt. Có dùng hạn mức API.'
    foreach($lang in $languages){Write-Host $samples[$lang]}
    if((Read-Host 'Chỉ khi đã duyệt mẫu, dùng khóa chưa lộ và dự án không billing, nhập DUYET để bật Harness') -cne 'DUYET'){return}
    $h.ArgumentList.Add('--serve')
    $mode='GEMINI'
}else{
    Write-Host 'OFFLINE | Judge, Static, Similarity và Google đều mô phỏng. Không nghiệm thu thật.'
    $mode='OFFLINE'
    $h.Environment['GEMINI_API_KEY']='synthetic-key'
    $h.Environment['GEMINI_VERIFY_TOKEN']='synthetic-token'
    $h.Environment['GEMINI_PROJECT_NUMBER']='123456789012'
    $h.Environment['GEMINI_KEY_ID']='demo-key'
    $h.ArgumentList.Add("$base/offline_web58.py")
}
$h.CreateNoWindow=$false
$worker=New-Demo53Process $base
if($Offline){
    if(!$env:WEB58_JUDGE_PYTHON -or !$env:WEB58_JUDGE_SCHEMA -or !(Test-Path -LiteralPath $env:WEB58_JUDGE_SCHEMA -PathType Leaf)){throw 'Set WEB58_JUDGE_PYTHON (WSL) and WEB58_JUDGE_SCHEMA (Windows) for offline Judge.'}
    $worker.Environment['WEB58_JUDGE_PYTHON']=$env:WEB58_JUDGE_PYTHON
    $worker.Environment['WEB58_JUDGE_SCHEMA']=(Resolve-Path -LiteralPath $env:WEB58_JUDGE_SCHEMA).Path
}
$worker.Environment['DEMO58_MODE']=$mode
$worker.Environment['DEMO58_COMMIT']=$commit
$worker.CreateNoWindow=$false
$worker.Environment['WEB58_SELFTEST']=if($SelfTest){'1'}else{'0'}
$worker.Environment['DEMO58_LANGUAGE']=$Language
$worker.Environment['DEMO58_HASHES']=ConvertTo-Json -Compress -InputObject $hashes
if($Gemini){
    $worker.Environment['JUDGE_URL']=$origin
    $worker.Environment['JUDGE_API_KEY']=$judgeKey
}
$demoPassword=[guid]::NewGuid().ToString('N')
$worker.Environment['WEB58_PASSWORD']=$demoPassword
$worker.ArgumentList.Add("$base/worker_web58.py")
$hproc=[Diagnostics.Process]::Start($h)
$h.Environment.Clear()
try{
    $ready=$null
    $startup=[Diagnostics.Stopwatch]::StartNew()
    while($startup.Elapsed.TotalSeconds -lt 60){
        Start-Sleep -Milliseconds 400
        if($hproc.HasExited){
            if($Gemini -and $hproc.ExitCode -eq 2){throw 'Xác minh Google chưa thành công. Xem mã VERIFY ở trên. Chưa nộp bài.'}
            throw "Harness exited $($hproc.ExitCode)"
        }
        try{
            $ready=Invoke-RestMethod -NoProxy -MaximumRedirection 0 -TimeoutSec 2 -Uri "http://127.0.0.1:$port/health/ready" -Headers @{'X-Internal-API-Key'=$key}
            break
        } catch {continue}
    }
    if($ready.status -ne 'ready' -or $ready.deployment_epoch -ne $epoch){throw 'Harness readiness failed'}
    Write-Host "$mode | Harness ready | 127.0.0.1:$port"
    if($Gemini -and ((Read-Host 'Nhập CHAM để mở web, tự tay nộp 3 bài synthetic mỗi đề. Enter để dừng') -cne 'CHAM')){return}
    if($hproc.HasExited){throw 'Harness stopped'}
    if($Gemini){Test-Access58 $project $sa $tokenEnd}
    $p=[Diagnostics.Process]::Start($worker)
        try {
        $statusFile="$base/web58-state.txt"
        $limit=[Diagnostics.Stopwatch]::StartNew()
        while(!$p.HasExited -and $limit.Elapsed.TotalSeconds -lt 100){
            if((Test-Path $statusFile) -and (Get-Content -Raw $statusFile).StartsWith("$epoch READY")){break}
            Start-Sleep -Milliseconds 500
        }
        if($p.HasExited -or !(Test-Path $statusFile) -or !(Get-Content -Raw $statusFile).StartsWith("$epoch READY")){throw 'Web chưa sẵn sàng. Kiểm tra Docker và cổng.'}
        Write-Host "WEB READY | $mode | http://127.0.0.1:5191/login | $Language" -ForegroundColor Green
        Write-Host "Tạo đề riêng cho từng ngôn ngữ trong cùng phiên. Đặt hạn sau 8–10 phút cho mỗi đề."
        foreach($lang in $languages){
            Write-Host "$lang | File: $($files[$lang])"
            Write-Host "Đề: $(($samples[$lang] | ConvertFrom-Json).problem_statement)"
        }
        Write-Host 'Test 1 2 => 3. Key, Name và Description giống nhau: correctness / style. Mỗi tiêu chí 5 điểm.'
        if(!$SelfTest){
            Write-Host 'Tài khoản tạm: demo_lecturer, demo_s1, demo_s2, demo_s3. Mật khẩu chung tạm thời hiển thị bên dưới, không gửi lên chat.'
            Write-Host $demoPassword
            Write-Host 'Sau khi tạo đề, chờ 5 giây rồi Enter. Đề mới nhất từng ngôn ngữ: language_check, statement_check, rubric_check phải OK. MISMATCH = sửa trường lệch trước khi nộp. WAIT = chưa có bài hoặc chưa quét Similarity.'
            Write-Host 'Nộp một file mẫu cho mỗi Student. Chờ qua hạn nộp rồi vào Gradebook để duyệt.'
            Write-Host 'Phiên tối đa 40 phút. Chỉ gõ DUNG sau khi kiểm tra kết quả. DB tạm sẽ bị xóa.'
            while(!$p.HasExited -and (Read-Host 'Enter để xem tiến độ, DUNG để tắt') -cne 'DUNG'){
                Get-Content "$base/web58-progress.txt" -ErrorAction SilentlyContinue
            }
        }
    } finally {
        Set-Content "$base/$epoch.end" -Value stop
        [void]$p.WaitForExit(32000)
    }
    if($p.ExitCode -ne 0){throw "$mode | Worker failed (exit $($p.ExitCode)). Không chuyển sang Mock."}
    Write-Host "$mode | Phiên web đã dừng. Xem scripts/web58/web58-progress.txt để kiểm tra số liệu."
} finally {
    if(!$hproc.HasExited){$hproc.Kill($true);$hproc.WaitForExit()}
    $hproc.Dispose()
    $h.Environment.Clear()
}
