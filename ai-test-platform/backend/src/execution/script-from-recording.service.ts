import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

/**
 * Converts recorded browser actions directly into an executable Playwright script.
 * No AI required — pure deterministic mapping of recorded steps.
 */
@Injectable()
export class ScriptFromRecordingService {
  private readonly logger = new Logger(ScriptFromRecordingService.name);

  constructor(private prisma: PrismaService) {}

  async generateFromSession(sessionId: string): Promise<string> {
    const session = await this.prisma.recordedSession.findUnique({
      where: { id: sessionId },
      include: {
        actions: { orderBy: { sequence: 'asc' } },
        networkLogs: true,
      },
    });
    if (!session) throw new Error('Session not found');

    const steps = this.buildSteps(session.actions);
    return this.renderScript(steps, session);
  }

  private buildSteps(actions: any[]): PlaywrightStep[] {
    const steps: PlaywrightStep[] = [];
    let lastUrl = '';

    for (const action of actions) {
      const el = this.parseElement(action.elementData);

      switch (action.type) {
        case 'navigation':
          if (action.url !== lastUrl) {
            steps.push({ type: 'navigate', url: action.url, description: `Navigate to ${action.url}` });
            lastUrl = action.url;
          }
          break;

        case 'click': {
          const sel = this.bestSelector(el);
          if (!sel) break;
          steps.push({
            type: 'click',
            selector: sel,
            description: `Click "${el?.text || el?.ariaLabel || el?.placeholder || el?.id || sel}"`,
            elementInfo: el,
          });
          break;
        }

        case 'input':
        case 'change': {
          if (!el || !action.inputValue) break;
          const sel = this.bestSelector(el);
          if (!sel) break;
          steps.push({
            type: 'fill',
            selector: sel,
            value: action.isSensitive ? '' : action.inputValue,
            description: `Fill "${el.placeholder || el.name || el.labelText || sel}" with "${action.isSensitive ? '***' : action.inputValue}"`,
            elementInfo: el,
            required: el.required || false,
          });
          break;
        }

        case 'select': {
          const sel = this.bestSelector(el);
          if (!sel || !action.inputValue) break;
          steps.push({
            type: 'select',
            selector: sel,
            value: action.inputValue,
            description: `Select "${action.inputValue}" in "${el?.name || sel}"`,
            elementInfo: el,
          });
          break;
        }

        case 'checkbox':
        case 'radio': {
          const sel = this.bestSelector(el);
          if (!sel) break;
          const checked = action.inputValue === 'true';
          steps.push({
            type: checked ? 'check' : 'uncheck',
            selector: sel,
            description: `${checked ? 'Check' : 'Uncheck'} "${el?.labelText || sel}"`,
            elementInfo: el,
          });
          break;
        }

        case 'form-submit': {
          steps.push({
            type: 'submit',
            selector: this.bestSelector(el) || 'form',
            description: 'Submit form',
            elementInfo: el,
          });
          break;
        }

        case 'keydown': {
          if (action.inputValue === 'Enter') {
            steps.push({ type: 'key', key: 'Enter', description: 'Press Enter', elementInfo: el });
          }
          break;
        }
      }
    }

    // Deduplicate consecutive identical fills (keep last)
    return this.deduplicateFills(steps);
  }

  private deduplicateFills(steps: PlaywrightStep[]): PlaywrightStep[] {
    const result: PlaywrightStep[] = [];
    for (let i = 0; i < steps.length; i++) {
      const curr = steps[i];
      const next = steps[i + 1];
      if (
        curr.type === 'fill' &&
        next?.type === 'fill' &&
        curr.selector === next.selector
      ) {
        continue; // skip intermediate fills for same element
      }
      result.push(curr);
    }
    return result;
  }

  private bestSelector(el: any): string | null {
    if (!el) return null;
    if (el.dataTestId) return `[data-testid="${el.dataTestId}"]`;
    if (el.id) return `#${el.id}`;
    if (el.ariaLabel) return `[aria-label="${el.ariaLabel}"]`;
    if (el.name && ['input', 'select', 'textarea'].includes(el.tagName)) {
      return `${el.tagName}[name="${el.name}"]`;
    }
    if (el.placeholder) return `[placeholder="${el.placeholder}"]`;
    if (el.cssSelector) return el.cssSelector;
    if (el.xpath) return `xpath=${el.xpath}`;
    return null;
  }

  private parseElement(raw: string): any {
    try { return JSON.parse(raw || '{}'); } catch { return {}; }
  }

