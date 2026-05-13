# AI Test Platform - Start Script
Write-Host "Starting AI Test Platform..." -ForegroundColor Cyan

# Start backend in background
Write-Host "Starting NestJS backend on port 3001..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PSScriptRoot\..\backend'; npm run start:dev" -WindowStyle Normal

Start-Sleep -Seconds 3

# Start frontend
Write-Host "Starting Next.js frontend on port 3000..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PSScriptRoot\..\frontend'; npm run dev" -WindowStyle Normal

Write-Host "`nBoth services starting..." -ForegroundColor Cyan
Write-Host "Dashboard:  http://localhost:3000" -ForegroundColor Green
Write-Host "API Docs:   http://localhost:3001/api/docs" -ForegroundColor Green
Write-Host "WebSocket:  ws://localhost:3001/testing" -ForegroundColor Green
