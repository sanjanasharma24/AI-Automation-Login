'use client';
import { useEffect, useState } from 'react';
import { reportingApi } from '@/lib/api';
import { cn, formatDuration, getStatusBadgeClass } from '@/lib/utils';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell
} from 'recharts';
import { FolderOpen, FlaskConical, Play, CheckCircle, XCircle, TrendingUp, Clock, Zap } from 'lucide-react';

export default function DashboardPage() {
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    reportingApi.getDashboardStats()
      .then(setStats)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="p-8">
        <div className="h-8 w-48 skeleton rounded-lg mb-6" />
        <div className="grid grid-cols-4 gap-4 mb-8">
          {[...Array(4)].map((_, i) => <div key={i} className="h-28 skeleton rounded-xl" />)}
        </div>
        <div className="h-64 skeleton rounded-xl" />
      </div>
    );
  }

  const pieData = stats ? [
    { name: 'Passed', value: stats.totalPassed, color: '#22c55e' },
    { name: 'Failed', value: stats.totalFailed, color: '#ef4444' },
  ] : [];

  const metricCards = [
    { label: 'Projects', value: stats?.projects || 0, icon: FolderOpen, color: 'text-blue-400', bg: 'bg-blue-500/10' },
    { label: 'Test Suites', value: stats?.testSuites || 0, icon: FlaskConical, color: 'text-purple-400', bg: 'bg-purple-500/10' },
    { label: 'Total Tests', value: stats?.totalTests || 0, icon: Play, color: 'text-indigo-400', bg: 'bg-indigo-500/10' },
    { label: 'Pass Rate', value: `${stats?.passRate || 0}%`, icon: TrendingUp, color: 'text-green-400', bg: 'bg-green-500/10' },
  ];

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-white">Dashboard</h1>
        <p className="text-slate-400 mt-1">AI-powered testing overview</p>
      </div>

      {/* Metric cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {metricCards.map(({ label, value, icon: Icon, color, bg }) => (
          <div key={label} className="bg-[#1e293b] rounded-xl border border-slate-700 p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-slate-400 text-sm">{label}</span>
              <div className={cn('w-9 h-9 rounded-lg flex items-center justify-center', bg)}>
                <Icon className={cn('w-5 h-5', color)} />
              </div>
            </div>
            <p className="text-3xl font-bold text-white">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
        {/* Pass/Fail chart */}
        <div className="bg-[#1e293b] rounded-xl border border-slate-700 p-5">
          <h2 className="text-white font-semibold mb-4">Test Results</h2>
          {pieData.some(d => d.value > 0) ? (
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie data={pieData} cx="50%" cy="50%" innerRadius={60} outerRadius={90} dataKey="value">
                  {pieData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                </Pie>
                <Tooltip
                  contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8 }}
                  labelStyle={{ color: '#f8fafc' }}
                />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-[200px] text-slate-500 text-sm">No execution data yet</div>
          )}
          <div className="flex justify-center gap-4 mt-2">
            {pieData.map(d => (
              <div key={d.name} className="flex items-center gap-1.5 text-xs">
                <div className="w-2.5 h-2.5 rounded-full" style={{ background: d.color }} />
                <span className="text-slate-400">{d.name}: <strong className="text-white">{d.value}</strong></span>
              </div>
            ))}
          </div>
        </div>

        {/* Recent executions */}
        <div className="lg:col-span-2 bg-[#1e293b] rounded-xl border border-slate-700 p-5">
          <h2 className="text-white font-semibold mb-4">Recent Executions</h2>
          <div className="space-y-2">
            {(stats?.recentExecutions || []).slice(0, 6).map((exec: any) => (
              <div key={exec.id} className="flex items-center gap-3 p-3 rounded-lg bg-slate-800/50">
                <div className="flex-1 min-w-0">
                  <p className="text-white text-sm font-medium truncate">{exec.suiteId}</p>
                  <p className="text-slate-500 text-xs">{exec.browser} &bull; {new Date(exec.createdAt).toLocaleDateString()}</p>
                </div>
                <div className="text-right">
                  <span className={cn('text-xs px-2 py-0.5 rounded-full border', getStatusBadgeClass(exec.status))}>
                    {exec.status}
                  </span>
                  <p className="text-slate-500 text-xs mt-0.5">
                    {exec.passedTests}/{exec.totalTests} passed
                  </p>
                </div>
              </div>
            ))}
            {!stats?.recentExecutions?.length && (
              <div className="text-center py-8 text-slate-500 text-sm">
                No executions yet. Record a session and run your first tests.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Quick start */}
      <div className="bg-gradient-to-r from-indigo-900/50 to-purple-900/50 rounded-xl border border-indigo-700/50 p-6">
        <div className="flex items-center gap-3 mb-3">
          <Zap className="w-5 h-5 text-indigo-400" />
          <h2 className="text-white font-semibold">Quick Start</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[
            { step: '1', title: 'Create a Project', desc: 'Set up your web app project with base URL' },
            { step: '2', title: 'Record a Session', desc: 'Inject the recorder and capture user flows' },
            { step: '3', title: 'AI Analysis', desc: 'Gemini AI generates test cases from recordings' },
            { step: '4', title: 'Execute & Report', desc: 'Run tests with Playwright and get HTML reports' },
          ].map(({ step, title, desc }) => (
            <div key={step} className="flex gap-3">
              <span className="w-6 h-6 bg-indigo-600 rounded-full text-xs text-white flex items-center justify-center font-bold flex-shrink-0 mt-0.5">{step}</span>
              <div>
                <p className="text-white text-sm font-medium">{title}</p>
                <p className="text-slate-400 text-xs mt-0.5">{desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
