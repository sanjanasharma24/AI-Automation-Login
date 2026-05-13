'use client';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { executionApi, reportingApi } from '@/lib/api';
import { cn, getStatusBadgeClass, formatDuration, formatDate } from '@/lib/utils';
import { useExecutionSocket } from '@/hooks/useSocket';
import {
  Play, CheckCircle, XCircle, Clock, BarChart3, Terminal,
  ChevronDown, ChevronUp, Loader2, FileText
} from 'lucide-react';

export default function ExecutionsPage() {
  const [executions, setExecutions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [activeExecution, setActiveExecution] = useState<string | null>(null);
  const [liveProgress, setLiveProgress] = useState<Record<string, any>>({});
  const [generatingReport, setGeneratingReport] = useState<Record<string, boolean>>({});

  useExecutionSocket(activeExecution, {
    onProgress: (data) => {
      setLiveProgress(prev => ({ ...prev, [activeExecution!]: data }));
    },
    onTestResult: (result) => {
      setExecutions(prev => prev.map(e => {
        if (e.id !== activeExecution) return e;
        return { ...e, results: [...(e.results || []), result] };
      }));
    },
    onComplete: (summary) => {
      setActiveExecution(null);
      setLiveProgress(prev => {
        const copy = { ...prev };
        if (activeExecution) delete copy[activeExecution];
        return copy;
      });
      loadExecutions();
      toast.success(`Execution complete: ${summary.passed}/${summary.total} passed`);
    },
  });

  useEffect(() => {
    loadExecutions();
  }, []);

  const loadExecutions = async () => {
    setLoading(true);
    try {
      // Fetch all recent executions via a dummy suite approach
      // In a real app, you'd have a GET /executions endpoint
      const data: any[] = [];
      setExecutions(data);
    } catch {
    } finally {
      setLoading(false);
    }
  };

  const toggleExpand = async (execId: string) => {
    if (!expanded[execId]) {
      try {
        const exec = await executionApi.get(execId) as any;
        setExecutions(prev => prev.map(e => e.id === execId ? exec : e));
      } catch {}
    }
    setExpanded(prev => ({ ...prev, [execId]: !prev[execId] }));
  };

  const handleGenerateReport = async (execId: string) => {
    setGeneratingReport(prev => ({ ...prev, [execId]: true }));
    try {
      await reportingApi.generate(execId);
      toast.success('Report generated! Check Reports tab.');
    } catch {
      toast.error('Failed to generate report');
    } finally {
      setGeneratingReport(prev => ({ ...prev, [execId]: false }));
    }
  };

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-white">Executions</h1>
        <p className="text-slate-400 mt-1">Monitor real-time test execution results</p>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[...Array(3)].map((_, i) => <div key={i} className="h-20 skeleton rounded-xl" />)}
        </div>
      ) : executions.length === 0 ? (
        <div className="text-center py-16">
          <Play className="w-12 h-12 text-slate-600 mx-auto mb-4" />
          <p className="text-white font-medium mb-2">No executions yet</p>
          <p className="text-slate-400 text-sm">Go to Test Suites and click Execute to run your first test.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {executions.map((exec) => {
            const progress = liveProgress[exec.id];
            const isRunning = exec.status === 'running';
            const passRate = exec.totalTests > 0
              ? Math.round((exec.passedTests / exec.totalTests) * 100)
              : 0;

            return (
              <div key={exec.id} className="bg-[#1e293b] rounded-xl border border-slate-700">
                <div className="p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={cn('text-xs px-2 py-0.5 rounded-full border', getStatusBadgeClass(exec.status))}>
                          {isRunning && <span className="inline-block w-1.5 h-1.5 bg-blue-400 rounded-full animate-pulse mr-1" />}
                          {exec.status}
                        </span>
                        <span className="text-slate-400 text-xs">{exec.browser}</span>
                        <span className="text-slate-500 text-xs">{formatDate(exec.createdAt)}</span>
                      </div>

                      {isRunning && progress ? (
                        <div className="mt-2">
                          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                            <span>{progress.message}</span>
                            <span>{progress.current}/{progress.total}</span>
                          </div>
                          <div className="w-full bg-slate-700 rounded-full h-1.5">
                            <div
                              className="bg-blue-500 h-1.5 rounded-full transition-all duration-300"
                              style={{ width: `${progress.progress}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-4 mt-2 text-xs">
                          <span className="text-green-400 flex items-center gap-1">
                            <CheckCircle className="w-3 h-3" /> {exec.passedTests} passed
                          </span>
                          <span className="text-red-400 flex items-center gap-1">
                            <XCircle className="w-3 h-3" /> {exec.failedTests} failed
                          </span>
                          <span className="text-slate-400 flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {formatDuration(exec.duration || 0)}
                          </span>
                          {exec.totalTests > 0 && (
                            <span className={cn('font-semibold', passRate >= 80 ? 'text-green-400' : passRate >= 50 ? 'text-yellow-400' : 'text-red-400')}>
                              {passRate}% pass rate
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {exec.status === 'completed' && !exec.report && (
                        <button
                          onClick={() => handleGenerateReport(exec.id)}
                          disabled={generatingReport[exec.id]}
                          className="flex items-center gap-1 text-xs bg-purple-600/20 hover:bg-purple-600/40 border border-purple-700/50 text-purple-300 px-2.5 py-1.5 rounded-lg transition-colors"
                        >
                          {generatingReport[exec.id] ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileText className="w-3 h-3" />}
                          Report
                        </button>
                      )}
                      <button
                        onClick={() => toggleExpand(exec.id)}
                        className="text-slate-400 hover:text-white transition-colors p-1"
                      >
                        {expanded[exec.id] ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                {expanded[exec.id] && exec.results && (
                  <div className="border-t border-slate-700 p-4">
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {exec.results.map((result: any) => (
                        <div key={result.id} className={cn(
                          'flex items-center gap-3 p-2.5 rounded-lg text-xs',
                          result.status === 'passed' ? 'bg-green-900/10 border border-green-900/30' : 'bg-red-900/10 border border-red-900/30'
                        )}>
                          {result.status === 'passed'
                            ? <CheckCircle className="w-3.5 h-3.5 text-green-400 flex-shrink-0" />
                            : <XCircle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
                          }
                          <span className="flex-1 text-slate-300 truncate">{result.testCase?.name}</span>
                          <span className="text-slate-500">{result.duration}ms</span>
                          {result.errorMessage && (
                            <span className="text-red-400 truncate max-w-48" title={result.errorMessage}>
                              {result.errorMessage}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
