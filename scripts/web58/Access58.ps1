# Read only. Check the direct temporary grants used by this demo.
function Get-GrantEnd58($bindings,$role,$member) {
    $latest=$null
    foreach($b in $bindings){
        if($b.role -cne $role -or $b.members -notcontains $member){continue}
        if($b.condition.expression -cmatch "^request\.time\s*<\s*timestamp\('([0-9T:.-]+Z)'\)$"){
            $end=[DateTimeOffset]::Parse($Matches[1],[cultureinfo]::InvariantCulture)
            if(!$latest -or $end -gt $latest){$latest=$end}
        }
    }
    if(!$latest){throw "DEMO58_IAM_UNKNOWN | Không xác nhận được quyền tạm $role của đúng tài khoản. Kiểm tra IAM."}
    return $latest
}
function Assert-Window58($creator,$verifier,$tokenEnd,$now=[DateTimeOffset]::UtcNow){
    $limits=[ordered]@{TokenCreator=$creator;GeminiDemoVerifier=$verifier}
    if($tokenEnd){$limits['Token']=$tokenEnd}
    $short=@()
    foreach($name in $limits.Keys){
        $end=$limits[$name]
        $localEnd=$end.ToLocalTime().ToString('dd/MM/yyyy HH:mm:ss zzz')
        Write-Host "$name | hết hạn $localEnd"
        if($end -lt $now.AddMinutes(50)){$short+=$name}
    }
    if($short.Count){throw "DEMO58_WINDOW_SHORT | $($short -join ', ') hết hạn hoặc còn dưới 50 phút (40 phút web + 10 phút dự phòng). Kiểm tra quyền tạm và khởi động lại trước khi tạo đề."}
}
function Test-Access58($project,$sa,$tokenEnd=$null){
    $account=Invoke-Demo53Cloud config get-value account --quiet
    if(!$account -or $account -isnot [string]){throw 'DEMO58_ACCOUNT | Kiểm tra gcloud auth list.'}
    $policy=(Invoke-Demo53Cloud projects get-iam-policy $project --format=json --quiet | ConvertFrom-Json)
    $identity=(Invoke-Demo53Cloud iam service-accounts get-iam-policy $sa "--project=$project" --format=json --quiet | ConvertFrom-Json)
    $creator=Get-GrantEnd58 $identity.bindings 'roles/iam.serviceAccountTokenCreator' "user:$account"
    $verifier=Get-GrantEnd58 $policy.bindings "projects/$project/roles/GeminiDemoVerifier" "serviceAccount:$sa"
    Assert-Window58 $creator $verifier $tokenEnd
    Write-Host 'IAM WINDOW OK | Chỉ kiểm tra thời hạn. Harness vẫn phải xác minh Billing và khóa.'
}
