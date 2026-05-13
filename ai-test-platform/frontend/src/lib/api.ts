import axios from 'axios';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export const api = axios.create({
  baseURL: `${API_BASE}/api/v1`,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.response.use(
  (response) => response.data,
  (error) => Promise.reject(error.response?.data || error),
);

export const projectsApi = {
  list: () => api.get('/projects'),
  get: (id: string) => api.get(`/projects/${id}`),
  create: (data: any) => api.post('/projects', data),
  update: (id: string, data: any) => api.put(`/projects/${id}`, data),
  delete: (id: string) => api.delete(`/projects/${id}`),
  createWorkflow: (projectId: string, data: any) => api.post(`/projects/${projectId}/workflows`, data),
  getWorkflows: (projectId: string) => api.get(`/projects/${projectId}/workflows`),
  createEnvironment: (projectId: string, data: any) => api.post(`/projects/${projectId}/environments`, data),
  getEnvironments: (projectId: string) => api.get(`/projects/${projectId}/environments`),
};

export const recorderApi = {
  createSession: (data: any) => api.post('/recorder/sessions', data),
  getSession: (id: string) => api.get(`/recorder/sessions/${id}`),
  getSessions: (workflowId: string) => api.get(`/recorder/workflows/${workflowId}/sessions`),
  stopSession: (id: string) => api.patch(`/recorder/sessions/${id}/stop`),
  deleteSession: (id: string) => api.delete(`/recorder/sessions/${id}`),
};

export const aiApi = {
  analyzeSession: (sessionId: string) => api.post(`/ai/analyze/${sessionId}`),
  getTestSuite: (suiteId: string) => api.get(`/ai/suites/${suiteId}`),
  getSuitesBySession: (sessionId: string) => api.get(`/ai/sessions/${sessionId}/suites`),
  approveScript: (scriptId: string) => api.put(`/ai/scripts/${scriptId}/approve`),
  updateScript: (scriptId: string, content: string) => api.put(`/ai/scripts/${scriptId}`, { content }),
};

export const executionApi = {
  create: (data: any) => api.post('/executions', data),
  get: (id: string) => api.get(`/executions/${id}`),
  getBySuite: (suiteId: string) => api.get(`/executions/suite/${suiteId}`),
  cancel: (id: string) => api.delete(`/executions/${id}/cancel`),
};

export const reportingApi = {
  generate: (executionId: string) => api.post(`/reports/${executionId}/generate`),
  get: (executionId: string) => api.get(`/reports/${executionId}`),
  getDashboardStats: () => api.get('/reports/dashboard/stats'),
};

export const pageAnalyzerApi = {
  analyze: (data: {
    url: string; browser?: string;
    includeIframes?: boolean; scrollToLoad?: boolean; waitTime?: number;
  }) => api.post('/page-analyzer/analyze', data),
};

export const loginAutomationApi = {
  analyze: (data: { url: string; browser?: string; username?: string }) =>
    api.post('/login-automation/analyze', data),
  execute: (data: {
    url: string; username: string; password: string; browser?: string;
    usernameLocator?: string; passwordLocator?: string; submitLocator?: string;
  }) => api.post('/login-automation/execute', data),
  generateScript: (data: { url: string; browser?: string; username?: string }) =>
    api.post('/login-automation/generate-script', data),
};