  private renderScript(steps: PlaywrightStep[], session: any): string {
    const stepCode = steps.map((step, i) => this.stepToCode(step, i)).join('\n\n');

    return `import { test, expect, Page, Request, Response } from '@playwright/test';

// ================================================================
// Auto-generated from recording: ${session.name}
// Session ID: ${session.id}
// Recorded: ${new Date(session.createdAt).toLocaleString()}
// Total steps: ${steps.length}
// ================================================================

const BASE_URL = process.env.BASE_URL || '${session.startUrl}';

test.use({
  headless: false,            // User can watch execution
  slowMo: 500,                // Slow enough to follow
  screenshot: 'on',           // Always capture screenshots
  video: 'on',                // Record video
  trace: 'on',                // Full trace for debugging
});

test('${session.name}', async ({ page }) => {
  // Capture all network activity
  const networkLog: any[] = [];
  const consoleErrors: string[] = [];
  const validationErrors: string[] = [];

  page.on('request', (req: Request) => {
    if (!req.url().includes('localhost:3001')) {
      networkLog.push({ type: 'request', method: req.method(), url: req.url(), timestamp: Date.now() });
    }
  });

  page.on('response', async (res: Response) => {
    if (!res.url().includes('localhost:3001')) {
      const entry: any = { type: 'response', status: res.status(), url: res.url(), timestamp: Date.now() };
      if (res.status() >= 400) {
        try { entry.body = await res.text(); } catch {}
        entry.failed = true;
      }
      networkLog.push(entry);
    }
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  page.on('pageerror', (err) => consoleErrors.push(err.message));

  try {
${stepCode}

    // ── Post-execution checks ──────────────────────────────────
    // Check for visible validation error messages on the page
    const errorSelectors = [
      '[class*="error"]', '[class*="invalid"]', '[class*="alert"]',
      '[role="alert"]', '.field-error', '.form-error',
      '[aria-invalid="true"]', '[data-error]',
    ];
    for (const sel of errorSelectors) {
      const els = page.locator(sel);
      const count = await els.count();
      for (let i = 0; i < count; i++) {
        const text = await els.nth(i).textContent();
        if (text?.trim()) validationErrors.push(text.trim());
      }
    }

    // Check for required fields not filled
    const requiredInputs = page.locator('input[required]:not([type="hidden"]), select[required], textarea[required]');
    const reqCount = await requiredInputs.count();
    for (let i = 0; i < reqCount; i++) {
      const val = await requiredInputs.nth(i).inputValue().catch(() => '');
      const name = await requiredInputs.nth(i).getAttribute('name') ||
                   await requiredInputs.nth(i).getAttribute('placeholder') || 'unknown';
      if (!val) validationErrors.push(\`Required field "\${name}" is empty\`);
    }

    // Attach diagnostics to test report
    const failedRequests = networkLog.filter(n => n.failed);
    if (failedRequests.length) {
      test.info().annotations.push({
        type: 'api-failures',
        description: JSON.stringify(failedRequests.map(r => \`\${r.status} \${r.url}\`)),
      });
    }
    if (consoleErrors.length) {
      test.info().annotations.push({ type: 'console-errors', description: consoleErrors.join(' | ') });
    }
    if (validationErrors.length) {
      test.info().annotations.push({ type: 'validation-errors', description: validationErrors.join(' | ') });
    }

    // Attach full network log as test attachment
    await test.info().attach('network-log.json', {
      contentType: 'application/json',
      body: Buffer.from(JSON.stringify(networkLog, null, 2)),
    });

    // Final assertions
    expect(failedRequests.length, \`\${failedRequests.length} API request(s) failed: \${failedRequests.map(r => r.url).join(', ')}\`).toBe(0);
    expect(consoleErrors.length, \`Console errors: \${consoleErrors.join('; ')}\`).toBe(0);
    expect(validationErrors.length, \`Validation errors: \${validationErrors.join('; ')}\`).toBe(0);

  } catch (err) {
    // Screenshot on any failure
    await page.screenshot({ path: \`test-results/failure-\${Date.now()}.png\`, fullPage: true });
    throw err;
  }
});
`;
  }

  private stepToCode(step: PlaywrightStep, index: number): string {
    const indent = '    ';
    const comment = `${indent}// Step ${index + 1}: ${step.description}`;

    switch (step.type) {
      case 'navigate':
        return `${comment}
${indent}await page.goto('${step.url}', { waitUntil: 'networkidle' });
${indent}await page.waitForLoadState('domcontentloaded');`;

      case 'click':
        return `${comment}
${indent}await page.waitForSelector('${step.selector}', { state: 'visible', timeout: 10000 });
${indent}await page.click('${step.selector}');
${indent}await page.waitForTimeout(300);`;

      case 'fill':
        return `${comment}
${indent}await page.waitForSelector('${step.selector}', { state: 'visible', timeout: 10000 });
${indent}await page.fill('${step.selector}', ${JSON.stringify(step.value || '')});`;

      case 'select':
        return `${comment}
${indent}await page.selectOption('${step.selector}', ${JSON.stringify(step.value || '')});`;

      case 'check':
        return `${comment}
${indent}await page.check('${step.selector}');`;

      case 'uncheck':
        return `${comment}
${indent}await page.uncheck('${step.selector}');`;

      case 'submit':
        return `${comment}
${indent}await page.locator('${step.selector}').evaluate((form: any) => form.requestSubmit?.() || form.submit?.());
${indent}await page.waitForTimeout(1000);`;

      case 'key':
        return `${comment}
${indent}await page.keyboard.press('${step.key}');
${indent}await page.waitForTimeout(500);`;

      default:
        return `${indent}// Skipped: ${step.description}`;
    }
  }
}

interface PlaywrightStep {
  type: 'navigate' | 'click' | 'fill' | 'select' | 'check' | 'uncheck' | 'submit' | 'key';
  description: string;
  selector?: string;
  url?: string;
  value?: string;
  key?: string;
  elementInfo?: any;
  required?: boolean;
}
