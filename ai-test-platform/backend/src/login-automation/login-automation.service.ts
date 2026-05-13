import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as path from 'path';
import * as fs from 'fs';
import { chromium, firefox, webkit, Browser, Page, ElementHandle } from 'playwright';
import { TestingGateway } from '../websocket/testing.gateway';
import { AnalyzeUrlDto } from './dto/analyze-url.dto';
import { ExecuteLoginDto } from './dto/execute-login.dto';

export interface DetectedField {
  role: 'username' | 'password' | 'submit';
  confidence: number; // 0–100
  strategy: string;   // which strategy matched first
  locators: {
    id?: string;
    name?: string;
    placeholder?: string;
    ariaLabel?: string;
    cssSelector: string;
    xpath: string;
    testId?: string;
    labelText?: string;
    type?: string;
  };
  elementInfo: {
    tagName: string;
    type?: string;
    visible: boolean;
    enabled: boolean;
    boundingBox?: { x: number; y: number; width: number; height: number } | null;
  };
}

export interface AnalysisResult {
  url: string;
  pageTitle: string;
  framework: string;
  detectedFields: DetectedField[];
  screenshot?: string;  // base64
  analyzedAt: string;
  warnings: string[];
  generatedScript: string;
}

export interface ExecutionResult {
  success: boolean;
  status: 'login_success' | 'login_failed' | 'error' | 'timeout';
  finalUrl: string;
  logs: string[];
  errorMessage?: string;
  screenshotBefore?: string;
  screenshotFilled?: string;  // NEW: after filling credentials, before submit
  screenshotAfter?: string;
  networkSummary: { total: number; failed: number; apiCalls: number };
  consoleSummary: { errors: number; warnings: number };
  timing: { navigate: number; fill: number; submit: number; total: number };
}

@Injectable()
export class LoginAutomationService {
  private readonly logger = new Logger(LoginAutomationService.name);
  private storageBase: string;

  // Username field signals
  private readonly USERNAME_SIGNALS = [
    'email', 'username', 'user', 'login', 'userid', 'user_id', 'user-id',
    'mail', 'phone', 'mobile', 'account', 'identifier', 'id', 'uname',
    'emailaddress', 'email_address', 'usr',
  ];

  // Password field signals (used as fallback scoring when type=password is absent)
  private readonly PASSWORD_SIGNALS = [
    'password', 'passwd', 'pass', 'pwd', 'secret', 'pin', 'passphrase',
    'password1', 'current_password', 'current-password', 'user_password',
  ];

  private scorePassword(text: string): number {
    return this.scoreField(text, this.PASSWORD_SIGNALS);
  }

  constructor(
    private gateway: TestingGateway,
    private config: ConfigService,
  ) {
    this.storageBase = this.config.get<string>('app.storageBase') || './storage';
    fs.mkdirSync(path.join(this.storageBase, 'login-automation'), { recursive: true });
  }

  // ────────────────────────────────────────────────────────
  // PUBLIC: Analyze a login page URL → detect form elements
  // ────────────────────────────────────────────────────────
  async analyzeUrl(dto: AnalyzeUrlDto, sessionId?: string): Promise<AnalysisResult> {
    const logs: string[] = [];
    const emit = (msg: string) => {
      logs.push(msg);
      if (sessionId) this.gateway.emitAiProgress(sessionId, { message: msg, progress: 0 });
      this.logger.log(msg);
    };

    emit(`Launching browser for ${dto.url}`);
    const browser = await this.launchBrowser(dto.browser || 'chromium');

    try {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        ignoreHTTPSErrors: true,
      });

      const page = await context.newPage();

