import { useQuery } from '@tanstack/react-query';
import { api, isJsonObject } from '@/lib/api';
import { useWorkbenchProfile } from '@/workbench/profile-context';
import type { InboxBlocker } from '../../../../server/src/workbench/inbox-action-threads';

// Never load remote images from free-form comments or artifact paths.
function screenshot(value: unknown): string | undefined {
  if (typeof value !== 'string' || !URL.canParse(value, location.origin)) return;
  const url = new URL(value, location.origin);
  if (url.origin === location.origin && !url.username && !url.password &&
    /^\/uploads\/[\w-]+\/content$/.test(url.pathname) && url.searchParams.get('token')) return url.href;
}

interface ReviewComment { name: string; screenshot?: string }
interface ReviewEvidence { report?: string; summary?: string; worker?: string; reviewer?: string }

export function useReviewComment(task: InboxBlocker, enabled: boolean): ReviewComment | null | undefined {
  const { profileId } = useWorkbenchProfile();
  return useQuery({
    queryKey: ['inbox-reviewer', profileId, task.id, task.version], enabled, retry: false, staleTime: 60_000,
    queryFn: async () => {
      const { discussions } = await api.getTaskDiscussions(encodeURIComponent(task.id), { limit: 4 });
      const review = discussions?.find(c => c.authorType === 'arm' && !c.deleted && c.createdAt >= task.waitingSince &&
        (task.kind === 'approval'
          ? c.content.startsWith('Task validated and approved by ') && c.content.endsWith(`\nNotes:\n${task.reason}`)
          : c.content.startsWith('Blocked-task review from ') && c.content.includes(`\nReason: ${task.reason}\n`)));
      return review ? { name: review.authorName || review.authorId, screenshot: screenshot(review.screenshotPath) } : null;
    },
  }).data;
}

export function useReviewEvidence(blocker: InboxBlocker, enabled = true): ReviewEvidence | null | undefined {
  const { profileId } = useWorkbenchProfile();
  return useQuery({
    queryKey: ['inbox-review-evidence', profileId, blocker.id, blocker.version], enabled, retry: false, staleTime: Infinity,
    queryFn: async () => {
      const { task } = await api.getTask(encodeURIComponent(blocker.id));
      if (task?.id !== blocker.id || task.updatedAt !== blocker.version) return null;
      const { completion, humanReview } = task.metadata ?? {};
      const worker = isJsonObject(completion) ? completion : {};
      const review = isJsonObject(humanReview) ? humanReview : {};
      const artifacts = Array.isArray(review.artifacts) ? review.artifacts : task.artifacts;
      return {
        report: task.description.split(/^- Description:\s*/m)[1]?.split(/^- Source:|^\*\*Investigation Steps:/m)[0].trim(),
        summary: typeof worker.summary === 'string' ? worker.summary : undefined,
        worker: screenshot(worker.screenshotPath) ?? artifacts?.map(screenshot).find(Boolean),
        reviewer: screenshot(review.screenshotPath),
      };
    },
  }).data;
}
