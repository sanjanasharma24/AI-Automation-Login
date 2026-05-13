import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { chromium, Browser, BrowserContext, Page } from 'playwright';
import * as fs from 'fs';
import * as path from 'path';

interface RecordingInstance {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  sessionId: string;
  startedAt: Date;
}

@Injectable()
export class BrowserRecorderService implements OnModuleDestroy {
  private readonly logger = new Logger(BrowserRecorderService.name);
  private instances = new Map<string, RecordingInstance>();

  private get recorderScript(): string {
    const scriptPath = path.join(process.cwd(), '..', 'recorder-script', 'recorder.js');
    try {
      return fs.readFileSync(scriptPath, 'utf-8');
    } catch {
      this.logger.error(`Recorder script not found at ${scriptPath}`);
      return '';
    }
  }

  async launchBrowser(sessionId: string, startUrl: string, apiUrl: string): Promise<void> {
    if (this.instances.has(sessionId)) {
      this.logger.warn(`Browser already open for session ${sessionId}`);
      return;
    }

    this.logger.log(`Launching recorder browser for session ${sessionId} → ${startUrl}`);

    const browser = await chromium.launch({
      headless: false,
      slowMo: 50,
      args: [
        '--start-maximized',
        '--disable-blink-features=AutomationControlled',
        '--no-sandbox',
        '--disable-web-security',
      ],
    });

    const context = await browser.newContext({
      viewport: null,
      ignoreHTTPSErrors: true,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
    });

    const page = await context.newPage();

    // Register the instance NOW — before navigation — so the browser is always tracked
    // even if goto fails (user can manually navigate in the headed window)
    this.instances.set(sessionId, { browser, context, page, sessionId, startedAt: new Date() });

    // Auto-cleanup when browser is closed by the user
    browser.on('disconnected', () => {
      this.logger.log(`Browser disconnected for session ${sessionId}`);
      this.instances.delete(sessionId);
    });

    // Re-inject recorder on every page load (handles SPA navigations, new URLs, etc.)
    page.on('load', async () => {
      await this.injectAndStart(page, sessionId, apiUrl).catch(() => {});
    });

    // Also handle popups / new tabs
    context.on('page', async (newPage) => {
      newPage.on('load', async () => {
        await this.injectAndStart(newPage, sessionId, apiUrl).catch(() => {});
      });
    });

    // Navigate to start URL — catch errors so the browser stays open on failure
    try {
      await page.goto(startUrl, { waitUntil: 'commit', timeout: 30000 });
      await this.injectAndStart(page, sessionId, apiUrl);
      this.logger.log(`Recorder browser navigated to ${startUrl} for session ${sessionId}`);
    } catch (err: any) {
      // Navigation failed (bad URL, server not running, etc.) — browser stays open
      // so the user can manually navigate to the correct URL
      this.logger.warn(`Navigation to ${startUrl} failed (${err.message}). Browser is open — user can navigate manually.`);
    }
  }

  async stopBrowser(sessionId: string): Promise<void> {
    const instance = this.instances.get(sessionId);
    if (!instance) return;

    try {
      // Gracefully flush remaining actions
      await instance.page.evaluate(() => {
        const r = (window as any).AITestRecorder;
        if (r?.isRecording) r.stop();
      }).catch(() => {});
      await new Promise(r => setTimeout(r, 800));
    } catch {}

    try { await instance.browser.close(); } catch {}
    this.instances.delete(sessionId);
    this.logger.log(`Recorder browser closed for session ${sessionId}`);
  }

  isRecording(sessionId: string): boolean {
    return this.instances.has(sessionId);
  }

  async onModuleDestroy() {
    for (const [, instance] of this.instances) {
      try { await instance.browser.close(); } catch {}
    }
    this.instances.clear();
  }

  private async injectAndStart(page: Page, sessionId: string, apiUrl: string): Promise<void> {
    await page.evaluate(
      ({ script, sessionId, apiUrl }) => {
        // Only inject if not already recording
        if ((window as any).AITestRecorder?.isRecording) return;
        const el = document.createElement('script');
        el.textContent = script;
        document.head.appendChild(el);
        setTimeout(() => {
          (window as any).AITestRecorder?.start({ sessionId, apiUrl });
        }, 200);
      },
      { script: this.recorderScript, sessionId, apiUrl },
    );
  }
}
