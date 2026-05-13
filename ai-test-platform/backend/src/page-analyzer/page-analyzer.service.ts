import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as path from 'path';
import * as fs from 'fs';
import { chromium, firefox, webkit, Browser, Page } from 'playwright';
import { TestingGateway } from '../websocket/testing.gateway';
import { AnalyzePageDto } from './dto/analyze-page.dto';

// ─── Types ───────────────────────────────────────────────────────────────────

export type ElementCategory =
  | 'input-text' | 'input-email' | 'input-password' | 'input-number'
  | 'input-tel' | 'input-url' | 'input-search' | 'input-checkbox'
  | 'input-radio' | 'input-file' | 'input-date' | 'input-range'
  | 'textarea' | 'select' | 'button' | 'link' | 'table'
  | 'modal' | 'details' | 'custom-interactive';

export interface ElementLocators {
  id?: string;
  name?: string;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
  ariaRole?: string;
  dataTestId?: string;
  dataAttributes: Record<string, string>;
  cssSelector: string;
  xpath: string;
  text?: string;
  title?: string;
  href?: string;
}

export interface ElementMetadata {
  label?: string;
  placeholder?: string;
  value?: string;
  text?: string;
  title?: string;
  isVisible: boolean;
  isEnabled: boolean;
  isRequired: boolean;
  isReadOnly: boolean;
  isHidden: boolean;
  tabIndex?: number;
  options?: string[];  // select options
  rowCount?: number;   // table
  colCount?: number;   // table
}

export interface PageElement {
  uid: string;
  category: ElementCategory;
  tagName: string;
  inputType?: string;
  locators: ElementLocators;
  metadata: ElementMetadata;
  position: { x: number; y: number; width: number; height: number } | null;
  parentInfo: { tagName: string; id?: string; className?: string; role?: string };
  validation: { required?: boolean; min?: string; max?: string; minLength?: number; maxLength?: number; pattern?: string };
  suggestedAction: string;
  playwrightLocator: string;
  inShadowDom: boolean;
  frameIndex: number;
  frameUrl?: string;
  varName?: string;
}

export interface PageAnalysisResult {
  url: string;
  finalUrl: string;
  pageTitle: string;
  framework: string;
  totalElements: number;
  elementsByCategory: Record<string, number>;
  elements: PageElement[];
  screenshot?: string;
  generatedScript: string;
  analyzedAt: string;
  warnings: string[];
  timing: { navigate: number; analyze: number; total: number };
  logs: string[];
}

// ─── Service ─────────────────────────────────────────────────────────────────

@Injectable()
export class PageAnalyzerService {
  private readonly logger = new Logger(PageAnalyzerService.name);
  private storageBase: string;

  constructor(
    private gateway: TestingGateway,
    private config: ConfigService,
  ) {
    this.storageBase = this.config.get<string>('app.storageBase') || './storage';
    fs.mkdirSync(path.join(this.storageBase, 'page-analyzer'), { recursive: true });
  }

  // ── PUBLIC: Analyze any page URL ────────────────────────────────────────────
  async analyzePage(dto: AnalyzePageDto, sessionId?: string): Promise<PageAnalysisResult> {
    const logs: string[] = [];
    const warnings: string[] = [];
    const timing = { navigate: 0, analyze: 0, total: 0 };
    const totalStart = Date.now();
    let browser: Browser | undefined;

    const emit = (msg: string) => {
      logs.push(`[${new Date().toLocaleTimeString()}] ${msg}`);
      if (sessionId) this.gateway.emitAiProgress(sessionId, { message: msg, progress: 0 });
      this.logger.log(msg);
    };

    const errorResult = (msg: string): PageAnalysisResult => ({
      url: dto.url, finalUrl: dto.url, pageTitle: 'Analysis Failed',
      framework: 'unknown', totalElements: 0, elementsByCategory: {}, elements: [],
      generatedScript: '', analyzedAt: new Date().toISOString(),
      warnings: [msg], timing: { ...timing, total: Date.now() - totalStart }, logs,
    });

    try {
      emit(`Starting full-page analysis: ${dto.url}`);
      browser = await this.launchBrowser(dto.browser || 'chromium');
    } catch (err: any) {
      const msg = `Failed to launch browser: ${err.message}`;
      this.logger.error(msg);
      return errorResult(msg);
    }

    try {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        ignoreHTTPSErrors: true,
      });

