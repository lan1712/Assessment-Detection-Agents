$ErrorActionPreference='Stop'
. "$PSScriptRoot/Access58.ps1"
$now=[DateTimeOffset]'2026-12-18T01:00:00Z'
function New-TestGrant58($member,$time){
    @{role='demo';members=@($member);condition=@{expression="request.time < timestamp('$time')"}}
}
$rules=@(
    (New-TestGrant58 'user:a' '2026-12-18T02:00:00Z')
    (New-TestGrant58 'user:a' '2026-12-17T02:00:00Z')
    (New-TestGrant58 'user:b' '2026-12-19T02:00:00Z')
)
$end=Get-GrantEnd58 $rules 'demo' 'user:a'
if($end -ne $now.AddHours(1)){throw 'wrong binding'}
foreach($case in @('expired','short','token','missing','unknown')){
    try{
        switch($case){
            expired {Assert-Window58 $now $end $end $now}
            short {Assert-Window58 $end $now.AddMinutes(49) $end $now}
            token {Assert-Window58 $end $end $now.AddMinutes(39) $now}
            missing {Get-GrantEnd58 $rules 'other' 'user:a'}
            unknown {Get-GrantEnd58 @(@{role='demo';members=@('user:a');condition=@{expression='false'}}) 'demo' 'user:a'}
        }
    }catch{if($_.Exception.Message -notmatch '^DEMO58_'){throw};continue}
    throw "Unexpected success: $case"
}
Assert-Window58 $end $end $end $now
Write-Host 'PASS grant selection, expiry, short permission, token, missing, unsupported condition, valid session'
