param(
  [string]$BaseUrl = "https://127.0.0.1:27124",
  [string]$CaptureToken = ""
)

$ErrorActionPreference = "Stop"
if (-not $CaptureToken) { $CaptureToken = Read-Host "Paste Thought Hub Bridge Capture Token" }
if (-not $CaptureToken) { throw "Capture Token is required." }

Write-Host "[1/4] Checking Bridge health..."
$health = Invoke-RestMethod -Method Get -Uri "$BaseUrl/thought-hub/v1/health/"
if (-not $health.ok -or $health.data.status -ne "ready") { throw "Bridge is not ready: $($health | ConvertTo-Json -Depth 10)" }
Write-Host "Health: ready (API Extension v$($health.data.api_extension_version))" -ForegroundColor Green

$nonce = [guid]::NewGuid().ToString("N")
$conversationId = "conv_p1_smoke_$nonce"
$captureKey = "cap_p1_smoke_$nonce"
$headers = @{ Authorization = "Bearer $CaptureToken" }
$body = @{
  schema_version = "1.0.0"
  conversation_id = $conversationId
  capture_key = $captureKey
  platform = "chatgpt"
  provider_conversation_id = "powershell-smoke-$nonce"
  title = "P1 Thought Hub Bridge Smoke Test $nonce"
  url = $null
  captured_at = (Get-Date).ToUniversalTime().ToString("o")
  adapter_version = "powershell-smoke/1.0.0"
  capture_status = "complete_as_visible"
  coverage = @{
    messages = "complete"
    branches = "not_supported"
    attachments = "not_supported"
    citations = "not_supported"
    tool_events = "not_supported"
  }
  messages = @(
    @{
      message_id = "msg_user_$nonce"
      role = "user"
      sequence = 0
      content_blocks = @(@{ type = "text"; text = "This is a local P1 smoke test." })
      raw_text = "This is a local P1 smoke test."
    },
    @{
      message_id = "msg_assistant_$nonce"
      role = "assistant"
      sequence = 1
      content_blocks = @(@{ type = "text"; text = "The Bridge archive route is responding." })
      raw_text = "The Bridge archive route is responding."
    }
  )
  events = @()
  attachments = @()
  tags = @("p1-smoke-test")
}
$json = $body | ConvertTo-Json -Depth 40

Write-Host "[2/4] Archiving a test conversation..."
$first = Invoke-RestMethod -Method Post -Uri "$BaseUrl/thought-hub/v1/captures/finalize/" -Headers $headers -ContentType "application/json; charset=utf-8" -Body $json
if (-not $first.ok -or $first.data.revision -ne 1) { throw "Initial archive failed: $($first | ConvertTo-Json -Depth 10)" }
Write-Host "Archived: $conversationId (revision $($first.data.revision))" -ForegroundColor Green

Write-Host "[3/4] Checking idempotent replay..."
$second = Invoke-RestMethod -Method Post -Uri "$BaseUrl/thought-hub/v1/captures/finalize/" -Headers $headers -ContentType "application/json; charset=utf-8" -Body $json
if (-not $second.ok -or -not $second.data.idempotent_replay -or $second.data.revision -ne 1) { throw "Idempotency check failed: $($second | ConvertTo-Json -Depth 10)" }
Write-Host "Idempotency: PASS" -ForegroundColor Green

Write-Host "[4/4] Checking capture status..."
$status = Invoke-RestMethod -Method Get -Uri "$BaseUrl/thought-hub/v1/captures/$conversationId/status/" -Headers $headers
if (-not $status.ok -or $status.data.revision -ne 1 -or -not $status.data.content_hash) { throw "Status check failed: $($status | ConvertTo-Json -Depth 10)" }
Write-Host "Status: $($status.data.capture_status), revision $($status.data.revision)" -ForegroundColor Green
Write-Host "Vault files: $($first.data.manifest_path), $($first.data.markdown_path)"
Write-Host "P1 REST smoke test PASSED." -ForegroundColor Green
