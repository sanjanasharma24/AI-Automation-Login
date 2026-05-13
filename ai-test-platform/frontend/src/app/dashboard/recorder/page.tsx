'use client';
import { useEffect, useState, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import { projectsApi, recorderApi, api } from '@/lib/api';
import { cn, getStatusBadgeClass, formatDate } from '@/lib/utils';
import { connectSocket, joinExecutionRoom, joinSessionRoom } from '@/lib/socket';
import {
  Video, StopCircle, Play, Loader2,
  MousePointer, Globe, CheckCircle,
  ChevronDown, ChevronUp, AlertCircle, ExternalLink,
  XCircle, FileText, Monitor, Wifi
} from 'lucide-react';

export default function RecorderPage() {
  const [projects, setProjects] = useState<any[]>([]);
  const [workflows, setWorkflows] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [selectedProject, setSelectedProject] = useState('');
  const [selectedWorkflow, setSelectedWorkflow] = useState('');
  const [activeSession, setActiveSession] = useState<any>(null);
  const [recordingState, setRecordingState] = useState<'idle' | 'launching' | 'recording' | 'stopping'>('idle');
  const [sessionName, setSessionName] = useState('');
  const [startUrl, setStartUrl] = useState('');
  const [actionCount, setActionCount] = useState(0);

  const [executing, setExecuting] = useState<Record<string, boolean>>({});
  const [executionProgress, setExecutionProgress] = useState<Record<string, any>>({});
  const [executionResults, setExecutionResults] = useState<Record<string, any>>({});
  const [expandedSession, setExpandedSession] = useState<string | null>(null);
  const [liveLog, setLiveLog] = useState<string[]>([]);
  const logRef = useRef<HTMLDivElement>(null);

  const socketRef = useRef(connectSocket());

  useEffect(() => {
    projectsApi.list().then((d: any) => setProjects(d)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedProject) { setWorkflows([]); return; }
    projectsApi.getWorkflows(selectedProject).then((d: any) => setWorkflows(d)).catch(() => {});
  }, [selectedProject]);

  useEffect(() => {
    if (!selectedWorkflow) { setSessions([]); return; }
    recorderApi.getSessions(selectedWorkflow).then((d: any) => setSessions(d)).catch(() => {});
  }, [selectedWorkflow]);

  // Auto-scroll live log
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [liveLog]);

  // Count actions in real time via WebSocket
  useEffect(() => {
    const sock = socketRef.current;
    const handler = (data: any) => {
      if (activeSession && data.sessionId === activeSession.id) {
        setActionCount(prev => prev + 1);
        setLiveLog(prev => [...prev.slice(-80), `  → ${data.type}: ${data.url || ''}`]);
      }
    };
    sock.on('recordingAction', handler);
    return () => { sock.off('recordingAction', handler); };
  }, [activeSession]);

  const handleStartRecording = async () => {
    if (!sessionName || !startUrl || !selectedWorkflow) {
      return toast.error('Fill in all fields');
    }
    setRecordingState('launching');
    setLiveLog(['Launching Chromium browser...']);
    setActionCount(0);

    try {
      const session = await recorderApi.createSession({
        name: sessionName,
        startUrl,
        workflowId: selectedWorkflow,
      }) as any;

      setActiveSession(session);
      joinSessionRoom(session.id);
      setRecordingState('recording');
      setLiveLog(prev => [...prev, `Browser opened → navigating to ${startUrl}`, 'Recording your actions...']);
      toast.success('Chromium launched — perform your actions in that browser');
    } catch (err: any) {
      setRecordingState('idle');
      toast.error(err?.message || 'Failed to launch browser');
    }
  };

  const handleStopRecording = async () => {
    if (!activeSession) return;
    setRecordingState('stopping');
    setLiveLog(prev => [...prev, '--- Stopping recording ---', 'Closing browser & saving actions...']);

    try {
      const result = await recorderApi.stopSession(activeSession.id) as any;
      const session = result.session || result;
      const execution = result.execution;

      setRecordingState('idle');
      setSessions(prev => {
        const exists = prev.find(s => s.id === session.id);
        return exists ? prev.map(s => s.id === session.id ? session : s) : [session, ...prev];
      });

      const actions = session.actions?.length || actionCount;
      setLiveLog(prev => [...prev, `Saved ${actions} actions`, '--- Triggering automated execution ---']);
      toast.success(`${actions} actions recorded — executing now...`);

      if (execution?.id) {
        const execId = execution.id;
        setExecuting(prev => ({ ...prev, [session.id]: true }));
        joinExecutionRoom(execId);
        // Small delay to ensure socket room is joined before backend starts emitting
        setTimeout(() => attachExecutionListeners(session.id, execId), 500);
      }

      setActiveSession(null);
    } catch (err: any) {
      setRecordingState('idle');
      toast.error(err?.message || 'Failed to stop session');
    }
  };

  const attachExecutionListeners = useCallback((sessionId: string, executionId: string) => {
    const sock = socketRef.current;

    const onProgress = (data: any) => {
      setExecutionProgress(prev => ({ ...prev, [sessionId]: data }));
      setLiveLog(prev => [...prev.slice(-80), `[${data.progress}%] ${data.message}`]);
    };

    const onResult = (r: any) => {
      setExecutionResults(prev => ({ ...prev, [sessionId]: r }));
      const icon = r.status === 'passed' ? '✅' : '❌';
      setLiveLog(prev => [...prev, `${icon} ${r.testCaseName}: ${r.status}`]);
      if (r.networkLog?.filter((n: any) => n.failed).length) {
        setLiveLog(prev => [...prev, `   🔴 ${r.networkLog.filter((n: any) => n.failed).length} API failure(s)`]);
      }
      r.validationErrors?.forEach((e: string) =>
        setLiveLog(prev => [...prev, `   📋 ${e}`])
      );
    };

    const onComplete = (summary: any) => {
      setExecuting(prev => ({ ...prev, [sessionId]: false }));
      setLiveLog(prev => [...prev, `--- Done: ${summary.passed}/${summary.total} passed ---`]);
      toast.success(`Execution complete: ${summary.passed}/${summary.total} passed`);
      window.open(`http://localhost:3001/api/v1/reports/${executionId}/html`, '_blank');
      sock.off('executionProgress', onProgress);
      sock.off('testResult', onResult);
      sock.off('executionComplete', onComplete);
    };

    sock.on('executionProgress', onProgress);
    sock.on('testResult', onResult);
    sock.on('executionComplete', onComplete);
  }, []);

  const handleExecute = async (session: any) => {
    setExecuting(prev => ({ ...prev, [session.id]: true }));
    setLiveLog([`Re-running "${session.name}"...`]);
    try {
      const directResult = await api.post(`/executions/from-session/${session.id}?browser=chromium`) as any;
      const execId = directResult.execution?.id;
      if (execId) {
        joinExecutionRoom(execId);
        attachExecutionListeners(session.id, execId);
      }
      toast.success('Browser opened — watch it run!');
    } catch (err: any) {
      toast.error(err?.message || 'Execution failed');
      setExecuting(prev => ({ ...prev, [session.id]: false }));
    }
  };

  const stateConfig = {
    idle: null,
    launching: { color: 'text-yellow-400', bg: 'bg-yellow-500/10 border-yellow-500/30', icon: Monitor, text: 'Launching Chromium browser...' },
    recording: { color: 'text-red-400', bg: 'bg-red-500/10 border-red-500/30', icon: Wifi, text: `Recording — ${actionCount} action${actionCount !== 1 ? 's' : ''} captured` },
    stopping: { color: 'text-blue-400', bg: 'bg-blue-500/10 border-blue-500/30', icon: Loader2, text: 'Stopping & triggering execution...' },
  };

  const currentState = stateConfig[recordingState];

  return (
    <div className="p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">Record & Execute</h1>
        <p className="text-slate-400 mt-1">Click "Start Recording" → Chromium opens automatically → perform actions → "Stop" closes it and runs tests</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        {/* Recording panel */}
        <div className="bg-[#1e293b] rounded-xl border border-slate-700 p-6">
          <h2 className="text-white font-semibold mb-4 flex items-center gap-2">
            <Video className="w-4 h-4 text-red-400" /> New Recording
          </h2>

          <div className="space-y-3">
            <div>
              <label className="block text-slate-300 text-sm mb-1">Project</label>
              <select value={selectedProject} onChange={e => setSelectedProject(e.target.value)}
                disabled={recordingState !== 'idle'}
                className="w-full bg-[#0f172a] border border-slate-600 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-indigo-500 disabled:opacity-50">
                <option value="">Select project...</option>
                {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-slate-300 text-sm mb-1">Workflow</label>
              <select value={selectedWorkflow} onChange={e => setSelectedWorkflow(e.target.value)}
                disabled={!selectedProject || recordingState !== 'idle'}
                className="w-full bg-[#0f172a] border border-slate-600 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-indigo-500 disabled:opacity-50">
                <option value="">Select workflow...</option>
                {workflows.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-slate-300 text-sm mb-1">Session Name</label>
              <input type="text" value={sessionName} onChange={e => setSessionName(e.target.value)}
                disabled={recordingState !== 'idle'}
                placeholder="Login Flow Test 1"
                className="w-full bg-[#0f172a] border border-slate-600 rounded-lg px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 disabled:opacity-50" />
            </div>
            <div>
              <label className="block text-slate-300 text-sm mb-1">Start URL</label>
              <input type="url" value={startUrl} onChange={e => setStartUrl(e.target.value)}
                disabled={recordingState !== 'idle'}
                placeholder="https://myapp.com"
                className="w-full bg-[#0f172a] border border-slate-600 rounded-lg px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 disabled:opacity-50" />
            </div>

            {recordingState === 'idle' && (
              <button onClick={handleStartRecording} disabled={!selectedWorkflow || !sessionName || !startUrl}
                className="w-full bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-medium py-2.5 rounded-xl flex items-center justify-center gap-2 transition-colors">
                <Video className="w-4 h-4" /> Start Recording
              </button>
            )}

            {recordingState === 'launching' && (
              <button disabled
                className="w-full bg-yellow-600/20 border border-yellow-500/50 text-yellow-300 font-medium py-2.5 rounded-xl flex items-center justify-center gap-2 cursor-not-allowed">
                <Loader2 className="w-4 h-4 animate-spin" /> Opening Chromium...
              </button>
            )}

            {recordingState === 'recording' && (
              <button onClick={handleStopRecording}
                className="w-full bg-slate-700 hover:bg-slate-600 text-white font-medium py-2.5 rounded-xl flex items-center justify-center gap-2 border border-red-500/50 transition-colors">
                <span className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                <StopCircle className="w-4 h-4 text-red-400" /> Stop Recording
              </button>
            )}

            {recordingState === 'stopping' && (
              <button disabled
                className="w-full bg-blue-600/20 border border-blue-500/50 text-blue-300 font-medium py-2.5 rounded-xl flex items-center justify-center gap-2 cursor-not-allowed">
                <Loader2 className="w-4 h-4 animate-spin" /> Stopping & Executing...
              </button>
            )}
          </div>

          {/* Status indicator (replaces old snippet panel) */}
          {currentState && (
            <div className={cn('mt-4 border rounded-xl p-4 flex items-start gap-3', currentState.bg)}>
              <currentState.icon className={cn('w-5 h-5 mt-0.5 flex-shrink-0', currentState.color,
                recordingState !== 'recording' ? 'animate-spin' : ''
              )} />
              <div>
                <p className={cn('text-sm font-medium', currentState.color)}>{currentState.text}</p>
                {recordingState === 'recording' && (
                  <p className="text-slate-400 text-xs mt-1">
                    Interact with the browser window. Click "Stop Recording" when done.
                  </p>
                )}
                {recordingState === 'launching' && (
                  <p className="text-slate-400 text-xs mt-1">
                    A Chromium window will appear on your screen. If the page shows <span className="text-yellow-300 font-mono">about:blank</span>, navigate manually to your URL.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Live execution log */}
        <div className="bg-[#1e293b] rounded-xl border border-slate-700 p-6">
          <h2 className="text-white font-semibold mb-4 flex items-center gap-2">
            <Play className="w-4 h-4 text-green-400" /> Live Log
          </h2>
          <div ref={logRef}
            className="bg-[#0f172a] rounded-lg border border-slate-700 p-3 h-64 overflow-y-auto font-mono text-xs">
            {liveLog.length === 0 ? (
              <p className="text-slate-600">Start recording to see activity here...</p>
            ) : liveLog.map((line, i) => (
              <div key={i} className={cn('leading-5',
                line.includes('❌') || line.includes('🔴') || line.includes('Error') ? 'text-red-400' :
                line.includes('✅') ? 'text-green-400' :
                line.includes('📋') ? 'text-yellow-400' :
                line.includes('---') ? 'text-indigo-400 font-bold' :
                line.startsWith('  →') ? 'text-slate-500' :
                'text-slate-300'
              )}>{line}</div>
            ))}
          </div>
        </div>
      </div>

      {/* Sessions list */}
      <div className="bg-[#1e293b] rounded-xl border border-slate-700 p-6">
        <h2 className="text-white font-semibold mb-4">Recorded Sessions</h2>

        {sessions.length === 0 ? (
          <div className="text-center py-8 text-slate-500 text-sm">
            No sessions yet. Start recording a workflow above.
          </div>
        ) : (
          <div className="space-y-3">
            {sessions.map((session: any) => {
              const progress = executionProgress[session.id];
              const result = executionResults[session.id];
              const isRunning = executing[session.id];

              return (
                <div key={session.id} className="border border-slate-700 rounded-xl overflow-hidden">
                  <div className="flex items-center gap-3 p-4 bg-slate-800/30">
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <p className="text-white font-medium">{session.name}</p>
                        <span className={cn('text-xs px-1.5 py-0.5 rounded border', getStatusBadgeClass(session.status))}>
                          {session.status}
                        </span>
                      </div>
                      <p className="text-slate-500 text-xs mt-0.5">
                        {session._count?.actions || session.actions?.length || 0} actions &bull; {session.startUrl}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {session.status === 'completed' && !isRunning && (
                        <button
                          onClick={() => handleExecute(session)}
                          className="flex items-center gap-1.5 bg-green-600 hover:bg-green-700 text-white text-xs px-3 py-1.5 rounded-lg font-medium transition-colors"
                        >
                          <Play className="w-3 h-3" /> Re-run
                        </button>
                      )}
                      {isRunning && (
                        <span className="flex items-center gap-1.5 text-blue-400 text-xs">
                          <Loader2 className="w-3 h-3 animate-spin" /> Running...
                        </span>
                      )}
                      <button
                        onClick={() => setExpandedSession(expandedSession === session.id ? null : session.id)}
                        className="text-slate-500 hover:text-white p-1"
                      >
                        {expandedSession === session.id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Progress bar */}
                  {isRunning && progress && (
                    <div className="px-4 pb-3 pt-1 bg-slate-800/20">
                      <div className="flex justify-between text-xs text-slate-400 mb-1">
                        <span>{progress.message}</span>
                        <span>{progress.progress}%</span>
                      </div>
                      <div className="w-full bg-slate-700 rounded-full h-1.5">
                        <div className="bg-blue-500 h-1.5 rounded-full transition-all"
                          style={{ width: `${progress.progress}%` }} />
                      </div>
                    </div>
                  )}

                  {/* Expanded result details */}
                  {expandedSession === session.id && result && (
                    <div className="border-t border-slate-700 p-4 bg-slate-900/30">
                      <div className="flex items-center gap-2 mb-3">
                        {result.status === 'passed'
                          ? <CheckCircle className="w-4 h-4 text-green-400" />
                          : <XCircle className="w-4 h-4 text-red-400" />}
                        <span className={result.status === 'passed' ? 'text-green-400' : 'text-red-400'}>
                          {result.status === 'passed' ? 'All checks passed' : 'Test failed'}
                        </span>
                      </div>

                      {result.errorMessage && (
                        <div className="bg-red-950/30 border border-red-800/50 rounded-lg p-3 mb-3 text-red-300 text-xs font-mono whitespace-pre-wrap">
                          {result.errorMessage}
                        </div>
                      )}

                      {result.networkLog?.filter((n: any) => n.failed).length > 0 && (
                        <div className="mb-3">
                          <p className="text-orange-400 text-xs font-semibold mb-1.5">API Failures</p>
                          {result.networkLog.filter((n: any) => n.failed).map((n: any, i: number) => (
                            <div key={i} className="flex items-center gap-2 text-xs bg-orange-950/20 border border-orange-900/30 rounded p-2 mb-1">
                              <span className="bg-red-900 text-red-200 px-1.5 py-0.5 rounded font-bold">{n.status}</span>
                              <span className="text-slate-400">{n.method}</span>
                              <span className="text-slate-300 truncate">{n.url}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {result.validationErrors?.length > 0 && (
                        <div className="mb-3">
                          <p className="text-purple-400 text-xs font-semibold mb-1.5">Validation Errors</p>
                          {result.validationErrors.map((e: string, i: number) => (
                            <div key={i} className="text-xs text-purple-300 bg-purple-950/20 border border-purple-900/30 rounded p-2 mb-1">
                              {e}
                            </div>
                          ))}
                        </div>
                      )}

                      {result.consoleErrors?.length > 0 && (
                        <div>
                          <p className="text-yellow-400 text-xs font-semibold mb-1.5">Console Errors</p>
                          {result.consoleErrors.slice(0, 5).map((e: string, i: number) => (
                            <div key={i} className="text-xs text-yellow-300 bg-yellow-950/20 border border-yellow-900/30 rounded p-2 mb-1 font-mono">
                              {e}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* What it checks */}
      <div className="mt-6 grid grid-cols-1 md:grid-cols-4 gap-4">
        {[
          { icon: Globe, color: 'text-orange-400', bg: 'bg-orange-500/10', title: 'API Logs', items: ['All HTTP requests', 'Response status', 'Error bodies', '4xx/5xx detection'] },
          { icon: AlertCircle, color: 'text-purple-400', bg: 'bg-purple-500/10', title: 'Frontend Checks', items: ['Error messages visible', 'Alert roles', 'Invalid field states', 'Framework error classes'] },
          { icon: FileText, color: 'text-blue-400', bg: 'bg-blue-500/10', title: 'Input Validation', items: ['Required fields empty', 'Field-level errors', 'Form validation state', 'aria-invalid attrs'] },
          { icon: MousePointer, color: 'text-green-400', bg: 'bg-green-500/10', title: 'Visual Execution', items: ['Headed browser', 'Slow motion 400ms', 'Step screenshots', 'Auto report'] },
        ].map(({ icon: Icon, color, bg, title, items }) => (
          <div key={title} className={cn('rounded-xl p-4 border border-slate-700/50', bg)}>
            <Icon className={cn('w-5 h-5 mb-2', color)} />
            <p className="text-white text-sm font-medium mb-2">{title}</p>
            <ul className="space-y-1">
              {items.map(item => (
                <li key={item} className="text-slate-400 text-xs flex items-center gap-1.5">
                  <div className="w-1 h-1 rounded-full bg-slate-500" /> {item}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
