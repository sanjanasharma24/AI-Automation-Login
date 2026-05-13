'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { projectsApi } from '@/lib/api';
import { cn, formatDate } from '@/lib/utils';
import { FolderOpen, Globe, Plus, GitBranch, ChevronRight, Loader2, Settings } from 'lucide-react';

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [project, setProject] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showWorkflow, setShowWorkflow] = useState(false);
  const [workflowForm, setWorkflowForm] = useState({ name: '', description: '', type: 'custom' });
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (id) {
      projectsApi.get(id)
        .then(setProject)
        .catch(() => toast.error('Failed to load project'))
        .finally(() => setLoading(false));
    }
  }, [id]);

  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const workflow = await projectsApi.createWorkflow(id, workflowForm) as any;
      setProject((p: any) => ({ ...p, workflows: [workflow, ...(p.workflows || [])] }));
      setShowWorkflow(false);
      setWorkflowForm({ name: '', description: '', type: 'custom' });
      toast.success('Workflow created');
    } catch {
      toast.error('Failed to create workflow');
    } finally {
      setCreating(false);
    }
  };

  const WORKFLOW_TYPES = ['login', 'signup', 'checkout', 'crud', 'form', 'navigation', 'dashboard', 'custom'];

  if (loading) {
    return (
      <div className="p-8">
        <div className="h-8 w-64 skeleton rounded mb-4" />
        <div className="h-4 w-48 skeleton rounded mb-8" />
        <div className="grid grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => <div key={i} className="h-32 skeleton rounded-xl" />)}
        </div>
      </div>
    );
  }

  if (!project) return <div className="p-8 text-slate-400">Project not found</div>;

  return (
    <div className="p-8">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-slate-500 mb-6">
        <Link href="/dashboard/projects" className="hover:text-white transition-colors">Projects</Link>
        <ChevronRight className="w-3 h-3" />
        <span className="text-white">{project.name}</span>
      </div>

      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-white">{project.name}</h1>
          {project.description && <p className="text-slate-400 mt-1">{project.description}</p>}
          <div className="flex items-center gap-2 mt-2 text-slate-500 text-sm">
            <Globe className="w-3.5 h-3.5" />
            <a href={project.baseUrl} target="_blank" rel="noopener" className="hover:text-indigo-400 transition-colors">
              {project.baseUrl}
            </a>
          </div>
        </div>
        <button
          onClick={() => setShowWorkflow(true)}
          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium px-4 py-2 rounded-xl transition-colors"
        >
          <Plus className="w-4 h-4" /> Add Workflow
        </button>
      </div>

      {/* Workflows */}
      <div className="mb-8">
        <h2 className="text-white font-semibold mb-4 flex items-center gap-2">
          <GitBranch className="w-4 h-4 text-indigo-400" /> Workflows ({project.workflows?.length || 0})
        </h2>

        {!project.workflows?.length ? (
          <div className="text-center py-10 bg-[#1e293b] rounded-xl border border-slate-700 border-dashed">
            <GitBranch className="w-8 h-8 text-slate-600 mx-auto mb-3" />
            <p className="text-slate-400">No workflows yet. Create one to start recording.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {project.workflows.map((wf: any) => (
              <div key={wf.id} className="bg-[#1e293b] rounded-xl border border-slate-700 p-5 hover:border-slate-600 transition-colors">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs bg-indigo-500/20 text-indigo-300 border border-indigo-700/50 px-2 py-0.5 rounded">
                    {wf.type}
                  </span>
                </div>
                <h3 className="text-white font-medium">{wf.name}</h3>
                {wf.description && <p className="text-slate-400 text-sm mt-1">{wf.description}</p>}
                <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-700">
                  <span className="text-xs text-slate-500">{wf._count?.sessions || 0} sessions</span>
                  <Link
                    href={`/dashboard/recorder?workflow=${wf.id}`}
                    className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                  >
                    Record <ChevronRight className="w-3 h-3" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Environments */}
      <div>
        <h2 className="text-white font-semibold mb-4 flex items-center gap-2">
          <Settings className="w-4 h-4 text-slate-400" /> Environments ({project.environments?.length || 0})
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(project.environments || []).map((env: any) => (
            <div key={env.id} className="bg-[#1e293b] rounded-xl border border-slate-700 p-4">
              <p className="text-white font-medium capitalize">{env.name}</p>
              <p className="text-slate-400 text-xs mt-1">{env.baseUrl}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Create workflow modal */}
      {showWorkflow && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-[#1e293b] rounded-2xl border border-slate-700 p-6 w-full max-w-md">
            <h2 className="text-white text-lg font-semibold mb-4">Create Workflow</h2>
            <form onSubmit={handleCreateWorkflow} className="space-y-4">
              <div>
                <label className="block text-slate-300 text-sm mb-1">Workflow Name</label>
                <input
                  type="text"
                  value={workflowForm.name}
                  onChange={e => setWorkflowForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="Login Flow"
                  required
                  className="w-full bg-[#0f172a] border border-slate-600 rounded-lg px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-slate-300 text-sm mb-1">Type</label>
                <select
                  value={workflowForm.type}
                  onChange={e => setWorkflowForm(f => ({ ...f, type: e.target.value }))}
                  className="w-full bg-[#0f172a] border border-slate-600 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-indigo-500"
                >
                  {WORKFLOW_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-slate-300 text-sm mb-1">Description</label>
                <input
                  type="text"
                  value={workflowForm.description}
                  onChange={e => setWorkflowForm(f => ({ ...f, description: e.target.value }))}
                  placeholder="Optional"
                  className="w-full bg-[#0f172a] border border-slate-600 rounded-lg px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setShowWorkflow(false)} className="flex-1 bg-slate-700 hover:bg-slate-600 text-white py-2 rounded-lg">Cancel</button>
                <button type="submit" disabled={creating} className="flex-1 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white py-2 rounded-lg flex items-center justify-center gap-2">
                  {creating && <Loader2 className="w-4 h-4 animate-spin" />} Create
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