      const page = await context.newPage();

      // ── Navigate ──────────────────────────────────────────────────────────
      emit('Navigating to page...');
      const navStart = Date.now();
      try {
        await page.goto(dto.url, { waitUntil: 'networkidle', timeout: 30000 });
      } catch {
        try {
          await page.goto(dto.url, { waitUntil: 'domcontentloaded', timeout: 20000 });
        } catch (navErr: any) {
          warnings.push(`Navigation warning: ${navErr.message?.substring(0, 100)}`);
          emit(`Navigation issue (continuing anyway): ${navErr.message?.substring(0, 80)}`);
        }
      }
      timing.navigate = Date.now() - navStart;

      const pageTitle = await page.title();
      const finalUrl = page.url();
      emit(`Loaded in ${timing.navigate}ms — "${pageTitle}"`);

      // ── Framework detection ───────────────────────────────────────────────
      const framework = await this.detectFramework(page);
      emit(`Framework: ${framework}`);

      const waitTime = dto.waitTime ?? (framework !== 'static/unknown' ? 2000 : 1000);
      await page.waitForTimeout(waitTime);

      // ── Scroll to trigger lazy content ────────────────────────────────────
      if (dto.scrollToLoad) {
        emit('Scrolling page to trigger lazy-loaded elements...');
        await this.scrollPage(page);
        await page.waitForTimeout(800);
      }

      // ── Analyze main frame DOM ────────────────────────────────────────────
      const analyzeStart = Date.now();
      emit('Analyzing DOM — detecting all interactive elements...');

      const mainRaw = await this.runDomAnalyzer(page);
      emit(`  Main frame: ${mainRaw.length} elements found`);

      const elements: PageElement[] = mainRaw.map((el, i) => ({
        ...el,
        uid: `main_${i}`,
        frameIndex: 0,
        frameUrl: finalUrl,
      }));

      // ── Analyze iframes ───────────────────────────────────────────────────
      if (dto.includeIframes !== false) {
        const frames = page.frames().slice(1);
        if (frames.length) emit(`Analyzing ${frames.length} iframe(s)...`);

        let frameIdx = 1;
        for (const frame of frames.slice(0, 5)) {
          const fUrl = frame.url();
          if (!fUrl || fUrl === 'about:blank' || fUrl.startsWith('javascript:')) { frameIdx++; continue; }

          emit(`  iframe[${frameIdx}]: ${fUrl.substring(0, 70)}`);
          try {
            await frame.waitForLoadState('domcontentloaded', { timeout: 5000 });
            const frameRaw = await this.runDomAnalyzer(frame as unknown as Page);
            const frameEls: PageElement[] = frameRaw.map((el, i) => ({
              ...el,
              uid: `f${frameIdx}_${i}`,
              frameIndex: frameIdx,
              frameUrl: fUrl,
            }));
            elements.push(...frameEls);
            emit(`    → ${frameEls.length} elements`);
          } catch (err: any) {
            const reason = err.message?.substring(0, 70) || 'unknown error';
            warnings.push(`iframe[${frameIdx}] (${fUrl.substring(0, 60)}) skipped — ${reason}`);
            emit(`    → skipped (${reason})`);
          }
          frameIdx++;
        }
      }

      timing.analyze = Date.now() - analyzeStart;
      timing.total = Date.now() - totalStart;
      emit(`Analysis complete — ${elements.length} elements in ${timing.analyze}ms`);

