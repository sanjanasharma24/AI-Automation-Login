'use client';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { aiApi, executionApi, projectsApi } from '@/lib/api';
import { cn, getStatusBadgeClass, formatDate } from '@/lib/utils';
import {
  FlaskConical, Play, CheckCircle, XCircle, Clock, Code,
  ChevronDown, ChevronUp, Bot, Terminal, Loader2
} from 'lucide-react';

export default function TestsPage() {
  const [suites, setSuites] = useState<any[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [executing, setExecuting] = useState<Record<string, boolean>>({});
  const [scriptView, setScriptView] = useState<string | null>(null);
  const [scriptContent, setScriptContent] = useState('');

  useEffect(() => {
    loadSuites();
  }, []);

  const loadSuites = async () => {
    setLoading(true);
    try {
      const projects = await projectsApi.list() as any[];
      const allSuites: any[] = [];

      for (const project of projects) {
        const workflows = await projectsApi.getWorkflows(project.id) as any[];
        for (const workflow of workflows) {
          const sessions = await fetch(`/api/v1/recorder/workflows/${workflow.id}/sessions`, {
            headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
          }).then(r => r.json()).catch(() => []);

          for (const session of sessions) {
            const sessionSuites = await aiApi.getSuitesBySession(session.id) as any[];
            allSuites.push(...sessionSuites.map((s: any) => ({
              ...s,
              projectName: project.name,
              workflowName: workflow.name,
              sessionName: session.name,
            })));
          }
        }
      }

      setSuites(allSuites);
    } catch {
      toast.error('Failed to load test suites');
    } finally {
      setLoading(false);
    }
  };

  const toggleExpand = async (suiteId: string) => {
    if (!expanded[suiteId]) {
      try {
        const suite = await aiApi.getTestSuite(suiteId) as any;
        setSuites(prev => prev.map(s => s.id === suiteId ? { ...s, ...suite } : s));
      } catch {}
    }
    setExpanded(prev => ({ ...prev, [suiteId]: !prev[suiteId] }));
  };

  const handleExecute = async (suiteId: string) => {
    setExecuting(prev => ({ ...prev, [suiteId]: true }));
    try {
      const result = await executionApi.create({ suiteId, browser: 'chromium' }) as any;
      toast.success('Execution started! Check the Executions tab.');
    } catch (err: any) {
      toast.error(err?.message || 'Execution failed to start');
    } finally {
      setExecuting(prev => ({ ...prev, [suiteId]: false }));
    }
  };

  const handleApproveScript = async (scriptId: string, suiteId: string) => {
    try {
      await aiApi.approveScript(scriptId);
      setSuites(prev => prev.map(s => {
        if (s.id !== suiteId) return s;
        return {
          ...s,
          scripts: s.scripts?.map((sc: any) =>
            sc.id === scriptId ? { ...sc, approved: true } : sc,
          ),
        };
      }));
      toast.success('Script approved');
    } catch {
      toast.error('Failed to approve script');
    }
  };

  const testTypeColors: Record<string, string> = {
    positive: 'bg-green-900/40 text-green-300 border-green-700',
    negative: 'bg-red-900/40 text-red-300 border-red-700',
    boundary: 'bg-yellow-900/40 text-yellow-300 border-yellow-700',
    security: 'bg-orange-900/40 text-orange-300 border-orange-700',
    ui: 'bg-purple-900/40 text-purple-300 border-purple-700',
  };

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-white">Test Suites</h1>
        <p className="text-slate-400 mt-1">AI-generated test cases and automation scripts</p>
      </div>

      {loading ? (
        <div className="space-y-4">
          {[...Array(3)].map((_, i) => <div key={i} className="h-24 skeleton rounded-xl" />)}
        </div>
      ) : suites.length === 0 ? (
        <div className="text-center py-16">
          <FlaskConical className="w-12 h-12 text-slate-600 mx-auto mb-4" />
          <p className="text-white font-medium mb-2">No test suites yet</p>
          <p className="text-slate-400 text-sm">Record a session and run AI analysis to generate test cases.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {suites.map((suite) => (
            <div key={suite.id} className="bg-[#1e293b] rounded-xl border border-slate-700">
              <div className="p-5">
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <Bot className="w-4 h-4 text-indigo-400" />
                      <h3 className="text-white font-semibold">{suite.name}</h3>
                      <span className={cn('text-xs px-1.5 py-0.5 rounded border', getStatusBadgeClass(suite.status))}>
                        {suite.status}
                      </span>
                    </div>
                    <p className="text-slate-400 text-sm">{suite.projectName} &rarr; {suite.workflowName}</p>
                    <div className="flex items-center gap-3 mt-2 text-xs text-slate-500">
                      <span>{suite._count?.testCases || suite.testCases?.length || 0} test cases</span>
                      <span>{suite.scripts?.length || 0} scripts</span>
                      <span>{formatDate(suite.createdAt)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleExecute(suite.id)}
                      disabled={executing[suite.id]}
                      className="flex items-center gap-1.5 bg-green-600/20 hover:bg-green-600/40 border border-green-700/50 text-green-300 text-xs px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50"
                    >
                      {executing[suite.id] ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                      Execute
                    </button>
                    <button
                      onClick={() => toggleExpand(suite.id)}
                      className="text-slate-400 hover:text-white transition-colors p-1"
                    >
                      {expanded[suite.id] ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {expanded[suite.id] && (
                <div className="border-t border-slate-700 p-5 space-y-4">
                  {/* Test cases */}
                  <div>
                    <h4 className="text-slate-300 text-sm font-medium mb-3 flex items-center gap-2">
                      <FlaskConical className="w-3.5 h-3.5" /> Test Cases ({suite.testCases?.length || 0})
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {(suite.testCases || []).map((tc: any) => (
                        <div key={tc.id} className="bg-slate-800/50 rounded-lg p-3 border border-slate-700/50">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-white text-xs font-medium">{tc.name}</p>
                            <span className={cn('text-xs px-1.5 py-0.5 rounded border flex-shrink-0', testTypeColors[tc.type] || 'bg-slate-900 text-slate-400 border-slate-700')}>
                              {tc.type}
                            </span>
                          </div>
                          <p className="text-slate-500 text-xs mt-1">{tc.description}</p>
                          <span className={cn('text-xs mt-1.5 inline-block', {
                            'text-red-400': tc.priority === 'critical',
                            'text-orange-400': tc.priority === 'high',
                            'text-yellow-400': tc.priority === 'medium',
                            'text-slate-400': tc.priority === 'low',
                          })}>
                            {tc.priority} priority
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Scripts */}
                  {suite.scripts?.length > 0 && (
                    <div>
                      <h4 className="text-slate-300 text-sm font-medium mb-3 flex items-center gap-2">
                        <Code className="w-3.5 h-3.5" /> Automation Scripts
                      </h4>
                      <div className="space-y-2">
                        {suite.scripts.map((script: any) => (
                          <div key={script.id} className="bg-slate-800/50 rounded-lg p-3 border border-slate-700/50 flex items-center justify-between">
                            <div>
                              <p className="text-white text-xs font-medium">{script.name}</p>
                              <p className="text-slate-500 text-xs">{script.browser} &bull; {script.status}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              {!script.approved && (
                                <button
                                  onClick={() => handleApproveScript(script.id, suite.id)}
                                  className="text-xs bg-blue-600/20 hover:bg-blue-600/40 border border-blue-700/50 text-blue-300 px-2 py-1 rounded transition-colors"
                                >
                                  Approve
                                </button>
                              )}
                              {script.approved && (
                                <span className="text-xs text-green-400 flex items-center gap-1">
                                  <CheckCircle className="w-3 h-3" /> Approved
                                </span>
                              )}
                              <button
                                onClick={() => { setScriptView(script.id); setScriptContent(script.content || ''); }}
                                className="text-xs bg-slate-700 hover:bg-slate-600 text-slate-300 px-2 py-1 rounded transition-colors flex items-center gap-1"
                              >
                                <Terminal className="w-3 h-3" /> View
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Script viewer modal */}
      {scriptView && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-[#1e293b] rounded-2xl border border-slate-700 w-full max-w-4xl max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-slate-700">
              <h3 className="text-white font-semibold flex items-center gap-2">
                <Code className="w-4 h-4 text-indigo-400" /> Playwright Script
              </h3>
              <button onClick={() => setScriptView(null)} className="text-slate-500 hover:text-white">✕</button>
            </div>
            <pre className="flex-1 overflow-auto p-4 text-xs text-green-300 font-mono bg-[#0f172a] rounded-b-2xl">
              {scriptContent}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
