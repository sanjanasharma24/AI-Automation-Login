import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as path from 'path';
import * as fs from 'fs';
import { chromium, firefox, webkit, Browser, BrowserContext, Page } from 'playwright';
import { PrismaService } from '../common/prisma.service';
import { QueueService } from '../queue/queue.service';
import { TestingGateway } from '../websocket/testing.gateway';
import { ScriptFromRecordingService } from './script-from-recording.service';

@Injectable()
export class ExecutionService implements OnModuleInit {
  private readonly logger = new Logger(ExecutionService.name);
  private storageBase: string;

  constructor(
    private prisma: PrismaService,
    private queue: QueueService,
    private gateway: TestingGateway,
    private config: ConfigService,
    private scriptGen: ScriptFromRecordingService,
  ) {
    this.storageBase = this.config.get<string>('app.storageBase') || './storage';
  }

  onModuleInit() {
    this.queue.registerHandler('execute-tests', async (job) => {
      return this.runExecution(job.payload.executionId, job.id);
    });
  }

  async createExecution(dto: any): Promise<any> {
    if (!dto.suiteId) throw new NotFoundException('suiteId is required');
    const suite = await this.prisma.testSuite.findUnique({
      where: { id: dto.suiteId },
      include: { testCases: true },
    });
    if (!suite) throw new NotFoundException('Test suite not found');

    const execution = await this.prisma.testExecution.create({
      data: {
        suiteId: dto.suiteId,
        environmentId: dto.environmentId || null,
        browser: dto.browser || 'chromium',
        status: 'pending',
        totalTests: suite.testCases.length,
      },
    });

    const jobId = await this.queue.enqueue('execute-tests', { executionId: execution.id }, (progress, message) => {
      this.gateway.emitExecutionProgress(execution.id, { progress, message });
    });

    return { execution, jobId };
  }

  // Direct execution from a recorded session — generates script on the fly
  async executeFromSession(sessionId: string, browser = 'chromium'): Promise<any> {
    const session = await this.prisma.recordedSession.findUnique({
      where: { id: sessionId },
      include: { workflow: true },
    });
    if (!session) throw new NotFoundException('Session not found');

    // Create or get a test suite for this session
    let suite = await this.prisma.testSuite.findFirst({ where: { sessionId } });
    if (!suite) {
      suite = await this.prisma.testSuite.create({
        data: {
          name: `${session.name} — Execution`,
          sessionId: session.id,
          workflowId: session.workflowId,
          status: 'ready',
        },
      });
      // Create one test case representing the full recorded flow
      await this.prisma.testCase.create({
        data: {
          suiteId: suite.id,
          name: session.name,
          description: 'Full recorded flow',
          type: 'positive',
          priority: 'critical',
          steps: JSON.stringify([{ action: `execute_recording:${sessionId}` }]),
        },
      });
    }

    const execution = await this.prisma.testExecution.create({
      data: {
        suiteId: suite.id,
        browser,
        status: 'pending',
        totalTests: 1,
      },
    });

    const jobId = await this.queue.enqueue(
      'execute-tests',
      { executionId: execution.id, sessionId },
      (progress, message) => this.gateway.emitExecutionProgress(execution.id, { progress, message }),
    );

    return { execution, jobId };
  }

