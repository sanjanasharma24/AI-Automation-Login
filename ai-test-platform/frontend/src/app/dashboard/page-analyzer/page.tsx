'use client';
import { useState, useRef, useEffect } from 'react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  ScanSearch, Globe, Search, Code, Eye, Terminal, Copy,
  CheckCircle, Loader2, ChevronDown, ChevronUp, ChevronRight,
  Mail, Lock, Hash, Phone, Link2, AlignLeft, MousePointer,
  CheckSquare, Circle, Upload, Calendar, Sliders, Table2,
  Layers, Type, Zap, Filter, AlertTriangle,
  RefreshCw, Info, Frame
} from 'lucide-react';

// ─── Types ────────────────────────────────────────────────────────────────────

type ElementCategory =
  | 'input-text' | 'input-email' | 'input-password' | 'input-number'
  | 'input-tel' | 'input-url' | 'input-search' | 'input-checkbox'
  | 'input-radio' | 'input-file' | 'input-date' | 'input-range'
  | 'textarea' | 'select' | 'button' | 'link' | 'table'
  | 'modal' | 'details' | 'custom-interactive';

interface PageElement {
  uid: string;
  category: ElementCategory;
  tagName: string;
  inputType?: string;
  locators: {
    id?: string; name?: string; className?: string; placeholder?: string;
    ariaLabel?: string; ariaRole?: string; dataTestId?: string;
    dataAttributes: Record<string, string>;
    cssSelector: string; xpath: string; text?: string; title?: string; href?: string;
  };
  metadata: {
    label?: string; placeholder?: string; value?: string; text?: string; title?: string;
    isVisible: boolean; isEnabled: boolean; isRequired: boolean; isReadOnly: boolean; isHidden: boolean;
    tabIndex?: number; options?: string[]; rowCount?: number; colCount?: number;
  };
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

interface PageAnalysisResult {
  url: string; finalUrl: string; pageTitle: string; framework: string;
  totalElements: number; elementsByCategory: Record<string, number>;
  elements: PageElement[];
  screenshot?: string; generatedScript: string;
  analyzedAt: string; warnings: string[];
  timing: { navigate: number; analyze: number; total: number };
  logs: string[];
}

// ─── Category config ──────────────────────────────────────────────────────────

const CAT_CONFIG: Record<string, { label: string; icon: any; color: string; bg: string; border: string }> = {
  'input-text':      { label: 'Text Input',    icon: Type,         color: 'text-cyan-400',   bg: 'bg-cyan-500/15',   border: 'border-cyan-700/40' },
  'input-email':     { label: 'Email Input',   icon: Mail,         color: 'text-blue-400',   bg: 'bg-blue-500/15',   border: 'border-blue-700/40' },
  'input-password':  { label: 'Password',      icon: Lock,         color: 'text-red-400',    bg: 'bg-red-500/15',    border: 'border-red-700/40' },
  'input-number':    { label: 'Number Input',  icon: Hash,         color: 'text-purple-400', bg: 'bg-purple-500/15', border: 'border-purple-700/40' },
  'input-tel':       { label: 'Phone Input',   icon: Phone,        color: 'text-teal-400',   bg: 'bg-teal-500/15',   border: 'border-teal-700/40' },
  'input-url':       { label: 'URL Input',     icon: Link2,        color: 'text-indigo-400', bg: 'bg-indigo-500/15', border: 'border-indigo-700/40' },
  'input-search':    { label: 'Search Input',  icon: Search,       color: 'text-cyan-300',   bg: 'bg-cyan-500/10',   border: 'border-cyan-700/30' },
  'input-checkbox':  { label: 'Checkbox',      icon: CheckSquare,  color: 'text-violet-400', bg: 'bg-violet-500/15', border: 'border-violet-700/40' },
  'input-radio':     { label: 'Radio Button',  icon: Circle,       color: 'text-fuchsia-400',bg: 'bg-fuchsia-500/15',border: 'border-fuchsia-700/40' },
  'input-file':      { label: 'File Upload',   icon: Upload,       color: 'text-orange-400', bg: 'bg-orange-500/15', border: 'border-orange-700/40' },
  'input-date':      { label: 'Date Picker',   icon: Calendar,     color: 'text-teal-300',   bg: 'bg-teal-500/10',   border: 'border-teal-700/30' },
  'input-range':     { label: 'Range Slider',  icon: Sliders,      color: 'text-slate-400',  bg: 'bg-slate-500/15',  border: 'border-slate-600/40' },
  textarea:          { label: 'Text Area',     icon: AlignLeft,    color: 'text-cyan-400',   bg: 'bg-cyan-500/10',   border: 'border-cyan-700/30' },
  select:            { label: 'Dropdown',      icon: ChevronDown,  color: 'text-amber-400',  bg: 'bg-amber-500/15',  border: 'border-amber-700/40' },
  button:            { label: 'Button',        icon: MousePointer, color: 'text-green-400',  bg: 'bg-green-500/15',  border: 'border-green-700/40' },
  link:              { label: 'Link',          icon: Link2,        color: 'text-sky-400',    bg: 'bg-sky-500/15',    border: 'border-sky-700/40' },
  table:             { label: 'Table',         icon: Table2,       color: 'text-indigo-300', bg: 'bg-indigo-500/10', border: 'border-indigo-700/30' },
  modal:             { label: 'Modal/Dialog',  icon: Layers,       color: 'text-yellow-400', bg: 'bg-yellow-500/15', border: 'border-yellow-700/40' },
  details:           { label: 'Expandable',    icon: ChevronRight, color: 'text-slate-300',  bg: 'bg-slate-500/10',  border: 'border-slate-600/30' },
  'custom-interactive': { label: 'Custom',    icon: Zap,          color: 'text-yellow-300', bg: 'bg-yellow-500/10', border: 'border-yellow-700/30' },
};

const DEFAULT_CAT = { label: 'Element', icon: Zap, color: 'text-slate-400', bg: 'bg-slate-500/10', border: 'border-slate-600/30' };

// Category filter groups
const FILTER_GROUPS = [
  { id: 'all', label: 'All' },
  { id: 'inputs', label: 'Inputs', cats: ['input-text','input-email','input-password','input-number','input-tel','input-url','input-search','input-range','textarea'] },
  { id: 'buttons', label: 'Buttons', cats: ['button'] },
  { id: 'links', label: 'Links', cats: ['link'] },
  { id: 'selects', label: 'Dropdowns', cats: ['select'] },
  { id: 'checkboxes', label: 'Check / Radio', cats: ['input-checkbox','input-radio'] },
  { id: 'files', label: 'Files / Dates', cats: ['input-file','input-date'] },
  { id: 'tables', label: 'Tables', cats: ['table'] },
  { id: 'others', label: 'Others', cats: ['modal','details','custom-interactive'] },
];

const PAGE_SIZE = 30;

// ─── Page component ───────────────────────────────────────────────────────────

export default function PageAnalyzerPage() {
  const [url, setUrl] = useState('');
  const [browser, setBrowser] = useState<'chromium' | 'firefox' | 'webkit'>('chromium');
  const [includeIframes, setIncludeIframes] = useState(true);
  const [scrollToLoad, setScrollToLoad] = useState(false);
  const [waitTime, setWaitTime] = useState(2000);

  const [result, setResult] = useState<PageAnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  const [activeTab, setActiveTab] = useState<'elements' | 'script' | 'screenshot' | 'logs'>('elements');
  const [filterGroup, setFilterGroup] = useState('all');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showCount, setShowCount] = useState(PAGE_SIZE);
  const [scriptCopied, setScriptCopied] = useState(false);

  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [result?.logs]);

  // ── filtered element list ────────────────────────────────────────────────
  const filtered = (result?.elements || []).filter(el => {
    const grp = FILTER_GROUPS.find(g => g.id === filterGroup);
    if (grp && grp.cats && !grp.cats.includes(el.category)) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        el.locators.id?.toLowerCase().includes(q) ||
        el.locators.name?.toLowerCase().includes(q) ||
        el.locators.placeholder?.toLowerCase().includes(q) ||
        el.locators.ariaLabel?.toLowerCase().includes(q) ||
        el.metadata.label?.toLowerCase().includes(q) ||
        el.locators.text?.toLowerCase().includes(q) ||
        el.locators.cssSelector?.toLowerCase().includes(q) ||
        el.category.toLowerCase().includes(q) ||
        el.tagName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const visible = filtered.slice(0, showCount);

  // ── Handlers ─────────────────────────────────────────────────────────────
  const handleAnalyze = async () => {
    if (!url.trim()) return toast.error('Enter a URL first');
    if (!url.startsWith('http')) return toast.error('URL must start with http:// or https://');

    setAnalyzing(true);
    setResult(null);
    setExpanded(null);
    setShowCount(PAGE_SIZE);
    setFilterGroup('all');
    setSearch('');
    setActiveTab('elements');

    try {
      const res = await api.post('/page-analyzer/analyze', {
        url, browser, includeIframes, scrollToLoad, waitTime,
      }) as PageAnalysisResult;
      setResult(res);
      toast.success(`${res.totalElements} elements detected on ${res.framework}`);
    } catch (err: any) {
      toast.error(err?.message || 'Analysis failed');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCopyScript = () => {
    if (result?.generatedScript) {
      navigator.clipboard.writeText(result.generatedScript);
      setScriptCopied(true);
      setTimeout(() => setScriptCopied(false), 2000);
      toast.success('Script copied to clipboard');
    }
  };

  // ── Stats bar ─────────────────────────────────────────────────────────────
  const topCategories = result
    ? Object.entries(result.elementsByCategory).sort((a, b) => b[1] - a[1]).slice(0, 6)
    : [];

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="p-8 max-w-full">
      {/* Header */}
      <div className="mb-8 flex items-start justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-gradient-to-br from-violet-600 to-indigo-700 rounded-xl flex items-center justify-center flex-shrink-0">
            <ScanSearch className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white">Page Analyzer</h1>
            <p className="text-slate-400 text-sm">
              Detect all interactive elements, extract locators, generate Playwright scripts for any URL
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">

        {/* ── LEFT PANEL ──────────────────────────────────────────────── */}
        <div className="xl:col-span-2 space-y-4">

          {/* URL + options */}
          <div className="bg-[#1e293b] rounded-xl border border-slate-700 p-5">
            <h2 className="text-white font-semibold mb-4 flex items-center gap-2">
              <Globe className="w-4 h-4 text-violet-400" /> Target URL
            </h2>
            <div className="space-y-3">
              <div>
                <label className="block text-slate-300 text-xs mb-1 font-medium">Page URL</label>
                <div className="relative">
                  <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                  <input
                    type="url"
                    value={url}
                    onChange={e => setUrl(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleAnalyze()}
                    placeholder="https://example.com/any-page"
                    disabled={analyzing}
                    className="w-full bg-[#0f172a] border border-slate-600 rounded-lg pl-9 pr-3 py-2 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-violet-500 disabled:opacity-50"
                  />
                </div>
              </div>

              {/* Browser */}
              <div>
                <label className="block text-slate-300 text-xs mb-1 font-medium">Browser</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['chromium', 'firefox', 'webkit'] as const).map(b => (
                    <button key={b} onClick={() => setBrowser(b)} disabled={analyzing}
                      className={cn('py-1.5 rounded-lg text-xs font-medium transition-colors capitalize border',
                        browser === b
                          ? 'bg-violet-600/20 border-violet-600/60 text-violet-300'
                          : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white')}>
                      {b === 'webkit' ? 'Safari' : b === 'chromium' ? 'Chrome' : 'Firefox'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Options */}
              <div className="space-y-2 pt-1 border-t border-slate-700/60">
                <p className="text-slate-500 text-xs font-medium uppercase tracking-wide pt-1">Options</p>

                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-slate-300 text-xs flex items-center gap-1.5">
                    <Frame className="w-3 h-3 text-slate-500" /> Analyze iframes
                  </span>
                  <button onClick={() => setIncludeIframes(p => !p)}
                    className={cn('w-9 h-5 rounded-full transition-colors relative', includeIframes ? 'bg-violet-600' : 'bg-slate-600')}>
                    <span className={cn('absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm', includeIframes ? 'left-4' : 'left-0.5')} />
                  </button>
                </label>

                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-slate-300 text-xs flex items-center gap-1.5">
                    <RefreshCw className="w-3 h-3 text-slate-500" /> Scroll to load lazy content
                  </span>
                  <button onClick={() => setScrollToLoad(p => !p)}
                    className={cn('w-9 h-5 rounded-full transition-colors relative', scrollToLoad ? 'bg-violet-600' : 'bg-slate-600')}>
                    <span className={cn('absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all shadow-sm', scrollToLoad ? 'left-4' : 'left-0.5')} />
                  </button>
                </label>

                <div className="flex items-center justify-between">
                  <span className="text-slate-300 text-xs">Extra wait after load</span>
                  <div className="flex items-center gap-2">
                    <input type="range" min={500} max={5000} step={500} value={waitTime}
                      onChange={e => setWaitTime(Number(e.target.value))}
                      className="w-20 accent-violet-500" />
                    <span className="text-slate-400 text-xs w-12 text-right">{waitTime}ms</span>
                  </div>
                </div>
              </div>

              <button onClick={handleAnalyze} disabled={analyzing || !url}
                className="w-full bg-violet-700 hover:bg-violet-600 disabled:opacity-40 text-white font-semibold py-2.5 rounded-xl flex items-center justify-center gap-2 transition-colors text-sm">
                {analyzing
                  ? <><Loader2 className="w-4 h-4 animate-spin" /> Analyzing page...</>
                  : <><ScanSearch className="w-4 h-4" /> Analyze Page</>}
              </button>
            </div>
          </div>

          {/* Results summary */}
          {result && (
            <div className="bg-[#1e293b] rounded-xl border border-slate-700 p-5 space-y-4">
              <div>
                <p className="text-white font-semibold text-sm truncate">{result.pageTitle}</p>
                <p className="text-slate-500 text-xs truncate mt-0.5">{result.finalUrl}</p>
                <div className="flex items-center gap-2 mt-2 flex-wrap">
                  <span className="text-xs bg-violet-500/20 text-violet-300 border border-violet-700/40 px-2 py-0.5 rounded">{result.framework}</span>
                  <span className="text-xs text-slate-400">{result.totalElements} elements</span>
                  <span className="text-xs text-slate-500">{result.timing.total}ms total</span>
                </div>
              </div>

              {/* Category breakdown */}
              <div>
                <p className="text-slate-500 text-xs font-medium uppercase tracking-wide mb-2">Elements by type</p>
                <div className="space-y-1.5">
                  {topCategories.map(([cat, count]) => {
                    const cfg = CAT_CONFIG[cat] || DEFAULT_CAT;
                    const Icon = cfg.icon;
                    const pct = Math.round((count / result.totalElements) * 100);
                    return (
                      <div key={cat} className="flex items-center gap-2 text-xs">
                        <Icon className={cn('w-3 h-3 flex-shrink-0', cfg.color)} />
                        <span className="text-slate-400 w-24 truncate">{cfg.label}</span>
                        <div className="flex-1 bg-slate-700/50 rounded-full h-1.5">
                          <div className="h-1.5 rounded-full bg-violet-500/60" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="text-slate-300 font-medium w-6 text-right">{count}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Warnings */}
              {result.warnings.length > 0 && (
                <div className="bg-yellow-900/20 border border-yellow-700/40 rounded-lg p-3 space-y-1">
                  {result.warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-1.5 text-xs text-yellow-300">
                      <AlertTriangle className="w-3 h-3 flex-shrink-0 mt-0.5" /> {w}
                    </div>
                  ))}
                </div>
              )}

              {/* Timing */}
              <div className="grid grid-cols-3 gap-2 text-xs">
                {[
                  { label: 'Navigate', value: `${result.timing.navigate}ms` },
                  { label: 'Analyze', value: `${result.timing.analyze}ms` },
                  { label: 'Total', value: `${result.timing.total}ms` },
                ].map(({ label, value }) => (
                  <div key={label} className="bg-slate-800/50 rounded-lg px-2 py-1.5 text-center">
                    <p className="text-slate-500 text-[10px]">{label}</p>
                    <p className="text-white font-semibold">{value}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ── RIGHT PANEL ─────────────────────────────────────────────── */}
        <div className="xl:col-span-3">
          <div className="bg-[#1e293b] rounded-xl border border-slate-700 flex flex-col min-h-[680px]">

            {/* Tabs */}
            <div className="flex border-b border-slate-700 px-4 pt-3 gap-1 flex-wrap">
              {([
                { id: 'elements',    label: 'Element Map',       icon: ScanSearch },
                { id: 'script',      label: 'Playwright Script',  icon: Code },
                { id: 'screenshot',  label: 'Screenshot',         icon: Eye },
                { id: 'logs',        label: 'Analysis Logs',      icon: Terminal },
              ] as const).map(({ id, label, icon: Icon }) => (
                <button key={id} onClick={() => setActiveTab(id)}
                  className={cn('flex items-center gap-1.5 px-3 py-2 rounded-t-lg text-xs font-medium transition-colors border-b-2',
                    activeTab === id
                      ? 'bg-slate-700/50 text-white border-violet-500'
                      : 'text-slate-400 hover:text-white border-transparent')}>
                  <Icon className="w-3.5 h-3.5" /> {label}
                  {id === 'elements' && result && (
                    <span className="ml-1 bg-violet-700/60 text-violet-200 text-[10px] px-1.5 py-0.5 rounded-full font-bold">
                      {result.totalElements}
                    </span>
                  )}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-auto p-5">

              {/* ── ELEMENT MAP ──────────────────────────────────────── */}
              {activeTab === 'elements' && (
                <div>
                  {analyzing && (
                    <div className="flex flex-col items-center justify-center py-20">
                      <div className="w-14 h-14 border-4 border-violet-500 border-t-transparent rounded-full animate-spin mb-4" />
                      <p className="text-white font-medium">Scanning DOM structure...</p>
                      <p className="text-slate-400 text-sm mt-1">Detecting all interactive elements, extracting locators</p>
                    </div>
                  )}

                  {!analyzing && !result && (
                    <div className="flex flex-col items-center justify-center py-20 text-center">
                      <ScanSearch className="w-14 h-14 text-slate-600 mb-4" />
                      <p className="text-slate-400 font-medium">Enter any URL and click Analyze</p>
                      <p className="text-slate-600 text-sm mt-2 max-w-xs">
                        Works with React, Next.js, Angular, Vue, and static pages.
                        Detects inputs, buttons, links, dropdowns, tables, modals, iframes, and shadow DOM.
                      </p>
                    </div>
                  )}

                  {result && !analyzing && (
                    <div>
                      {/* Filter + Search bar */}
                      <div className="flex flex-col gap-2 mb-4">
                        {/* Category filters */}
                        <div className="flex flex-wrap gap-1">
                          {FILTER_GROUPS.map(g => {
                            const count = g.id === 'all'
                              ? result.totalElements
                              : (g.cats || []).reduce((sum, c) => sum + (result.elementsByCategory[c] || 0), 0);
                            if (count === 0 && g.id !== 'all') return null;
                            return (
                              <button key={g.id} onClick={() => { setFilterGroup(g.id); setShowCount(PAGE_SIZE); }}
                                className={cn('flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors border',
                                  filterGroup === g.id
                                    ? 'bg-violet-600/30 border-violet-600/60 text-violet-200'
                                    : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white')}>
                                <Filter className="w-2.5 h-2.5" />
                                {g.label}
                                <span className={cn('ml-0.5 font-bold', filterGroup === g.id ? 'text-violet-300' : 'text-slate-500')}>
                                  {count}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                        {/* Search */}
                        <div className="relative">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                          <input type="text" value={search} onChange={e => { setSearch(e.target.value); setShowCount(PAGE_SIZE); }}
                            placeholder="Search by id, name, label, placeholder, CSS..."
                            className="w-full bg-[#0f172a] border border-slate-700 rounded-lg pl-9 pr-3 py-1.5 text-slate-300 placeholder-slate-600 text-xs focus:outline-none focus:border-violet-500" />
                        </div>
                        <p className="text-slate-500 text-xs">{filtered.length} element{filtered.length !== 1 ? 's' : ''} shown</p>
                      </div>

                      {/* Element list */}
                      <div className="space-y-2">
                        {visible.map(el => {
                          const cfg = CAT_CONFIG[el.category] || DEFAULT_CAT;
                          const Icon = cfg.icon;
                          const isExp = expanded === el.uid;
                          const bestLoc = el.locators.id ? `#${el.locators.id}`
                            : el.locators.dataTestId ? `[data-testid="${el.locators.dataTestId}"]`
                            : el.locators.name ? `[name="${el.locators.name}"]`
                            : el.locators.cssSelector;

                          return (
                            <div key={el.uid} className={cn('rounded-xl border overflow-hidden', cfg.border)}>
                              {/* Card header */}
                              <button
                                onClick={() => setExpanded(isExp ? null : el.uid)}
                                className="w-full flex items-center gap-3 px-4 py-3 hover:bg-slate-700/20 transition-colors text-left">
                                {/* Category badge */}
                                <div className={cn('flex-shrink-0 w-8 h-8 rounded-lg flex items-center justify-center', cfg.bg)}>
                                  <Icon className={cn('w-4 h-4', cfg.color)} />
                                </div>

                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className={cn('text-xs font-semibold px-1.5 py-0.5 rounded border', cfg.bg, cfg.color, cfg.border)}>
                                      {cfg.label}
                                    </span>
                                    <code className="text-slate-300 text-xs font-mono truncate max-w-[200px]">{bestLoc}</code>
                                  </div>
                                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                    {el.metadata.label && <span className="text-slate-500 text-xs truncate max-w-[150px]">"{el.metadata.label}"</span>}
                                    {el.metadata.isRequired && <span className="text-red-400 text-[10px] font-semibold">REQ</span>}
                                    {!el.metadata.isVisible && <span className="text-slate-600 text-[10px]">HIDDEN</span>}
                                    {!el.metadata.isEnabled && <span className="text-slate-600 text-[10px]">DISABLED</span>}
                                    {el.inShadowDom && <span className="text-yellow-500 text-[10px]">SHADOW</span>}
                                    {el.frameIndex > 0 && <span className="text-indigo-400 text-[10px]">IFRAME</span>}
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 flex-shrink-0">
                                  <code className="text-slate-500 text-[10px] font-mono hidden md:block">&lt;{el.tagName}{el.inputType ? ` type="${el.inputType}"` : ''}&gt;</code>
                                  {isExp ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
                                </div>
                              </button>

                              {/* Expanded details */}
                              {isExp && (
                                <div className="px-4 pb-4 border-t border-slate-700/60 bg-[#0f172a]/30">
                                  <div className="pt-3 grid grid-cols-1 lg:grid-cols-2 gap-4">

                                    {/* Locators column */}
                                    <div>
                                      <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest mb-2">Locators</p>
                                      <div className="space-y-1.5">
                                        {([
                                          ['Playwright', el.playwrightLocator, 'text-violet-300'],
                                          ['CSS',        el.locators.cssSelector, 'text-green-400'],
                                          ['XPath',      el.locators.xpath, 'text-yellow-400'],
                                          ...(el.locators.id ? [['ID', `#${el.locators.id}`, 'text-cyan-400']] : []),
                                          ...(el.locators.name ? [['name', el.locators.name, 'text-blue-400']] : []),
                                          ...(el.locators.placeholder ? [['placeholder', el.locators.placeholder, 'text-slate-300']] : []),
                                          ...(el.locators.ariaLabel ? [['aria-label', el.locators.ariaLabel, 'text-slate-300']] : []),
                                          ...(el.locators.dataTestId ? [['data-testid', el.locators.dataTestId, 'text-green-300']] : []),
                                        ] as [string, string, string][]).map(([key, val, color]) => (
                                          <div key={key as string} className="flex items-start gap-2 text-xs">
                                            <span className="text-slate-600 w-16 flex-shrink-0 font-mono pt-0.5">{key as string}</span>
                                            <code className={cn('break-all', color as string)}>{val as string}</code>
                                          </div>
                                        ))}
                                        {/* data-* */}
                                        {Object.entries(el.locators.dataAttributes).slice(0, 4).map(([k, v]) => (
                                          <div key={k} className="flex items-start gap-2 text-xs">
                                            <span className="text-slate-600 w-16 flex-shrink-0 font-mono pt-0.5 truncate">{k}</span>
                                            <code className="text-slate-400 break-all">{v}</code>
                                          </div>
                                        ))}
                                      </div>
                                    </div>

                                    {/* Metadata column */}
                                    <div className="space-y-3">
                                      <div>
                                        <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest mb-2">State & Info</p>
                                        <div className="flex flex-wrap gap-1.5">
                                          {[
                                            { label: 'Visible', val: el.metadata.isVisible },
                                            { label: 'Enabled', val: el.metadata.isEnabled },
                                            { label: 'Required', val: el.metadata.isRequired },
                                            { label: 'ReadOnly', val: el.metadata.isReadOnly },
                                          ].map(({ label, val }) => (
                                            <span key={label} className={cn('text-[10px] px-1.5 py-0.5 rounded border font-semibold',
                                              val ? 'bg-green-900/20 border-green-700/40 text-green-400' : 'bg-slate-900/40 border-slate-700/40 text-slate-500')}>
                                              {val ? '✓' : '✗'} {label}
                                            </span>
                                          ))}
                                        </div>
                                      </div>

                                      {/* Position */}
                                      {el.position && (
                                        <div>
                                          <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest mb-1">Position</p>
                                          <p className="text-slate-400 text-xs font-mono">
                                            x:{el.position.x} y:{el.position.y} {el.position.width}×{el.position.height}px
                                          </p>
                                        </div>
                                      )}

                                      {/* Parent */}
                                      <div>
                                        <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest mb-1">Parent</p>
                                        <code className="text-slate-400 text-xs">
                                          &lt;{el.parentInfo.tagName}{el.parentInfo.id ? ` #${el.parentInfo.id}` : ''}&gt;
                                        </code>
                                      </div>

                                      {/* Validation */}
                                      {Object.keys(el.validation).length > 0 && (
                                        <div>
                                          <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest mb-1">Validation</p>
                                          <div className="flex flex-wrap gap-1">
                                            {Object.entries(el.validation).map(([k, v]) => (
                                              <span key={k} className="text-[10px] bg-orange-900/20 border border-orange-700/40 text-orange-300 px-1.5 py-0.5 rounded font-mono">
                                                {k}={String(v)}
                                              </span>
                                            ))}
                                          </div>
                                        </div>
                                      )}

                                      {/* Options (select) */}
                                      {el.metadata.options && (
                                        <div>
                                          <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest mb-1">Options ({el.metadata.options.length})</p>
                                          <div className="flex flex-wrap gap-1">
                                            {el.metadata.options.slice(0, 6).map((o, i) => (
                                              <span key={i} className="text-[10px] bg-amber-900/20 border border-amber-700/40 text-amber-300 px-1.5 py-0.5 rounded">{o}</span>
                                            ))}
                                            {el.metadata.options.length > 6 && (
                                              <span className="text-[10px] text-slate-500">+{el.metadata.options.length - 6} more</span>
                                            )}
                                          </div>
                                        </div>
                                      )}

                                      {/* Table info */}
                                      {el.metadata.rowCount !== undefined && (
                                        <div>
                                          <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest mb-1">Table</p>
                                          <p className="text-slate-400 text-xs">{el.metadata.rowCount} rows × {el.metadata.colCount} cols</p>
                                        </div>
                                      )}

                                      {/* Suggested action */}
                                      <div>
                                        <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest mb-1">Suggested Action</p>
                                        <code className="text-violet-300 text-xs bg-slate-900 px-2 py-1 rounded block">{el.suggestedAction}</code>
                                      </div>

                                      {/* iframe info */}
                                      {el.frameIndex > 0 && (
                                        <div>
                                          <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest mb-1">iframe[{el.frameIndex}]</p>
                                          <p className="text-indigo-400 text-xs truncate">{el.frameUrl}</p>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Load more */}
                      {filtered.length > showCount && (
                        <button onClick={() => setShowCount(c => c + PAGE_SIZE)}
                          className="mt-4 w-full py-2 text-sm text-slate-400 hover:text-white border border-slate-700 hover:border-slate-500 rounded-xl transition-colors">
                          Load {Math.min(PAGE_SIZE, filtered.length - showCount)} more
                          <span className="text-slate-600 ml-1">({filtered.length - showCount} remaining)</span>
                        </button>
                      )}

                      {filtered.length === 0 && (
                        <div className="text-center py-12 text-slate-500">No elements match this filter.</div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ── PLAYWRIGHT SCRIPT ──────────────────────────────── */}
              {activeTab === 'script' && (
                <div>
                  {!result ? (
                    <div className="flex flex-col items-center justify-center py-20 text-center">
                      <Code className="w-12 h-12 text-slate-600 mb-4" />
                      <p className="text-slate-400">Analyze a page to generate the Playwright script</p>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div>
                          <p className="text-white text-sm font-medium">Playwright TypeScript — Page Object Model</p>
                          <p className="text-slate-400 text-xs mt-0.5">
                            {result.totalElements} locators &bull; helpers for every element type &bull; 3 test cases
                          </p>
                        </div>
                        <button onClick={handleCopyScript}
                          className="flex items-center gap-1.5 text-xs bg-slate-700 hover:bg-slate-600 text-slate-300 px-3 py-1.5 rounded-lg transition-colors">
                          {scriptCopied ? <CheckCircle className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
                          {scriptCopied ? 'Copied!' : 'Copy'}
                        </button>
                      </div>
                      <pre className="bg-[#0f172a] border border-slate-700 rounded-xl p-4 text-xs text-green-300 font-mono overflow-auto max-h-[580px] whitespace-pre leading-relaxed">
                        {result.generatedScript}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              {/* ── SCREENSHOT ─────────────────────────────────────── */}
              {activeTab === 'screenshot' && (
                <div>
                  {!result?.screenshot ? (
                    <div className="flex flex-col items-center justify-center py-20 text-center">
                      <Eye className="w-12 h-12 text-slate-600 mb-4" />
                      <p className="text-slate-400">Screenshot will appear here after analysis</p>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center gap-2 mb-3">
                        <Eye className="w-4 h-4 text-violet-400" />
                        <p className="text-slate-300 text-sm font-medium">Page snapshot at analysis time</p>
                        <span className="text-slate-500 text-xs ml-auto">{result.pageTitle}</span>
                      </div>
                      <img src={result.screenshot} alt="Page snapshot"
                        className="w-full rounded-xl border border-slate-700 object-contain" />
                      <p className="text-slate-500 text-xs mt-2 text-center">{result.finalUrl}</p>
                    </div>
                  )}
                </div>
              )}

              {/* ── ANALYSIS LOGS ──────────────────────────────────── */}
              {activeTab === 'logs' && (
                <div>
                  {!result ? (
                    <div className="flex flex-col items-center justify-center py-20 text-center">
                      <Terminal className="w-12 h-12 text-slate-600 mb-4" />
                      <p className="text-slate-400">Logs will appear after analysis completes</p>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center gap-2 mb-3">
                        <Terminal className="w-4 h-4 text-violet-400" />
                        <p className="text-slate-300 text-sm font-medium">Analysis Log</p>
                        <span className="ml-auto flex items-center gap-1 text-xs">
                          <CheckCircle className="w-3.5 h-3.5 text-green-400" />
                          <span className="text-green-400">Complete</span>
                        </span>
                      </div>
                      <div ref={logRef}
                        className="bg-[#0f172a] border border-slate-700 rounded-xl p-3 font-mono text-xs space-y-0.5 overflow-auto max-h-[520px]">
                        {result.logs.map((line, i) => {
                          const isErr = line.toLowerCase().includes('error') || line.toLowerCase().includes('skipped');
                          const isDone = line.includes('Done ✓') || line.includes('complete');
                          return (
                            <div key={i} className={cn('leading-relaxed',
                              isDone ? 'text-green-400 font-semibold' :
                              isErr ? 'text-yellow-400' : 'text-slate-300')}>
                              {line}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

            </div>
          </div>

          {/* Strategy legend */}
          <div className="mt-4 bg-[#1e293b] rounded-xl border border-slate-700 p-4">
            <p className="text-slate-400 text-xs font-medium mb-3 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5" /> Locator extraction strategies (priority order)
            </p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              {[
                { label: 'data-testid / data-test', color: 'text-green-400' },
                { label: 'ARIA role + name', color: 'text-violet-400' },
                { label: 'Placeholder / Label', color: 'text-cyan-400' },
                { label: 'id / name attribute', color: 'text-blue-400' },
                { label: 'aria-label', color: 'text-indigo-400' },
                { label: 'CSS selector', color: 'text-yellow-400' },
                { label: 'XPath (fallback)', color: 'text-orange-400' },
                { label: 'Shadow DOM pierced', color: 'text-slate-400' },
              ].map(({ label, color }) => (
                <div key={label} className={cn('text-xs font-medium', color)}>{label}</div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
