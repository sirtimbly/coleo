import { useQuery } from '@tanstack/react-query';
import { api, isJsonObject } from '@/lib/api';
import { useWorkbenchProfile } from '@/workbench/profile-context';

import type { InboxBlocker } from '../../../../server/src/workbench/inbox-action-threads';

interface ReviewComment {
  name: string;
  screenshot?: string;
}

interface ReviewEvidence {
  report?: string;
  summary?: string;
  workerScreenshot?: string;
  validatorScreenshot?: string;
}

export function useReviewComment(task: InboxBlocker, enabled: boolean): ReviewComment | null | undefined {
  const { profileId } = useWorkbenchProfile();
  return useQuery({
    queryKey: ['inbox-reviewer', profileId, task.id, task.version],
    enabled,
    retry: false,
    staleTime: 60_000,
    queryFn: async () => {
      const { discussions } = await api.getTaskDiscussions(encodeURIComponent(task.id), { limit: 4 });
      if (!Array.isArray(discussions)) return null;
      const review = discussions.find(comment => comment.authorType === 'arm' && !comment.deleted
        && comment.createdAt >= task.waitingSince && (task.kind === 'approval'
          ? comment.content.startsWith('Task validated and approved by ') && comment.content.endsWith(`\nNotes:\n${task.reason}`)
          : comment.content.startsWith('Blocked-task review from ') && comment.content.includes(`\nReason: ${task.reason}\n`)));
      return review ? { name: review.authorName || review.authorId, screenshot: screenshotUrl(review.screenshotPath) } : null;
    },
  }).data;
}

export function useReviewEvidence(blocker: InboxBlocker, visible = true): ReviewEvidence | null | undefined {
  const { profileId } = useWorkbenchProfile();
  return useQuery({
    queryKey: ['inbox-review-evidence', profileId, blocker.id, blocker.version],
    enabled: visible && blocker.kind === 'approval',
    retry: false,
    staleTime: Infinity,
    queryFn: async () => {
      const { task } = await api.getTask(encodeURIComponent(blocker.id));
      if (task?.id !== blocker.id || task.updatedAt !== blocker.version) return null;
      // Use the report captured for this investigation, even if the bug has since been edited.
      const report = task.description.split(/^- Description:\s*/m)[1]?.split(/^- Source:|^\*\*Investigation Steps:/m)[0].trim();
      const completion = task.metadata?.completion;
      const summary = isJsonObject(completion) && typeof completion.summary === 'string' ? completion.summary : undefined;
      const review = task.metadata?.humanReview;
      const artifacts = isJsonObject(review) && Array.isArray(review.artifacts) ? review.artifacts : task.artifacts;
      const workerScreenshot = (isJsonObject(completion) && screenshotUrl(completion.screenshotPath))
        || artifacts?.map(screenshotUrl).find(Boolean);
      const validatorScreenshot = isJsonObject(review) ? screenshotUrl(review.screenshotPath) : undefined;
      return { report, summary, workerScreenshot, validatorScreenshot };
    },
  }).data;
}

// A validator can supply a private filesystem path or an arbitrary URL. Only
// embed images served by Coleo, never contact a remote host on opening a card.
function screenshotUrl(path: unknown): string | undefined {
  if (typeof path !== 'string' || !path) return;
  try {
    const url = new URL(path, window.location.origin);
    if (url.origin !== window.location.origin || url.username || url.password) return;
    if (/^\/uploads\/[\w-]+\/content$/.test(url.pathname) && url.searchParams.get('token')) return url.href;
  } catch {
    return;
  }
}
