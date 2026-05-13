'use client';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { reportingApi } from '@/lib/api';
import { cn, getStatusBadgeClass, formatDate } from '@/lib/utils';
import {
  BarChart3, CheckCircle, XCircle, FileText, ExternalLink,
  Download, TrendingUp, TrendingDown
} from 'lucide-react';

export default function ReportsPage() {
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    reportingApi.getDashboardStats()
      .then(setStats)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const openHtmlReport = (executionId: string) => {
    window.open(`/api/v1/reports/${executionId}/html`, '_blank');
  };

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-white">Reports</h1>
        <p className="text-slate-400 mt-1">Test execution reports and analytics</p>
      </div>

      {loading ? (
        <div className="space-y-4">
          {[...Array(3)].map((_, i) => <div key={i} className="h-32 skeleton rounded-xl" />)}
        </div>
      ) : (
        <>
          {/* Summary stats */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
            {[
              { label: 'Total Tests Run', value: stats?.totalTests || 0, icon: BarChart3, color: 'text-blue-400' },
              { label: 'Passed', value: stats?.totalPassed || 0, icon: CheckCircle, color: 'text-green-400' },
              { label: 'Failed', value: stats?.totalFailed || 0, icon: XCircle, color: 'text-red-400' },
              { label: 'Overall Pass Rate', value: `${stats?.passRate || 0}%`, icon: TrendingUp, color: stats?.passRate >= 80 ? 'text-green-400' : 'text-yellow-400' },
            ].map(({ label, value, icon: Icon, color }) => (
              <div key={label} className="bg-[#1e293b] rounded-xl border border-slate-700 p-5">
                <Icon className={cn('w-5 h-5 mb-3', color)} />
                <p className="text-2xl font-bold text-white">{value}</p>
                <p className="text-slate-400 text-xs mt-1">{label}</p>
              </div>
            ))}
          </div>

          {/* Recent executions with reports */}
          <div className="bg-[#1e293b] rounded-xl border border-slate-700 p-6">
            <h2 className="text-white font-semibold mb-4">Recent Execution Reports</h2>

            {stats?.recentExecutions?.length ? (
              <div className="space-y-3">
                {stats.recentExecutions.map((exec: any) => {
                  const passRate = exec.totalTests > 0
                    ? Math.round((exec.passedTests / exec.totalTests) * 100)
                    : 0;

                  return (
                    <div key={exec.id} className="flex items-center gap-4 p-4 bg-slate-800/50 rounded-xl border border-slate-700">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <span className={cn('text-xs px-2 py-0.5 rounded-full border', getStatusBadgeClass(exec.status))}>
                            {exec.status}
                          </span>
                          <span className="text-slate-500 text-xs">{exec.browser}</span>
                          <span className="text-slate-500 text-xs">{formatDate(exec.createdAt)}</span>
                        </div>
                        <div className="flex items-center gap-3 text-xs">
                          <span className="text-green-400">{exec.passedTests} passed</span>
                          <span className="text-red-400">{exec.failedTests} failed</span>
                          <span className={cn('font-semibold', passRate >= 80 ? 'text-green-400' : passRate >= 50 ? 'text-yellow-400' : 'text-red-400')}>
                            {passRate}%
                          </span>
                        </div>
                        <div className="mt-2 w-full bg-slate-700 rounded-full h-1.5">
                          <div
                            className={cn('h-1.5 rounded-full', passRate >= 80 ? 'bg-green-500' : passRate >= 50 ? 'bg-yellow-500' : 'bg-red-500')}
                            style={{ width: `${passRate}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => openHtmlReport(exec.id)}
                          className="flex items-center gap-1.5 text-xs bg-indigo-600/20 hover:bg-indigo-600/40 border border-indigo-700/50 text-indigo-300 px-3 py-1.5 rounded-lg transition-colors"
                        >
                          <ExternalLink className="w-3 h-3" /> HTML Report
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-center py-8">
                <FileText className="w-10 h-10 text-slate-600 mx-auto mb-3" />
                <p className="text-slate-400 text-sm">No reports yet. Run tests and generate reports from the Executions page.</p>
              </div>
            )}
          </div>

          {/* Report formats info */}
          <div className="mt-6 bg-[#1e293b] rounded-xl border border-slate-700 p-6">
            <h2 className="text-white font-semibold mb-4">Available Report Formats</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                { format: 'HTML Dashboard', desc: 'Beautiful interactive report with test results, screenshots, and pass/fail charts', color: 'text-orange-400', bg: 'bg-orange-500/10' },
                { format: 'JSON Report', desc: 'Machine-readable structured data for CI/CD integration and custom tooling', color: 'text-blue-400', bg: 'bg-blue-500/10' },
                { format: 'Allure XML', desc: 'Compatible with Allure Framework for advanced reporting and history tracking', color: 'text-purple-400', bg: 'bg-purple-500/10' },
              ].map(({ format, desc, color, bg }) => (
                <div key={format} className={cn('rounded-xl p-4 border border-slate-700/50', bg)}>
                  <FileText className={cn('w-5 h-5 mb-2', color)} />
                  <p className="text-white text-sm font-medium">{format}</p>
                  <p className="text-slate-400 text-xs mt-1">{desc}</p>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