  private async runExecution(executionId: string, jobId: string): Promise<any> {
    // Give the HTTP response time to reach the frontend so it can join the WebSocket room
    // before we start emitting progress events (queue starts jobs synchronously)
    await new Promise(r => setTimeout(r, 2000));
    this.queue.updateProgress(jobId, 5, 'Loading test data...');

    const execution = await this.prisma.testExecution.findUnique({
      where: { id: executionId },
      include: {
        suite: { include: { testCases: true, session: true } },
        environment: true,
      },
    });
    if (!execution) throw new Error('Execution not found');

    await this.prisma.testExecution.update({
      where: { id: executionId },
      data: { status: 'running', startedAt: new Date() },
    });

    const screenshotsDir = path.join(this.storageBase, 'screenshots', executionId);
    const videosDir = path.join(this.storageBase, 'videos', executionId);
    const tracesDir = path.join(this.storageBase, 'traces', executionId);
    fs.mkdirSync(screenshotsDir, { recursive: true });
    fs.mkdirSync(videosDir, { recursive: true });
    fs.mkdirSync(tracesDir, { recursive: true });

    this.queue.updateProgress(jobId, 10, `Launching ${execution.browser} browser (headed)...`);

    let browser: Browser;
    try {
      browser = await this.launchBrowser(execution.browser);
    } catch (error) {
      await this.failExecution(executionId, `Browser launch failed: ${error.message}`);
      throw error;
    }

    const results: any[] = [];
    const testCases = execution.suite.testCases;
    let passed = 0, failed = 0, skipped = 0;

    for (let i = 0; i < testCases.length; i++) {
      const tc = testCases[i];
      const progress = 15 + Math.round((i / testCases.length) * 75);
      this.queue.updateProgress(jobId, progress, `Running: ${tc.name}`);
      this.gateway.emitExecutionProgress(executionId, {
        progress, message: `Running: ${tc.name}`, current: i + 1, total: testCases.length,
      });

      const context = await browser.newContext({
        recordVideo: { dir: videosDir, size: { width: 1280, height: 720 } },
        viewport: { width: 1280, height: 720 },
      });
      await context.tracing.start({ screenshots: true, snapshots: true, sources: true });

      const page = await context.newPage();
      const networkLog: NetworkEntry[] = [];
      const consoleErrors: string[] = [];
      const validationErrors: string[] = [];

      // Intercept all network activity
      page.on('request', (req) => {
        networkLog.push({
          type: 'request',
          method: req.method(),
          url: req.url(),
          timestamp: Date.now(),
          postData: req.postData() || undefined,
        });
      });

      page.on('response', async (res) => {
        const entry: NetworkEntry = {
          type: 'response',
          method: res.request().method(),
          url: res.url(),
          status: res.status(),
          timestamp: Date.now(),
        };
        if (res.status() >= 400) {
          try { entry.body = await res.text(); } catch {}
          entry.failed = true;
        }
        networkLog.push(entry);
      });

      page.on('console', (msg) => {
        if (msg.type() === 'error' || msg.type() === 'warning') {
          consoleErrors.push(`[${msg.type().toUpperCase()}] ${msg.text()}`);
        }
      });

      page.on('pageerror', (err) => consoleErrors.push(`[PAGE ERROR] ${err.message}`));

      const startTime = Date.now();
      let status = 'passed';
      let errorMessage: string | undefined;
      let stackTrace: string | undefined;
      let screenshotPath: string | undefined;
      let videoPath: string | undefined;
      let tracePath: string | undefined;
      const stepResults: StepResult[] = [];

      try {
        const steps = JSON.parse(tc.steps || '[]');

        for (const step of steps) {
          // Check if this is a "run full recording" step
          if (step.action?.startsWith('execute_recording:')) {
            const sid = step.action.split(':')[1];
            await this.executeRecordedSession(page, sid, stepResults);
          } else {
            const stepResult = await this.executeStep(page, step, execution.environment?.baseUrl || '');
            stepResults.push(stepResult);
            if (!stepResult.passed) throw new Error(`Step failed: ${stepResult.description} — ${stepResult.error}`);
          }
        }

        // ── Post-execution validation checks ──────────────────
        await this.runValidationChecks(page, validationErrors);

        // Report validation/API issues as test failures
        const failedApis = networkLog.filter(n => n.failed);
        if (failedApis.length) {
          const msg = failedApis.map(r => `${r.status} ${r.method} ${r.url}${r.body ? ` → ${r.body.substring(0, 200)}` : ''}`).join('\n');
          throw new Error(`${failedApis.length} API request(s) failed:\n${msg}`);
        }
        if (validationErrors.length) {
          throw new Error(`Validation errors detected:\n${validationErrors.join('\n')}`);
        }
        if (consoleErrors.filter(e => e.startsWith('[PAGE ERROR]')).length) {
          throw new Error(`Page errors:\n${consoleErrors.filter(e => e.startsWith('[PAGE ERROR]')).join('\n')}`);
        }

        passed++;
        status = 'passed';
      } catch (error) {
        failed++;
        status = 'failed';
        errorMessage = error.message;
        stackTrace = error.stack;

        screenshotPath = path.join(screenshotsDir, `${tc.id}_failure.png`);
        try {
          await page.screenshot({ path: screenshotPath, fullPage: true });
        } catch { screenshotPath = undefined; }
      } finally {
        tracePath = path.join(tracesDir, `${tc.id}_trace.zip`);
        try { await context.tracing.stop({ path: tracePath }); } catch { tracePath = undefined; }

        try {
          const video = await page.video();
          if (video) {
            const vp = path.join(videosDir, `${tc.id}.webm`);
            await video.saveAs(vp);
            videoPath = vp;
          }
        } catch {}

        await context.close();
      }

      const duration = Date.now() - startTime;
      const result = await this.prisma.testResult.create({
        data: {
          executionId,
          testCaseId: tc.id,
          status,
          duration,
          errorMessage,
          stackTrace,
          screenshot: screenshotPath,
          videoPath,
          tracePath,
          networkLogs: JSON.stringify(networkLog),
          consoleLogs: JSON.stringify(consoleErrors),
          steps: JSON.stringify(stepResults),
        },
      });

      results.push({ ...result, networkLog, consoleErrors, validationErrors });
      this.gateway.emitTestResult(executionId, {
        ...result,
        testCaseName: tc.name,
        networkLog,
        consoleErrors,
        validationErrors,
      });
    }

    await browser.close();

    const endTime = new Date();
    const totalDuration = execution.startedAt
      ? endTime.getTime() - new Date(execution.startedAt).getTime()
      : 0;

    const completed = await this.prisma.testExecution.update({
      where: { id: executionId },
      data: {
        status: failed > 0 ? 'failed' : 'passed',
        completedAt: endTime,
        duration: Math.round(totalDuration / 1000),
        passedTests: passed,
        failedTests: failed,
        skippedTests: skipped,
      },
    });

    this.queue.updateProgress(jobId, 100, 'Execution complete');
    this.gateway.emitExecutionComplete(executionId, {
      status: failed > 0 ? 'failed' : 'passed',
      passed, failed, skipped,
      total: testCases.length,
      duration: totalDuration,
    });

    return completed;
  }

