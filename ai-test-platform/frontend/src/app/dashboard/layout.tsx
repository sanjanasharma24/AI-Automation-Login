'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import {
  Bot, LayoutDashboard, FolderOpen, Video, FlaskConical,
  Play, BarChart3, ChevronRight, LogIn, ScanSearch
} from 'lucide-react';

const NAV = [
  { href: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { href: '/dashboard/projects', icon: FolderOpen, label: 'Projects' },
  { href: '/dashboard/recorder', icon: Video, label: 'Recorder' },
  { href: '/dashboard/tests', icon: FlaskConical, label: 'Test Suites' },
  { href: '/dashboard/executions', icon: Play, label: 'Executions' },
  { href: '/dashboard/reports', icon: BarChart3, label: 'Reports' },
  { href: '/dashboard/login-automation', icon: LogIn, label: 'Login Automation', badge: 'NEW' },
  { href: '/dashboard/page-analyzer', icon: ScanSearch, label: 'Page Analyzer', badge: 'NEW' },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex h-screen bg-[#0f172a] overflow-hidden">
      {/* Sidebar */}
      <aside className="w-64 bg-[#1e293b] border-r border-slate-700 flex flex-col">
        {/* Logo */}
        <div className="p-6 border-b border-slate-700">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-indigo-600 rounded-xl flex items-center justify-center">
              <Bot className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="text-white font-bold text-sm leading-none">AI Test</p>
              <p className="text-slate-500 text-xs">Platform</p>
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {NAV.map(({ href, icon: Icon, label, badge }: any) => {
            const active = pathname === href || (href !== '/dashboard' && pathname.startsWith(href));
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors',
                  active
                    ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-700/50'
                    : 'text-slate-400 hover:text-white hover:bg-slate-700/50',
                  href === '/dashboard/login-automation' && !active
                    ? 'hover:bg-cyan-900/20 hover:text-cyan-300'
                    : ''
                )}
              >
                <Icon className={cn('w-4 h-4 flex-shrink-0', href === '/dashboard/login-automation' && !active && 'text-cyan-600')} />
                <span className="flex-1 truncate">{label}</span>
                {badge && !active && (
                  <span className="text-[10px] font-bold bg-cyan-600/30 text-cyan-300 border border-cyan-700/50 px-1.5 py-0.5 rounded-full leading-none">
                    {badge}
                  </span>
                )}
                {active && <ChevronRight className="w-3 h-3 flex-shrink-0" />}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-700">
          <p className="text-slate-500 text-xs text-center">AI Test Platform v1.0</p>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 overflow-auto">
        {children}
      </main>
    </div>
  );
}
