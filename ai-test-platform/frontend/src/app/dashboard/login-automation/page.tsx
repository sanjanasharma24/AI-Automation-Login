'use client';
import { useState, useRef, useEffect } from 'react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  Search, Play, Code, AlertTriangle, CheckCircle, XCircle,
  Loader2, ChevronDown, ChevronUp, Eye, EyeOff, Copy,
  Globe, Shield, Clock, Wifi, Terminal,
  MousePointer, Lock, LogIn
} from 'lucide-react';

// ─── Types ───────────────────────────────────────────────────────────────────
interface DetectedField {
  role: 'username' | 'password' | 'submit';
  confidence: number;
  strategy: string;
  locators: {
    id?: string; name?: string; placeholder?: string; ariaLabel?: string;
    cssSelector: string; xpath: string; testId?: string; labelText?: string; type?: string;
  };
  elementInfo: { tagName: string; type?: string; visible: boolean; enabled: boolean };
}

interface AnalysisResult {
  url: string; pageTitle: string; framework: string;
  detectedFields: DetectedField[];
  screenshot?: string;
  analyzedAt: string; warnings: string[];
  generatedScript: string;
}

interface ExecutionResult {
  success: boolean;
  status: 'login_success' | 'login_failed' | 'error' | 'timeout';
  finalUrl: string; logs: string[];
  errorMessage?: string;
  screenshotBefore?: string;
  screenshotFilled?: string;
  screenshotAfter?: string;
  networkSummary: { total: number; failed: number; apiCalls: number };
  consoleSummary: { errors: number; warnings: number };
  timing: { navigate: number; fill: number; submit: number; total: number };
}

// ─── Constants ────────────────────────────────────────────────────────────────
const CONFIDENCE_COLOR = (n: number) =>
  n >= 90 ? 'text-green-400' : n >= 70 ? 'text-yellow-400' : 'text-orange-400';

const CONFIDENCE_BAR = (n: number) =>
  n >= 90 ? 'bg-green-500' : n >= 70 ? 'bg-yellow-500' : 'bg-orange-500';

const ROLE_ICONS: Record<string, any> = {
  username: MousePointer,
  password: Lock,
  submit: LogIn,
};

const ROLE_LABELS: Record<string, string> = {
  username: 'Username / Email',
  password: 'Password',
  submit: 'Submit / Login Button',
};

