/**
 * Specialized collaborative plan and project-document editor.
 *
 * The canonical plan is not treated as generic text: saving and preparing it
 * preserve content hashes, Brain reconciliation, task identities, and explicit
 * task-regeneration workflows.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Info, LoaderCircle, RefreshCw, X } from 'lucide-react';

import { SetupFileSidebar } from '@/components/SetupFileSidebar';
import { PrepareTasksModal } from '@/components/PrepareTasksModal';
import { SavedPlanDialog } from '@/components/SavedPlanDialog';
import { SetupWorkspaceToolbar } from '@/components/SetupWorkspaceToolbar';
import {
  WorkbenchEmptyState,
  WorkbenchSurface,
} from '@/design-system/WorkbenchSurface';
import { usePageTitle } from '@/hooks/usePageTitle';
import { api, type WorkspaceTextFile } from '@/lib';
import { ApiRequestError } from '@/lib/workspace-startup';
import { dismissProjectSetupHelp, hasDismissedProjectSetupHelp, markProjectSetupOpened } from '@/lib/project-setup-visit';
import { useWorkspaceOpenRoute, useWorkspaceSearchParams } from '@/workspace/route-context';

import { filterSetupFilePaths, setupPathMatchesScope, type SetupFileScope } from './setup-file-scope';
import type { FileTreeRowDecoration } from '@pierre/trees';
import './setup-page.css';

const MarkdownPreview = lazy(() => import('@/components/SetupMarkdownPreview'));

const EDITABLE_FILE = /\.(md|markdown|txt|toml|jinja)$/i;
const TOOLBAR_SNAPSHOT_FILE = /^\.coleo\/state\/workbench\/toolbar-templates\/[^/]+\/[^/]+\.json$/i;
const MARKDOWN_FILE = /\.(md|markdown)$/i;
const TOML_FILE = /\.toml$/i;
const JINJA_FILE = /\.jinja$/i;
const JSON_FILE = /\.json$/i;
const PLAN_DIRECTORY = '.project';
const CANONICAL_PLAN_PATH = `${PLAN_DIRECTORY}/plan.md`;
const TEMPLATE_DIRECTORY = '.coleo/templates';
const EXPANDED_DIRECTORIES = [PLAN_DIRECTORY, '.coleo', TEMPLATE_DIRECTORY] as const;

interface EditorState {
  path: string;
  content: string;
  expectedHash: string | null;
  savedContent: string;
  readOnly: boolean;
}

function isOpenableFile(path: string): boolean {
  return EDITABLE_FILE.test(path) || TOOLBAR_SNAPSHOT_FILE.test(path);
}

interface EditorStatus {
  canonicalPlan: WorkspaceTextFile | null;
  defaultContent: string;
  projectTree: string[];
}

function editorFromFile(file: WorkspaceTextFile): EditorState {
  return {
    path: file.path,
    content: file.content,
    expectedHash: file.contentHash,
    savedContent: file.content,
    readOnly: file.readOnly === true,
  };
}

function planEditor(status: EditorStatus): EditorState {
  return status.canonicalPlan ? editorFromFile(status.canonicalPlan) : {
    path: CANONICAL_PLAN_PATH,
    content: status.defaultContent,
    expectedHash: null,
    savedContent: status.defaultContent,
    readOnly: false,
  };
}

function loadMessage(err: unknown, config: boolean): string {
  const code = err instanceof ApiRequestError ? ` (HTTP ${err.status})` : '';
  if (err instanceof ApiRequestError && err.status === 503 && !config) {
    return `The Arm Host couldn’t read .project/plan.md${code}. Check the host connection and retry. Your plan hasn’t changed.`;
  }
  if (config) return `Coleo couldn't read its configuration files${code}. Retry when the server is ready.`;
  return `Coleo couldn't read .project/plan.md${code}. Check that the workspace and Arm Host are running, then try again.`;
}

function formatLastUpdated(value: string | undefined): string {
  if (!value) return 'Not saved yet';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Update time unknown' : `Updated ${date.toLocaleString()}`;
}

function decorateSetupPath(path: string): FileTreeRowDecoration | null {
  if (path === PLAN_DIRECTORY || path.startsWith(`${PLAN_DIRECTORY}/`)) {
    return { text: '●', title: 'coleo-plan' };
  }
  if (path === TEMPLATE_DIRECTORY || path.startsWith(`${TEMPLATE_DIRECTORY}/`)) {
    return { text: '●', title: 'coleo-template' };
  }
  if (path === '.coleo' || path.startsWith('.coleo/')) {
    return { text: '●', title: 'coleo-config' };
  }
  return null;
}

export function PlanPage(): React.JSX.Element {
  return <DocumentEditor config={false} />;
}

export function ConfigPage(): React.JSX.Element {
  return <DocumentEditor config />;
}

// Keep bookmarks and saved workbench panels from before the split usable.
export function SetupPage(): React.JSX.Element {
  const [params] = useWorkspaceSearchParams();
  const path = params.get('file') ?? params.get('path');
  return path?.startsWith('.coleo/') ? <ConfigPage /> : <PlanPage />;
}

function DocumentEditor({ config }: { config: boolean }) {
  usePageTitle(`Coleo Observatory - ${config ? 'Config' : 'Plan'}`);
  const openWorkspaceRoute = useWorkspaceOpenRoute();
  const [searchParams] = useWorkspaceSearchParams();
  const requestedFile = searchParams.get('file') ?? searchParams.get('path');
  const openedLinkRef = useRef<string | null>(null);
  const linkAttemptRef = useRef<{ path: string; retry: number } | null>(null);
  const [linkRetry, setLinkRetry] = useState(0);
  const initialLinkedFile = useRef(requestedFile);
  const [status, setStatus] = useState<EditorStatus | null>(null);
  const [retry, setRetry] = useState(0);
  const [documents, setDocuments] = useState<Awaited<ReturnType<typeof api.getProjectDocuments>> | null>(null);
  const [treeFailed, setTreeFailed] = useState(false);
  const [treeRetry, setTreeRetry] = useState(0);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [loading, setLoading] = useState(true);
  const [editorLoading, setEditorLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [prepareOpen, setPrepareOpen] = useState(false);
  const [review, setReview] = useState<{ id?: string; error?: string; issue?: string; open: boolean } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [fileScope, setFileScope] = useState<SetupFileScope>(config ? 'coleo' : 'all');
  const [helpOpen, setHelpOpen] = useState(() => !config && !hasDismissedProjectSetupHelp());
  const [editorError, setEditorError] = useState<{ message: string; linkedFile: string | null } | null>(null);
  const error = editorError?.message ?? null;
  const setError = useCallback((message: string | null, linkedFile: string | null = null) => {
    setEditorError(message ? { message, linkedFile } : null);
  }, []);
  const [hint, setHint] = useState<string | null>(null);
  const [openedModifiedAt, setOpenedModifiedAt] = useState<Map<string, string>>(() => new Map());
  const fileRequestRef = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        if (config) {
          const { projectTree } = await api.getConfigPaths(signal);
          const linked = initialLinkedFile.current;
          const path = linked && projectTree.includes(linked) && isOpenableFile(linked) ? linked
            : projectTree.find(file => file === '.coleo/config.toml') ?? projectTree.find(isOpenableFile);
          if (!path) throw new Error('No configuration files found');
          const { file } = await api.getProjectSetupFile(path, signal);
          if (signal.aborted) return;
          if (path === linked) openedLinkRef.current = path;
          setStatus({ projectTree, canonicalPlan: null, defaultContent: '' });
          setEditor(editorFromFile(file));
          setOpenedModifiedAt(new Map([[file.path, file.modifiedAt]]));
        } else {
          const plan = await api.getProjectPlan(signal);
          if (signal.aborted) return;
          const nextStatus = { ...plan, projectTree: [CANONICAL_PLAN_PATH] };
          setStatus(nextStatus);
          setEditor(planEditor(nextStatus));
          if (initialLinkedFile.current === CANONICAL_PLAN_PATH) openedLinkRef.current = CANONICAL_PLAN_PATH;
          markProjectSetupOpened();
        }
      } catch (err) {
        if (!signal.aborted) setError(loadMessage(err, config));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [config, retry, setError]);

  const readyForTree = !config && !loading && status !== null;
  // An optional checkout listing must never replace a draft or block the plan editor.
  useEffect(() => {
    if (!readyForTree) return;
    const controller = new AbortController();
    setTreeFailed(false);
    void api.getProjectDocuments(controller.signal).then(result => {
      if (!controller.signal.aborted) setDocuments(result);
    }).catch(() => {
      if (!controller.signal.aborted) setTreeFailed(true);
    });
    return () => controller.abort();
  }, [readyForTree, treeRetry]);

  const dirty = useMemo(() => editor ? editor.content !== editor.savedContent : false, [editor]);
  const projectTree = documents?.projectTree ?? status?.projectTree;
  const editorPath = editor?.path;
  const treePaths = useMemo(() => {
    const paths = projectTree ?? [];
    if (config || !editorPath) return paths;
    return [...new Set([...paths, CANONICAL_PLAN_PATH, editorPath])].sort();
  }, [config, editorPath, projectTree]);
  const scopedTreePaths = useMemo(
    () => filterSetupFilePaths(treePaths, fileScope, CANONICAL_PLAN_PATH),
    [fileScope, treePaths],
  );
  const modifiedAtByPath = useMemo(() => {
    const map = new Map<string, string>();
    for (const document of documents?.projectDocuments ?? []) map.set(document.path, document.modifiedAt);
    if (status?.canonicalPlan) map.set(CANONICAL_PLAN_PATH, status.canonicalPlan.modifiedAt);
    for (const [path, modifiedAt] of openedModifiedAt) map.set(path, modifiedAt);
    return map;
  }, [status, documents, openedModifiedAt]);
  const recentProjectDocuments = useMemo(
    () => (documents?.projectDocuments ?? []).filter((document) => (
      document.recentlyChanged && setupPathMatchesScope(document.path, fileScope, CANONICAL_PLAN_PATH)
    )).slice(0, 5),
    [fileScope, documents],
  );

  const dismissHelp = () => {
    if (!config) dismissProjectSetupHelp();
    setHelpOpen(false);
  };

  const loadFileIntoEditor = useCallback(async (path: string, linkedFile = false): Promise<boolean> => {
    const requestId = ++fileRequestRef.current;
    setEditorLoading(true);
    try {
      const { file } = await api.getProjectSetupFile(path);
      if (fileRequestRef.current !== requestId) return false;
      setOpenedModifiedAt((current) => new Map(current).set(file.path, file.modifiedAt));
      setEditor(editorFromFile(file));
      if (linkedFile) openedLinkRef.current = path;
      return true;
    } catch (err) {
      if (fileRequestRef.current === requestId) {
        setError(err instanceof Error ? err.message : 'Failed to open the file', linkedFile ? path : null);
      }
      return false;
    } finally {
      if (fileRequestRef.current === requestId) setEditorLoading(false);
    }
  }, [setError]);

  useEffect(() => {
    if (loading || !status || !requestedFile || saving || openedLinkRef.current === requestedFile) return;
    // A failed attempt waits for an explicit retry; ordinary renders must not
    // repeatedly fetch or discard edits made while the linked file was unavailable.
    if (linkAttemptRef.current?.path === requestedFile && linkAttemptRef.current.retry === linkRetry) return;
    const initialLink = linkAttemptRef.current === null && requestedFile === initialLinkedFile.current;
    if (requestedFile.startsWith('.coleo/') !== config || !isOpenableFile(requestedFile)) {
      setError('This file cannot be edited here.');
      return;
    }
    if (!initialLink && dirty && !window.confirm('Discard your unsaved edits and open the linked file?')) {
      if (linkAttemptRef.current?.path === requestedFile) {
        linkAttemptRef.current = { path: requestedFile, retry: linkRetry };
      }
      return;
    }
    linkAttemptRef.current = { path: requestedFile, retry: linkRetry };
    if (!config) setFileScope('all');
    setError(null);
    void loadFileIntoEditor(requestedFile, true);
  }, [config, dirty, linkRetry, loadFileIntoEditor, loading, requestedFile, saving, setError, status]);

  const changeFileScope = (nextScope: SetupFileScope) => {
    if (!editor || !status || nextScope === fileScope || saving) return;
    fileRequestRef.current += 1;
    setEditorLoading(false);
    if (setupPathMatchesScope(editor.path, nextScope, CANONICAL_PLAN_PATH)) {
      setFileScope(nextScope);
      return;
    }

    if (dirty && !window.confirm('Discard your unsaved edits and open the plan?')) return;
    setFileScope(nextScope);
    setHint(null);
    setError(null);
    setEditor(planEditor(status));
  };

  const selectPath = (path: string): boolean => {
    if (!editor || saving) return false;
    if (path === CANONICAL_PLAN_PATH && !status?.canonicalPlan) {
      if (editor.path !== path) createPlan();
      return true;
    }
    if (!isOpenableFile(path)) {
      setHint('Choose a Markdown, text, TOML, or Jinja file to edit.');
      return false;
    }
    if (path === editor.path) return true;
    if (dirty && !window.confirm('Discard your unsaved edits and open another file?')) return false;
    setHint(null);
    setError(null);
    void loadFileIntoEditor(path);
    return true;
  };

  const selectDocument = (path: string) => {
    if (!editor || saving) return;
    if (dirty && !window.confirm('Discard your unsaved edits and open another file?')) return;
    setHint(null);
    setError(null);
    if (!setupPathMatchesScope(path, fileScope, CANONICAL_PLAN_PATH)) setFileScope('all');
    void loadFileIntoEditor(path);
  };

  const createPlan = () => {
    if (!status || saving) return;
    if (dirty && !window.confirm('Discard your unsaved edits and start a new plan?')) return;
    fileRequestRef.current += 1;
    setEditorLoading(false);
    setEditor(planEditor(status));
    setHint(null);
    setError(null);
  };

  const save = async (): Promise<boolean> => {
    if (!editor) return false;
    if (editor.readOnly) {
      setError('Toolbar configuration snapshots are read-only. Edit them in Toolbar Playground.');
      return false;
    }
    setSaving(true);
    setError(null);
    const targetPath = editor.path;
    try {
      const response = await api.saveProjectSetupFile({
        path: editor.path,
        content: editor.content,
        expectedHash: editor.expectedHash,
        kind: editor.path.startsWith('.coleo/src/brain/templates/') ? 'template' : 'document',
      });
      setEditor((current) => current?.path === targetPath ? {
        ...current,
        expectedHash: response.file.contentHash,
        savedContent: response.file.content,
      } : current);
      if (targetPath === CANONICAL_PLAN_PATH) {
        setStatus(current => current && { ...current, canonicalPlan: response.file });
      }
      if (targetPath.startsWith(`${PLAN_DIRECTORY}/`)) {
        setDocuments(current => {
          if (!current) return current;
          const { path, contentHash, size, modifiedAt } = response.file;
          const entry = { path, contentHash, size, modifiedAt, recentlyChanged: true };
          return { ...current, projectDocuments: [entry, ...current.projectDocuments.filter(file => file.path !== path)] };
        });
      }
      setOpenedModifiedAt((current) => new Map(current).set(response.file.path, response.file.modifiedAt));
      if (targetPath === CANONICAL_PLAN_PATH) {
        if (response.evaluationId || response.evaluationError) {
          setHint(null);
          setReview({ id: response.evaluationId, error: response.evaluationError, open: true });
        } else {
          setReview(null);
          setHint('Plan saved. This API did not return a review; check the planning gate on Brain.');
        }
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save the file');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const prepare = async (newGoal?: string) => {
    if (!editor || preparing) return;
    setPrepareOpen(true);
    setPreparing(true);
    setError(null);
    try {
      const { draft, warning } = await api.draftProjectPlan(editor.content, newGoal);
      setEditor(current => current === editor ? { ...current, content: draft } : current);
      setHint(warning ? `Draft used local formatting: ${warning}` : 'Draft ready. Edit it, then use Save & check.');
      setPreviewExpanded(false);
      setPrepareOpen(false);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 404) {
        setError('This API does not support plan drafts yet. Restart the updated Coleo server and try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Could not draft the plan');
      }
    } finally {
      setPreparing(false);
    }
  };

  if (loading) {
    return (
      <WorkbenchSurface className="h-full border-0">
        <WorkbenchEmptyState
          title={config ? 'Opening Config' : 'Opening Plan'}
          description={config ? 'Loading Coleo configuration files…' : 'Reading .project/plan.md…'}
          icon={<LoaderCircle className="h-4 w-4 animate-spin" />}
        />
      </WorkbenchSurface>
    );
  }

  if (!status || !editor) {
    return (
      <WorkbenchSurface className="h-full border-0">
        <WorkbenchEmptyState
          title={config ? 'Config is unavailable' : 'Plan is unavailable'}
          description={error ?? loadMessage(null, config)}
          action={(
            <button type="button" onClick={() => setRetry(value => value + 1)} className="inline-flex items-center gap-2 font-medium underline">
              <RefreshCw className="h-4 w-4" /> Try again
            </button>
          )}
        />
      </WorkbenchSurface>
    );
  }

  const isMarkdown = MARKDOWN_FILE.test(editor.path);
  const isToml = TOML_FILE.test(editor.path);
  const isJinja = JINJA_FILE.test(editor.path);
  const isJson = JSON_FILE.test(editor.path);
  const isCanonicalPlan = editor.path === CANONICAL_PLAN_PATH;

  return (
    <div className="setup-page-shell flex h-full min-h-0 flex-col bg-background">
      <SetupWorkspaceToolbar
        fileScope={fileScope}
        visibleFileCount={scopedTreePaths.length}
        isCanonicalPlan={isCanonicalPlan}
        isMarkdown={isMarkdown}
        readOnly={editor.readOnly}
        dirty={dirty || editor.expectedHash === null}
        saving={saving}
        preparing={preparing}
        previewOpen={previewOpen}
        onFileScopeChange={changeFileScope}
        onHelp={() => setHelpOpen(true)}
        onSave={() => void save()}
        onPrepare={() => { setError(null); setPrepareOpen(true); }}
        onPreviewChange={() => { setPreviewOpen((current) => !current); setPreviewExpanded(false); }}
      />

      {helpOpen ? (
        <div className="setup-help-bar" role="status">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          <p className="min-w-0 flex-1">
            {config ? <>Edit Coleo settings and templates in <code>.coleo/</code>. Toolbar snapshots are read-only.</>
              : <>Write your plan in <code>.project/plan.md</code>. Re-draft Plan creates an editable draft.
                Save &amp; check saves your plan and requests a Brain review.</>}
          </p>
          <button
            type="button"
            aria-label="Dismiss setup help"
            title="Dismiss"
            onClick={dismissHelp}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface-secondary hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      <div className="setup-file-workspace">
        <SetupFileSidebar paths={scopedTreePaths} selectedPath={editor.path} recentDocuments={recentProjectDocuments}
          expandedPaths={EXPANDED_DIRECTORIES} decoratePath={decorateSetupPath} onSelect={selectPath}
          onSelectRecent={selectDocument} hasPlan={Boolean(status.canonicalPlan)}
          onCreate={config ? undefined : status.canonicalPlan ? () => selectDocument(CANONICAL_PLAN_PATH) : createPlan} busy={saving || preparing} hint={hint} />
        <section className="setup-file-editor">
          {treeFailed ? <p role="status" className="border-b border-border px-3 py-2 text-xs">
            Couldn’t list project files. You can keep editing.{' '}
            <button type="button" className="underline" onClick={() => setTreeRetry(value => value + 1)}>Retry file list</button>
          </p> : null}
          <div className="setup-editor-heading">
            <p className="truncate font-mono text-xs" title={editor.path}>{editor.path}</p>
            {isCanonicalPlan && review && <button type="button" className="text-xs underline"
              onClick={() => setReview({ ...review, open: true })}>Last save review</button>}
            <p className="setup-editor-updated">{formatLastUpdated(modifiedAtByPath.get(editor.path))}</p>
          </div>

          <div className={`setup-document-panes ${previewOpen && isMarkdown && !previewExpanded ? '' : 'setup-document-panes--single'}`}>
          {editorLoading ? (
            <div className="flex min-h-[16rem] items-center justify-center text-sm text-muted-foreground">
              <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> Opening file…
            </div>
          ) : (
          <textarea
            hidden={previewOpen && isMarkdown && previewExpanded}
            aria-label={isMarkdown ? 'Markdown file content' : isToml ? 'TOML file content' : isJinja ? 'Jinja file content' : isJson ? 'Toolbar JSON snapshot' : 'Text file content'}
            value={editor.content}
            onChange={(event) => setEditor((current) => current ? { ...current, content: event.target.value } : current)}
            readOnly={editor.readOnly}
            className="setup-file-textarea w-full font-mono text-sm leading-6 text-foreground read-only:cursor-default read-only:text-muted-foreground"
            spellCheck={!isToml && !isJinja && !isJson}
          />
          )}
          {previewOpen && isMarkdown && !editorLoading ? <Suspense fallback={<p role="status" className="p-4 text-sm text-muted-foreground">Loading preview…</p>}>
            <MarkdownPreview content={editor.content} expanded={previewExpanded} onToggleExpanded={() => setPreviewExpanded(current => !current)} />
          </Suspense> : null}
          </div>

          {isCanonicalPlan && review?.issue && <p role="status" className="whitespace-pre-line border-t border-border px-3 py-2 text-xs">
            <strong>Last save review:</strong> {review.issue}
          </p>}
          {error && !prepareOpen ? (
            <div role="alert" className="mt-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
              {error}
              {editorError?.linkedFile === requestedFile && editorError.linkedFile ? (
                <button
                  type="button"
                  onClick={() => setLinkRetry((current) => current + 1)}
                  disabled={editorLoading || saving}
                  className="ml-2 font-medium underline"
                >
                  Retry opening file
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>
      {review?.open && <SavedPlanDialog key={review.id} id={review.id} queueError={review.error}
        onClose={(issue) => setReview({ ...review, issue, open: false })} onReviewTasks={() => {
          setReview({ ...review, open: false });
          openWorkspaceRoute({ pathname: '/tasks', search: '?plan=review' }, 'tab');
        }} />}
      {prepareOpen ? <PrepareTasksModal hasContent={Boolean(editor.content.trim())} running={preparing} error={error} onConfirm={(goal) => void prepare(goal)} onOpenInstructions={(template) => {
        const file = template === 'new-goal' ? 'plan-new-goal-system-prompt.jinja' : `plan-evaluation-${template}-prompt.jinja`;
        setPrepareOpen(false);
        openWorkspaceRoute({
          pathname: '/config', search: `?file=${encodeURIComponent(`.coleo/src/brain/templates/${file}`)}`, title: 'Config',
        }, 'tab');
      }} onClose={() => setPrepareOpen(false)} /> : null}
    </div>
  );
}
