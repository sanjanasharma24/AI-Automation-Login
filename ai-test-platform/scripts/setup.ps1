# AI Test Platform - Setup Script (Windows PowerShell)
Write-Host "=== AI Test Platform Setup ===" -ForegroundColor Cyan

# Check Node.js
$nodeVersion = node --version 2>$null
if (-not $nodeVersion) {
    Write-Host "ERROR: Node.js not found. Install from https://nodejs.org (v20+)" -ForegroundColor Red
    exit 1
}
Write-Host "Node.js: $nodeVersion" -ForegroundColor Green

# Copy env files
if (-not (Test-Path "backend/.env")) {
    Copy-Item "backend/.env.example" "backend/.env"
    Write-Host "Created backend/.env - IMPORTANT: Edit GEMINI_API_KEY" -ForegroundColor Yellow
}
if (-not (Test-Path "frontend/.env.local")) {
    Copy-Item "frontend/.env.example" "frontend/.env.local"
    Write-Host "Created frontend/.env.local" -ForegroundColor Green
}

# Install dependencies
Write-Host "`nInstalling backend dependencies..." -ForegroundColor Cyan
Set-Location backend
npm install
if ($LASTEXITCODE -ne 0) { Write-Host "Backend npm install failed" -ForegroundColor Red; exit 1 }

Write-Host "Installing frontend dependencies..." -ForegroundColor Cyan
Set-Location ../frontend
npm install
if ($LASTEXITCODE -ne 0) { Write-Host "Frontend npm install failed" -ForegroundColor Red; exit 1 }
Set-Location ..

# Generate Prisma client and run migrations
Write-Host "`nSetting up SQLite database..." -ForegroundColor Cyan
Set-Location backend
npx prisma generate
npx prisma migrate dev --name init
Set-Location ..

# Install Playwright browsers
Write-Host "`nInstalling Playwright browsers (chromium, firefox, webkit)..." -ForegroundColor Cyan
Set-Location backend
npx playwright install chromium firefox webkit
Set-Location ..

Write-Host "`n=== Setup Complete ===" -ForegroundColor Green
Write-Host ""
Write-Host "Next steps:" -ForegroundColor White
Write-Host "  1. Edit backend/.env and add your GEMINI_API_KEY" -ForegroundColor Yellow
Write-Host "  2. Run: .\scripts\start.ps1" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Dashboard:   http://localhost:3000" -ForegroundColor Green
Write-Host "  API Docs:    http://localhost:3001/api/docs" -ForegroundColor Green
