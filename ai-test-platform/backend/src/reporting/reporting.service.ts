import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as path from 'path';
import * as fs from 'fs';
import { PrismaService } from '../common/prisma.service';
import { QueueService } from '../queue/queue.service';

@Injectable()
export class ReportingService implements OnModuleInit {
  private readonly logger = new Logger(ReportingService.name);
  private storageBase: string;

  constructor(
    private prisma: PrismaService,
    private queue: QueueService,
    private config: ConfigService,
  ) {
    this.storageBase = this.config.get<string>('app.storageBase') || './storage';
  }

  onModuleInit() {
    this.queue.registerHandler('generate-report', async (job) => {
      return this.generateReport(job.payload.executionId, job.id);
    });

    // Auto-generate report when execution completes
    this.queue.on('jobCompleted', async (job: any) => {
      if (job.type === 'execute-tests' && job.payload?.executionId) {
        await this.triggerReport(job.payload.executionId).catch(() => {});
      }
    });
  }

  async triggerReport(executionId: string): Promise<string> {
    const execution = await this.prisma.testExecution.findUnique({ where: { id: executionId } });
    if (!execution) throw new NotFoundException('Execution not found');
    return this.queue.enqueue('generate-report', { executionId });
  }

  private async generateReport(executionId: string, jobId: string): Promise<any> {
    this.queue.updateProgress(jobId, 10, 'Loading execution data...');

    const execution = await this.prisma.testExecution.findUnique({
      where: { id: executionId },
      include: {
        results: { include: { testCase: true }, orderBy: { createdAt: 'asc' } },
        suite: { include: { workflow: true, session: true } },
        environment: true,
      },
    });
    if (!execution) throw new Error('Execution not found');

    const reportsDir = path.join(this.storageBase, 'reports', executionId);
    fs.mkdirSync(reportsDir, { recursive: true });

    const summary = this.buildSummary(execution);

    // Parse rich data from results
    const enrichedResults = execution.results.map(r => ({
      ...r,
      networkLogs: this.safeParse(r.networkLogs, []),
      consoleLogs: this.safeParse(r.consoleLogs, []),
      steps: this.safeParse(r.steps, []),
    }));

    this.queue.updateProgress(jobId, 40, 'Generating HTML report...');
    const htmlPath = path.join(reportsDir, 'report.html');
    fs.writeFileSync(htmlPath, this.buildHtmlReport(execution, summary, enrichedResults));

    this.queue.updateProgress(jobId, 70, 'Generating JSON report...');
    const jsonPath = path.join(reportsDir, 'report.json');
    fs.writeFileSync(jsonPath, JSON.stringify({ summary, results: enrichedResults }, null, 2));

    this.queue.updateProgress(jobId, 85, 'Generating Allure XML...');
    const allurePath = path.join(reportsDir, 'allure-results');
    fs.mkdirSync(allurePath, { recursive: true });
    this.generateAllureResults(execution, enrichedResults, allurePath);

    this.queue.updateProgress(jobId, 95, 'Saving...');
    const report = await this.prisma.executionReport.upsert({
      where: { executionId },
      create: { executionId, htmlPath, jsonPath, allurePath, summary: JSON.stringify(summary) },
      update: { htmlPath, jsonPath, allurePath, summary: JSON.stringify(summary) },
    });

    this.queue.updateProgress(jobId, 100, 'Report ready');
    return report;
  }

  private buildSummary(execution: any) {
    const passRate = execution.totalTests > 0
      ? Math.round((execution.passedTests / execution.totalTests) * 100) : 0;
    return {
      executionId: execution.id,
      suiteName: execution.suite?.name,
      workflowName: execution.suite?.workflow?.name,
      sessionName: execution.suite?.session?.name,
      browser: execution.browser,
      environment: execution.environment?.name || 'default',
      startedAt: execution.startedAt,
      completedAt: execution.completedAt,
      duration: execution.duration,
      totalTests: execution.totalTests,
      passedTests: execution.passedTests,
      failedTests: execution.failedTests,
      skippedTests: execution.skippedTests,
      passRate,
      status: execution.status,
    };
  }

