import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { PrismaService } from '../common/prisma.service';
import { QueueService } from '../queue/queue.service';
import { TestingGateway } from '../websocket/testing.gateway';

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private genai: GoogleGenerativeAI;

  constructor(
    private prisma: PrismaService,
    private queue: QueueService,
    private gateway: TestingGateway,
    private config: ConfigService,
  ) {
    const apiKey = this.config.get<string>('app.geminiApiKey');
    if (apiKey) {
      this.genai = new GoogleGenerativeAI(apiKey);
    } else {
      this.logger.warn('GEMINI_API_KEY not set — AI features will use mock responses');
    }

    this.queue.registerHandler('generate-ai', async (job) => {
      return this.runAiAnalysis(job.payload.sessionId, job.id);
    });
  }

  async analyzeSession(sessionId: string): Promise<string> {
    const session = await this.prisma.recordedSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundException('Session not found');

    const jobId = await this.queue.enqueue('generate-ai', { sessionId }, (progress, message) => {
      this.gateway.emitAiProgress(sessionId, { progress, message });
    });

    return jobId;
  }

  private async runAiAnalysis(sessionId: string, jobId: string): Promise<any> {
    this.queue.updateProgress(jobId, 10, 'Loading session data...');

    const session = await this.prisma.recordedSession.findUnique({
      where: { id: sessionId },
      include: {
        actions: { orderBy: { sequence: 'asc' } },
        networkLogs: true,
        consoleLogs: true,
        workflow: true,
      },
    });

    if (!session) throw new Error('Session not found');

    this.queue.updateProgress(jobId, 20, 'Analyzing session structure...');

    const sessionData = this.buildSessionContext(session);
    this.queue.updateProgress(jobId, 35, 'Sending to Gemini AI...');

    const aiAnalysis = await this.callGeminiForAnalysis(sessionData);
    this.queue.updateProgress(jobId, 60, 'Generating test cases...');

    const testCases = await this.callGeminiForTestCases(sessionData, aiAnalysis);
    this.queue.updateProgress(jobId, 80, 'Generating automation scripts...');

    const scripts = await this.callGeminiForScripts(sessionData, aiAnalysis, testCases);
    this.queue.updateProgress(jobId, 90, 'Saving results to database...');

    const suite = await this.saveResults(session, aiAnalysis, testCases, scripts);
    this.queue.updateProgress(jobId, 100, 'Analysis complete');

    return suite;
  }

  private buildSessionContext(session: any): any {
    return {
      workflowName: session.workflow.name,
      workflowType: session.workflow.type,
      startUrl: session.startUrl,
      duration: session.duration,
      actionCount: session.actions.length,
      actions: session.actions.map((a: any) => ({
        sequence: a.sequence,
        type: a.type,
        url: a.url,
        pageTitle: a.pageTitle,
        elementData: JSON.parse(a.elementData || '{}'),
        inputValue: a.isSensitive ? '[SENSITIVE]' : a.inputValue,
        timestamp: a.timestamp,
      })),
      networkRequests: session.networkLogs.slice(0, 20).map((n: any) => ({
        url: n.url,
        method: n.method,
        status: n.status,
      })),
      consoleErrors: session.consoleLogs
        .filter((l: any) => l.level === 'error')
        .slice(0, 10)
        .map((l: any) => l.message),
    };
  }

  private async callGeminiForAnalysis(sessionData: any): Promise<any> {
    if (!this.genai) return this.getMockAnalysis(sessionData);

    const model = this.genai.getGenerativeModel({ model: 'gemini-1.5-flash' });
    const prompt = `
You are an expert QA engineer. Analyze this recorded browser session and provide a structured analysis.

SESSION DATA:
${JSON.stringify(sessionData, null, 2)}

Respond with valid JSON only (no markdown):
{
  "workflowType": "login|signup|checkout|crud|form|navigation|dashboard|other",
  "summary": "brief description of what user did",
  "intentDetected": "main user goal",
  "criticalSelectors": [
    {"purpose": "what this element does", "xpath": "...", "cssSelector": "...", "stability": "stable|fragile"}
  ],
  "formFields": [
    {"name": "field name", "type": "text|password|email|select|checkbox", "required": true, "validations": ["not empty", "valid email", etc]}
  ],
  "navigationFlow": ["page1 -> page2 -> ..."],
  "apiEndpoints": ["POST /api/login", "GET /api/dashboard"],
  "detectedAssertions": [
    {"type": "url|element|text|network", "description": "what to assert", "expected": "expected value"}
  ],
  "flakySelectorWarnings": ["list of fragile selectors found"],
  "dependencies": ["login required before checkout", etc],
  "complexity": "low|medium|high",
  "riskAreas": ["areas needing extra test coverage"]
}`;

    try {
      const result = await model.generateContent(prompt);
      const text = result.response.text().replace(/```json\n?|\n?```/g, '').trim();
      return JSON.parse(text);
    } catch (error) {
      this.logger.error(`Gemini analysis failed: ${error.message}`);
      return this.getMockAnalysis(sessionData);
    }
  }

  private async callGeminiForTestCases(sessionData: any, analysis: any): Promise<any[]> {
    if (!this.genai) return this.getMockTestCases(analysis);

    const model = this.genai.getGenerativeModel({ model: 'gemini-1.5-flash' });
    const prompt = `
You are an expert QA engineer. Based on this session analysis, generate comprehensive test cases.

WORKFLOW: ${analysis.workflowType}
SUMMARY: ${analysis.summary}
FORM FIELDS: ${JSON.stringify(analysis.formFields)}
ASSERTIONS: ${JSON.stringify(analysis.detectedAssertions)}
RISK AREAS: ${JSON.stringify(analysis.riskAreas)}

Generate test cases as valid JSON array only (no markdown). Include positive, negative, boundary, security, and UI test cases:
[
  {
    "name": "Test case name",
    "type": "positive|negative|boundary|security|ui",
    "priority": "critical|high|medium|low",
    "description": "What this test validates",
    "preconditions": ["step 1", "step 2"],
    "steps": [
      {"action": "navigate to /login", "expectedResult": "login page visible"}
    ],
    "assertions": [
      {"type": "url|element|text|api", "target": "selector or url", "condition": "equals|contains|visible|not-visible", "expected": "value"}
    ],
    "testData": {"username": "valid@email.com", "password": "ValidPass123"},
    "expectedResult": "User successfully logs in"
  }
]`;

    try {
      const result = await model.generateContent(prompt);
      const text = result.response.text().replace(/```json\n?|\n?```/g, '').trim();
      return JSON.parse(text);
    } catch (error) {
      this.logger.error(`Gemini test case generation failed: ${error.message}`);
      return this.getMockTestCases(analysis);
    }
  }

  private async callGeminiForScripts(sessionData: any, analysis: any, testCases: any[]): Promise<Record<string, string>> {
    if (!this.genai) return this.getMockScript(analysis, testCases);

    const model = this.genai.getGenerativeModel({ model: 'gemini-1.5-pro' });

    const criticalTests = testCases.filter(t => t.priority === 'critical' || t.priority === 'high').slice(0, 5);

    const prompt = `
You are an expert Playwright automation engineer. Generate a production-ready Playwright TypeScript test script.

WORKFLOW TYPE: ${analysis.workflowType}
ACTIONS RECORDED: ${JSON.stringify(sessionData.actions.slice(0, 15), null, 2)}
CRITICAL SELECTORS: ${JSON.stringify(analysis.criticalSelectors, null, 2)}
TEST CASES TO IMPLEMENT: ${JSON.stringify(criticalTests, null, 2)}
START URL: ${sessionData.startUrl}

Requirements:
- Use Page Object Model pattern
- TypeScript with strict types
- Playwright @playwright/test
- Auto-wait strategies
- Screenshot on failure
- Video and trace recording
- Retry logic (maxRetries: 2)
- Data-driven test structure
- Descriptive test names

Generate the complete script as plain TypeScript code only (no markdown fences):`;

    try {
      const result = await model.generateContent(prompt);
      const scriptContent = result.response.text()
        .replace(/```typescript\n?|\n?```/g, '')
        .replace(/```ts\n?|\n?```/g, '')
        .trim();
      return { chromium: scriptContent };
    } catch (error) {
      this.logger.error(`Gemini script generation failed: ${error.message}`);
      return this.getMockScript(analysis, testCases);
    }
  }

  private async saveResults(session: any, analysis: any, testCases: any[], scripts: Record<string, string>): Promise<any> {
    const suite = await this.prisma.testSuite.create({
      data: {
        name: `${session.workflow.name} - AI Generated Suite`,
        description: analysis.summary,
        sessionId: session.id,
        workflowId: session.workflowId,
        aiAnalysis: JSON.stringify(analysis),
        status: 'ready',
      },
    });

    await Promise.all(
      testCases.map((tc: any) =>
        this.prisma.testCase.create({
          data: {
            suiteId: suite.id,
            name: tc.name,
            description: tc.description,
            type: tc.type || 'positive',
            priority: tc.priority || 'medium',
            steps: JSON.stringify(tc.steps || []),
            assertions: JSON.stringify(tc.assertions || []),
            testData: JSON.stringify(tc.testData || {}),
            expectedResult: tc.expectedResult,
          },
        }),
      ),
    );

    for (const [browser, content] of Object.entries(scripts)) {
      await this.prisma.automationScript.create({
        data: {
          suiteId: suite.id,
          name: `${session.workflow.name} - ${browser} Script`,
          browser,
          content: content as string,
          pageObjects: JSON.stringify(analysis.criticalSelectors || []),
          status: 'generated',
        },
      });
    }

    return this.prisma.testSuite.findUnique({
      where: { id: suite.id },
      include: {
        testCases: true,
        scripts: true,
      },
    });
  }

  async getTestSuite(suiteId: string) {
    const suite = await this.prisma.testSuite.findUnique({
      where: { id: suiteId },
      include: {
        testCases: true,
        scripts: true,
        session: { include: { workflow: true } },
      },
    });
    if (!suite) throw new NotFoundException('Test suite not found');
    return suite;
  }

  async getSuitesBySession(sessionId: string) {
    return this.prisma.testSuite.findMany({
      where: { sessionId },
      include: {
        _count: { select: { testCases: true } },
        scripts: { select: { id: true, name: true, browser: true, approved: true } },
      },
    });
  }

  async approveScript(scriptId: string) {
    return this.prisma.automationScript.update({
      where: { id: scriptId },
      data: { approved: true, approvedAt: new Date(), status: 'approved' },
    });
  }

  async updateScript(scriptId: string, content: string) {
    return this.prisma.automationScript.update({
      where: { id: scriptId },
      data: { content, status: 'modified' },
    });
  }

  private getMockAnalysis(sessionData: any): any {
    return {
      workflowType: sessionData.workflowName?.toLowerCase().includes('login') ? 'login' : 'form',
      summary: `Recorded session with ${sessionData.actionCount} actions on ${sessionData.startUrl}`,
      intentDetected: 'Form interaction and submission',
      criticalSelectors: sessionData.actions.slice(0, 5).map((a: any) => ({
        purpose: `${a.type} on ${a.elementData?.tagName || 'element'}`,
        cssSelector: a.elementData?.cssSelector || '',
        xpath: a.elementData?.xpath || '',
        stability: 'stable',
      })),
      formFields: [],
      navigationFlow: [sessionData.startUrl],
      apiEndpoints: [],
      detectedAssertions: [
        { type: 'url', description: 'Page URL after action', expected: sessionData.startUrl },
      ],
      flakySelectorWarnings: [],
      dependencies: [],
      complexity: 'medium',
      riskAreas: ['form validation', 'error handling'],
    };
  }

  private getMockTestCases(analysis: any): any[] {
    const base = analysis.workflowType || 'form';
    return [
      {
        name: `Valid ${base} - Happy Path`,
        type: 'positive',
        priority: 'critical',
        description: `Verify successful ${base} with valid credentials`,
        preconditions: ['User is on the page'],
        steps: [{ action: `Navigate to ${base} page`, expectedResult: 'Page loads' }],
        assertions: [{ type: 'url', target: 'current url', condition: 'contains', expected: base }],
        testData: {},
        expectedResult: `${base} succeeds`,
      },
      {
        name: `Invalid ${base} - Empty Fields`,
        type: 'negative',
        priority: 'high',
        description: 'Verify error messages when required fields are empty',
        preconditions: ['User is on the page'],
        steps: [{ action: 'Submit form without filling fields', expectedResult: 'Validation errors shown' }],
        assertions: [{ type: 'element', target: '.error-message', condition: 'visible', expected: 'true' }],
        testData: {},
        expectedResult: 'Validation errors displayed',
      },
      {
        name: `${base} - Boundary Values`,
        type: 'boundary',
        priority: 'medium',
        description: 'Test minimum and maximum input lengths',
        preconditions: ['User is on the page'],
        steps: [{ action: 'Enter minimum length input', expectedResult: 'Accepted' }],
        assertions: [],
        testData: { minLength: 'a', maxLength: 'a'.repeat(255) },
        expectedResult: 'Boundary values handled correctly',
      },
      {
        name: `${base} - XSS Injection`,
        type: 'security',
        priority: 'high',
        description: 'Verify script injection is prevented',
        preconditions: ['User is on the page'],
        steps: [{ action: 'Enter script tag in input field', expectedResult: 'Sanitized' }],
        assertions: [{ type: 'element', target: 'script', condition: 'not-visible', expected: 'true' }],
        testData: { payload: '<script>alert("xss")</script>' },
        expectedResult: 'Script injection blocked',
      },
    ];
  }

  private getMockScript(analysis: any, testCases: any[]): Record<string, string> {
    const workflow = analysis.workflowType || 'workflow';
    const url = analysis.navigationFlow?.[0] || 'https://example.com';

    return {
      chromium: `import { test, expect, Page } from '@playwright/test';

// Page Object Model
class ${workflow.charAt(0).toUpperCase() + workflow.slice(1)}Page {
  constructor(private page: Page) {}

  async navigate() {
    await this.page.goto('${url}');
  }

  async waitForLoad() {
    await this.page.waitForLoadState('networkidle');
  }
}

// Test Configuration
test.use({
  screenshot: 'only-on-failure',
  video: 'retain-on-failure',
  trace: 'retain-on-failure',
});

test.describe('${workflow} - AI Generated Tests', () => {
  let workflowPage: ${workflow.charAt(0).toUpperCase() + workflow.slice(1)}Page;

  test.beforeEach(async ({ page }) => {
    workflowPage = new ${workflow.charAt(0).toUpperCase() + workflow.slice(1)}Page(page);
    await workflowPage.navigate();
    await workflowPage.waitForLoad();
  });

${testCases.slice(0, 4).map((tc, i) => `
  test('${tc.name}', async ({ page }) => {
    // ${tc.description}
    // Priority: ${tc.priority}
    ${tc.steps.map((s: any) => `// Step: ${s.action}`).join('\n    ')}
    await expect(page).toHaveURL(/${url.replace('https://', '').split('/')[0]}/);
  });`).join('\n')}
});`,
    };
  }
}
