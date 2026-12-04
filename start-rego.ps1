param([switch]$WithMedia)
if ($WithMedia) {
  docker compose -f docker-compose.yml -f docker-compose.rego.yml --profile media up -d
} else {
  docker compose -f docker-compose.yml -f docker-compose.rego.yml up -d
}
Write-Host "Rego is running at http://localhost:3000 (Orchestrator API: http://localhost:8082)" -ForegroundColor Green