// ─── Page Component ───────────────────────────────────────────────────────────
export default function LoginAutomationPage() {
  // Form state
  const [url, setUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [browser, setBrowser] = useState<'chromium' | 'firefox' | 'webkit'>('chromium');

  // Override locators
  const [overrideUser, setOverrideUser] = useState('');
  const [overridePass, setOverridePass] = useState('');
  const [overrideSubmit, setOverrideSubmit] = useState('');
  const [showOverrides, setShowOverrides] = useState(false);

  // Results
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [execution, setExecution] = useState<ExecutionResult | null>(null);

  // Loading states
  const [analyzing, setAnalyzing] = useState(false);
  const [executing, setExecuting] = useState(false);

  // UI
  const [activeTab, setActiveTab] = useState<'locators' | 'script' | 'logs' | 'screenshots'>('locators');
  const [expandedField, setExpandedField] = useState<string | null>(null);
  const [scriptCopied, setScriptCopied] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [execution?.logs]);

  // ─── Handlers ────────────────────────────────────────────
  const handleAnalyze = async () => {
    if (!url.trim()) return toast.error('Enter a URL first');
    if (!url.startsWith('http')) return toast.error('URL must start with http:// or https://');

    setAnalyzing(true);
    setAnalysis(null);
    setExecution(null);
    setActiveTab('locators');

    try {
      const result = await api.post('/login-automation/analyze', {
        url, browser, username: username || undefined, password: undefined,
      }) as AnalysisResult;
      setAnalysis(result);
      toast.success(`Detected ${result.detectedFields.length} field(s) on ${result.framework}`);
    } catch (err: any) {
      toast.error(err?.message || 'Analysis failed — check if URL is accessible');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleExecute = async () => {
    if (!url.trim()) return toast.error('Enter a URL first');
    if (!username.trim()) return toast.error('Enter a username/email');
    if (!password.trim()) return toast.error('Enter a password');

    setExecuting(true);
    setExecution(null);
    setActiveTab('logs');

    try {
      const result = await api.post('/login-automation/execute', {
        url, username, password, browser,
        usernameLocator: overrideUser || undefined,
        passwordLocator: overridePass || undefined,
        submitLocator: overrideSubmit || undefined,
      }) as ExecutionResult;
      setExecution(result);
      if (result.success) toast.success('Login succeeded!');
      else toast.error(`Login ${result.status.replace('_', ' ')}`);
    } catch (err: any) {
      toast.error(err?.message || 'Execution failed');
    } finally {
      setExecuting(false);
    }
  };

  const handleCopyScript = () => {
    if (analysis?.generatedScript) {
      navigator.clipboard.writeText(analysis.generatedScript);
      setScriptCopied(true);
      setTimeout(() => setScriptCopied(false), 2000);
      toast.success('Script copied to clipboard');
    }
  };

  const isLoading = analyzing || executing;

  // ─── Render ───────────────────────────────────────────────
  return (
    <div className="p-8 max-w-full">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-9 h-9 bg-gradient-to-br from-cyan-600 to-blue-700 rounded-xl flex items-center justify-center">
            <LogIn className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white">Login QA Automation</h1>
            <p className="text-slate-400 text-sm">
              Auto-detect form fields, execute login tests, generate Playwright scripts
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        {/* ── LEFT PANEL: Configuration ──────────────────── */}
        <div className="xl:col-span-2 space-y-4">

          {/* URL + Browser */}
          <div className="bg-[#1e293b] rounded-xl border border-slate-700 p-5">
            <h2 className="text-white font-semibold mb-4 flex items-center gap-2">
              <Globe className="w-4 h-4 text-cyan-400" /> Target URL
            </h2>

            <div className="space-y-3">
              <div>
                <label className="block text-slate-300 text-xs mb-1 font-medium">Login Page URL</label>
                <div className="relative">
                  <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                  <input
                    type="url"
                    value={url}
                    onChange={e => setUrl(e.target.value)}
                    placeholder="https://yourapp.com/login"
                    disabled={isLoading}
                    className="w-full bg-[#0f172a] border border-slate-600 rounded-lg pl-9 pr-3 py-2 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-cyan-500 disabled:opacity-50"
                    onKeyDown={e => e.key === 'Enter' && handleAnalyze()}
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 text-xs mb-1 font-medium">Browser</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['chromium', 'firefox', 'webkit'] as const).map(b => (
                    <button
                      key={b}
                      onClick={() => setBrowser(b)}
                      disabled={isLoading}
                      className={cn(
                        'py-1.5 rounded-lg text-xs font-medium transition-colors capitalize border',
                        browser === b
                          ? 'bg-cyan-600/20 border-cyan-600/60 text-cyan-300'
                          : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
                      )}
                    >
                      {b === 'webkit' ? 'Safari' : b === 'chromium' ? 'Chrome' : 'Firefox'}
                    </button>
                  ))}
                </div>
              </div>

              <button
                onClick={handleAnalyze}
                disabled={isLoading || !url}
                className="w-full bg-cyan-700 hover:bg-cyan-600 disabled:opacity-40 text-white font-semibold py-2.5 rounded-xl flex items-center justify-center gap-2 transition-colors text-sm"
              >
                {analyzing
                  ? <><Loader2 className="w-4 h-4 animate-spin" /> Analyzing DOM...</>
                  : <><Search className="w-4 h-4" /> Analyze Login Page</>
                }
              </button>
            </div>
          </div>

          {/* Credentials */}
          <div className="bg-[#1e293b] rounded-xl border border-slate-700 p-5">
            <h2 className="text-white font-semibold mb-4 flex items-center gap-2">
              <Shield className="w-4 h-4 text-indigo-400" /> Test Credentials
            </h2>

            <div className="space-y-3">
              <div>
                <label className="block text-slate-300 text-xs mb-1 font-medium">Email / Username</label>
                <div className="relative">
                  <MousePointer className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                  <input
                    type="text"
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                    placeholder="test@example.com"
                    disabled={isLoading}
                    className="w-full bg-[#0f172a] border border-slate-600 rounded-lg pl-9 pr-3 py-2 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-indigo-500 disabled:opacity-50"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 text-xs mb-1 font-medium">Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="••••••••"
                    disabled={isLoading}
                    className="w-full bg-[#0f172a] border border-slate-600 rounded-lg pl-9 pr-9 py-2 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-indigo-500 disabled:opacity-50"
                  />
                  <button
                    onClick={() => setShowPassword(p => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Override selectors */}
              <button
                onClick={() => setShowOverrides(p => !p)}
                className="w-full flex items-center justify-between text-slate-400 hover:text-slate-300 text-xs py-1"
              >
                <span>Manual locator overrides</span>
                {showOverrides ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>

              {showOverrides && (
                <div className="space-y-2 pt-1 border-t border-slate-700">
                  {[
                    { label: 'Username selector', value: overrideUser, setter: setOverrideUser, ph: '#email or [name="email"]' },
                    { label: 'Password selector', value: overridePass, setter: setOverridePass, ph: '#password or input[type=password]' },
                    { label: 'Submit selector', value: overrideSubmit, setter: setOverrideSubmit, ph: 'button[type=submit]' },
                  ].map(({ label, value, setter, ph }) => (
                    <div key={label}>
                      <label className="block text-slate-500 text-xs mb-1">{label}</label>
                      <input
                        type="text"
                        value={value}
                        onChange={e => setter(e.target.value)}
                        placeholder={ph}
                        className="w-full bg-[#0f172a] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-300 placeholder-slate-600 text-xs focus:outline-none focus:border-slate-500 font-mono"
                      />
                    </div>
                  ))}
                </div>
              )}

              <button
                onClick={handleExecute}
                disabled={isLoading || !url || !username || !password}
                className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-semibold py-2.5 rounded-xl flex items-center justify-center gap-2 transition-colors text-sm"
              >
                {executing
                  ? <><Loader2 className="w-4 h-4 animate-spin" /> Running login test...</>
                  : <><Play className="w-4 h-4" /> Execute Login Test</>
                }
              </button>
            </div>
          </div>

          {/* Execution summary card */}
          {execution && (
            <div className={cn(
              'rounded-xl border p-4',
              execution.success
                ? 'bg-green-900/20 border-green-700/50'
                : execution.status === 'login_failed'
                  ? 'bg-red-900/20 border-red-700/50'
                  : 'bg-orange-900/20 border-orange-700/50'
            )}>
              <div className="flex items-center gap-2 mb-3">
                {execution.success
                  ? <CheckCircle className="w-5 h-5 text-green-400" />
                  : <XCircle className="w-5 h-5 text-red-400" />
                }
                <span className={cn('font-bold text-sm', execution.success ? 'text-green-300' : 'text-red-300')}>
                  {execution.status.replace(/_/g, ' ').toUpperCase()}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  { label: 'Total time', value: `${execution.timing.total}ms`, icon: Clock },
                  { label: 'Navigate', value: `${execution.timing.navigate}ms`, icon: Globe },
                  { label: 'API calls', value: String(execution.networkSummary.apiCalls), icon: Wifi },
                  { label: 'Console errors', value: String(execution.consoleSummary.errors), icon: Terminal },
                ].map(({ label, value, icon: Icon }) => (
                  <div key={label} className="bg-black/20 rounded-lg px-2.5 py-1.5">
                    <div className="flex items-center gap-1 text-slate-400 mb-0.5">
                      <Icon className="w-2.5 h-2.5" /> {label}
                    </div>
                    <span className="text-white font-semibold">{value}</span>
                  </div>
                ))}
              </div>

              {execution.finalUrl && (
                <p className="mt-2 text-xs text-slate-400 truncate">
                  Final URL: <span className="text-slate-200">{execution.finalUrl}</span>
                </p>
              )}
            </div>
          )}
        </div>

        {/* ── RIGHT PANEL: Results ───────────────────────── */}
        <div className="xl:col-span-3">
          <div className="bg-[#1e293b] rounded-xl border border-slate-700 flex flex-col min-h-[600px]">
            {/* Tabs */}
            <div className="flex border-b border-slate-700 px-4 pt-3 gap-1">
              {([
                { id: 'locators', label: 'Detected Fields', icon: Search },
                { id: 'script', label: 'Playwright Script', icon: Code },
                { id: 'logs', label: 'Execution Logs', icon: Terminal },
                { id: 'screenshots', label: 'Screenshots', icon: Eye },
              ] as const).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => setActiveTab(id)}
                  className={cn(
                    'flex items-center gap-1.5 px-3 py-2 rounded-t-lg text-xs font-medium transition-colors border-b-2',
                    activeTab === id
                      ? 'bg-slate-700/50 text-white border-cyan-500'
                      : 'text-slate-400 hover:text-white border-transparent'
                  )}
                >
                  <Icon className="w-3.5 h-3.5" /> {label}
                  {id === 'logs' && execution && (
                    <span className={cn('ml-1 w-4 h-4 rounded-full text-xs flex items-center justify-center font-bold',
                      execution.success ? 'bg-green-700 text-green-200' : 'bg-red-700 text-red-200')}>
                      {execution.success ? '✓' : '✗'}
                    </span>
                  )}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-auto p-5">
              {/* ── TAB: Detected Fields ─────────────────── */}
              {activeTab === 'locators' && (
                <div>
                  {analyzing && (
                    <div className="flex flex-col items-center justify-center py-16">
                      <div className="w-12 h-12 border-4 border-cyan-500 border-t-transparent rounded-full animate-spin mb-4" />
                      <p className="text-slate-300 font-medium">Analyzing DOM structure...</p>
                      <p className="text-slate-500 text-sm mt-1">Launching browser, detecting fields, extracting locators</p>
                    </div>
                  )}

                  {!analyzing && !analysis && (
                    <div className="flex flex-col items-center justify-center py-16 text-center">
                      <Search className="w-12 h-12 text-slate-600 mb-4" />
                      <p className="text-slate-400 font-medium">Enter a login page URL and click Analyze</p>
                      <p className="text-slate-600 text-sm mt-2 max-w-xs">
                        The platform will auto-detect email, password, and submit fields using 6 locator strategies
                      </p>
                    </div>
                  )}

                  {analysis && !analyzing && (
                    <div className="space-y-4">
                      {/* Page info banner */}
                      <div className="bg-slate-800/50 rounded-xl p-4 border border-slate-700/50">
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <p className="text-white font-medium text-sm">{analysis.pageTitle}</p>
                            <p className="text-slate-400 text-xs mt-0.5 truncate">{analysis.url}</p>
                            <div className="flex items-center gap-3 mt-2">
                              <span className="text-xs bg-indigo-500/20 text-indigo-300 border border-indigo-700/40 px-2 py-0.5 rounded">
                                {analysis.framework}
                              </span>
                              <span className="text-xs text-slate-500">
                                {analysis.detectedFields.length} field{analysis.detectedFields.length !== 1 ? 's' : ''} detected
                              </span>
                            </div>
                          </div>
                          <CheckCircle className="w-5 h-5 text-green-400 flex-shrink-0 mt-0.5" />
                        </div>
                      </div>

                      {/* Warnings */}
                      {analysis.warnings.length > 0 && (
                        <div className="bg-yellow-900/20 border border-yellow-700/40 rounded-xl p-3 space-y-1">
                          {analysis.warnings.map((w, i) => (
                            <div key={i} className="flex items-start gap-2 text-xs text-yellow-300">
                              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" /> {w}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Detected fields */}
                      {analysis.detectedFields.length === 0 ? (
                        <div className="text-center py-8 text-slate-500 text-sm">
                          No login form fields detected. The page may require authentication to view,
                          or use a non-standard form structure.
                        </div>
                      ) : (
                        analysis.detectedFields.map((field) => {
                          const Icon = ROLE_ICONS[field.role] || Search;
                          const isExpanded = expandedField === field.role;
                          const bestLocator = field.locators.id
                            ? `#${field.locators.id}`
                            : field.locators.testId
                              ? `[data-testid="${field.locators.testId}"]`
                              : field.locators.name
                                ? `[name="${field.locators.name}"]`
                                : field.locators.cssSelector;

                          return (
                            <div key={field.role} className="bg-slate-800/40 rounded-xl border border-slate-700/60 overflow-hidden">
                              {/* Field header */}
                              <button
                                className="w-full flex items-center gap-3 p-4 hover:bg-slate-700/30 transition-colors text-left"
                                onClick={() => setExpandedField(isExpanded ? null : field.role)}
                              >
                                <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0', {
                                  'bg-cyan-500/20': field.role === 'username',
                                  'bg-red-500/20': field.role === 'password',
                                  'bg-green-500/20': field.role === 'submit',
                                })}>
                                  <Icon className={cn('w-4 h-4', {
                                    'text-cyan-400': field.role === 'username',
                                    'text-red-400': field.role === 'password',
                                    'text-green-400': field.role === 'submit',
                                  })} />
                                </div>

                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="text-white text-sm font-medium">{ROLE_LABELS[field.role]}</span>
                                    <span className={cn('text-xs font-semibold', CONFIDENCE_COLOR(field.confidence))}>
                                      {field.confidence}%
                                    </span>
                                  </div>
                                  <p className="text-slate-400 text-xs mt-0.5 font-mono truncate">{bestLocator}</p>
                                  <div className="mt-1.5 w-full bg-slate-700 rounded-full h-1">
                                    <div
                                      className={cn('h-1 rounded-full transition-all', CONFIDENCE_BAR(field.confidence))}
                                      style={{ width: `${field.confidence}%` }}
                                    />
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 flex-shrink-0">
                                  <span className="text-xs text-slate-500 bg-slate-900 px-2 py-0.5 rounded">
                                    {field.strategy.split(':')[0]}
                                  </span>
                                  {isExpanded ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
                                </div>
                              </button>

                              {/* Expanded details */}
                              {isExpanded && (
                                <div className="px-4 pb-4 border-t border-slate-700/60">
                                  <div className="pt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                                    {/* Element info */}
                                    <div>
                                      <p className="text-slate-500 text-xs font-medium mb-2 uppercase tracking-wide">Element</p>
                                      <div className="space-y-1.5">
                                        {[
                                          ['Tag', `<${field.elementInfo.tagName}>`],
                                          ['Type', field.elementInfo.type || '—'],
                                          ['Visible', field.elementInfo.visible ? '✓ Yes' : '✗ No'],
                                          ['Enabled', field.elementInfo.enabled ? '✓ Yes' : '✗ No'],
                                          ['Strategy', field.strategy],
                                        ].map(([k, v]) => (
                                          <div key={k} className="flex items-center gap-2">
                                            <span className="text-slate-500 text-xs w-16 flex-shrink-0">{k}</span>
                                            <code className="text-slate-300 text-xs bg-slate-900 px-1.5 py-0.5 rounded font-mono">{v}</code>
                                          </div>
                                        ))}
                                      </div>
                                    </div>

                                    {/* All locators */}
                                    <div>
                                      <p className="text-slate-500 text-xs font-medium mb-2 uppercase tracking-wide">All Locators</p>
                                      <div className="space-y-1.5">
                                        {Object.entries(field.locators)
                                          .filter(([k, v]) => v && k !== 'xpath')
                                          .map(([key, value]) => (
                                            <div key={key} className="flex items-start gap-2">
                                              <span className="text-slate-500 text-xs w-20 flex-shrink-0 pt-0.5">{key}</span>
                                              <code className="text-green-400 text-xs bg-slate-900 px-1.5 py-0.5 rounded font-mono break-all">{value}</code>
                                            </div>
                                          ))}
                                        {field.locators.xpath && (
                                          <div>
                                            <span className="text-slate-500 text-xs">xpath</span>
                                            <code className="block text-yellow-400 text-xs bg-slate-900 px-1.5 py-0.5 rounded font-mono mt-0.5 break-all">
                                              {field.locators.xpath}
                                            </code>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ── TAB: Generated Script ────────────────── */}
              {activeTab === 'script' && (
                <div>
                  {!analysis ? (
                    <div className="flex flex-col items-center justify-center py-16 text-center">
                      <Code className="w-12 h-12 text-slate-600 mb-4" />
                      <p className="text-slate-400">Analyze a URL first to generate the Playwright script</p>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div>
                          <p className="text-white text-sm font-medium">Playwright TypeScript Script</p>
                          <p className="text-slate-400 text-xs mt-0.5">
                            Page Object Model &bull; 6 test cases &bull; ready to run
                          </p>
                        </div>
                        <button
                          onClick={handleCopyScript}
                          className="flex items-center gap-1.5 text-xs bg-slate-700 hover:bg-slate-600 text-slate-300 px-3 py-1.5 rounded-lg transition-colors"
                        >
                          {scriptCopied ? <CheckCircle className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
                          {scriptCopied ? 'Copied!' : 'Copy'}
                        </button>
                      </div>
                      <pre className="bg-[#0f172a] border border-slate-700 rounded-xl p-4 text-xs text-green-300 font-mono overflow-auto max-h-[520px] whitespace-pre leading-relaxed">
                        {analysis.generatedScript}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              {/* ── TAB: Execution Logs ──────────────────── */}
              {activeTab === 'logs' && (
                <div>
                  {executing && (
                    <div className="flex items-center gap-3 mb-4 bg-indigo-900/20 border border-indigo-700/40 rounded-xl p-3">
                      <Loader2 className="w-4 h-4 text-indigo-400 animate-spin flex-shrink-0" />
                      <div>
                        <p className="text-indigo-300 text-sm font-medium">Login test running...</p>
                        <p className="text-slate-400 text-xs">Browser opened, interacting with form</p>
                      </div>
                    </div>
                  )}

                  {!execution && !executing ? (
                    <div className="flex flex-col items-center justify-center py-16 text-center">
                      <Terminal className="w-12 h-12 text-slate-600 mb-4" />
                      <p className="text-slate-400">No execution yet — fill in credentials and click Execute</p>
                    </div>
                  ) : (
                    execution && (
                      <div>
                        {/* Result banner */}
                        <div className={cn(
                          'flex items-center gap-3 mb-4 rounded-xl p-4 border',
                          execution.success
                            ? 'bg-green-900/20 border-green-700/50'
                            : 'bg-red-900/20 border-red-700/50'
                        )}>
                          {execution.success
                            ? <CheckCircle className="w-5 h-5 text-green-400 flex-shrink-0" />
                            : <XCircle className="w-5 h-5 text-red-400 flex-shrink-0" />
                          }
                          <div>
                            <p className={cn('font-bold text-sm', execution.success ? 'text-green-300' : 'text-red-300')}>
                              {execution.status.replace(/_/g, ' ').toUpperCase()}
                            </p>
                            {execution.errorMessage && (
                              <p className="text-slate-400 text-xs mt-0.5">{execution.errorMessage}</p>
                            )}
                          </div>
                        </div>

                        {/* Log lines */}
                        <div
                          ref={logRef}
                          className="bg-[#0f172a] border border-slate-700 rounded-xl p-3 font-mono text-xs space-y-0.5 overflow-auto max-h-[420px]"
                        >
                          {execution.logs.map((line, i) => {
                            const isError = line.toLowerCase().includes('error') || line.includes('❌');
                            const isSuccess = line.includes('✅') || line.includes('success') || line.toLowerCase().includes('passed');
                            const isWarning = line.toLowerCase().includes('warning') || line.includes('⚠');
                            const isDone = line.includes('--- Done');
                            return (
                              <div key={i} className={cn('leading-relaxed',
                                isDone ? 'text-white font-bold border-t border-slate-700 pt-1 mt-1' :
                                isSuccess ? 'text-green-400' :
                                isError ? 'text-red-400' :
                                isWarning ? 'text-yellow-400' :
                                'text-slate-300'
                              )}>
                                {line}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}

              {/* ── TAB: Screenshots ─────────────────────── */}
              {activeTab === 'screenshots' && (
                <div>
                  {!execution && !analysis ? (
                    <div className="flex flex-col items-center justify-center py-16 text-center">
                      <Eye className="w-12 h-12 text-slate-600 mb-4" />
                      <p className="text-slate-400">Screenshots will appear here after analysis or execution</p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* Analysis screenshot */}
                      {analysis?.screenshot && (
                        <div>
                          <p className="text-slate-300 text-xs font-medium mb-2 flex items-center gap-1.5">
                            <Search className="w-3.5 h-3.5 text-cyan-400" /> Page snapshot (analysis)
                          </p>
                          <img
                            src={analysis.screenshot}
                            alt="Login page snapshot"
                            className="w-full rounded-xl border border-slate-700 object-contain"
                          />
                        </div>
                      )}

                      {/* Before / Filled / After execution screenshots */}
                      {execution?.screenshotBefore && (
                        <div className="space-y-4">
                          {/* Row 1: Before + After Filled (side by side) */}
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <p className="text-slate-300 text-xs font-medium mb-2 flex items-center gap-1.5">
                                <Play className="w-3 h-3 text-blue-400" />
                                <span>1. Before Login</span>
                              </p>
                              <img
                                src={execution.screenshotBefore}
                                alt="Before login"
                                className="w-full rounded-xl border border-slate-700"
                              />
                            </div>

                            {execution.screenshotFilled && (
                              <div>
                                <p className="text-slate-300 text-xs font-medium mb-2 flex items-center gap-1.5">
                                  <Lock className="w-3 h-3 text-yellow-400" />
                                  <span>2. After Filling (Before Submit)</span>
                                </p>
                                <img
                                  src={execution.screenshotFilled}
                                  alt="After filling credentials"
                                  className="w-full rounded-xl border border-yellow-700/50"
                                />
                              </div>
                            )}
                          </div>

                          {/* Row 2: After submit — full width */}
                          {execution.screenshotAfter && (
                            <div>
                              <p className={cn('text-xs font-medium mb-2 flex items-center gap-1.5',
                                execution.success ? 'text-green-400' : 'text-red-400')}>
                                {execution.success
                                  ? <><CheckCircle className="w-3 h-3" /><span>3. After Login (Success)</span></>
                                  : <><XCircle className="w-3 h-3" /><span>3. After Login (Failed)</span></>
                                }
                              </p>
                              <img
                                src={execution.screenshotAfter}
                                alt="After login attempt"
                                className={cn('w-full rounded-xl border',
                                  execution.success ? 'border-green-700/50' : 'border-red-700/50')}
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Bottom info bar */}
          <div className="mt-4 bg-[#1e293b] rounded-xl border border-slate-700 p-4">
            <p className="text-slate-400 text-xs font-medium mb-3">Detection strategies (in priority order)</p>
            <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
              {[
                { label: 'type=email/password', color: 'text-green-400' },
                { label: 'autocomplete attr', color: 'text-cyan-400' },
                { label: 'id / name attr', color: 'text-blue-400' },
                { label: 'placeholder text', color: 'text-indigo-400' },
                { label: 'aria-label', color: 'text-purple-400' },
                { label: 'XPath fallback', color: 'text-yellow-400' },
              ].map(({ label, color }) => (
                <div key={label} className="text-center">
                  <div className={cn('text-xs font-medium', color)}>{label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
