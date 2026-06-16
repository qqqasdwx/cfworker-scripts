import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Copy,
  ExternalLink,
  History,
  Loader2,
  Moon,
  RefreshCw,
  Rocket,
  Save,
  Settings,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  createDeployment,
  listAccounts,
  listZones,
  loadBootstrap,
  saveProjectSettings,
} from './lib/api';
import { formatDate, toHttpsUrl } from './lib/utils';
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
  accountId: '',
  zoneId: '',
  zoneName: '',
  hostnamePrefix: '',
  hostname: '',
};

export function App() {
  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [accounts, setAccounts] = useState<CloudflareAccount[]>([]);
  const [zones, setZones] = useState<CloudflareZone[]>([]);
  const [accountsError, setAccountsError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState<'save' | 'deploy' | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [form, setForm] = useState<ProjectSettingsInput>(emptyForm);
  const [envOpen, setEnvOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document === 'undefined') {
      return 'dark';
    }
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  });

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

  return (
    <main className="mx-auto grid min-h-screen w-full max-w-7xl content-start gap-5 px-4 py-5 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="gap-1">
              <ShieldCheck className="h-3.5 w-3.5" />
              Cloudflare Access
            </Badge>
            <Badge variant={setup?.allConfigured ? 'default' : 'destructive'}>
              环境 {setup ? `${setup.configured}/${setup.total}` : '未知'}
            </Badge>
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-normal text-foreground">项目管理</h1>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              管理项目启用状态、部署目标和 GitHub Actions 触发记录。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>当前用户</span>
            <code className="rounded-md bg-muted px-2 py-1 text-foreground">{bootstrap?.user.email}</code>
          </div>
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
          <Button type="button" variant="outline" onClick={() => setEnvOpen(true)}>
            <Settings className="h-4 w-4" />
            环境状态
          </Button>
          <Button type="button" variant="outline" onClick={() => setHistoryOpen(true)}>
            <History className="h-4 w-4" />
            最近部署
          </Button>
          <Button type="button" onClick={() => void load(true)} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            刷新
          </Button>
        </div>
      </header>

      <section className="grid gap-4 md:grid-cols-3">
        <MetricCard
          label="项目"
          value={String(projects.length)}
          description={`${projects.filter((project) => project.enabled).length} 个已启用`}
        />
        <MetricCard
          label="部署记录"
          value={String(deployments.length)}
          description="最近 50 条记录"
        />
        <MetricCard
          label="部署触发"
          value={setup?.githubDispatchConfigured ? '已配置' : '未完成'}
          description="GitHub workflow_dispatch"
          tone={setup?.githubDispatchConfigured ? 'good' : 'bad'}
        />
      </section>

      <Card className="overflow-hidden">
        <CardHeader className="flex flex-col gap-3 border-b border-border sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>项目列表</CardTitle>
            <CardDescription>项目元信息来自 `projects/*/project.json`，运行时配置保存在 D1。</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="hidden overflow-x-auto md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-56">项目</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead className="min-w-64">目标</TableHead>
                  <TableHead>类型</TableHead>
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
                        <Badge variant={project.enabled ? 'default' : 'destructive'}>
                          {project.enabled ? '启用' : '停用'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <ProjectTarget project={project} />
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{project.type}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button type="button" size="sm" variant="outline" onClick={() => openProject(project)}>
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
                    <Badge variant={project.enabled ? 'default' : 'destructive'}>
                      {project.enabled ? '启用' : '停用'}
                    </Badge>
                  </div>
                  <div className="grid gap-2 rounded-md bg-muted/30 p-3">
                    <span className="text-xs text-muted-foreground">目标</span>
                    <ProjectTarget project={project} />
                  </div>
                  <div className="flex items-center justify-between">
                    <Badge variant="outline">{project.type}</Badge>
                    <Button type="button" size="sm" variant="outline" onClick={() => openProject(project)}>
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
        </CardContent>
      </Card>

      <EnvironmentDialog setup={setup} open={envOpen} onOpenChange={setEnvOpen} onCopy={copy} />
      <DeploymentHistory open={historyOpen} onOpenChange={setHistoryOpen} deployments={deployments} />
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
        onChange={setFormValue}
        onAccountChange={handleAccountChange}
        onZoneChange={handleZoneChange}
        onSubmit={submitProject}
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

function EnvironmentDialog({
  setup,
  open,
  onOpenChange,
  onCopy,
}: {
  setup?: SetupStatus;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCopy: (value: string) => void;
}) {
  const summary = buildEnvironmentSummary(setup);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl">
        <DialogHeader>
          <DialogTitle>环境状态</DialogTitle>
          <DialogDescription>
            先看能力是否可用和下一步。变量明细放在下方，只有排障或配置时需要展开查看。
          </DialogDescription>
        </DialogHeader>

        <div
          className={
            summary.blockingCount
              ? 'grid gap-4 rounded-lg border border-destructive/35 bg-destructive/10 p-4 lg:grid-cols-[1fr_2fr]'
              : 'grid gap-4 rounded-lg border border-secondary/35 bg-secondary/10 p-4 lg:grid-cols-[1fr_2fr]'
          }
        >
          <div className="grid content-start gap-2">
            <Badge variant={summary.blockingCount ? 'destructive' : 'default'} className="w-fit">
              {summary.blockingCount ? `${summary.blockingCount} 个阻塞项` : '核心链路可用'}
            </Badge>
            <div className="text-4xl font-semibold tracking-normal">{setup ? `${setup.configured}/${setup.total}` : '未知'}</div>
            <p className="text-sm leading-6 text-muted-foreground">{summary.headline}</p>
          </div>

          <div className="grid gap-2">
            <div className="text-sm font-semibold">下一步</div>
            {summary.nextActions.length ? (
              <ol className="grid gap-2">
                {summary.nextActions.map((action, index) => (
                  <li key={action} className="flex gap-3 rounded-md border border-border bg-card px-3 py-2 text-sm leading-6 shadow-sm">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">
                      {index + 1}
                    </span>
                    <span>{action}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="rounded-md border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
                当前没有必须处理的环境配置。
              </div>
            )}
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {summary.capabilities.map((capability) => (
            <CapabilityCard key={capability.id} capability={capability} />
          ))}
        </div>

        <div className="grid gap-3">
          <div>
            <h3 className="text-sm font-semibold">变量明细</h3>
            <p className="mt-1 text-sm text-muted-foreground">用于排障和复制变量名；优先按上面的下一步处理。</p>
          </div>
          {(setup?.groups ?? []).map((group) => (
            <ConfigGroupCard key={group.id ?? group.title} group={group} onCopy={onCopy} />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Capability = {
  id: string;
  title: string;
  status: 'ready' | 'blocked' | 'optional';
  description: string;
  action: string;
};

function CapabilityCard({ capability }: { capability: Capability }) {
  const ready = capability.status === 'ready';
  const optional = capability.status === 'optional';
  const toneClass = ready
    ? 'border-l-secondary'
    : optional
      ? 'border-l-warning'
      : 'border-l-destructive';

  return (
    <section className={`rounded-lg border border-l-4 border-border bg-card p-4 shadow-sm ${toneClass}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="grid gap-1">
          <h3 className="font-semibold">{capability.title}</h3>
          <p className="text-sm leading-6 text-muted-foreground">{capability.description}</p>
        </div>
        <Badge variant={ready ? 'secondary' : optional ? 'muted' : 'destructive'}>
          {ready ? '可用' : optional ? '可选' : '阻塞'}
        </Badge>
      </div>
      <div className="mt-3 rounded-md bg-surface px-3 py-2 text-sm leading-6 text-muted-foreground">
        {capability.action}
      </div>
    </section>
  );
}

function ConfigGroupCard({ group, onCopy }: { group: ConfigGroup; onCopy: (value: string) => void }) {
  const detectable = group.items.filter((item) => item.configured !== null).length;
  const checked = group.items.filter((item) => item.configured === true).length;

  return (
    <details className="rounded-lg border border-border bg-card p-4 shadow-sm">
      <summary className="flex cursor-pointer list-none flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-semibold">{group.title}</h4>
            {group.optional ? <Badge variant="muted">可选</Badge> : null}
          </div>
          <p className="text-sm leading-6 text-muted-foreground">{group.description}</p>
        </div>
        <Badge variant={detectable && checked === detectable ? 'default' : 'destructive'}>
          {detectable ? `${checked}/${detectable}` : '不可检测'}
        </Badge>
      </summary>
      <div className="mt-4">
        <div className="rounded-md border border-border bg-background/60 px-3 py-2 text-xs text-muted-foreground">
          {group.configureAt}
        </div>
        <div className="mt-4 grid gap-3">
          {group.items.map((item) => (
            <article key={item.name} className="grid gap-3 rounded-md border border-border bg-background/45 p-3 sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="grid gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded-md bg-muted px-2 py-1 text-xs">{item.name}</code>
                  <ConfigBadge configured={item.configured} />
                </div>
                <p className="text-sm leading-6 text-muted-foreground">{item.reason}</p>
                <small className="text-xs text-muted-foreground">
                  {item.location} / {item.type}
                </small>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => void onCopy(item.name)}>
                <Copy className="h-4 w-4" />
                复制
              </Button>
            </article>
          ))}
        </div>
      </div>
    </details>
  );
}

function buildEnvironmentSummary(setup?: SetupStatus): {
  headline: string;
  blockingCount: number;
  nextActions: string[];
  capabilities: Capability[];
} {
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
      title: '账号与 Zone 下拉',
      status: setup.cloudflareReadConfigured ? 'ready' : 'optional',
      description: '用于在项目配置弹窗里列出 Cloudflare 账号和 Zone。',
      action: setup.cloudflareReadConfigured ? 'CF_READ_TOKEN 已配置。' : '可选：给 Worker Secret 添加 CF_READ_TOKEN，否则需要手动保留现有账号和 Zone 配置。',
    },
    {
      id: 'github',
      title: '项目部署触发',
      status: setup.githubDispatchConfigured ? 'ready' : 'blocked',
      description: '点击“触发 Actions”时调用 GitHub workflow_dispatch。',
      action:
        setup.githubDispatchConfigured
          ? 'GitHub dispatch 变量和密钥已配置。'
          : '配置 GITHUB_OWNER、GITHUB_REPO、GITHUB_WORKFLOW_FILE 和 GITHUB_DISPATCH_TOKEN。',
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

function DeploymentHistory({
  open,
  onOpenChange,
  deployments,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deployments: DeploymentRow[];
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>最近部署</DialogTitle>
          <DialogDescription>显示 D1 中最近 50 条部署记录。</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {deployments.length ? (
            deployments.map((deployment) => (
              <article key={deployment.id} className="rounded-lg border border-border bg-card/72 p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <strong>{deployment.project_id}</strong>
                      <DeploymentBadge status={deployment.status} />
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{deployment.hostname || '未指定域名'}</p>
                  </div>
                  <span className="text-xs text-muted-foreground">{formatDate(deployment.created_at)}</span>
                </div>
                {deployment.message ? (
                  <p className="mt-3 rounded-md bg-background/55 px-3 py-2 text-sm leading-6 text-muted-foreground">
                    {deployment.message}
                  </p>
                ) : null}
              </article>
            ))
          ) : (
            <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              还没有部署记录
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DeploymentBadge({ status }: { status: DeploymentRow['status'] }) {
  if (status === 'succeeded') {
    return <Badge variant="secondary">succeeded</Badge>;
  }
  if (status === 'failed' || status === 'blocked') {
    return <Badge variant="destructive">{status}</Badge>;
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
  onChange,
  onAccountChange,
  onZoneChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectView | null;
  form: ProjectSettingsInput;
  accounts: CloudflareAccount[];
  zones: CloudflareZone[];
  accountsError: string;
  saving: 'save' | 'deploy' | null;
  onChange: (patch: Partial<ProjectSettingsInput>) => void;
  onAccountChange: (accountId: string) => void;
  onZoneChange: (zoneId: string) => void;
  onSubmit: (action: 'save' | 'deploy') => Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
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
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/35 p-4">
            <div>
              <div className="font-medium">启用项目</div>
              <p className="mt-1 text-sm text-muted-foreground">停用后无法触发新的部署任务。</p>
            </div>
            <Switch
              checked={form.enabled}
              onChange={(event) => onChange({ enabled: event.currentTarget.checked })}
              aria-label="启用项目"
            />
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

          <div className="rounded-lg border border-border bg-background/55 px-3 py-2 text-sm text-muted-foreground">
            最终域名：<span className="text-foreground">{form.hostname || '未配置'}</span>
          </div>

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
              disabled={Boolean(saving)}
              onClick={() => void onSubmit('deploy')}
            >
              {saving === 'deploy' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
              触发 Actions
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function deriveHostnamePrefix(hostname: string, zoneName: string) {
  const host = hostname.toLowerCase();
  const zone = zoneName.toLowerCase();
  if (host && zone && host.endsWith(`.${zone}`)) {
    return host.slice(0, -(zone.length + 1));
  }
  return '';
}