  private buildHtmlReport(execution: any, summary: any, results: any[]): string {
    const passColor = summary.passRate >= 80 ? '#22c55e' : summary.passRate >= 50 ? '#f59e0b' : '#ef4444';

    const resultRows = results.map(r => {
      const failedApis = r.networkLogs.filter((n: any) => n.failed);
      const pageErrors = r.consoleLogs.filter((l: string) => l.includes('[PAGE ERROR]') || l.includes('[ERROR]'));
      const steps = r.steps || [];

      const stepsHtml = steps.map((s: any, i: number) => `
        <div class="step ${s.passed ? 'step-ok' : 'step-fail'}">
          <span class="step-num">${i + 1}</span>
          <span class="step-desc">${this.esc(s.description || s.type || '')}</span>
          ${!s.passed ? `<div class="step-error">${this.esc(s.error || '')}</div>` : ''}
        </div>`).join('');

      const apiHtml = failedApis.length ? `
        <div class="issue-section">
          <h4 class="issue-title api-fail">🔴 API Failures (${failedApis.length})</h4>
          ${failedApis.map((a: any) => `
            <div class="api-row">
              <span class="badge badge-status">${a.status}</span>
              <span class="method">${a.method}</span>
              <span class="url">${this.esc(a.url)}</span>
              ${a.body ? `<pre class="response-body">${this.esc(a.body.substring(0, 300))}</pre>` : ''}
            </div>`).join('')}
        </div>` : '';

      const consoleHtml = pageErrors.length ? `
        <div class="issue-section">
          <h4 class="issue-title console-fail">⚠ Console / Page Errors (${pageErrors.length})</h4>
          ${pageErrors.map((e: string) => `<div class="console-row">${this.esc(e)}</div>`).join('')}
        </div>` : '';

      const validationHtml = r.errorMessage?.includes('Validation') ? `
        <div class="issue-section">
          <h4 class="issue-title validation-fail">📋 Validation Errors</h4>
          ${(r.errorMessage.split('\n').slice(1)).map((v: string) => `<div class="validation-row">${this.esc(v)}</div>`).join('')}
        </div>` : '';

      const inputIssues = r.errorMessage?.includes('Required field') ? `
        <div class="issue-section">
          <h4 class="issue-title input-fail">📝 Required Input Issues</h4>
          ${(r.errorMessage.split('\n').slice(1)).map((v: string) => `<div class="validation-row">${this.esc(v)}</div>`).join('')}
        </div>` : '';

      return `
      <div class="result-card ${r.status}">
        <div class="result-header" onclick="toggleResult('${r.id}')">
          <span class="status-dot ${r.status}"></span>
          <strong>${this.esc(r.testCase?.name || 'Test')}</strong>
          <span class="result-meta">${r.duration ? `${(r.duration / 1000).toFixed(2)}s` : ''}</span>
          <span class="badge badge-${r.status}">${r.status.toUpperCase()}</span>
          ${failedApis.length ? `<span class="badge badge-api">🔴 ${failedApis.length} API fail</span>` : ''}
          ${pageErrors.length ? `<span class="badge badge-console">⚠ ${pageErrors.length} console error</span>` : ''}
          <span class="chevron">▼</span>
        </div>

        <div class="result-body" id="${r.id}" style="display:none">
          ${r.errorMessage ? `<div class="error-box"><strong>Error:</strong> ${this.esc(r.errorMessage)}</div>` : ''}
          ${apiHtml}
          ${consoleHtml}
          ${validationHtml}
          ${inputIssues}

          ${steps.length ? `<div class="steps-section"><h4>Execution Steps (${steps.length})</h4>${stepsHtml}</div>` : ''}

          ${r.screenshot ? `<div class="screenshot-section"><h4>Failure Screenshot</h4><img src="file://${this.esc(r.screenshot)}" class="screenshot" /></div>` : ''}

          ${r.networkLogs.length ? `
          <details class="network-details">
            <summary>Full Network Log (${r.networkLogs.length} entries)</summary>
            <div class="network-table">
              ${r.networkLogs.filter((n: any) => n.type === 'response').map((n: any) => `
                <div class="net-row ${n.failed ? 'net-fail' : 'net-ok'}">
                  <span class="badge ${n.failed ? 'badge-fail' : 'badge-ok'}">${n.status || '—'}</span>
                  <span class="net-method">${n.method || ''}</span>
                  <span class="net-url">${this.esc(n.url)}</span>
                </div>`).join('')}
            </div>
          </details>` : ''}
        </div>
      </div>`;
    }).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Test Report — ${this.esc(summary.suiteName || '')}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#0f172a;color:#e2e8f0;min-height:100vh}
    .header{background:linear-gradient(135deg,#1e293b,#0f172a);padding:2rem;border-bottom:1px solid #334155}
    .header h1{font-size:1.6rem;color:#f8fafc}
    .header .meta{color:#64748b;font-size:.85rem;margin-top:.4rem}
    .summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:1rem;padding:1.5rem 2rem}
    .card{background:#1e293b;border:1px solid #334155;border-radius:12px;padding:1.2rem}
    .card .lbl{font-size:.7rem;color:#64748b;text-transform:uppercase;letter-spacing:.05em;margin-bottom:.4rem}
    .card .val{font-size:1.8rem;font-weight:700}
    .pass-bar-wrap{padding:0 2rem .5rem}
    .pass-bar{height:8px;background:#334155;border-radius:4px;overflow:hidden}
    .pass-bar-fill{height:100%;background:${passColor};border-radius:4px;width:${summary.passRate}%}
    .results{padding:0 2rem 2rem}
    .results h2{margin-bottom:1rem;color:#f1f5f9;font-size:1.1rem}
    .result-card{background:#1e293b;border:1px solid #334155;border-radius:12px;margin-bottom:.75rem;overflow:hidden}
    .result-card.passed{border-left:4px solid #22c55e}
    .result-card.failed{border-left:4px solid #ef4444}
    .result-header{display:flex;align-items:center;gap:.75rem;padding:.9rem 1.2rem;cursor:pointer;flex-wrap:wrap}
    .result-header:hover{background:#334155/30}
    .result-header strong{flex:1;font-size:.9rem}
    .result-meta{color:#64748b;font-size:.8rem}
    .result-body{padding:1.2rem;border-top:1px solid #334155}
    .status-dot{width:8px;height:8px;border-radius:50%;flex-shrink:0}
    .status-dot.passed{background:#22c55e}
    .status-dot.failed{background:#ef4444}
    .badge{font-size:.65rem;padding:.2rem .5rem;border-radius:9999px;font-weight:600}
    .badge-passed{background:#166534;color:#86efac}
    .badge-failed{background:#7f1d1d;color:#fca5a5}
    .badge-api{background:#7c2d12;color:#fed7aa}
    .badge-console{background:#713f12;color:#fef08a}
    .badge-status{background:#1e3a5f;color:#93c5fd}
    .badge-ok{background:#14532d;color:#86efac}
    .badge-fail{background:#7f1d1d;color:#fca5a5}
    .error-box{background:#7f1d1d33;border:1px solid #7f1d1d;border-radius:8px;padding:.75rem 1rem;font-size:.83rem;color:#fca5a5;margin-bottom:1rem;white-space:pre-wrap;word-break:break-all}
    .issue-section{background:#0f172a;border:1px solid #334155;border-radius:8px;padding:1rem;margin-bottom:.75rem}
    .issue-title{font-size:.8rem;font-weight:700;margin-bottom:.5rem}
    .api-fail{color:#f97316}
    .console-fail{color:#facc15}
    .validation-fail{color:#a78bfa}
    .input-fail{color:#60a5fa}
    .api-row{display:flex;align-items:flex-start;gap:.5rem;font-size:.8rem;flex-wrap:wrap;margin-bottom:.4rem}
    .method{font-weight:700;color:#94a3b8;min-width:3rem}
    .url{color:#e2e8f0;word-break:break-all;flex:1}
    .response-body{background:#1e293b;padding:.5rem;border-radius:4px;font-size:.7rem;color:#f87171;margin-top:.4rem;white-space:pre-wrap;word-break:break-all;max-height:100px;overflow:auto;width:100%}
    .console-row,.validation-row{font-size:.8rem;color:#e2e8f0;padding:.3rem 0;border-bottom:1px solid #1e293b}
    .steps-section{margin-top:1rem}
    .steps-section h4{font-size:.8rem;color:#94a3b8;margin-bottom:.5rem}
    .step{display:flex;align-items:flex-start;gap:.5rem;padding:.3rem 0;font-size:.8rem;border-bottom:1px solid #1e293b33}
    .step-ok .step-num{color:#22c55e}
    .step-fail .step-num{color:#ef4444}
    .step-num{font-weight:700;min-width:1.5rem;font-size:.7rem;margin-top:.1rem}
    .step-desc{flex:1;color:#cbd5e1}
    .step-error{color:#f87171;font-size:.75rem;margin-top:.2rem;width:100%;padding-left:2rem}
    .screenshot{max-width:100%;border-radius:8px;border:1px solid #334155;margin-top:.5rem}
    .screenshot-section{margin-top:1rem}
    .screenshot-section h4{font-size:.8rem;color:#94a3b8;margin-bottom:.5rem}
    .network-details{margin-top:1rem}
    .network-details summary{font-size:.8rem;color:#64748b;cursor:pointer;padding:.3rem 0}
    .network-details summary:hover{color:#94a3b8}
    .net-row{display:flex;align-items:center;gap:.5rem;padding:.25rem 0;font-size:.75rem;border-bottom:1px solid #1e293b33}
    .net-fail{background:#7f1d1d11}
    .net-method{color:#94a3b8;min-width:3rem}
    .net-url{color:#cbd5e1;word-break:break-all;flex:1}
    .chevron{color:#64748b;font-size:.7rem;margin-left:auto}
  </style>
</head>
<body>
<div class="header">
  <h1>🤖 Test Execution Report</h1>
  <div class="meta">
    ${this.esc(summary.suiteName || '')} &bull;
    ${this.esc(summary.browser)} &bull;
    ${summary.startedAt ? new Date(summary.startedAt).toLocaleString() : ''}
    ${summary.duration ? ` &bull; ${summary.duration}s` : ''}
  </div>
</div>

<div class="summary">
  <div class="card"><div class="lbl">Total</div><div class="val" style="color:#3b82f6">${summary.totalTests}</div></div>
  <div class="card"><div class="lbl">Passed</div><div class="val" style="color:#22c55e">${summary.passedTests}</div></div>
  <div class="card"><div class="lbl">Failed</div><div class="val" style="color:#ef4444">${summary.failedTests}</div></div>
  <div class="card"><div class="lbl">Pass Rate</div><div class="val" style="color:${passColor}">${summary.passRate}%</div></div>
</div>

<div class="pass-bar-wrap">
  <div class="pass-bar"><div class="pass-bar-fill"></div></div>
</div>

<div class="results">
  <h2>Test Results — click any row to expand details</h2>
  ${resultRows}
</div>

<script>
function toggleResult(id){
  const el=document.getElementById(id);
  el.style.display=el.style.display==='none'?'block':'none';
}
</script>
</body>
</html>`;
  }

  private generateAllureResults(execution: any, results: any[], allurePath: string) {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ns2:test-suite xmlns:ns2="urn:model.allure.qatools.yandex.ru"
  start="${new Date(execution.startedAt || Date.now()).getTime()}"
  stop="${new Date(execution.completedAt || Date.now()).getTime()}">
  <name>${this.escXml(execution.suite?.name || 'Suite')}</name>
  <test-cases>
${results.map(r => {
  const failedApis = (r.networkLogs || []).filter((n: any) => n.failed);
  const issues = [
    ...failedApis.map((a: any) => `API ${a.status} ${a.url}`),
    ...(r.consoleLogs || []).filter((l: string) => l.includes('ERROR')).slice(0, 3),
  ].join('; ');

  return `    <test-case start="${new Date(r.createdAt).getTime()}"
      stop="${new Date(r.createdAt).getTime() + (r.duration || 0)}"
      status="${r.status}">
      <name>${this.escXml(r.testCase?.name || 'Test')}</name>
      <labels>
        <label name="severity" value="${r.testCase?.priority || 'normal'}"/>
        <label name="browser" value="${execution.browser}"/>
      </labels>
      ${r.status === 'failed' ? `<failure>
        <message>${this.escXml(r.errorMessage || '')}</message>
        ${issues ? `<stack-trace>${this.escXml(issues)}</stack-trace>` : ''}
      </failure>` : ''}
    </test-case>`;
}).join('\n')}
  </test-cases>
</ns2:test-suite>`;
    fs.writeFileSync(path.join(allurePath, 'test-suite.xml'), xml);
  }

  async getReport(executionId: string) {
    const report = await this.prisma.executionReport.findUnique({
      where: { executionId },
      include: { execution: true },
    });
    if (!report) throw new NotFoundException('Report not found — generate it first');
    return { ...report, summary: this.safeParse(report.summary, {}) };
  }

  async getReportHtml(executionId: string): Promise<string> {
    const report = await this.prisma.executionReport.findUnique({ where: { executionId } });
    if (!report?.htmlPath || !fs.existsSync(report.htmlPath)) {
      throw new NotFoundException('HTML report file not found');
    }
    return fs.readFileSync(report.htmlPath, 'utf-8');
  }

  async getDashboardStats(userId: string) {
    const projects = await this.prisma.project.findMany({ where: { ownerId: userId }, select: { id: true } });
    const projectIds = projects.map(p => p.id);
    const workflows = await this.prisma.workflow.findMany({ where: { projectId: { in: projectIds } } });
    const suites = await this.prisma.testSuite.findMany({ where: { workflowId: { in: workflows.map(w => w.id) } } });
    const executions = await this.prisma.testExecution.findMany({
      where: { suiteId: { in: suites.map(s => s.id) } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { report: true },
    });

    const totalPassed = executions.reduce((s, e) => s + e.passedTests, 0);
    const totalFailed = executions.reduce((s, e) => s + e.failedTests, 0);
    const totalTests = executions.reduce((s, e) => s + e.totalTests, 0);

    return {
      projects: projects.length,
      workflows: workflows.length,
      testSuites: suites.length,
      executions: executions.length,
      totalTests, totalPassed, totalFailed,
      passRate: totalTests > 0 ? Math.round((totalPassed / totalTests) * 100) : 0,
      recentExecutions: executions.slice(0, 10),
    };
  }

  private esc(s: string): string {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  private escXml(s: string): string {
    return this.esc(s).replace(/"/g, '&quot;');
  }

  private safeParse(val: any, fallback: any) {
    if (!val) return fallback;
    try { return typeof val === 'string' ? JSON.parse(val) : val; } catch { return fallback; }
  }
}