  private async executeRecordedSession(page: Page, sessionId: string, stepResults: StepResult[]) {
    const session = await this.prisma.recordedSession.findUnique({
      where: { id: sessionId },
      include: { actions: { orderBy: { sequence: 'asc' } } },
    });
    if (!session) throw new Error('Recorded session not found');

    let lastUrl = '';

    for (const action of session.actions) {
      const el = this.parseElement(action.elementData);
      const sel = this.bestSelector(el);

      const step: StepResult = {
        sequence: action.sequence,
        type: action.type,
        description: this.describeAction(action, el),
        selector: sel || undefined,
        passed: true,
      };

      try {
        switch (action.type) {
          case 'navigation':
            if (action.url !== lastUrl) {
              await page.goto(action.url, { waitUntil: 'networkidle', timeout: 30000 });
              await page.waitForLoadState('domcontentloaded');
              lastUrl = action.url;
            }
            break;

          case 'click':
            if (sel) {
              await page.waitForSelector(sel, { state: 'visible', timeout: 10000 });
              await page.click(sel);
              await page.waitForTimeout(300);
            }
            break;

          case 'input':
          case 'change':
            if (sel && action.inputValue !== null) {
              await page.waitForSelector(sel, { state: 'visible', timeout: 10000 });
              await page.fill(sel, action.isSensitive ? '' : (action.inputValue || ''));
            }
            break;

          case 'select':
            if (sel && action.inputValue) {
              await page.selectOption(sel, action.inputValue);
            }
            break;

          case 'checkbox':
          case 'radio':
            if (sel) {
              if (action.inputValue === 'true') await page.check(sel);
              else await page.uncheck(sel);
            }
            break;

          case 'keydown':
            if (action.inputValue === 'Enter') {
              await page.keyboard.press('Enter');
              await page.waitForTimeout(500);
            }
            break;

          case 'form-submit':
            await page.keyboard.press('Enter');
            await page.waitForTimeout(1000);
            break;
        }

        step.passed = true;
        step.screenshotBase64 = await this.captureStepScreenshot(page);
      } catch (error) {
        step.passed = false;
        step.error = error.message;
        throw error;
      } finally {
        stepResults.push(step);
      }
    }
  }

  private async runValidationChecks(page: Page, validationErrors: string[]) {
    const errorSelectors = [
      '[class*="error"]:not(script)',
      '[class*="invalid"]:not(input)',
      '[role="alert"]',
      '.field-error', '.form-error', '.error-message',
      '[aria-invalid="true"]',
      '[data-error]',
      '.ant-form-item-explain-error',  // Ant Design
      '.el-form-item__error',          // Element UI
      '.invalid-feedback',             // Bootstrap
      '.MuiFormHelperText-root.Mui-error', // MUI
    ];

    for (const sel of errorSelectors) {
      try {
        const els = page.locator(sel);
        const count = await els.count();
        for (let i = 0; i < count; i++) {
          const text = await els.nth(i).textContent().catch(() => '');
          if (text?.trim() && text.trim().length > 1) {
            validationErrors.push(`UI Error: ${text.trim()}`);
          }
        }
      } catch {}
    }

    // Required but empty fields
    try {
      const required = page.locator('input[required]:not([type="hidden"]):not([type="submit"]), select[required], textarea[required]');
      const count = await required.count();
      for (let i = 0; i < count; i++) {
        const val = await required.nth(i).inputValue().catch(() => '');
        if (!val) {
          const name = await required.nth(i).getAttribute('name') ||
                       await required.nth(i).getAttribute('placeholder') ||
                       await required.nth(i).getAttribute('id') || 'unknown';
          validationErrors.push(`Required field "${name}" is empty`);
        }
      }
    } catch {}
  }