      // Category counts
      const elementsByCategory: Record<string, number> = {};
      for (const el of elements) {
        elementsByCategory[el.category] = (elementsByCategory[el.category] || 0) + 1;
      }

      // Generate unique variable names for script
      const usedNames = new Set<string>();
      for (const el of elements) el.varName = this.generateVarName(el, usedNames);

      // Generate Playwright script
      emit('Generating Playwright automation script...');
      const generatedScript = this.generateScript(dto.url, elements, framework);

      // Screenshot
      let screenshot: string | undefined;
      try {
        const ssPath = path.join(this.storageBase, 'page-analyzer', `snap_${Date.now()}.png`);
        await page.screenshot({ path: ssPath, fullPage: false });
        screenshot = `data:image/png;base64,${fs.readFileSync(ssPath).toString('base64')}`;
      } catch { /* non-critical */ }

      await context.close();
      emit('Done ✓');

      return {
        url: dto.url,
        finalUrl,
        pageTitle,
        framework,
        totalElements: elements.length,
        elementsByCategory,
        elements,
        screenshot,
        generatedScript,
        analyzedAt: new Date().toISOString(),
        warnings,
        timing,
        logs,
      };
    } catch (err: any) {
      const msg = err?.message || String(err);
      this.logger.error(`Page analysis error: ${msg}`, err?.stack);
      emit(`ERROR: ${msg}`);
      return errorResult(msg);
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  }

  // ── PRIVATE: Run the self-contained DOM analyzer in a frame context ─────────
  private async runDomAnalyzer(page: Page): Promise<Omit<PageElement, 'uid' | 'frameIndex' | 'frameUrl' | 'varName'>[]> {
    try {
      return await page.evaluate((): any[] => {
        const MAX = 250;
        const seen = new WeakSet<Element>();
        const results: any[] = [];

        // ── XPath ──────────────────────────────────────────────────────────
        function getXPath(el: Element): string {
          if (el.id && !/^\d/.test(el.id)) return `//*[@id="${el.id}"]`;
          const parts: string[] = [];
          let node: Element | null = el;
          while (node && node.nodeType === Node.ELEMENT_NODE) {
            let idx = 1;
            let sib = node.previousElementSibling;
            while (sib) { if (sib.nodeName === node.nodeName) idx++; sib = sib.previousElementSibling; }
            const tag = node.nodeName.toLowerCase();
            parts.unshift(idx > 1 ? `${tag}[${idx}]` : tag);
            node = node.parentElement;
          }
          return '/' + parts.join('/');
        }

        // ── CSS Selector ───────────────────────────────────────────────────
        function getCss(el: Element): string {
          if (el.id && !/^\d/.test(el.id) && !/\s/.test(el.id)) {
            try { return `#${CSS.escape(el.id)}`; } catch { return `#${el.id}`; }
          }
          for (const a of ['data-testid', 'data-test', 'data-cy', 'data-qa']) {
            const v = el.getAttribute(a); if (v) return `[${a}="${v}"]`;
          }
          const tag = el.tagName.toLowerCase();
          const name = el.getAttribute('name');
          if (name) return `${tag}[name="${name}"]`;
          const ph = el.getAttribute('placeholder');
          if (ph) { try { return `[placeholder="${CSS.escape(ph)}"]`; } catch { return `[placeholder="${ph}"]`; } }
          const al = el.getAttribute('aria-label');
          if (al) return `[aria-label="${al.substring(0, 60)}"]`;
          const parent = el.parentElement;
          if (!parent) return tag;
          const siblings = Array.from(parent.children).filter(c => c.tagName === el.tagName);
          if (siblings.length === 1 && parent.id && !/^\d/.test(parent.id)) {
            try { return `#${CSS.escape(parent.id)} > ${tag}`; } catch { /* fallthrough */ }
          }
          const idx = Array.from(parent.children).indexOf(el as HTMLElement) + 1;
          return `${tag}:nth-child(${idx})`;
        }

        // ── Label ──────────────────────────────────────────────────────────
        function findLabel(el: HTMLElement): string | undefined {
          if (el.id) {
            const lbl = document.querySelector(`label[for="${el.id}"]`);
            if (lbl) return lbl.textContent?.trim().substring(0, 80);
          }
          const lby = el.getAttribute('aria-labelledby');
          if (lby) {
            const lblEl = document.getElementById(lby);
            if (lblEl) return lblEl.textContent?.trim().substring(0, 80);
          }
          const al = el.getAttribute('aria-label');
          if (al) return al.substring(0, 80);
          const parentLabel = el.closest('label');
          if (parentLabel) return parentLabel.textContent?.replace((el as HTMLInputElement).value || '', '').trim().substring(0, 80);
          const prev = el.previousElementSibling;
          if (prev?.tagName === 'LABEL') return prev.textContent?.trim().substring(0, 80);
          return undefined;
        }

        // ── Category ───────────────────────────────────────────────────────
        function getCategory(el: Element): string {
          const tag = el.tagName.toLowerCase();
          const type = (el.getAttribute('type') || '').toLowerCase();
          const role = (el.getAttribute('role') || '').toLowerCase();
          if (tag === 'input') {
            if (type === 'email') return 'input-email';
            if (type === 'password') return 'input-password';
            if (type === 'number') return 'input-number';
            if (type === 'tel') return 'input-tel';
            if (type === 'url') return 'input-url';
            if (type === 'search') return 'input-search';
            if (type === 'checkbox') return 'input-checkbox';
            if (type === 'radio') return 'input-radio';
            if (type === 'file') return 'input-file';
            if (['date', 'datetime-local', 'time', 'month', 'week'].includes(type)) return 'input-date';
            if (type === 'range') return 'input-range';
            return 'input-text';
          }
          if (tag === 'textarea') return 'textarea';
          if (tag === 'select') return 'select';
          if (tag === 'table') return 'table';
          if (tag === 'summary') return 'details';
          if (role === 'dialog' || role === 'alertdialog') return 'modal';
          if (tag === 'button' || role === 'button') return 'button';
          if (tag === 'a') return 'link';
          if (['checkbox', 'radio', 'switch', 'slider', 'combobox', 'listbox', 'textbox', 'searchbox', 'spinbutton', 'tab'].includes(role)) return 'custom-interactive';
          return 'custom-interactive';
        }

        // ── Suggested action ───────────────────────────────────────────────
        function getAction(cat: string, el: Element): string {
          switch (cat) {
            case 'input-text': case 'input-email': case 'input-number':
            case 'input-tel': case 'input-url': case 'input-search':
            case 'textarea': return "fill('your_value')";
            case 'input-password': return "fill('your_password')";
            case 'input-checkbox': return "check() / uncheck()";
            case 'input-radio': return "check()";
            case 'input-file': return "setInputFiles('path/to/file')";
            case 'input-date': return "fill('2024-01-15')";
            case 'input-range': return "fill('50')";
            case 'select': {
              const opts = Array.from((el as HTMLSelectElement).options || []).slice(0, 3).map((o: any) => o.value).filter(Boolean);
              return `selectOption('${opts[0] || 'value'}')`;
            }
            case 'button': return "click()";
            case 'link': return `click() → ${((el as HTMLAnchorElement).getAttribute('href') || '#').substring(0, 50)}`;
            case 'table': return "locator('tr').count() to read rows";
            case 'modal': return "waitFor({ state: 'visible' })";
            case 'details': return "click() to toggle";
            default: return "click()";
          }
        }

        // ── Best Playwright locator ────────────────────────────────────────
        function getPwLocator(el: Element, cat: string, label?: string): string {
          for (const a of ['data-testid', 'data-test', 'data-cy', 'data-qa']) {
            const v = el.getAttribute(a); if (v) return `getByTestId('${v}')`;
          }
          if (cat === 'button') {
            const txt = el.textContent?.trim().substring(0, 60);
            if (txt) return `getByRole('button', { name: '${txt.replace(/'/g, "\\'")}' })`;
          }
          if (cat === 'link') {
            const txt = el.textContent?.trim().substring(0, 60);
            if (txt) return `getByRole('link', { name: '${txt.replace(/'/g, "\\'")}' })`;
          }
          const ph = el.getAttribute('placeholder');
          if (ph) return `getByPlaceholder('${ph.substring(0, 60).replace(/'/g, "\\'")}')`;
          if (label && label.length < 70) return `getByLabel('${label.replace(/'/g, "\\'")}')`;
          if (el.id && !/^\d/.test(el.id)) {
            try { return `locator('#${CSS.escape(el.id)}')`; } catch { return `locator('#${el.id}')`; }
          }
          const name = el.getAttribute('name');
          if (name) return `locator('[name="${name}"]')`;
          const al = el.getAttribute('aria-label');
          if (al) return `locator('[aria-label="${al.substring(0, 60)}"]')`;
          return `locator('${getCss(el)}')`;
        }

        // ── Extract single element ────────────────────────────────────────
        function extract(el: HTMLElement, inShadow = false): any | null {
          if (seen.has(el)) return null;
          seen.add(el);

          const tag = el.tagName.toLowerCase();
          const type = el.getAttribute('type') || undefined;
          const cat = getCategory(el);
          const st = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();

          const isVisible = st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0';
          const isEnabled = !(el as any).disabled;
          const isReadOnly = !!(el as any).readOnly;
          const isRequired = !!(el as any).required;
          const isHidden = type === 'hidden' || st.display === 'none';

          const dataAttributes: Record<string, string> = {};
          for (const a of Array.from(el.attributes)) {
            if (a.name.startsWith('data-')) dataAttributes[a.name] = a.value;
          }

          const rawText = (el.textContent || '').trim().replace(/\s+/g, ' ');
          const text = rawText.substring(0, 100);
          const parent = el.parentElement;
          const label = findLabel(el);
          const css = getCss(el);
          const xpath = getXPath(el);
          const pwLoc = getPwLocator(el, cat, label);

          const inp = el as HTMLInputElement;
          const validation: any = {};
          if (inp.required) validation.required = true;
          if (inp.min) validation.min = inp.min;
          if (inp.max) validation.max = inp.max;
          if (inp.minLength > -1) validation.minLength = inp.minLength;
          if (inp.maxLength > -1 && inp.maxLength < 524288) validation.maxLength = inp.maxLength;
          if (inp.pattern) validation.pattern = inp.pattern;

          const options = tag === 'select'
            ? Array.from((el as HTMLSelectElement).options || []).slice(0, 12).map((o: any) => o.text || o.value).filter(Boolean)
            : undefined;

          const rowCount = tag === 'table' ? el.querySelectorAll('tr').length : undefined;
          const colCount = tag === 'table' ? (el.querySelector('tr')?.querySelectorAll('th,td').length || 0) : undefined;

          return {
            category: cat,
            tagName: tag,
            inputType: type,
            locators: {
              id: el.id || undefined,
              name: el.getAttribute('name') || undefined,
              className: Array.from(el.classList).slice(0, 3).join(' ') || undefined,
              placeholder: el.getAttribute('placeholder') || undefined,
              ariaLabel: el.getAttribute('aria-label') || undefined,
              ariaRole: el.getAttribute('role') || undefined,
              dataTestId: el.getAttribute('data-testid') || el.getAttribute('data-test') || undefined,
              dataAttributes,
              cssSelector: css,
              xpath,
              text: text || undefined,
              title: el.getAttribute('title') || undefined,
              href: tag === 'a' ? el.getAttribute('href') || undefined : undefined,
            },
            metadata: {
              label,
              placeholder: el.getAttribute('placeholder') || undefined,
              value: inp.value || undefined,
              text: text || undefined,
              title: el.getAttribute('title') || undefined,
              isVisible,
              isEnabled,
              isRequired,
              isReadOnly,
              isHidden,
              tabIndex: el.tabIndex,
              options,
              rowCount,
              colCount,
            },
            position: {
              x: Math.round(rect.x), y: Math.round(rect.y),
              width: Math.round(rect.width), height: Math.round(rect.height),
            },
            parentInfo: {
              tagName: parent?.tagName.toLowerCase() || 'unknown',
              id: parent?.id || undefined,
              className: Array.from(parent?.classList || []).slice(0, 2).join(' ') || undefined,
              role: parent?.getAttribute('role') || undefined,
            },
            validation,
            suggestedAction: getAction(cat, el),
            playwrightLocator: pwLoc,
            inShadowDom: inShadow,
          };
        }

        // ── Walk DOM (with shadow root recursion) ─────────────────────────
        function walkDOM(root: Document | ShadowRoot, inShadow = false) {
          if (results.length >= MAX) return;
          const SELS = [
            'input:not([type="hidden"])', 'textarea', 'select', 'button',
            'a[href]',
            '[role="button"]:not(button)',
            '[role="checkbox"]:not(input)', '[role="radio"]:not(input)',
            '[role="combobox"]:not(select)', '[role="textbox"]:not(input):not(textarea)',
            '[role="searchbox"]', '[role="slider"]', '[role="switch"]',
            '[role="dialog"]', '[role="alertdialog"]',
            'table', 'details > summary',
            '[contenteditable="true"]',
          ].join(',');

          let els: NodeListOf<Element>;
          try { els = root.querySelectorAll(SELS); } catch { return; }

          for (const el of Array.from(els)) {
            if (results.length >= MAX) break;
            const data = extract(el as HTMLElement, inShadow);
            if (data) results.push(data);
            if ((el as any).shadowRoot) walkDOM((el as any).shadowRoot, true);
          }
        }

        walkDOM(document);
        return results;
      });
    } catch (err: any) {
      this.logger.warn(`DOM analysis error: ${err.message}`);
      return [];
    }
  }

  // ── PRIVATE: Scroll page to trigger lazy content ────────────────────────────
  private async scrollPage(page: Page): Promise<void> {
    await page.evaluate(async () => {
      await new Promise<void>(resolve => {
        let total = 0;
        const step = 400;
        const t = setInterval(() => {
          window.scrollBy(0, step);
          total += step;
          if (total >= document.body.scrollHeight) {
            clearInterval(t);
            window.scrollTo(0, 0);
            resolve();
          }
        }, 80);
        setTimeout(() => { clearInterval(t); resolve(); }, 6000);
      });
    });
  }

  // ── PRIVATE: Generate unique camelCase variable name ────────────────────────
  private generateVarName(el: PageElement, used: Set<string>): string {
    const SUFFIX: Record<string, string> = {
      button: 'Button', link: 'Link', select: 'Select', textarea: 'Textarea',
      'input-checkbox': 'Checkbox', 'input-radio': 'Radio',
      'input-file': 'FileInput', table: 'Table', modal: 'Modal', details: 'Toggle',
    };

    const toCamel = (s: string) =>
      s.replace(/[^a-zA-Z0-9\s_-]/g, ' ').trim()
       .split(/[\s_-]+/).filter(Boolean).slice(0, 3)
       .map((w, i) => i === 0 ? w[0].toLowerCase() + w.slice(1) : w[0].toUpperCase() + w.slice(1).toLowerCase())
       .join('');

    const suffix = SUFFIX[el.category] || 'Input';
    const raw =
      el.locators.id || el.locators.name || el.metadata.label ||
      el.locators.ariaLabel || el.locators.placeholder ||
      el.locators.text?.split(' ').slice(0, 2).join(' ') || el.category;

    let base = toCamel(raw) + suffix;
    if (!base || base === suffix) base = el.category.replace(/-/g, '_') + suffix;
    if (/^\d/.test(base)) base = 'el_' + base;

    let name = base;
    let n = 2;
    while (used.has(name)) name = `${base}${n++}`;
    used.add(name);
    return name;
  }

  // ── PRIVATE: Generate Playwright POM script ─────────────────────────────────
  generateScript(url: string, elements: PageElement[], framework: string): string {
    const CAT_LABELS: Record<string, string> = {
      'input-text': 'TEXT INPUTS', 'input-email': 'EMAIL INPUTS',
      'input-password': 'PASSWORD INPUTS', 'input-number': 'NUMBER INPUTS',
      'input-tel': 'PHONE INPUTS', 'input-url': 'URL INPUTS',
      'input-search': 'SEARCH INPUTS', 'input-checkbox': 'CHECKBOXES',
      'input-radio': 'RADIO BUTTONS', 'input-file': 'FILE UPLOADS',
      'input-date': 'DATE PICKERS', 'input-range': 'RANGE SLIDERS',
      textarea: 'TEXT AREAS', select: 'DROPDOWNS', button: 'BUTTONS',
      link: 'LINKS', table: 'TABLES', modal: 'MODALS / DIALOGS',
      details: 'EXPANDABLE SECTIONS', 'custom-interactive': 'CUSTOM INTERACTIVE',
    };

    const groups = new Map<string, PageElement[]>();
    for (const el of elements) {
      if (!groups.has(el.category)) groups.set(el.category, []);
      groups.get(el.category)!.push(el);
    }

    let pomLocators = '';
    let pomHelpers = '';
    let assertions = '';
    let interactions = '';

    for (const [cat, els] of groups.entries()) {
      const label = CAT_LABELS[cat] || cat.toUpperCase();
      pomLocators += `\n  // ── ${label} (${els.length}) ─────────────────────────────\n`;

      for (const el of els) {
        const vn = el.varName!;
        const cmt: string[] = [];
        if (el.metadata.label) cmt.push(`label: "${el.metadata.label.substring(0, 40)}"`);
        else if (el.locators.placeholder) cmt.push(`placeholder: "${el.locators.placeholder.substring(0, 40)}"`);
        else if (el.locators.text) cmt.push(`text: "${el.locators.text.substring(0, 40)}"`);
        if (el.metadata.isRequired) cmt.push('required');
        if (el.inShadowDom) cmt.push('⚠ shadow-dom');
        if (el.frameIndex > 0) cmt.push(`iframe[${el.frameIndex}]`);
        if (el.metadata.options?.length) cmt.push(`options: [${el.metadata.options.slice(0, 3).join(', ')}]`);

        if (cmt.length) pomLocators += `  // ${cmt.join(' | ')}\n`;
        pomLocators += `  readonly ${vn} = this.page.${el.playwrightLocator};\n\n`;

        const V = vn[0].toUpperCase() + vn.slice(1);

        // Helper methods
        const fillCats = ['input-text', 'input-email', 'input-number', 'input-tel', 'input-url', 'input-search', 'textarea'];
        if (fillCats.includes(cat)) {
          pomHelpers += `  async fill${V}(value: string) {\n    await this.${vn}.waitFor({ state: 'visible', timeout: 10_000 });\n    await this.${vn}.fill(value);\n  }\n\n`;
          interactions += `    await pg.fill${V}('test_value');\n`;
        } else if (cat === 'input-password') {
          pomHelpers += `  async fill${V}(value: string) {\n    await this.${vn}.waitFor({ state: 'visible', timeout: 10_000 });\n    await this.${vn}.fill(value);\n  }\n\n`;
          interactions += `    await pg.fill${V}('test_password');\n`;
        } else if (cat === 'button') {
          pomHelpers += `  async click${V}() {\n    await this.${vn}.waitFor({ state: 'visible', timeout: 10_000 });\n    await this.${vn}.click();\n  }\n\n`;
          interactions += `    // await pg.click${V}(); // uncomment to trigger\n`;
        } else if (cat === 'select') {
          const opt = el.metadata.options?.[0] || 'value';
          pomHelpers += `  async select${V}Option(value: string) {\n    await this.${vn}.selectOption(value);\n  }\n\n`;
          interactions += `    await pg.select${V}Option('${opt}');\n`;
        } else if (cat === 'input-checkbox') {
          pomHelpers += `  async toggle${V}(check = true) {\n    if (check) await this.${vn}.check();\n    else await this.${vn}.uncheck();\n  }\n\n`;
          interactions += `    await pg.toggle${V}(true);\n`;
        } else if (cat === 'input-radio') {
          pomHelpers += `  async check${V}() {\n    await this.${vn}.check();\n  }\n\n`;
          interactions += `    await pg.check${V}();\n`;
        } else if (cat === 'input-file') {
          pomHelpers += `  async upload${V}(filePath: string) {\n    await this.${vn}.setInputFiles(filePath);\n  }\n\n`;
          interactions += `    // await pg.upload${V}('path/to/file'); // uncomment\n`;
        } else if (cat === 'input-date') {
          pomHelpers += `  async set${V}(date: string) {\n    await this.${vn}.fill(date);\n  }\n\n`;
          interactions += `    await pg.set${V}('2024-01-15');\n`;
        }

        if (el.metadata.isVisible) assertions += `    await expect(pg.${vn}).toBeVisible();\n`;
      }
    }

    let hostname = 'unknown';
    try { hostname = new URL(url).hostname; } catch { /* noop */ }

    return `import { test, expect, Page } from '@playwright/test';

// ================================================================
// Auto-Generated Page Analysis Script
// URL: ${url}
// Generated by: AI Test Platform — Page Analyzer
// Framework: ${framework}
// Elements: ${elements.length} detected
// ================================================================

const PAGE_URL = '${url}';

// ── Page Object Model ─────────────────────────────────────────────────
class AnalyzedPage {
  constructor(private page: Page) {}

  async navigate() {
    await this.page.goto(PAGE_URL, { waitUntil: 'networkidle' });
    await this.page.waitForLoadState('domcontentloaded');
    await this.page.waitForTimeout(500);
  }
${pomLocators}
  // ── INTERACTION HELPERS ──────────────────────────────────────────────
${pomHelpers}}

// ── Test Suite ────────────────────────────────────────────────────────
test.use({ screenshot: 'only-on-failure', video: 'retain-on-failure', trace: 'retain-on-failure' });

test.describe('Page Analysis — ${hostname}', () => {
  let pg: AnalyzedPage;

  test.beforeEach(async ({ page }) => {
    pg = new AnalyzedPage(page);
    await pg.navigate();
  });

  // TC-001: All elements present
  test('TC-001 All interactive elements are visible', async () => {
${assertions}  });

  // TC-002: Interact with elements
  test('TC-002 Interact with all detected elements', async () => {
${interactions}  });

  // TC-003: Visual regression
  test('TC-003 Visual regression snapshot', async ({ page }) => {
    await expect(page).toHaveScreenshot('page-analysis-${hostname}.png', { fullPage: true, threshold: 0.1 });
  });
});
`;
  }

  // ── PRIVATE: Detect frontend framework ──────────────────────────────────────
  private detectFramework(page: Page): Promise<string> {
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

  private launchBrowser(browserName: string): Promise<Browser> {
    const opts = { headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] };
    switch (browserName) {
      case 'firefox': return firefox.launch(opts);
      case 'webkit': return webkit.launch(opts);
      default: return chromium.launch(opts);
    }
  }
}