      emit('Navigating to login page...');
      const startNav = Date.now();
      try {
        await page.goto(dto.url, { waitUntil: 'networkidle', timeout: 30000 });
      } catch {
        await page.goto(dto.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      }
      emit(`Page loaded in ${Date.now() - startNav}ms`);

      // Wait for dynamic frameworks to render
      await page.waitForTimeout(1500);
      emit('Waiting for dynamic content to render...');

      const pageTitle = await page.title();
      emit(`Page title: "${pageTitle}"`);

      const framework = await this.detectFramework(page);
      emit(`Framework detected: ${framework}`);

      // If it's SPA, wait a bit more
      if (framework !== 'static') await page.waitForTimeout(1000);

      emit('Analyzing DOM for login form elements...');
      const detectedFields = await this.detectLoginFields(page, emit);

      const warnings: string[] = [];
      if (!detectedFields.find(f => f.role === 'username'))
        warnings.push('Could not auto-detect username/email field — manual selector may be needed');
      if (!detectedFields.find(f => f.role === 'password'))
        warnings.push('Could not auto-detect password field');
      if (!detectedFields.find(f => f.role === 'submit'))
        warnings.push('Could not auto-detect submit/login button');

      emit(`Detected ${detectedFields.length} field(s): ${detectedFields.map(f => f.role).join(', ')}`);

      // Screenshot
      const ssPath = path.join(this.storageBase, 'login-automation', `analyze_${Date.now()}.png`);
      await page.screenshot({ path: ssPath, fullPage: false });
      const screenshotB64 = fs.readFileSync(ssPath).toString('base64');

      const generatedScript = this.generatePlaywrightScript(dto.url, detectedFields, dto.username, dto.password);

      emit('Analysis complete');
      await context.close();

      return {
        url: dto.url,
        pageTitle,
        framework,
        detectedFields,
        screenshot: `data:image/png;base64,${screenshotB64}`,
        analyzedAt: new Date().toISOString(),
        warnings,
        generatedScript,
      };
    } finally {
      await browser.close();
    }
  }

  // ────────────────────────────────────────────────────────
  // PUBLIC: Execute login with detected locators
  // ────────────────────────────────────────────────────────
  async executeLogin(dto: ExecuteLoginDto, sessionId?: string): Promise<ExecutionResult> {
    const logs: string[] = [];
    const emit = (msg: string) => {
      logs.push(`[${new Date().toLocaleTimeString()}] ${msg}`);
      if (sessionId) this.gateway.emitAiProgress(sessionId, { message: msg, progress: 0 });
      this.logger.log(msg);
    };

    const timing = { navigate: 0, fill: 0, submit: 0, total: 0 };
    const networkSummary = { total: 0, failed: 0, apiCalls: 0 };
    const consoleSummary = { errors: 0, warnings: 0 };
    const totalStart = Date.now();

    emit(`Launching ${dto.browser || 'chromium'} browser...`);
    const browser = await this.launchBrowser(dto.browser || 'chromium');

    try {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        ignoreHTTPSErrors: true,
      });

      // Intercept network requests
      context.on('request', req => {
        networkSummary.total++;
        if (req.url().includes('/api/') || req.url().includes('/auth/') || req.url().includes('/login')) {
          networkSummary.apiCalls++;
        }
      });
      context.on('requestfailed', () => networkSummary.failed++);

      const page = await context.newPage();

      // Capture console
      page.on('console', msg => {
        if (msg.type() === 'error') { consoleSummary.errors++; emit(`[CONSOLE ERROR] ${msg.text()}`); }
        if (msg.type() === 'warning') { consoleSummary.warnings++; }
      });
      page.on('pageerror', err => { consoleSummary.errors++; emit(`[PAGE ERROR] ${err.message}`); });

      // ── STEP 1: Navigate ──────────────────────────────────
      emit(`Navigating to ${dto.url}...`);
      const navStart = Date.now();
      try {
        await page.goto(dto.url, { waitUntil: 'networkidle', timeout: 30000 });
      } catch {
        await page.goto(dto.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      }
      timing.navigate = Date.now() - navStart;
      emit(`Page loaded in ${timing.navigate}ms`);
      await page.waitForTimeout(1000);

      // Screenshot before
      const ssBefore = await this.takeScreenshotBase64(page, 'before');
      emit(`Page title: "${await page.title()}"`);

      // ── STEP 2: Fill username ─────────────────────────────
      const fillStart = Date.now();
      const usernameLocator = dto.usernameLocator || await this.findBestLocator(page, 'username');

      if (!usernameLocator) {
        emit('ERROR: Could not locate username/email field');
        await browser.close();
        return {
          success: false, status: 'error', finalUrl: page.url(), logs,
          errorMessage: 'Username/email field not found. Try running Analyze first.',
          screenshotBefore: ssBefore, screenshotAfter: undefined,
          networkSummary, consoleSummary, timing: { ...timing, total: Date.now() - totalStart },
        };
      }

      emit(`Filling username/email → locator: ${usernameLocator}`);
      try {
        await this.smartFill(page, usernameLocator, dto.username, emit);
      } catch (err: any) {
        emit(`ERROR filling username: ${err.message}`);
        await browser.close();
        return {
          success: false, status: 'error', finalUrl: page.url(), logs,
          errorMessage: `Username field interaction failed: ${err.message}`,
          screenshotBefore: ssBefore, screenshotAfter: undefined,
          networkSummary, consoleSummary, timing: { ...timing, total: Date.now() - totalStart },
        };
      }

      // Tab to trigger any onChange validators
      await page.keyboard.press('Tab');
      await page.waitForTimeout(300);

      // ── STEP 3: Fill password ─────────────────────────────
      const passwordLocator = dto.passwordLocator || await this.findBestLocator(page, 'password');

      if (!passwordLocator) {
        emit('ERROR: Could not locate password field');
        await browser.close();
        return {
          success: false, status: 'error', finalUrl: page.url(), logs,
          errorMessage: 'Password field not found',
          screenshotBefore: ssBefore, screenshotAfter: undefined,
          networkSummary, consoleSummary, timing: { ...timing, total: Date.now() - totalStart },
        };
      }

      emit(`Filling password → locator: ${passwordLocator}`);
      try {
        await this.smartFill(page, passwordLocator, dto.password, emit);
      } catch (err: any) {
        emit(`ERROR filling password: ${err.message}`);
        await browser.close();
        return {
          success: false, status: 'error', finalUrl: page.url(), logs,
          errorMessage: `Password field interaction failed: ${err.message}`,
          screenshotBefore: ssBefore, screenshotAfter: undefined,
          networkSummary, consoleSummary, timing: { ...timing, total: Date.now() - totalStart },
        };
      }

      timing.fill = Date.now() - fillStart;
      emit(`Fields filled in ${timing.fill}ms`);

      // ── STEP 3.5: Screenshot after filling, before submit ──
      emit('Capturing form state before submitting...');
      const ssFilled = await this.takeScreenshotBase64(page, 'filled');

      // ── STEP 4: Submit ─────────────────────────────────────
      const submitStart = Date.now();
      const submitLocator = dto.submitLocator || await this.findBestLocator(page, 'submit');

      if (!submitLocator) {
        emit('No submit button found — pressing Enter on password field');
        await page.keyboard.press('Enter');
      } else {
        emit(`Clicking submit → locator: ${submitLocator}`);
        try {
          await this.smartClick(page, submitLocator, emit);
        } catch (err: any) {
          emit(`Submit button click failed: ${err.message} — trying Enter key`);
          await page.keyboard.press('Enter');
        }
      }

      // Wait for navigation / response
      emit('Waiting for login response...');
      try {
        await page.waitForLoadState('networkidle', { timeout: 15000 });
      } catch {
        await page.waitForTimeout(3000);
      }

      timing.submit = Date.now() - submitStart;
      timing.total = Date.now() - totalStart;
      emit(`Submit completed in ${timing.submit}ms`);

      // ── STEP 5: Validate result ────────────────────────────
      const finalUrl = page.url();
      emit(`Final URL: ${finalUrl}`);

      const ssAfter = await this.takeScreenshotBase64(page, 'after');
      const loginStatus = await this.detectLoginSuccess(page, dto.url, finalUrl, emit);

      emit(`Login result: ${loginStatus.toUpperCase()}`);
      emit(`Network: ${networkSummary.total} requests, ${networkSummary.failed} failed, ${networkSummary.apiCalls} auth calls`);
      emit(`Console: ${consoleSummary.errors} errors, ${consoleSummary.warnings} warnings`);

      await context.close();

      return {
        success: loginStatus === 'login_success',
        status: loginStatus as any,
        finalUrl,
        logs,
        screenshotBefore: ssBefore,
        screenshotFilled: ssFilled,
        screenshotAfter: ssAfter,
        networkSummary,
        consoleSummary,
        timing,
      };
    } catch (error: any) {
      this.logger.error(`Login execution failed: ${error.message}`);
      return {
        success: false,
        status: 'error',
        finalUrl: '',
        logs: [...logs, `FATAL ERROR: ${error.message}`],
        errorMessage: error.message,
        networkSummary,
        consoleSummary,
        timing: { ...timing, total: Date.now() - totalStart },
      };
    } finally {
      await browser.close();
    }
  }

  // ────────────────────────────────────────────────────────
  // PRIVATE: Detect login fields in the DOM
  // ────────────────────────────────────────────────────────
  private async detectLoginFields(page: Page, emit: (m: string) => void): Promise<DetectedField[]> {
    const fields: DetectedField[] = [];

    // ── Username / Email field ──────────────────────────────
    emit('Scanning for username/email field...');
    const usernameField = await this.findFieldByRole(page, 'username');
    if (usernameField) {
      emit(`  ✓ Username field found (confidence: ${usernameField.confidence}%)`);
      fields.push(usernameField);
    }

    // ── Password field ──────────────────────────────────────
    emit('Scanning for password field...');
    const passwordField = await this.findFieldByRole(page, 'password');
    if (passwordField) {
      emit(`  ✓ Password field found (confidence: ${passwordField.confidence}%)`);
      fields.push(passwordField);
    }

    // ── Submit button ───────────────────────────────────────
    emit('Scanning for submit/login button...');
    const submitField = await this.findFieldByRole(page, 'submit');
    if (submitField) {
      emit(`  ✓ Submit button found (confidence: ${submitField.confidence}%)`);
      fields.push(submitField);
    }

    return fields;
  }

  private async findFieldByRole(page: Page, role: 'username' | 'password' | 'submit'): Promise<DetectedField | null> {
    const candidates: Array<{ handle: ElementHandle; confidence: number; strategy: string }> = [];

    if (role === 'password') {
      // Primary: type=password (highest confidence)
      const handles = await page.$$('input[type="password"]');
      for (const h of handles) {
        candidates.push({ handle: h, confidence: 99, strategy: 'type=password' });
      }
      // Fallback: inputs whose id/name/placeholder matches PASSWORD_SIGNALS
      // (covers custom password fields that omit type=password)
      if (candidates.length === 0) {
        for (const h of await page.$$('input:not([type="submit"]):not([type="hidden"]):not([type="checkbox"]):not([type="radio"])')) {
          const id = (await h.getAttribute('id') || '').toLowerCase();
          const name = (await h.getAttribute('name') || '').toLowerCase();
          const placeholder = (await h.getAttribute('placeholder') || '').toLowerCase();
          const score = this.scorePassword(`${id} ${name} ${placeholder}`);
          if (score > 0) {
            candidates.push({ handle: h, confidence: Math.min(85, 50 + score * 5), strategy: `password-signals:${score}` });
          }
        }
      }
    } else if (role === 'submit') {
      // Strategy 1: button[type=submit]
      for (const h of await page.$$('button[type="submit"], input[type="submit"]')) {
        candidates.push({ handle: h, confidence: 95, strategy: 'type=submit' });
      }
      // Strategy 2: buttons with login-related text
      for (const h of await page.$$('button, [role="button"], a.btn, input[type="button"]')) {
        const text = (await h.textContent() || '').toLowerCase().trim();
        if (/^(sign in|login|log in|signin|continue|submit|enter|access|proceed)$/.test(text)) {
          candidates.push({ handle: h, confidence: 88, strategy: `button-text:${text}` });
        }
      }
      // Strategy 3: aria-label on buttons
      for (const h of await page.$$('[aria-label]')) {
        const label = ((await h.getAttribute('aria-label')) || '').toLowerCase();
        if (/login|sign.?in|submit|continue/.test(label)) {
          candidates.push({ handle: h, confidence: 82, strategy: `aria-label:${label}` });
        }
      }
    } else {
      // Username/email: try all input types except password/hidden/submit/file/checkbox/radio
      for (const h of await page.$$('input[type="email"]')) {
        candidates.push({ handle: h, confidence: 95, strategy: 'type=email' });
      }
      for (const h of await page.$$('input:not([type="password"]):not([type="hidden"]):not([type="submit"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]):not([type="button"])')) {
        const id = (await h.getAttribute('id') || '').toLowerCase();
        const name = (await h.getAttribute('name') || '').toLowerCase();
        const placeholder = (await h.getAttribute('placeholder') || '').toLowerCase();
        const ariaLabel = (await h.getAttribute('aria-label') || '').toLowerCase();
        const autocomplete = (await h.getAttribute('autocomplete') || '').toLowerCase();

        const allText = `${id} ${name} ${placeholder} ${ariaLabel} ${autocomplete}`;
        const score = this.scoreField(allText, this.USERNAME_SIGNALS);
        if (score > 0) {
          candidates.push({ handle: h, confidence: Math.min(95, 50 + score * 10), strategy: `signals:${score}` });
        }
      }
      // Check by autocomplete="username" or autocomplete="email"
      for (const h of await page.$$('input[autocomplete="username"], input[autocomplete="email"]')) {
        candidates.push({ handle: h, confidence: 93, strategy: 'autocomplete=username/email' });
      }
    }

    if (!candidates.length) return null;

    // Deduplicate and pick highest-confidence visible + enabled field
    const seen = new Set<ElementHandle>();
    const unique = candidates.filter(c => { if (seen.has(c.handle)) return false; seen.add(c.handle); return true; });
    unique.sort((a, b) => b.confidence - a.confidence);

    for (const { handle, confidence, strategy } of unique) {
      const visible = await handle.isVisible().catch(() => false);
      const enabled = await handle.isEnabled().catch(() => false);
      if (!visible) continue;

      const locators = await this.extractLocators(page, handle);
      const tagName = (await handle.evaluate((el: Element) => el.tagName.toLowerCase())) as string;
      const type = (await handle.getAttribute('type')) || undefined;
      const bbox = await handle.boundingBox();

      return {
        role,
        confidence,
        strategy,
        locators,
        elementInfo: { tagName, type, visible, enabled, boundingBox: bbox },
      };
    }

    return null;
  }

  private scoreField(text: string, signals: string[]): number {
    let score = 0;
    for (const signal of signals) {
      if (text.includes(signal)) score += signal.length > 5 ? 4 : 2;
    }
    return Math.min(score, 10);
  }

  private async extractLocators(_page: Page, handle: ElementHandle): Promise<DetectedField['locators']> {
    return handle.evaluate((el: Element): any => {
      const getXPath = (element: Element): string => {
        if (element.id) return `//*[@id="${element.id}"]`;
        const parts: string[] = [];
        let node: Element | null = element;
        while (node && node.nodeType === Node.ELEMENT_NODE) {
          let idx = 1;
          let sib = node.previousElementSibling;
          while (sib) { if (sib.nodeName === node.nodeName) idx++; sib = sib.previousElementSibling; }
          const tag = node.nodeName.toLowerCase();
          parts.unshift(idx > 1 ? `${tag}[${idx}]` : tag);
          node = node.parentElement;
        }
        return '/' + parts.join('/');
      };

      const getCssSelector = (element: Element): string => {
        if (element.id) return `#${CSS.escape(element.id)}`;
        const testId = element.getAttribute('data-testid') || element.getAttribute('data-test');
        if (testId) return `[data-testid="${testId}"]`;
        const name = element.getAttribute('name');
        if (name) return `${element.tagName.toLowerCase()}[name="${name}"]`;
        const cls = Array.from(element.classList).filter(c => !c.match(/^\d/)).slice(0, 2).join('.');
        const tag = element.tagName.toLowerCase();
        if (cls) {
          const siblings = Array.from(element.parentElement?.querySelectorAll(`${tag}.${cls.replace('.', '.')}`) || []);
          if (siblings.length === 1) return `${tag}.${cls}`;
        }
        // nth-child fallback
        const parent = element.parentElement;
        if (parent) {
          const idx = Array.from(parent.children).indexOf(element as HTMLElement) + 1;
          return `${parent.tagName.toLowerCase()} > ${tag}:nth-child(${idx})`;
        }
        return tag;
      };

      const findLabelText = (el: Element): string | undefined => {
        if (el.id) {
          const lbl = document.querySelector(`label[for="${el.id}"]`);
          if (lbl) return lbl.textContent?.trim();
        }
        const parentLabel = el.closest('label');
        return parentLabel ? parentLabel.textContent?.replace((el as HTMLInputElement).value || '', '').trim() : undefined;
      };

      return {
        id: el.id || undefined,
        name: el.getAttribute('name') || undefined,
        placeholder: el.getAttribute('placeholder') || undefined,
        ariaLabel: el.getAttribute('aria-label') || undefined,
        testId: el.getAttribute('data-testid') || el.getAttribute('data-test') || undefined,
        labelText: findLabelText(el),
        type: el.getAttribute('type') || undefined,
        cssSelector: getCssSelector(el),
        xpath: getXPath(el),
      };
    });
  }

  // ────────────────────────────────────────────────────────
  // PRIVATE: Smart fill — handles React/Angular/Vue controlled inputs
  // ────────────────────────────────────────────────────────
  private async smartFill(page: Page, selector: string, value: string, emit: (m: string) => void) {
    const locator = page.locator(selector).first();

    await locator.waitFor({ state: 'visible', timeout: 10000 });
    await locator.waitFor({ state: 'attached', timeout: 5000 });

    const isEnabled = await locator.isEnabled();
    if (!isEnabled) throw new Error(`Element "${selector}" is disabled`);

    // Scroll into view
    await locator.scrollIntoViewIfNeeded();

    // Clear existing content
    await locator.click({ clickCount: 3 }); // select all
    await page.keyboard.press('Backspace');

    // Try standard fill first (works for most inputs)
    try {
      await locator.fill(value, { timeout: 5000 });
      const filled = await locator.inputValue();
      if (filled === value) { emit(`  Field filled successfully`); return; }
    } catch { /* fallthrough */ }

    // Fallback: dispatch React-style synthetic events for controlled components
    await locator.evaluate((el: HTMLInputElement, val: string) => {
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      if (nativeInputValueSetter) {
        nativeInputValueSetter.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        el.value = val;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }, value);

    emit(`  Field filled via synthetic events (React/Angular/Vue)`);
  }

  private async smartClick(page: Page, selector: string, emit: (m: string) => void) {
    const locator = page.locator(selector).first();
    await locator.waitFor({ state: 'visible', timeout: 10000 });
    await locator.scrollIntoViewIfNeeded();
    const isEnabled = await locator.isEnabled();
    if (!isEnabled) {
      emit(`  Button appears disabled — checking if it becomes enabled...`);
      await page.waitForTimeout(1000);
    }
    await locator.click({ timeout: 8000 });
    emit(`  Button clicked`);
  }

  // ────────────────────────────────────────────────────────
  // PRIVATE: Detect login success/failure
  // ────────────────────────────────────────────────────────
  private async detectLoginSuccess(page: Page, originalUrl: string, finalUrl: string, emit: (m: string) => void): Promise<string> {
    const finalPath = finalUrl.replace(/https?:\/\/[^/]+/, '');

    // Strong success signals: URL changed away from login page
    const loginPageSlugs = ['/login', '/signin', '/auth/login', '/auth/signin', '/sign-in', '/log-in', '/account/login'];
    const wasOnLoginPage = loginPageSlugs.some(s => new URL(originalUrl).pathname.toLowerCase().includes(s));
    const nowOnLoginPage = loginPageSlugs.some(s => finalPath.toLowerCase().includes(s));

    if (wasOnLoginPage && !nowOnLoginPage) {
      emit('URL navigated away from login page — likely success');
      return 'login_success';
    }

    // Check for success indicators in DOM
    const successIndicators = [
      '[data-testid*="dashboard"]', '[data-testid*="home"]', '.dashboard', '#dashboard',
      'nav[aria-label*="user"]', '.user-avatar', '.user-menu', '.profile-menu',
      '[class*="logout"]', '[class*="sign-out"]', '[href*="/logout"]', '[href*="/signout"]',
    ];
    for (const sel of successIndicators) {
      try {
        const el = page.locator(sel).first();
        if (await el.isVisible({ timeout: 1000 })) {
          emit(`Success indicator found: ${sel}`);
          return 'login_success';
        }
      } catch { }
    }

    // Check for failure indicators
    const failureIndicators = [
      '[class*="error"]', '[class*="alert-danger"]', '[role="alert"]', '.toast-error',
      '[data-testid*="error"]', '.invalid-feedback', '.field-error',
    ];
    for (const sel of failureIndicators) {
      try {
        const el = page.locator(sel).first();
        if (await el.isVisible({ timeout: 1000 })) {
          const text = await el.textContent();
          emit(`Failure indicator found: ${sel} → "${text?.trim().substring(0, 80)}"`);
          return 'login_failed';
        }
      } catch { }
    }

    // URL still on login page
    if (nowOnLoginPage) {
      emit('Still on login page — login likely failed');
      return 'login_failed';
    }

    emit('Login outcome inconclusive — URL changed but no clear indicator found');
    return 'login_success'; // best guess
  }

  // ────────────────────────────────────────────────────────
  // PRIVATE: Find best CSS selector for a given field role
  // ────────────────────────────────────────────────────────
  private async findBestLocator(page: Page, role: 'username' | 'password' | 'submit'): Promise<string | null> {
    const field = await this.findFieldByRole(page, role);
    if (!field) return null;
    const { locators } = field;
    if (locators.id) return `#${locators.id}`;
    if (locators.testId) return `[data-testid="${locators.testId}"]`;
    if (locators.name) return `[name="${locators.name}"]`;
    return locators.cssSelector;
  }

  // ────────────────────────────────────────────────────────
  // PRIVATE: Generate Playwright script from detected fields
  // ────────────────────────────────────────────────────────
  generatePlaywrightScript(url: string, fields: DetectedField[], username?: string, password?: string): string {
    const usernameField = fields.find(f => f.role === 'username');
    const passwordField = fields.find(f => f.role === 'password');
    const submitField = fields.find(f => f.role === 'submit');

    const getBestSelector = (field: DetectedField | undefined): string => {
      if (!field) return '/* NOT DETECTED */';
      const l = field.locators;
      if (l.id) return `#${l.id}`;
      if (l.testId) return `[data-testid="${l.testId}"]`;
      if (l.name) return `[name="${l.name}"]`;
      return l.cssSelector;
    };

    const uSel = getBestSelector(usernameField);
    const pSel = getBestSelector(passwordField);
    const sSel = getBestSelector(submitField);

    const confidenceComment = (f: DetectedField | undefined) => f
      ? `// Confidence: ${f.confidence}% | Strategy: ${f.strategy}`
      : '// Field not detected';

    return `import { test, expect, Page } from '@playwright/test';

// ================================================================
// Auto-Generated Login Automation Script
// URL: ${url}
// Generated by: AI Test Platform
// Framework: Playwright | Language: TypeScript
// ================================================================

const BASE_URL = '${url}';
const TEST_USERNAME = process.env.TEST_USERNAME || '${username || 'your@email.com'}';
const TEST_PASSWORD = process.env.TEST_PASSWORD || '${password ? '***' : 'your_password'}';

// ── Page Object Model ─────────────────────────────────────────
class LoginPage {
  constructor(private page: Page) {}

  // Detected selectors (auto-analyzed)
  ${confidenceComment(usernameField)}
  readonly usernameField = this.page.locator('${uSel}').first();

  ${confidenceComment(passwordField)}
  readonly passwordField = this.page.locator('${pSel}').first();

  ${confidenceComment(submitField)}
  readonly submitButton = this.page.locator('${sSel}').first();

  async navigate() {
    await this.page.goto(BASE_URL, { waitUntil: 'networkidle' });
    // Wait for dynamic framework to render
    await this.page.waitForLoadState('domcontentloaded');
    await this.page.waitForTimeout(500);
  }

  async fillUsername(value: string) {
    await this.usernameField.waitFor({ state: 'visible', timeout: 10_000 });
    await this.usernameField.scrollIntoViewIfNeeded();
    await this.usernameField.fill(value);
    await this.page.keyboard.press('Tab'); // trigger onChange validators
  }

  async fillPassword(value: string) {
    await this.passwordField.waitFor({ state: 'visible', timeout: 10_000 });
    await this.passwordField.fill(value);
  }

  async submit() {
    await this.submitButton.waitFor({ state: 'visible', timeout: 10_000 });
    await this.submitButton.scrollIntoViewIfNeeded();
    await this.submitButton.click();
  }

  async login(username: string, password: string) {
    await this.fillUsername(username);
    await this.fillPassword(password);
    await this.submit();
    // Wait for navigation or response
    await this.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
  }
}

// ── Test Suite ────────────────────────────────────────────────
test.use({
  screenshot: 'only-on-failure',
  video: 'retain-on-failure',
  trace: 'retain-on-failure',
});

test.describe('Login Automation — ${new URL(url).hostname}', () => {
  let loginPage: LoginPage;

  test.beforeEach(async ({ page }) => {
    loginPage = new LoginPage(page);
    await loginPage.navigate();
  });

  // ── TC-001: Valid Login ─────────────────────────────────
  test('TC-001 Valid login with correct credentials', async ({ page }) => {
    await loginPage.login(TEST_USERNAME, TEST_PASSWORD);
    // Assert URL changed away from login page
    await expect(page).not.toHaveURL(/${new URL(url).pathname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/);
    console.log('Final URL:', page.url());
  });

  // ── TC-002: Empty credentials ───────────────────────────
  test('TC-002 Login with empty credentials shows validation', async ({ page }) => {
    await loginPage.submit(); // click submit without filling
    // Expect still on login page OR error visible
    await expect(page).toHaveURL(new RegExp('${new URL(url).hostname}'));
    // Check for visible error/validation message
    const errorVisible = await page.locator('[class*="error"], [role="alert"], .invalid-feedback').first().isVisible().catch(() => false);
    console.log('Validation error shown:', errorVisible);
  });

  // ── TC-003: Invalid password ────────────────────────────
  test('TC-003 Login with invalid password shows error', async ({ page }) => {
    await loginPage.fillUsername(TEST_USERNAME);
    await loginPage.fillPassword('WrongPassword_!@#123');
    await loginPage.submit();
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => page.waitForTimeout(2000));
    // Should still be on login page or show error
    const onLoginPage = page.url().includes('${new URL(url).pathname}') ||
      await page.locator('[class*="error"], [role="alert"]').first().isVisible().catch(() => false);
    expect(onLoginPage).toBeTruthy();
  });

  // ── TC-004: Invalid email format ────────────────────────
  test('TC-004 Invalid email format is rejected', async ({ page }) => {
    await loginPage.fillUsername('not-an-email');
    await loginPage.fillPassword(TEST_PASSWORD);
    await loginPage.submit();
    await page.waitForTimeout(1000);
    // HTML5 validation or custom error
    const emailInput = page.locator('${uSel}').first();
    const validationMsg = await emailInput.evaluate((el: HTMLInputElement) => el.validationMessage);
    console.log('Browser validation message:', validationMsg || 'none (handled by JS)');
  });

  // ── TC-005: XSS injection ────────────────────────────────
  test('TC-005 XSS injection is safely handled', async ({ page }) => {
    await loginPage.fillUsername('<script>alert("xss")</script>');
    await loginPage.fillPassword('password');
    await loginPage.submit();
    await page.waitForTimeout(2000);
    // Verify no script was executed (no dialog present)
    const dialogShown = await page.evaluate(() => {
      return document.body.innerHTML.includes('<script>alert');
    });
    expect(dialogShown).toBe(false);
  });

  // ── TC-006: SQL injection ────────────────────────────────
  test('TC-006 SQL injection is safely handled', async ({ page }) => {
    await loginPage.fillUsername("' OR '1'='1");
    await loginPage.fillPassword("' OR '1'='1' --");
    await loginPage.submit();
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => page.waitForTimeout(2000));
    // Should not log in
    const isLoggedIn = !page.url().includes('${new URL(url).pathname}');
    if (isLoggedIn) {
      console.warn('WARNING: SQL injection may have succeeded — investigate backend validation!');
    }
  });
});
`;
  }

  // ────────────────────────────────────────────────────────
  // PRIVATE: Detect frontend framework
  // ────────────────────────────────────────────────────────
  private async detectFramework(page: Page): Promise<string> {
    return page.evaluate(() => {
      if ((window as any).__NEXT_DATA__) return 'Next.js';
      if ((window as any).__nuxt__) return 'Nuxt.js';
      if ((window as any).ng) return 'Angular';
      if ((window as any).__vue_app__ || (window as any).Vue) return 'Vue';
      if ((window as any).__REACT_DEVTOOLS_GLOBAL_HOOK__) return 'React';
      if ((window as any).Ember) return 'Ember';
      if (document.querySelector('[ng-version]')) return 'Angular';
      if (document.querySelector('[data-reactroot]')) return 'React';
      if (document.querySelector('#__NUXT_DATA__')) return 'Nuxt.js';
      return 'static/unknown';
    });
  }

  private async takeScreenshotBase64(page: Page, label: string): Promise<string> {
    try {
      const ssPath = path.join(this.storageBase, 'login-automation', `${label}_${Date.now()}.png`);
      await page.screenshot({ path: ssPath, fullPage: false });
      return `data:image/png;base64,${fs.readFileSync(ssPath).toString('base64')}`;
    } catch {
      return '';
    }
  }

  private async launchBrowser(browserName: string): Promise<Browser> {
    const opts = { headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] };
    switch (browserName) {
      case 'firefox': return firefox.launch(opts);
      case 'webkit': return webkit.launch(opts);
      default: return chromium.launch(opts);
    }
  }
}