  private async captureStepScreenshot(page: Page): Promise<string | undefined> {
    try {
      const buf = await page.screenshot({ fullPage: false });
      return buf.toString('base64');
    } catch { return undefined; }
  }

  private async executeStep(page: Page, step: any, baseUrl: string): Promise<StepResult> {
    const result: StepResult = { type: step.action, description: step.action, passed: true };
    try {
      const action = (step.action || '').toLowerCase();
      if (action.startsWith('navigate') || action.startsWith('go to')) {
        const url = step.url || action.replace(/^(navigate to|go to)\s+/, '').trim();
        const full = url.startsWith('http') ? url : `${baseUrl}${url}`;
        await page.goto(full, { waitUntil: 'networkidle' });
      } else if (action.includes('click') && step.selector) {
        await page.waitForSelector(step.selector, { state: 'visible', timeout: 10000 });
        await page.click(step.selector);
      } else if ((action.includes('fill') || action.includes('type')) && step.selector) {
        await page.fill(step.selector, step.value || '');
      }
      result.passed = true;
    } catch (error) {
      result.passed = false;
      result.error = error.message;
    }
    return result;
  }

  private async launchBrowser(browserName: string): Promise<Browser> {
    const opts = {
      headless: false,   // User watches the execution
      slowMo: 400,       // Slow enough to follow visually
    };
    switch (browserName) {
      case 'firefox': return firefox.launch(opts);
      case 'webkit': return webkit.launch(opts);
      default: return chromium.launch(opts);
    }
  }

  private async failExecution(executionId: string, error: string) {
    await this.prisma.testExecution.update({
      where: { id: executionId },
      data: { status: 'failed', completedAt: new Date(), errorLog: error },
    });
  }

  async getExecution(executionId: string) {
    const execution = await this.prisma.testExecution.findUnique({
      where: { id: executionId },
      include: {
        results: {
          include: { testCase: true },
          orderBy: { createdAt: 'asc' },
        },
        suite: { include: { workflow: true } },
        environment: true,
        report: true,
      },
    });
    if (!execution) throw new NotFoundException('Execution not found');

    // Parse JSON fields in results
    return {
      ...execution,
      results: execution.results.map(r => ({
        ...r,
        networkLogs: this.safeParse(r.networkLogs, []),
        consoleLogs: this.safeParse(r.consoleLogs, []),
        steps: this.safeParse(r.steps, []),
      })),
    };
  }

  async getExecutionsBySuite(suiteId: string) {
    return this.prisma.testExecution.findMany({
      where: { suiteId },
      include: { report: true, environment: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async cancelExecution(executionId: string) {
    return this.prisma.testExecution.update({
      where: { id: executionId },
      data: { status: 'cancelled', completedAt: new Date() },
    });
  }

  private bestSelector(el: any): string | null {
    if (!el) return null;
    if (el.dataTestId) return `[data-testid="${el.dataTestId}"]`;
    if (el.id) return `#${el.id}`;
    if (el.ariaLabel) return `[aria-label="${el.ariaLabel}"]`;
    if (el.name && ['input', 'select', 'textarea'].includes(el.tagName)) return `${el.tagName}[name="${el.name}"]`;
    if (el.placeholder) return `[placeholder="${el.placeholder}"]`;
    if (el.cssSelector) return el.cssSelector;
    return null;
  }

  private parseElement(raw: string): any {
    try { return JSON.parse(raw || '{}'); } catch { return {}; }
  }

  private describeAction(action: any, el: any): string {
    const label = el?.text || el?.ariaLabel || el?.placeholder || el?.name || el?.id || action.type;
    switch (action.type) {
      case 'click': return `Click "${label}"`;
      case 'input': return `Type "${action.isSensitive ? '***' : action.inputValue}" into "${label}"`;
      case 'navigation': return `Navigate to ${action.url}`;
      case 'select': return `Select "${action.inputValue}" in "${label}"`;
      case 'form-submit': return 'Submit form';
      default: return `${action.type} on "${label}"`;
    }
  }

  private safeParse(val: any, fallback: any) {
    if (!val) return fallback;
    try { return typeof val === 'string' ? JSON.parse(val) : val; } catch { return fallback; }
  }
}

interface NetworkEntry {
  type: 'request' | 'response';
  method: string;
  url: string;
  status?: number;
  timestamp: number;
  failed?: boolean;
  body?: string;
  postData?: string;
}

interface StepResult {
  sequence?: number;
  type?: string;
  description: string;
  selector?: string;
  passed: boolean;
  error?: string;
  screenshotBase64?: string;
}
