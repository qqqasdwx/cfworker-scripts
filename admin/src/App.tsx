import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  ExternalLink,
  FileText,
  History,
  Loader2,
  Moon,
  PauseCircle,
  RefreshCw,
  Rocket,
  Save,
  Settings,
  ShieldCheck,
  ShieldOff,
  ShieldPlus,
  PlayCircle,
  Sun,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  createDeployment,
  listAccounts,
  listZones,
  loadBootstrap,
  refreshProject,
  restoreProjectRuntime,
  saveProjectSettings,
  setProjectAccess,
  setProjectEnabled,
  stopProjectRuntime,
  syncDeployment,
} from './lib/api';
import { cn, formatDate, toHttpsUrl } from './lib/utils';
import type {
  BootstrapResponse,
  CloudflareAccount,
  CloudflareZone,
  ConfigGroup,
  DeploymentRow,
  ProjectSettingsInput,
  ProjectView,
  SetupStatus,
} from './types';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './components/ui/dialog';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { Select } from './components/ui/select';
import { Switch } from './components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './components/ui/table';
import { Toast, type ToastState } from './components/ui/toast';

const emptyForm: ProjectSettingsInput = {
  projectId: '',
  enabled: false,
  accessEnabled: false,
  accountId: '',
  zoneId: '',
  zoneName: '',
  hostnamePrefix: '',
  hostname: '',
};

const navigation = [
  {
    id: 'overview',
    label: '总览',
    description: '关键状态和下一步',
    icon: Cloud,
  },
  {
    id: 'projects',
    label: '项目',
    description: '配置目标和触发部署',
    icon: Rocket,
  },
  {
    id: 'deployments',
    label: '部署',
    description: '历史记录和失败原因',
    icon: History,
  },
  {
    id: 'environment',
    label: '环境',
    description: '运行时配置和变量',
    icon: Settings,
  },
  {
    id: 'settings',
    label: '设置',
    description: '当前会话和说明',
    icon: ShieldCheck,
  },
] as const;

type PageKey = (typeof navigation)[number]['id'];

const environmentNavigation = [
  {
    id: 'overview',
    label: '环境概览',
    description: '变量状态',
    icon: CheckCircle2,
  },
  {
    id: 'admin-access',
    label: '管理入口保护',
    description: 'Access',
    icon: ShieldCheck,
  },
  {
    id: 'runtime-data',
    label: '运行时数据',
    description: 'D1',
    icon: Database,
  },
  {
    id: 'cloudflare-read',
    label: '账号与 Zone 下拉',
    description: 'Cloudflare API',
    icon: Cloud,
  },
  {
    id: 'project-dispatch',
    label: '项目部署触发',
    description: 'GitHub Actions',
    icon: Rocket,
  },
  {
    id: 'optional',
    label: '可选行为',
    description: '可选',
    icon: Settings,
  },
] as const;

type EnvironmentSectionKey = (typeof environmentNavigation)[number]['id'];
type EnvironmentGroupKey = Exclude<EnvironmentSectionKey, 'overview'>;

export function App() {
  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [accounts, setAccounts] = useState<CloudflareAccount[]>([]);
  const [zones, setZones] = useState<CloudflareZone[]>([]);
  const [accountsError, setAccountsError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState<'save' | 'deploy' | null>(null);
  const [projectAction, setProjectAction] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [form, setForm] = useState<ProjectSettingsInput>(emptyForm);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document === 'undefined') {
      return 'dark';
    }
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  });
  const [activePage, setActivePage] = useState<PageKey>('overview');
  const [activeEnvironmentSection, setActiveEnvironmentSection] = useState<EnvironmentSectionKey>('overview');

  const activeProject = useMemo(
    () => bootstrap?.projects.find((project) => project.id === activeProjectId) ?? null,
    [activeProjectId, bootstrap?.projects],
  );

  const load = async (quiet = false) => {
    if (quiet) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      setBootstrap(await loadBootstrap());
    } catch (error) {
      showToast(error instanceof Error ? error.message : '加载失败', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const loadCloudflareAccounts = async () => {
    try {
      const data = await listAccounts();
      setAccounts(data.accounts);
      setAccountsError('');
    } catch (error) {
      setAccounts([]);
      setAccountsError(error instanceof Error ? error.message : 'CF_READ_TOKEN 未配置');
    }
  };

  useEffect(() => {
    void load();
    void loadCloudflareAccounts();
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    localStorage.setItem('cfworker-scripts-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!activeProject) {
      return;
    }
    setForm({
      projectId: activeProject.id,
      enabled: activeProject.enabled,
      accessEnabled: activeProject.accessEnabled,
      accountId: activeProject.accountId,
      zoneId: activeProject.zoneId,
      zoneName: activeProject.zoneName,
      hostnamePrefix: activeProject.hostnamePrefix || deriveHostnamePrefix(activeProject.hostname, activeProject.zoneName),
      hostname: activeProject.hostname,
    });
  }, [activeProject]);

  useEffect(() => {
    if (!form.accountId || accountsError) {
      setZones([]);
      return;
    }
    let cancelled = false;
    listZones(form.accountId)
      .then((data) => {
        if (!cancelled) {
          setZones(data.zones);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setZones([]);
          showToast(error instanceof Error ? error.message : 'Zone 加载失败', 'error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [accountsError, form.accountId]);

  const showToast = (message: string, tone: ToastState['tone'] = 'default') => {
    setToast({ message, tone });
    window.setTimeout(() => setToast(null), 3600);
  };

  const openProject = (project: ProjectView) => {
    setActiveProjectId(project.id);
    setForm({
      projectId: project.id,
      enabled: project.enabled,
      accessEnabled: project.accessEnabled,
      accountId: project.accountId,
      zoneId: project.zoneId,
      zoneName: project.zoneName,
      hostnamePrefix: project.hostnamePrefix || deriveHostnamePrefix(project.hostname, project.zoneName),
      hostname: project.hostname,
    });
  };

  const closeProject = () => {
    setActiveProjectId(null);
    setForm(emptyForm);
    setZones([]);
  };

  const setFormValue = (patch: Partial<ProjectSettingsInput>) => {
    setForm((current) => {
      const next = { ...current, ...patch };
      const zoneName = patch.zoneName ?? next.zoneName;
      const prefix = patch.hostnamePrefix ?? next.hostnamePrefix;
      next.hostname = prefix && zoneName ? `${prefix}.${zoneName}` : '';
      return next;
    });
  };

  const handleAccountChange = (accountId: string) => {
    setFormValue({ accountId, zoneId: '', zoneName: '' });
  };

  const handleZoneChange = (zoneId: string) => {
    const zoneName = zones.find((zone) => zone.id === zoneId)?.name ?? '';
    setFormValue({ zoneId, zoneName });
  };

  const submitProject = async (action: 'save' | 'deploy') => {
    setSaving(action);
    try {
      if (action === 'deploy') {
        await createDeployment(form);
        showToast('部署任务已创建');
      } else {
        await saveProjectSettings(form);
        showToast('配置已保存');
      }
      closeProject();
      await load(true);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '操作失败', 'error');
    } finally {
      setSaving(null);
    }
  };

  const runProjectAction = async (project: ProjectView, action: 'refresh' | 'enable' | 'disable' | 'stop' | 'restore' | 'access-on' | 'access-off') => {
    const actionKey = `${project.id}:${action}`;
    setProjectAction(actionKey);
    try {
      if (action === 'refresh') {
        await refreshProject(project.id);
        showToast('状态已刷新');
      } else if (action === 'enable' || action === 'disable') {
        await setProjectEnabled(project.id, action === 'enable');
        showToast(action === 'enable' ? '项目已启用' : '项目已停用');
      } else if (action === 'stop') {
        const confirmed = window.confirm(`确认停止 ${project.name} 的线上入口？这会删除当前 Worker route，但保留 Worker 部署用于恢复。`);
        if (!confirmed) {
          return;
        }
        await stopProjectRuntime(project.id);
        showToast('线上入口已停止');
      } else if (action === 'restore') {
        await restoreProjectRuntime(project.id);
        showToast('线上入口已恢复');
      } else if (action === 'access-on' || action === 'access-off') {
        await setProjectAccess(project.id, action === 'access-on');
        showToast(action === 'access-on' ? '项目 Access 已开启' : '项目 Access 已关闭');
      }
      await load(true);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '操作失败', 'error');
    } finally {
      setProjectAction(null);
    }
  };

  const syncDeploymentAction = async (deployment: DeploymentRow) => {
    const actionKey = `deployment:${deployment.id}`;
    setProjectAction(actionKey);
    try {
      await syncDeployment(deployment.id);
      showToast('部署状态已同步');
      await load(true);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '同步失败', 'error');
    } finally {
      setProjectAction(null);
    }
  };

  const copy = async (value: string) => {
    await navigator.clipboard.writeText(value);
    showToast(`已复制 ${value}`);
  };

  if (loading && !bootstrap) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6">
        <div className="flex items-center gap-3 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>正在加载管理后台</span>
        </div>
      </main>
    );
  }

  const setup = bootstrap?.setup;
  const projects = bootstrap?.projects ?? [];
  const deployments = bootstrap?.deployments ?? [];
  const page = navigation.find((item) => item.id === activePage) ?? navigation[0];
  const summary = buildEnvironmentSummary(setup);
  const environmentPage =
    environmentNavigation.find((item) => item.id === activeEnvironmentSection) ?? environmentNavigation[0];
  const pageLabel = activePage === 'environment' ? environmentPage.label : page.label;
  const pageDescription = activePage === 'environment' ? environmentPage.description : page.description;

  return (
    <main className="min-h-screen w-full max-w-full overflow-x-hidden bg-surface">
      <div className="grid min-h-screen w-full max-w-full grid-cols-[minmax(0,1fr)] overflow-x-hidden lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="hidden border-r border-border bg-card lg:flex lg:flex-col">
          <div className="border-b border-border p-5">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="font-semibold">CF Worker Admin</div>
                <div className="text-xs text-muted-foreground">Cloudflare Access</div>
              </div>
            </div>
          </div>
          <nav className="grid gap-1 p-3">
            {navigation.map((item) => (
              <div key={item.id}>
                <NavButton
                  item={item}
                  active={activePage === item.id}
                  onClick={() => setActivePage(item.id)}
                />
                {item.id === 'environment' && activePage === 'environment' ? (
                  <EnvironmentSubnav
                    activeSection={activeEnvironmentSection}
                    setup={setup}
                    onSelect={(section) => {
                      setActiveEnvironmentSection(section);
                      setActivePage('environment');
                    }}
                  />
                ) : null}
              </div>
            ))}
          </nav>
          <div className="mt-auto border-t border-border p-4">
            <div className="grid gap-2 rounded-lg bg-surface p-3 text-xs text-muted-foreground">
              <span>当前用户</span>
              <code className="break-all rounded-md bg-muted px-2 py-1 text-foreground">{bootstrap?.user.email}</code>
            </div>
          </div>
        </aside>

        <section className="min-w-0 max-w-full overflow-x-hidden">
          <header className="sticky top-0 z-30 w-full max-w-full border-b border-border bg-card/95 px-4 py-3 backdrop-blur sm:px-6">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 lg:hidden">
                  <Badge variant="secondary" className="gap-1">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Access
                  </Badge>
                  <Badge variant={summary.blockingCount ? 'destructive' : 'default'}>
                    {summary.blockingCount ? `${summary.blockingCount} 阻塞` : '环境可用'}
                  </Badge>
                </div>
                <h1 className="mt-1 text-2xl font-semibold tracking-normal lg:mt-0">{pageLabel}</h1>
                <p className="mt-1 text-sm text-muted-foreground">{pageDescription}</p>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
                  onClick={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
                >
                  {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </Button>
                <Button type="button" variant="outline" onClick={() => void load(true)} disabled={refreshing}>
                  {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  刷新
                </Button>
              </div>
            </div>

            <div className="mt-3 flex w-full min-w-0 max-w-full gap-2 overflow-x-auto pb-1 lg:hidden">
              {navigation.map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  variant={activePage === item.id ? 'default' : 'outline'}
                  size="sm"
                  className="shrink-0"
                  onClick={() => setActivePage(item.id)}
                >
                  <item.icon className="h-4 w-4" />
                  {item.label}
                </Button>
              ))}
            </div>
          </header>

          <div className="grid min-w-0 gap-5 p-4 sm:p-6">
            {activePage === 'overview' ? (
              <OverviewPage
                setup={setup}
                projects={projects}
                deployments={deployments}
                summary={summary}
                onNavigate={setActivePage}
              />
            ) : null}
            {activePage === 'projects' ? <ProjectsPage projects={projects} onEdit={openProject} /> : null}
            {activePage === 'deployments' ? (
              <DeploymentsPage
                deployments={deployments}
                actionKey={projectAction}
                onSync={(deployment) => void syncDeploymentAction(deployment)}
              />
            ) : null}
            {activePage === 'environment' ? (
              <EnvironmentPage
                setup={setup}
                activeSection={activeEnvironmentSection}
                onSelectSection={setActiveEnvironmentSection}
                onCopy={copy}
              />
            ) : null}
            {activePage === 'settings' ? (
              <SettingsPage userEmail={bootstrap?.user.email ?? ''} setup={setup} accountsError={accountsError} />
            ) : null}
          </div>
        </section>
      </div>

      <ProjectDialog
        open={Boolean(activeProject)}
        onOpenChange={(open) => {
          if (!open) closeProject();
        }}
        project={activeProject}
        form={form}
        accounts={accounts}
        zones={zones}
        accountsError={accountsError}
        saving={saving}
        setup={setup}
        onChange={setFormValue}
        onAccountChange={handleAccountChange}
        onZoneChange={handleZoneChange}
        onSubmit={submitProject}
        actionKey={projectAction}
        onAction={(project, action) => void runProjectAction(project, action)}
      />
      <Toast toast={toast} onClose={() => setToast(null)} />
    </main>
  );
}

function MetricCard({
  label,
  value,
  description,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  description: string;
  tone?: 'neutral' | 'good' | 'bad';
}) {
  const icon =
    tone === 'good' ? <CheckCircle2 className="h-4 w-4 text-secondary" /> : tone === 'bad' ? <AlertCircle className="h-4 w-4 text-destructive" /> : <Cloud className="h-4 w-4 text-primary" />;

  return (
    <Card>
      <CardContent className="flex items-center justify-between p-5">
        <div className="grid gap-1">
          <span className="text-xs font-medium text-muted-foreground">{label}</span>
          <strong className="text-xl font-semibold">{value}</strong>
          <span className="text-xs text-muted-foreground">{description}</span>
        </div>
        <div className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-muted/60">
          {icon}
        </div>
      </CardContent>
    </Card>
  );
}

function NavButton({
  item,
  active,
  onClick,
}: {
  item: (typeof navigation)[number];
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`grid w-full min-w-0 rounded-lg px-3 py-3 text-left transition-colors ${
        active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
      }`}
      onClick={onClick}
    >
      <span className="flex min-w-0 items-center gap-3">
        <item.icon className="h-4 w-4 shrink-0" />
        <span className="truncate font-medium">{item.label}</span>
      </span>
      <span
        className={
          active
            ? 'ml-7 mt-1 truncate text-xs text-primary-foreground/80'
            : 'ml-7 mt-1 truncate text-xs'
        }
      >
        {item.description}
      </span>
    </button>
  );
}

function EnvironmentSubnav({
  activeSection,
  setup,
  onSelect,
}: {
  activeSection: EnvironmentSectionKey;
  setup?: SetupStatus;
  onSelect: (section: EnvironmentSectionKey) => void;
}) {
  return (
    <div className="ml-5 mt-1 grid gap-1 border-l border-border pl-3">
      {environmentNavigation.map((item) => (
        <EnvironmentSubnavButton
          key={item.id}
          item={item}
          active={activeSection === item.id}
          group={getEnvironmentGroup(setup, item.id)}
          onClick={() => onSelect(item.id)}
        />
      ))}
    </div>
  );
}

function EnvironmentSubnavButton({
  item,
  active,
  group,
  onClick,
}: {
  item: (typeof environmentNavigation)[number];
  active: boolean;
  group?: ConfigGroup;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn(
        'flex w-full min-w-0 items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors',
        active
          ? 'bg-accent text-accent-foreground'
          : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
      )}
      onClick={onClick}
    >
      <span className="flex min-w-0 items-center gap-2">
        <item.icon className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{item.label}</span>
      </span>
      {item.id === 'overview' ? null : <GroupStatusDot group={group} />}
    </button>
  );
}

function OverviewPage({
  setup,
  projects,
  deployments,
  summary,
  onNavigate,
}: {
  setup?: SetupStatus;
  projects: ProjectView[];
  deployments: DeploymentRow[];
  summary: EnvironmentSummary;
  onNavigate: (page: PageKey) => void;
}) {
  const latest = deployments[0];

  return (
    <>
      <section className="grid gap-4 md:grid-cols-3">
        <MetricCard
          label="项目"
          value={String(projects.length)}
          description={`${projects.filter((project) => project.enabled).length} 个已启用`}
        />
        <MetricCard
          label="部署记录"
          value={String(deployments.length)}
          description={latest ? `最近：${latest.project_id} / ${latest.status}` : '还没有部署记录'}
          tone={latest?.status === 'failed' || latest?.status === 'blocked' ? 'bad' : 'neutral'}
        />
        <MetricCard
          label="环境"
          value={summary.blockingCount ? `${summary.blockingCount} 阻塞` : '可用'}
          description={setup ? `${setup.configured}/${setup.total} 项已配置` : '等待检测结果'}
          tone={summary.blockingCount ? 'bad' : 'good'}
        />
      </section>

      <section className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
        <Card>
          <CardHeader className="border-b border-border">
            <CardTitle>下一步</CardTitle>
            <CardDescription>只展示当前最应该处理的动作。</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 pt-5">
            {summary.nextActions.length ? (
              summary.nextActions.map((action, index) => (
                <div key={action} className="flex gap-3 rounded-lg border border-border bg-card p-4 shadow-sm">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary text-sm font-semibold text-primary-foreground">
                    {index + 1}
                  </span>
                  <p className="text-sm leading-6">{action}</p>
                </div>
              ))
            ) : (
              <div className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
                当前没有必须处理的环境配置。
              </div>
            )}
            <div className="flex flex-wrap gap-2 pt-2">
              <Button type="button" onClick={() => onNavigate('environment')}>
                <Settings className="h-4 w-4" />
                查看环境
              </Button>
              <Button type="button" variant="outline" onClick={() => onNavigate('projects')}>
                <Rocket className="h-4 w-4" />
                管理项目
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b border-border">
            <CardTitle>最近部署</CardTitle>
            <CardDescription>用于快速判断上一次触发是否正常。</CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            {latest ? (
              <article className="grid gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold">{latest.project_id}</div>
                    <div className="text-sm text-muted-foreground">{latest.hostname || '未指定域名'}</div>
                  </div>
                  <DeploymentBadge status={latest.status} />
                </div>
                <p className="rounded-md bg-surface px-3 py-2 text-sm leading-6 text-muted-foreground">
                  {latest.message || '没有附加消息'}
                </p>
                <div className="text-xs text-muted-foreground">{formatDate(latest.created_at)}</div>
                <Button type="button" variant="outline" onClick={() => onNavigate('deployments')}>
                  <History className="h-4 w-4" />
                  查看全部
                </Button>
              </article>
            ) : (
              <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                还没有部署记录
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </>
  );
}

function ProjectsPage({ projects, onEdit }: { projects: ProjectView[]; onEdit: (project: ProjectView) => void }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b border-border">
        <CardTitle>项目列表</CardTitle>
        <CardDescription>项目元信息来自 `projects/*/project.json`，运行时配置保存在 D1。</CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <ProjectList projects={projects} onEdit={onEdit} />
      </CardContent>
    </Card>
  );
}

function ProjectList({ projects, onEdit }: { projects: ProjectView[]; onEdit: (project: ProjectView) => void }) {
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-56">项目</TableHead>
              <TableHead className="min-w-64">状态</TableHead>
              <TableHead className="min-w-64">目标</TableHead>
              <TableHead>来源</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {projects.length ? (
              projects.map((project) => (
                <TableRow key={project.id}>
                  <TableCell>
                    <div className="grid gap-1">
                      <div className="flex items-center gap-2">
                        <code className="rounded-md bg-muted px-2 py-1 text-xs">{project.id}</code>
                        <span className="font-medium">{project.name}</span>
                      </div>
                      <p className="max-w-md text-xs leading-5 text-muted-foreground">{project.description}</p>
                    </div>
                  </TableCell>
                  <TableCell>
                    <ProjectStatusSummary project={project} />
                  </TableCell>
                  <TableCell>
                    <ProjectTarget project={project} />
                  </TableCell>
                  <TableCell>
                    <div className="grid gap-1">
                      <Badge variant="outline">{project.source.type}</Badge>
                      <span className="text-xs text-muted-foreground">{project.source.directory}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button type="button" size="sm" variant="outline" onClick={() => onEdit(project)}>
                      编辑
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                  还没有项目
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <div className="grid gap-3 p-4 md:hidden">
        {projects.length ? (
          projects.map((project) => (
            <article key={project.id} className="grid gap-3 rounded-lg border border-border bg-background/45 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="grid gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="rounded-md bg-muted px-2 py-1 text-xs">{project.id}</code>
                    <span className="font-medium">{project.name}</span>
                  </div>
                  <p className="text-xs leading-5 text-muted-foreground">{project.description}</p>
                </div>
                <BusinessStatusBadge enabled={project.enabled} />
              </div>
              <ProjectStatusSummary project={project} />
              <div className="grid gap-2 rounded-md bg-muted/30 p-3">
                <span className="text-xs text-muted-foreground">目标</span>
                <ProjectTarget project={project} />
              </div>
              <div className="flex items-center justify-between">
                <Badge variant="outline">{project.deploy.runtime}</Badge>
                <Button type="button" size="sm" variant="outline" onClick={() => onEdit(project)}>
                  编辑
                </Button>
              </div>
            </article>
          ))
        ) : (
          <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            还没有项目
          </div>
        )}
      </div>
    </>
  );
}

function ProjectStatusSummary({ project }: { project: ProjectView }) {
  return (
    <div className="flex flex-wrap gap-2">
      <BusinessStatusBadge enabled={project.enabled} />
      <RuntimeStatusBadge status={project.runtimeStatus} />
      <DeploymentBadge status={project.latestDeployment?.status ?? 'queued'} empty={!project.latestDeployment} />
      <AccessStatusBadge enabled={project.accessEnabled} />
    </div>
  );
}

function BusinessStatusBadge({ enabled }: { enabled: boolean }) {
  return <Badge variant={enabled ? 'default' : 'destructive'}>{enabled ? '业务启用' : '业务停用'}</Badge>;
}

function RuntimeStatusBadge({ status }: { status: ProjectView['runtimeStatus'] }) {
  if (status === 'running') {
    return <Badge variant="secondary">入口运行</Badge>;
  }
  if (status === 'stopped') {
    return <Badge variant="muted">入口停止</Badge>;
  }
  if (status === 'missing' || status === 'error') {
    return <Badge variant="destructive">{status === 'missing' ? 'Worker 缺失' : '状态错误'}</Badge>;
  }
  return <Badge variant="outline">入口未知</Badge>;
}

function AccessStatusBadge({ enabled }: { enabled: boolean }) {
  return <Badge variant={enabled ? 'secondary' : 'outline'}>{enabled ? 'Access 开启' : 'Access 关闭'}</Badge>;
}

function ProjectTarget({ project }: { project: ProjectView }) {
  if (!project.hostname) {
    return (
      <div className="grid gap-1">
        <code className="text-xs">{project.targetName}</code>
        <span className="text-xs text-muted-foreground">未配置域名</span>
      </div>
    );
  }

  return (
    <div className="grid gap-1">
      <a
        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
        href={toHttpsUrl(project.hostname)}
        target="_blank"
        rel="noreferrer"
      >
        {project.hostname}
        <ExternalLink className="h-3.5 w-3.5" />
      </a>
      <span className="text-xs text-muted-foreground">{project.targetName}</span>
    </div>
  );
}

function EnvironmentPage({
  setup,
  activeSection,
  onSelectSection,
  onCopy,
}: {
  setup?: SetupStatus;
  activeSection: EnvironmentSectionKey;
  onSelectSection: (section: EnvironmentSectionKey) => void;
  onCopy: (value: string) => void;
}) {
  const activeGroup = getEnvironmentGroup(setup, activeSection);
  const [documentGroup, setDocumentGroup] = useState<ConfigGroup | null>(null);
  const [documentItem, setDocumentItem] = useState<EnvironmentItemDocument | null>(null);

  return (
    <div className="grid min-w-0 gap-5">
      <EnvironmentMobileNav
        activeSection={activeSection}
        setup={setup}
        onSelect={onSelectSection}
      />

      {activeSection === 'overview' ? (
        <EnvironmentOverview
          setup={setup}
          onSelectSection={onSelectSection}
          onOpenDocument={setDocumentGroup}
          onOpenItemDocument={(group, item) => setDocumentItem({ group, item })}
          onCopy={onCopy}
        />
      ) : (
        <EnvironmentDetailPage
          group={activeGroup}
          onOpenDocument={setDocumentGroup}
          onOpenItemDocument={(group, item) => setDocumentItem({ group, item })}
          onCopy={onCopy}
        />
      )}

      <EnvironmentDocumentDialog
        group={documentGroup}
        onOpenChange={(open) => {
          if (!open) {
            setDocumentGroup(null);
          }
        }}
      />
      <EnvironmentItemDocumentDialog
        document={documentItem}
        onOpenChange={(open) => {
          if (!open) {
            setDocumentItem(null);
          }
        }}
      />
    </div>
  );
}

function EnvironmentMobileNav({
  activeSection,
  setup,
  onSelect,
}: {
  activeSection: EnvironmentSectionKey;
  setup?: SetupStatus;
  onSelect: (section: EnvironmentSectionKey) => void;
}) {
  return (
    <nav className="flex w-full min-w-0 max-w-full gap-2 overflow-x-auto pb-1 lg:hidden" aria-label="环境子项">
      {environmentNavigation.map((item) => (
        <Button
          key={item.id}
          type="button"
          variant={activeSection === item.id ? 'default' : 'outline'}
          size="sm"
          className="shrink-0"
          onClick={() => onSelect(item.id)}
        >
          <item.icon className="h-4 w-4" />
          {item.label}
          {item.id === 'overview' ? null : <GroupStatusDot group={getEnvironmentGroup(setup, item.id)} />}
        </Button>
      ))}
    </nav>
  );
}

function EnvironmentOverview({
  setup,
  onSelectSection,
  onOpenDocument,
  onOpenItemDocument,
  onCopy,
}: {
  setup?: SetupStatus;
  onSelectSection: (section: EnvironmentSectionKey) => void;
  onOpenDocument: (group: ConfigGroup) => void;
  onOpenItemDocument: (group: ConfigGroup, item: ConfigGroup['items'][number]) => void;
  onCopy: (value: string) => void;
}) {
  const groups = getEnvironmentRoute(setup);

  return (
    <Card>
      <CardHeader className="border-b border-border">
        <CardTitle>环境变量</CardTitle>
        <CardDescription>{setup ? `${setup.configured}/${setup.total} 个必填项已配置` : '等待检测结果'}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 pt-5">
        {groups.length ? (
          groups.map(({ item, group }) => (
            <EnvironmentGroupPanel
              key={item.id}
              item={item}
              group={group}
              onSelect={() => onSelectSection(item.id)}
              onOpenDocument={() => onOpenDocument(group)}
              onOpenItemDocument={(configItem) => onOpenItemDocument(group, configItem)}
              onCopy={onCopy}
            />
          ))
        ) : (
          <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            还没有拿到环境检测结果。
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function EnvironmentGroupPanel({
  item,
  group,
  onSelect,
  onOpenDocument,
  onOpenItemDocument,
  onCopy,
}: {
  item: (typeof environmentNavigation)[number] & { id: EnvironmentGroupKey };
  group: ConfigGroup;
  onSelect: () => void;
  onOpenDocument: () => void;
  onOpenItemDocument: (item: ConfigGroup['items'][number]) => void;
  onCopy: (value: string) => void;
}) {
  return (
    <section className="rounded-lg border border-border bg-background/45">
      <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          className="flex min-w-0 items-center gap-2 text-left"
          onClick={onSelect}
        >
          <item.icon className="h-4 w-4 text-primary" />
          <span className="truncate font-semibold">{item.label}</span>
          <GroupStatusBadge group={group} />
        </button>
        <Button type="button" variant="outline" size="icon" aria-label={`查看 ${group.title} 文档`} onClick={onOpenDocument}>
          <FileText className="h-4 w-4" />
        </Button>
      </div>
      <div className="flex flex-wrap gap-3 p-3">
        {group.items.map((configItem) => (
          <ConfigItemCard
            key={configItem.name}
            item={configItem}
            onOpenDocument={() => onOpenItemDocument(configItem)}
            onCopy={onCopy}
          />
        ))}
      </div>
    </section>
  );
}

function EnvironmentDetailPage({
  group,
  onOpenDocument,
  onOpenItemDocument,
  onCopy,
}: {
  group?: ConfigGroup;
  onOpenDocument: (group: ConfigGroup) => void;
  onOpenItemDocument: (group: ConfigGroup, item: ConfigGroup['items'][number]) => void;
  onCopy: (value: string) => void;
}) {
  if (!group) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>环境子项</CardTitle>
          <CardDescription>还没有拿到这个环境子项的检测结果。</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="border-b border-border">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <CardTitle>{group.title}</CardTitle>
            <GroupStatusBadge group={group} />
          </div>
          <Button type="button" variant="outline" size="icon" aria-label={`查看 ${group.title} 文档`} onClick={() => onOpenDocument(group)}>
            <FileText className="h-4 w-4" />
          </Button>
        </div>
        <CardDescription>
          {group.items.length} 个变量或绑定
          {' / '}
          <GroupStatusBadge group={group} />
          {group.optional ? <Badge variant="muted">可选</Badge> : null}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-3 pt-5">
        {group.items.map((item) => (
          <ConfigItemCard
            key={item.name}
            item={item}
            onOpenDocument={() => onOpenItemDocument(group, item)}
            onCopy={onCopy}
          />
        ))}
      </CardContent>
    </Card>
  );
}

function ConfigItemCard({
  item,
  onOpenDocument,
  onCopy,
}: {
  item: ConfigGroup['items'][number];
  onOpenDocument: () => void;
  onCopy: (value: string) => void;
}) {
  return (
    <article className="flex w-full items-start justify-between gap-3 rounded-md border border-border bg-card px-3 py-3 shadow-sm sm:w-[calc(50%-0.375rem)] xl:w-[calc(33.333%-0.5rem)]">
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <code className="max-w-full break-all bg-transparent p-0 text-[15px] font-semibold leading-5 text-foreground">
            {item.name}
          </code>
          <ConfigBadge configured={item.configured} />
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-muted-foreground"
          aria-label={`查看 ${item.name} 文档`}
          onClick={onOpenDocument}
        >
          <FileText className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-muted-foreground"
          aria-label={`复制 ${item.name}`}
          onClick={() => void onCopy(item.name)}
        >
          <Copy className="h-4 w-4" />
        </Button>
      </div>
    </article>
  );
}

function EnvironmentDocumentDialog({
  group,
  onOpenChange,
}: {
  group: ConfigGroup | null;
  onOpenChange: (open: boolean) => void;
}) {
  const details = getEnvironmentDetails(group);

  return (
    <Dialog open={Boolean(group)} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{details?.title ?? group?.title ?? '环境文档'}</DialogTitle>
          <DialogDescription>配置说明、影响范围和变量用途。</DialogDescription>
        </DialogHeader>
        {details ? (
          <MarkdownDocument markdown={details.markdown} />
        ) : (
          <div className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">
            这个环境子项还没有文档。
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

type EnvironmentItemDocument = {
  group: ConfigGroup;
  item: ConfigGroup['items'][number];
};

function EnvironmentItemDocumentDialog({
  document,
  onOpenChange,
}: {
  document: EnvironmentItemDocument | null;
  onOpenChange: (open: boolean) => void;
}) {
  const markdown = document ? buildItemMarkdown(document.group, document.item) : '';

  return (
    <Dialog open={Boolean(document)} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{document?.item.name ?? '变量文档'}</DialogTitle>
          <DialogDescription>{document?.group.title ?? '变量用途、配置位置和影响。'}</DialogDescription>
        </DialogHeader>
        {document ? <MarkdownDocument markdown={markdown} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function MarkdownDocument({ markdown }: { markdown: string }) {
  return (
    <div className="grid gap-4 text-sm leading-6 text-muted-foreground">
      <ReactMarkdown
        components={{
          h2: ({ children }) => <h2 className="mt-2 text-base font-semibold text-foreground">{children}</h2>,
          p: ({ children }) => <p>{children}</p>,
          ul: ({ children }) => <ul className="grid gap-2 pl-5">{children}</ul>,
          li: ({ children }) => <li className="list-disc">{children}</li>,
          code: ({ children }) => <code className="rounded-md bg-muted px-1.5 py-0.5 text-xs text-foreground">{children}</code>,
        }}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}

function buildItemMarkdown(group: ConfigGroup, item: ConfigGroup['items'][number]) {
  const detail = itemDetails[item.name] ?? {};
  const status = getItemStatusText(item.configured);

  return [
    '## 当前状态',
    '',
    `- 状态：${status}`,
    `- 类型：${item.type}`,
    `- 配置位置：${item.location}`,
    '',
    '## 作用',
    '',
    detail.purpose ?? item.reason,
    '',
    '## 不配置的影响',
    '',
    detail.impact ?? getDefaultItemImpact(group, item),
    '',
    '## 从哪里获取',
    '',
    detail.source ?? group.configureAt,
    '',
    '## 所属环境项',
    '',
    `- ${group.title}`,
  ].join('\n');
}

function getItemStatusText(configured: boolean | null) {
  if (configured === null) {
    return '不可检测';
  }
  return configured ? '已配置' : '未配置';
}

function getDefaultItemImpact(group: ConfigGroup, item: ConfigGroup['items'][number]) {
  if (group.optional) {
    return `不配置 \`${item.name}\` 不会阻塞核心功能。`;
  }
  return `不配置 \`${item.name}\` 会导致「${group.title}」不可用或不完整。`;
}

type ConfigItemDetail = {
  purpose?: string;
  impact?: string;
  source?: string;
};

const itemDetails: Record<string, ConfigItemDetail> = {
  ADMIN_HOST: {
    purpose: '限制管理后台只能从指定自定义域名访问，避免未受保护入口绕过 Cloudflare Access。',
    impact: '缺少后，Worker 无法确认当前请求是否来自预期管理域名。',
    source: '来自 `.env.deploy` 的 `PREVIEW_CUSTOM_DOMAIN` 或 production 自定义域名；部署脚本会写入 Worker 变量。',
  },
  ACCESS_TEAM_DOMAIN: {
    purpose: '校验 Cloudflare Access JWT 的 issuer，确认登录凭证来自你的 Zero Trust 组织。',
    impact: '缺少后，Worker 无法验证 Access JWT issuer，后台访问会失败。',
    source: '部署脚本会从 Cloudflare Zero Trust organization 读取，例如 `your-team.cloudflareaccess.com`。',
  },
  ACCESS_AUD: {
    purpose: '校验 Cloudflare Access JWT 的 audience，确认凭证属于当前 Access 应用。',
    impact: '缺少后，其他 Access 应用签发的凭证无法被正确区分，后台会拒绝访问。',
    source: '部署脚本创建或更新 Access application 后，从应用配置中读取并写入 Worker 变量。',
  },
  DB: {
    purpose: 'D1 数据库绑定，用来保存项目启用状态、目标域名和部署历史。',
    impact: '缺少后，后台不能保存项目配置，也不能写入部署记录。',
    source: 'Wrangler D1 远程迁移和部署流程自动创建并绑定；绑定名必须是 `DB`。',
  },
  CF_MANAGE_TOKEN: {
    purpose: '执行项目 runtime 状态刷新、Worker route 停止/恢复，以及项目级 Access 开关。',
    impact: '缺少后，账号和 Zone 下拉仍可用，但真实状态刷新、入口启停和项目级 Access 操作会失败。',
    source: '在 Cloudflare API Tokens 创建单独 token，配置为 Worker Secret。权限限制到需要管理项目的账号和 Zone。',
  },
  ACCESS_ADMIN_EMAILS: {
    purpose: '项目级 Access 默认 allowlist，多个邮箱用英文逗号分隔。',
    impact: '缺少后，项目级 Access 无法创建 allow policy。',
    source: '部署脚本会把同名部署变量注入 Worker；也可以在 Dashboard 中为 preview/production Worker 分别配置。',
  },
  CF_READ_TOKEN: {
    purpose: '只读调用 Cloudflare API，用来列出账号和 Zone，支撑项目配置弹窗里的下拉选择。',
    impact: '缺少后，账号和 Zone 下拉不可用，但不阻塞后台启动。',
    source: [
      '在 Cloudflare API Tokens 创建自定义 token，然后配置到对应 Worker Secret。',
      '',
      '- 创建位置：`Cloudflare Dashboard -> 我的个人资料 -> API 令牌 -> 创建令牌 -> 自定义令牌`。',
      '- 中文界面最小权限：`账户 -> 账户设置 -> 读取`，以及 `区域 -> 区域（Zone） -> 读取`。',
      '- 英文对照：`Account -> Account Settings -> Read`，以及 `Zone -> Zone -> Read`。',
      '- 账户资源：选择当前管理后台所在的 Cloudflare 账户。',
      '- 区域资源：选择需要出现在项目配置下拉框里的 Zone；如果要管理多个 Zone，可以选择这些特定 Zone，或临时选择该账户的所有区域。',
      '- 不需要授予 `编辑`、`DNS 写入`、`Workers 脚本`、`Workers 路由`、`D1` 等权限。',
      '- 这个 token 不是部署 token，不要复用 `CLOUDFLARE_API_TOKEN`。',
    ].join('\n'),
  },
  GITHUB_REPOSITORY: {
    purpose: '指定第一阶段固定触发的当前仓库路径。',
    impact: '缺少后，如果也没有配置 GITHUB_OWNER 和 GITHUB_REPO，后台无法定位 deploy-project.yml 所在仓库。',
    source: '填写当前仓库路径，例如 `qqqasdwx/cfworker-scripts`。',
  },
  GITHUB_OWNER: {
    purpose: '可选。未设置 GITHUB_REPOSITORY 时，用它指定当前仓库 owner。',
    impact: '缺少后，如果也没有 GITHUB_REPOSITORY，后台无法定位 deploy-project.yml 所在仓库。',
    source: '填写当前仓库路径中的 owner 部分，例如 `owner/repo` 的 `owner`。',
  },
  GITHUB_REPO: {
    purpose: '可选。未设置 GITHUB_REPOSITORY 时，用它指定当前仓库名。',
    impact: '缺少后，如果也没有 GITHUB_REPOSITORY，后台无法定位 deploy-project.yml 所在仓库。',
    source: '填写当前仓库路径中的 repo 部分，例如 `owner/repo` 的 `repo`。',
  },
  GITHUB_WORKFLOW_FILE: {
    purpose: '可选。指定当前仓库里要触发的 GitHub Actions workflow 文件。',
    impact: '缺少后默认使用 `deploy-project.yml`。',
    source: '通常不需要配置。只有 workflow 文件改名时才填写。',
  },
  GITHUB_DISPATCH_TOKEN: {
    purpose: '调用当前仓库 GitHub `workflow_dispatch` API 的 token。',
    impact: '缺少后，部署请求会被标记为 blocked，不会真正启动 GitHub Actions。',
    source: '从 GitHub 创建能触发本仓库 Actions 的 token，保存为 Worker Secret，不要作为明文变量。',
  },
  DEPLOY_CALLBACK_TOKEN: {
    purpose: 'deploy-project.yml 完成后回写部署最终状态时使用的共享回调 token。',
    impact: '缺少后，后台仍可通过 GitHub run 查询状态，但 workflow 不能主动回写 succeeded/failed。',
    source: '在 Worker Secret 和 GitHub Actions Secret 中配置相同值，不要通过 workflow_dispatch inputs 传递。',
  },
  GITHUB_REF: {
    purpose: '指定 workflow_dispatch 使用的分支或 tag。',
    impact: '不配置时默认使用 `master`；如果实际部署分支不是 `master`，需要显式配置。',
    source: '填写 GitHub 分支名或 tag，配置为 Worker 文本变量。',
  },
};

type EnvironmentDetailCopy = {
  title: string;
  markdown: string;
};

const environmentDetails: Record<EnvironmentGroupKey, EnvironmentDetailCopy> = {
  'admin-access': {
    title: '管理入口保护',
    markdown: [
      '## 作用',
      '',
      '确保管理后台只从指定管理域名访问，并校验每个请求都来自正确的 Cloudflare Access 应用。',
      '',
      '## 影响',
      '',
      '- `ADMIN_HOST` 缺失时，后台无法限制入口域名。',
      '- `ACCESS_TEAM_DOMAIN` 或 `ACCESS_AUD` 缺失时，Worker 无法校验 Access JWT。',
      '- 这些项未完成时，管理后台会拒绝访问或显示 Access 配置说明。',
      '',
      '## 配置位置',
      '',
      '由 preview/production 部署脚本写入对应 Worker 变量。Access 应用和策略在 Cloudflare Zero Trust 中维护。',
      '',
      '## 变量',
      '',
      '- `ADMIN_HOST`: 当前环境的管理后台域名。',
      '- `ACCESS_TEAM_DOMAIN`: Zero Trust team domain，例如 `your-team.cloudflareaccess.com`。',
      '- `ACCESS_AUD`: Access application audience。',
    ].join('\n'),
  },
  'runtime-data': {
    title: '运行时数据',
    markdown: [
      '## 作用',
      '',
      '保存项目启用状态、部署目标和部署历史。',
      '',
      '## 影响',
      '',
      '- 缺少 `DB` 绑定时，项目配置不能保存。',
      '- 部署历史和部署状态无法写入。',
      '',
      '## 配置位置',
      '',
      'preview 和 production 使用不同 D1。部署脚本会通过 Wrangler 创建并绑定，绑定名必须是 `DB`。',
      '',
      '## 绑定',
      '',
      '- `DB`: D1 数据库绑定。',
    ].join('\n'),
  },
  'cloudflare-read': {
    title: 'Cloudflare 项目管理',
    markdown: [
      '## 作用',
      '',
      '让项目编辑弹窗读取 Cloudflare 账号和 Zone，并支持刷新项目 runtime、停止/恢复 Worker route、开启/关闭项目级 Access。',
      '',
      '## 影响',
      '',
      '- 缺少 `CF_READ_TOKEN` 时，账号和 Zone 下拉不可用。',
      '- 缺少 `CF_MANAGE_TOKEN` 时，真实状态刷新、入口启停和项目级 Access 操作不可用。',
      '- 缺少 `ACCESS_ADMIN_EMAILS` 时，项目级 Access 不能生成 allow policy。',
      '',
      '## 配置位置',
      '',
      '在 preview/production 对应 Worker 的 Secrets 中配置。',
      '',
      '## 权限',
      '',
      'Cloudflare API Token 使用自定义 token，最小权限只需要两项：',
      '',
      '- `账户 -> 账户设置 -> 读取`，英文是 `Account -> Account Settings -> Read`。用于调用 `GET /client/v4/accounts`，列出账号。',
      '- `区域 -> 区域（Zone） -> 读取`，英文是 `Zone -> Zone -> Read`。用于调用 `GET /client/v4/zones?account.id=...`，列出 Zone。',
      '',
      '## 资源范围',
      '',
      '- 账户资源：选择当前管理后台所在的 Cloudflare 账户。',
      '- 区域资源：选择项目配置下拉框需要显示的 Zone。多个 Zone 可以逐个选择；只是调试时也可以临时选择该账户的所有区域。',
      '- 客户端 IP 地址筛选：保持空白，除非部署和访问 Worker 的出口公网 IP 固定。',
      '',
      '## 不需要的权限',
      '',
      '- 不需要 `编辑` 权限。',
      '- 不需要 `DNS 写入`、`Workers 脚本`、`Workers 路由`、`D1` 权限。',
      '- 不要复用部署用的 `CLOUDFLARE_API_TOKEN`，应单独创建一个只读 token。',
      '',
      '## 变量',
      '',
      '- `CF_READ_TOKEN`: Cloudflare 只读 API token，应保存为 Secret。',
      '- `CF_MANAGE_TOKEN`: Cloudflare 项目管理 API token，应保存为 Secret。',
      '- `ACCESS_ADMIN_EMAILS`: 项目级 Access 默认 allowlist。',
    ].join('\n'),
  },
  'project-dispatch': {
    title: '项目部署触发',
    markdown: [
      '## 作用',
      '',
      '让管理后台调用 GitHub `workflow_dispatch`，固定触发本仓库 `.github/workflows/deploy-project.yml`。',
      '',
      '## 影响',
      '',
      '- 缺少仓库变量或 `GITHUB_DISPATCH_TOKEN` 时，点击部署会创建 `blocked` 记录。',
      '- GitHub Actions 不会被真正触发。',
      '- 本仓库没有对应 workflow，或 token 无权触发时，GitHub API 会返回失败。',
      '',
      '## 仓库模式',
      '',
      '- 第一阶段只支持同仓库：管理后台、`projects/*/project.json`、项目代码和 `deploy-project.yml` 都在这个仓库里。',
      '- 多仓库、外部仓库和多 token 接入暂缓到第二阶段。',
      '',
      '## 配置位置',
      '',
      '- 当前仓库路径放在 preview/production Worker 文本变量 `GITHUB_REPOSITORY` 中。',
      '- `GITHUB_DISPATCH_TOKEN` 放在对应 Worker Secret 中。',
      '',
      '## 调用目标',
      '',
      '`POST /repos/{owner}/{repo}/actions/workflows/deploy-project.yml/dispatches`',
      '',
      '## 变量',
      '',
      '- `GITHUB_REPOSITORY`: 当前仓库路径，例如 `qqqasdwx/cfworker-scripts`。',
      '- `GITHUB_OWNER` / `GITHUB_REPO`: 可选，未设置 `GITHUB_REPOSITORY` 时使用。',
      '- `GITHUB_WORKFLOW_FILE`: 可选，默认 `deploy-project.yml`。',
      '- `GITHUB_DISPATCH_TOKEN`: 可触发本仓库 Actions 的 token，应保存为 Secret。',
      '- `DEPLOY_CALLBACK_TOKEN`: Worker 和 GitHub Actions 共用的回调 Secret。',
    ].join('\n'),
  },
  optional: {
    title: '可选行为',
    markdown: [
      '## 作用',
      '',
      '调整部署 workflow 的默认行为。',
      '',
      '## 影响',
      '',
      '- 不配置不会阻塞核心功能。',
      '- `GITHUB_REF` 未设置时，后端默认使用 `master`。',
      '- 如果实际部署分支不是 `master`，需要显式配置。',
      '',
      '## 配置位置',
      '',
      '在 preview/production 对应 Worker 的文本变量中配置。',
      '',
      '## 变量',
      '',
      '- `GITHUB_REF`: GitHub Actions 使用的分支或 tag。',
    ].join('\n'),
  },
};

function getEnvironmentDetails(group: ConfigGroup | null) {
  const groupId = group?.id;
  if (!groupId || !isEnvironmentGroupKey(groupId)) {
    return null;
  }
  return environmentDetails[groupId];
}

function isEnvironmentGroupKey(value: string): value is EnvironmentGroupKey {
  return value in environmentDetails;
}

type EnvironmentGroupStatus = 'ready' | 'blocked' | 'optional' | 'unknown';

function getEnvironmentGroup(setup: SetupStatus | undefined, section: EnvironmentSectionKey) {
  if (section === 'overview') {
    return undefined;
  }
  return setup?.groups.find((group) => group.id === section);
}

function getEnvironmentRoute(setup: SetupStatus | undefined) {
  if (!setup) {
    return [];
  }

  const groups = environmentNavigation
    .filter((item): item is (typeof environmentNavigation)[number] & { id: EnvironmentGroupKey } => item.id !== 'overview')
    .map((item) => ({
      item,
      group: setup.groups.find((group) => group.id === item.id),
    }))
    .filter((entry): entry is {
      item: (typeof environmentNavigation)[number] & { id: EnvironmentGroupKey };
      group: ConfigGroup;
    } => Boolean(entry.group));

  return [...groups].sort((left, right) => {
    const leftRank = getGroupSortRank(left.group);
    const rightRank = getGroupSortRank(right.group);
    return leftRank - rightRank;
  });
}

function getGroupSortRank(group: ConfigGroup) {
  const status = getGroupStatus(group);
  if (status === 'blocked') {
    return 0;
  }
  if (status === 'ready') {
    return 1;
  }
  if (status === 'optional') {
    return 2;
  }
  return 3;
}

function getGroupStatus(group: ConfigGroup | undefined): EnvironmentGroupStatus {
  if (!group) {
    return 'unknown';
  }
  const detectable = group.items.filter((item) => item.configured !== null);
  const missing = detectable.some((item) => item.configured === false);

  if (group.optional) {
    return missing ? 'optional' : 'ready';
  }
  if (!detectable.length) {
    return 'unknown';
  }
  return missing ? 'blocked' : 'ready';
}

function GroupStatusBadge({ group }: { group?: ConfigGroup }) {
  const status = getGroupStatus(group);
  if (status === 'ready') {
    return <Badge variant="secondary">已可用</Badge>;
  }
  if (status === 'blocked') {
    return <Badge variant="destructive">阻塞</Badge>;
  }
  if (status === 'optional') {
    return <Badge variant="muted">可选</Badge>;
  }
  return <Badge variant="outline">未知</Badge>;
}

function GroupStatusDot({ group }: { group?: ConfigGroup }) {
  const status = getGroupStatus(group);
  const className =
    status === 'ready'
      ? 'bg-secondary'
      : status === 'blocked'
        ? 'bg-destructive'
        : status === 'optional'
          ? 'bg-warning'
          : 'bg-muted-foreground';

  return <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', className)} />;
}

function getStatusMessage(group: ConfigGroup, status: EnvironmentGroupStatus) {
  if (status === 'ready') {
    return group.optional ? '这个可选项已经配置。' : '这个子项当前可用，不需要优先处理。';
  }
  if (status === 'optional') {
    return '这个子项不阻塞后台使用；只有需要对应体验或行为时再配置。';
  }
  if (status === 'blocked') {
    const missing = group.items.filter((item) => item.configured === false).map((item) => item.name);
    return missing.length
      ? `当前缺少 ${missing.join(', ')}。先补齐这些变量或绑定，再重新部署或刷新检测结果。`
      : '当前子项还没有通过检测。';
  }
  return '当前检测结果不足，刷新后再确认。';
}

type Capability = {
  id: string;
  title: string;
  status: 'ready' | 'blocked' | 'optional';
  description: string;
  action: string;
};

type EnvironmentSummary = {
  headline: string;
  blockingCount: number;
  nextActions: string[];
  capabilities: Capability[];
};

function buildEnvironmentSummary(setup?: SetupStatus): EnvironmentSummary {
  if (!setup) {
    return {
      headline: '还没有拿到环境检测结果。',
      blockingCount: 1,
      nextActions: ['刷新页面，确认 /api/bootstrap 能正常返回。'],
      capabilities: [],
    };
  }

  const capabilities: Capability[] = [
    {
      id: 'access',
      title: '管理入口保护',
      status: setup.adminHost && setup.accessConfigured ? 'ready' : 'blocked',
      description: '限制后台只能从 Cloudflare Access 保护的管理域名访问。',
      action:
        setup.adminHost && setup.accessConfigured
          ? 'Access 域名、issuer 和 audience 已配置。'
          : '重新运行 preview/production 部署脚本，让它注入 ADMIN_HOST、ACCESS_TEAM_DOMAIN 和 ACCESS_AUD。',
    },
    {
      id: 'data',
      title: '运行时数据',
      status: setup.dbConfigured ? 'ready' : 'blocked',
      description: '保存项目配置和部署历史，缺失时后台无法写入状态。',
      action: setup.dbConfigured ? 'D1 binding DB 已绑定。' : '检查 wrangler.toml 的 D1 binding，并重新执行部署或 migration。',
    },
    {
      id: 'cloudflare-read',
      title: 'Cloudflare 项目管理',
      status: setup.cloudflareReadConfigured && setup.cloudflareManageConfigured ? 'ready' : 'blocked',
      description: '用于列账号/Zone、刷新 runtime、启停 route 和切换项目级 Access。',
      action:
        setup.cloudflareReadConfigured && setup.cloudflareManageConfigured
          ? 'CF_READ_TOKEN 和 CF_MANAGE_TOKEN 已配置。'
          : '配置 CF_READ_TOKEN 和 CF_MANAGE_TOKEN；项目级 Access 还需要 ACCESS_ADMIN_EMAILS。',
    },
    {
      id: 'github',
      title: '项目部署触发',
      status: setup.githubDispatchConfigured && setup.deploymentCallbackConfigured ? 'ready' : 'blocked',
      description: '调用本仓库 deploy-project.yml，并让 workflow 回写最终状态。',
      action:
        setup.githubDispatchConfigured && setup.deploymentCallbackConfigured
          ? '本仓库 dispatch 和部署回调密钥已配置。'
          : '配置 GITHUB_REPOSITORY、GITHUB_DISPATCH_TOKEN 和 DEPLOY_CALLBACK_TOKEN；GitHub Actions Secret 也要配置同名 DEPLOY_CALLBACK_TOKEN。',
    },
  ];

  const blocking = capabilities.filter((capability) => capability.status === 'blocked');
  const nextActions = blocking.map((capability) => capability.action);
  const optional = capabilities.filter((capability) => capability.status === 'optional');
  if (!blocking.length && optional.length) {
    nextActions.push(optional[0].action);
  }

  return {
    headline: blocking.length
      ? '核心功能还没完全可用。先处理下面的阻塞项，再看变量明细。'
      : setup.allConfigured
        ? '运行时配置已完整，后台核心功能可用。'
        : '核心功能可用，剩余项是增强体验或可选配置。',
    blockingCount: blocking.length,
    nextActions,
    capabilities,
  };
}

function ConfigBadge({ configured }: { configured: boolean | null }) {
  if (configured === null) {
    return <Badge variant="muted">不可检测</Badge>;
  }
  return <Badge variant={configured ? 'default' : 'destructive'}>{configured ? '已配置' : '未配置'}</Badge>;
}

function DeploymentsPage({
  deployments,
  actionKey,
  onSync,
}: {
  deployments: DeploymentRow[];
  actionKey: string | null;
  onSync: (deployment: DeploymentRow) => void;
}) {
  return (
    <Card>
      <CardHeader className="border-b border-border">
        <CardTitle>部署历史</CardTitle>
        <CardDescription>显示 D1 中最近 50 条部署记录。</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 pt-5">
        {deployments.length ? (
          deployments.map((deployment) => (
            <article key={deployment.id} className="rounded-lg border border-border bg-card p-4 shadow-sm">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{deployment.project_id}</strong>
                    <DeploymentBadge status={deployment.status} />
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{deployment.hostname || '未指定域名'}</p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {deployment.github_run_url ? (
                    <Button type="button" size="sm" variant="outline" asChild>
                      <a href={deployment.github_run_url} target="_blank" rel="noreferrer">
                        <ExternalLink className="h-4 w-4" />
                        Actions
                      </a>
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={actionKey === `deployment:${deployment.id}`}
                    onClick={() => onSync(deployment)}
                  >
                    {actionKey === `deployment:${deployment.id}` ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4" />
                    )}
                    同步
                  </Button>
                  <span className="text-xs text-muted-foreground">{formatDate(deployment.created_at)}</span>
                </div>
              </div>
              {deployment.message ? (
                <p className="mt-3 rounded-md bg-surface px-3 py-2 text-sm leading-6 text-muted-foreground">
                  {deployment.message}
                </p>
              ) : null}
              {deployment.completed_at ? (
                <div className="mt-2 text-xs text-muted-foreground">完成：{formatDate(deployment.completed_at)}</div>
              ) : null}
            </article>
          ))
        ) : (
          <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            还没有部署记录
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function SettingsPage({
  userEmail,
  setup,
  accountsError,
}: {
  userEmail: string;
  setup?: SetupStatus;
  accountsError: string;
}) {
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>当前会话</CardTitle>
          <CardDescription>身份来自 Cloudflare Access JWT。</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 pt-5">
          <div className="grid gap-1 rounded-lg border border-border bg-surface p-3">
            <span className="text-xs text-muted-foreground">用户邮箱</span>
            <code className="break-all text-sm">{userEmail || '未知'}</code>
          </div>
          <div className="grid gap-1 rounded-lg border border-border bg-surface p-3">
            <span className="text-xs text-muted-foreground">Access 配置</span>
            <span className="text-sm">{setup?.accessConfigured ? '已配置' : '未完成'}</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>运行时说明</CardTitle>
          <CardDescription>这些值不在管理页里直接写入，部署后到 Cloudflare Dashboard 配置。</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 pt-5 text-sm leading-6 text-muted-foreground">
          <p>`CF_READ_TOKEN` 控制账号和 Zone 下拉框。当前状态：{accountsError ? '未配置或不可用' : '可用'}。</p>
          <p>`CF_MANAGE_TOKEN` 控制状态刷新、入口启停和项目级 Access。未配置时这些真实 Cloudflare 操作会失败。</p>
          <p>`GITHUB_REPOSITORY`、`GITHUB_DISPATCH_TOKEN` 和 `DEPLOY_CALLBACK_TOKEN` 控制部署触发与 workflow 回写。</p>
        </CardContent>
      </Card>
    </div>
  );
}

function DeploymentBadge({ status, empty = false }: { status: DeploymentRow['status']; empty?: boolean }) {
  if (empty) {
    return <Badge variant="outline">无部署</Badge>;
  }
  if (status === 'succeeded') {
    return <Badge variant="secondary">succeeded</Badge>;
  }
  if (status === 'failed' || status === 'blocked') {
    return <Badge variant="destructive">{status}</Badge>;
  }
  if (status === 'running') {
    return <Badge variant="default">running</Badge>;
  }
  return <Badge>{status}</Badge>;
}

function ProjectDialog({
  open,
  onOpenChange,
  project,
  form,
  accounts,
  zones,
  accountsError,
  saving,
  setup,
  onChange,
  onAccountChange,
  onZoneChange,
  onSubmit,
  actionKey,
  onAction,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectView | null;
  form: ProjectSettingsInput;
  accounts: CloudflareAccount[];
  zones: CloudflareZone[];
  accountsError: string;
  saving: 'save' | 'deploy' | null;
  setup?: SetupStatus;
  onChange: (patch: Partial<ProjectSettingsInput>) => void;
  onAccountChange: (accountId: string) => void;
  onZoneChange: (zoneId: string) => void;
  onSubmit: (action: 'save' | 'deploy') => Promise<void>;
  actionKey: string | null;
  onAction: (
    project: ProjectView,
    action: 'refresh' | 'enable' | 'disable' | 'stop' | 'restore' | 'access-on' | 'access-off',
  ) => void;
}) {
  const deploymentBlockedReason = getDeploymentBlockedReason(project, form, setup);
  const actionLoading = (action: string) => Boolean(project && actionKey === `${project.id}:${action}`);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>{project ? project.name : '项目配置'}</DialogTitle>
          <DialogDescription>
            {project ? `${project.id} / ${project.targetName}` : '配置项目启用状态和部署目标。'}
          </DialogDescription>
        </DialogHeader>

        <form
          className="grid gap-5"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            void onSubmit('save');
          }}
        >
          {project ? (
            <section className="grid gap-3 rounded-lg border border-border bg-background/45 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="font-semibold">基础信息</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{project.description}</p>
                </div>
                <ProjectStatusSummary project={project} />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <InfoTile label="来源目录" value={project.source.directory} />
                <InfoTile label="构建命令" value={project.build.command || '无'} />
                <InfoTile label="部署运行时" value={`${project.deploy.runtime} / ${project.deploy.entrypoint}`} />
              </div>
            </section>
          ) : null}

          <section className="grid gap-4 rounded-lg border border-border bg-background/45 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold">业务启用</h3>
                <p className="mt-1 text-sm text-muted-foreground">停用后无法触发新的部署任务，不会删除线上资源。</p>
              </div>
              <Switch
                checked={form.enabled}
                onChange={(event) => onChange({ enabled: event.currentTarget.checked })}
                aria-label="启用项目"
              />
            </div>
            {project ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(saving) || actionLoading(project.enabled ? 'disable' : 'enable')}
                  onClick={() => onAction(project, project.enabled ? 'disable' : 'enable')}
                >
                  {actionLoading(project.enabled ? 'disable' : 'enable') ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : project.enabled ? (
                    <PauseCircle className="h-4 w-4" />
                  ) : (
                    <PlayCircle className="h-4 w-4" />
                  )}
                  {project.enabled ? '停用项目' : '启用项目'}
                </Button>
              </div>
            ) : null}
          </section>

          <section className="grid gap-4 rounded-lg border border-border bg-background/45 p-4">
            <div>
              <h3 className="font-semibold">部署目标</h3>
              <p className="mt-1 text-sm text-muted-foreground">第一阶段 Worker route 使用最终域名加 `/*` 绑定。</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Label>
                账号
                <Select
                  value={form.accountId}
                  disabled={Boolean(accountsError)}
                  onChange={(event) => onAccountChange(event.currentTarget.value)}
                >
                  <option value="">{accountsError ? 'CF_READ_TOKEN 未配置' : '稍后配置'}</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </Select>
              </Label>

              <Label>
                Zone
                <Select
                  value={form.zoneId}
                  disabled={!form.accountId || Boolean(accountsError)}
                  onChange={(event) => onZoneChange(event.currentTarget.value)}
                >
                  <option value="">选择 Zone</option>
                  {zones.map((zone) => (
                    <option key={zone.id} value={zone.id}>
                      {zone.name}
                    </option>
                  ))}
                </Select>
              </Label>
            </div>

            <Label>
              域名前缀
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center">
                <Input
                  value={form.hostnamePrefix}
                  placeholder="tools"
                  onChange={(event) => onChange({ hostnamePrefix: event.currentTarget.value.trim().toLowerCase() })}
                />
                <span className="hidden text-center text-muted-foreground sm:block">.</span>
                <Input value={form.zoneName || '选择 Zone 后自动填充'} readOnly className="text-muted-foreground" />
              </div>
            </Label>

            <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-muted-foreground">
              最终域名：<span className="text-foreground">{form.hostname || '未配置'}</span>
            </div>
          </section>

          {project ? (
            <section className="grid gap-4 rounded-lg border border-border bg-background/45 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="font-semibold">运行状态</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {project.lastStatusCheckedAt ? `最近刷新：${formatDate(project.lastStatusCheckedAt)}` : '还没有刷新过线上状态。'}
                  </p>
                </div>
                <RuntimeStatusBadge status={project.runtimeStatus} />
              </div>
              {project.runtimeState?.last_error ? (
                <div className="rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-sm leading-6 text-destructive">
                  {project.runtimeState.last_error}
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(saving) || actionLoading('refresh')}
                  onClick={() => onAction(project, 'refresh')}
                >
                  {actionLoading('refresh') ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  刷新状态
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(saving) || project.runtimeStatus === 'stopped' || actionLoading('stop')}
                  onClick={() => onAction(project, 'stop')}
                >
                  {actionLoading('stop') ? <Loader2 className="h-4 w-4 animate-spin" /> : <PauseCircle className="h-4 w-4" />}
                  停止入口
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(saving) || actionLoading('restore')}
                  onClick={() => onAction(project, 'restore')}
                >
                  {actionLoading('restore') ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4" />}
                  恢复入口
                </Button>
              </div>
            </section>
          ) : null}

          <section className="grid gap-4 rounded-lg border border-border bg-background/45 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold">项目级 Access</h3>
                <p className="mt-1 text-sm text-muted-foreground">这里显示真实 Cloudflare Access 状态，只能通过下方按钮开启或关闭。</p>
              </div>
              <AccessStatusBadge enabled={project?.accessEnabled ?? form.accessEnabled} />
            </div>
            {project ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(saving) || actionLoading(project.accessEnabled ? 'access-off' : 'access-on')}
                  onClick={() => onAction(project, project.accessEnabled ? 'access-off' : 'access-on')}
                >
                  {actionLoading(project.accessEnabled ? 'access-off' : 'access-on') ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : project.accessEnabled ? (
                    <ShieldOff className="h-4 w-4" />
                  ) : (
                    <ShieldPlus className="h-4 w-4" />
                  )}
                  {project.accessEnabled ? '关闭 Access' : '开启 Access'}
                </Button>
              </div>
            ) : null}
          </section>

          {project?.latestDeployment ? (
            <section className="grid gap-3 rounded-lg border border-border bg-background/45 p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="font-semibold">最近部署</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{project.latestDeployment.message || '没有附加消息'}</p>
                </div>
                <DeploymentBadge status={project.latestDeployment.status} />
              </div>
              {project.latestDeployment.github_run_url ? (
                <Button type="button" size="sm" variant="outline" asChild>
                  <a href={project.latestDeployment.github_run_url} target="_blank" rel="noreferrer">
                    <ExternalLink className="h-4 w-4" />
                    打开 GitHub run
                  </a>
                </Button>
              ) : null}
            </section>
          ) : null}

          {accountsError ? (
            <div className="rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-sm leading-6 text-destructive">
              {accountsError}
            </div>
          ) : null}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" variant="outline" disabled={Boolean(saving)}>
              {saving === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              保存配置
            </Button>
            <Button
              type="button"
              disabled={Boolean(saving) || Boolean(deploymentBlockedReason)}
              title={deploymentBlockedReason || undefined}
              onClick={() => void onSubmit('deploy')}
            >
              {saving === 'deploy' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
              触发 Actions
            </Button>
          </div>
          {deploymentBlockedReason ? (
            <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning-foreground">
              {deploymentBlockedReason}
            </div>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}

function InfoTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 rounded-md border border-border bg-surface p-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <code className="break-all text-xs text-foreground">{value}</code>
    </div>
  );
}

function getDeploymentBlockedReason(project: ProjectView | null, form: ProjectSettingsInput, setup?: SetupStatus): string {
  if (!project) {
    return '';
  }
  if (!setup?.githubDispatchConfigured) {
    return 'GitHub Actions 触发配置未完成，不能触发部署。';
  }
  if (!setup.deploymentCallbackConfigured) {
    return '部署回调密钥未配置，workflow 无法回写最终状态。';
  }
  if (!form.enabled) {
    return '项目已停用，不能触发新部署。';
  }
  if (!form.accountId || !form.zoneId || !form.hostname) {
    return '缺少目标账号、Zone 或域名，不能触发部署。';
  }
  if (project.deploy.runtime !== 'worker') {
    return `第一阶段不支持 ${project.deploy.runtime} 部署。`;
  }
  return '';
}

function deriveHostnamePrefix(hostname: string, zoneName: string) {
  const host = hostname.toLowerCase();
  const zone = zoneName.toLowerCase();
  if (host && zone && host.endsWith(`.${zone}`)) {
    return host.slice(0, -(zone.length + 1));
  }
  return '';
}
