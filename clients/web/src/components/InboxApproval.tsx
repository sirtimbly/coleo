import { useState } from 'react';
import { useReviewEvidence, useReviewComment } from './inbox-review';
import { isInvestigationReview, reportedBehavior, reviewExcerpt } from './inbox-review-copy';
import type { InboxBlocker } from '../../../../server/src/workbench/inbox-action-threads';

function Screenshot({ src, label }: { src: string; label: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p className="text-sm text-muted-foreground">The attached screenshot could not be loaded.</p>;
  return <a href={src} target="_blank" rel="noopener noreferrer" className="block text-sm text-accent hover:underline">
    <img className="mb-1 max-h-64 rounded-md border border-border" src={src} alt={label} onError={() => setFailed(true)}/>
    {label} ↗
  </a>;
}

export function InboxApproval({ blocker }: { blocker: InboxBlocker }): React.JSX.Element {
  const bug = isInvestigationReview(blocker);
  const data = useReviewEvidence(blocker);
  const comment = useReviewComment(blocker, bug && !!data && (!data.reviewer || !blocker.reviewArm));
  const reviewer = blocker.reviewArm || comment?.name;
  const image = data?.reviewer ?? comment?.screenshot;
  const behavior = data?.report ? reportedBehavior(data.report) : undefined;
  const notes = blocker.reason === 'Review the completed work.' ? '' : blocker.reason.trim();
  return <section className="review-brief space-y-3 break-words">
    <div>
      <h3>{bug ? 'Did the arm reproduce this bug?' : 'Does the work meet the request?'}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{bug
        ? 'Approve the findings to complete this investigation, or request clearer evidence.'
        : 'Approve to complete this task, or explain what still needs work.'}</p>
    </div>
    {bug && <div>
      <h4>Reported behavior</h4>
      <p>{behavior ? behavior.observation : blocker.subject.replace(/^Investigate Bug:\s*/i, '')}</p>
      {behavior?.steps && <p className="review-steps mt-1 text-sm"><strong>To reproduce</strong> {behavior.steps}</p>}
    </div>}
    {data?.worker && <Screenshot key={data.worker} src={data.worker} label="Worker screenshot"/>}
    <div>
      <h4>{reviewer ? `Validation by ${reviewer}` : 'Validation notes'}</h4>
      <p>{(bug ? reviewExcerpt(notes) : notes) || 'The arm did not include validation notes.'}</p>
    </div>
    {image && image !== data?.worker && <Screenshot key={image} src={image} label="Reviewer screenshot"/>}
    {bug && <details className="text-sm">
      <summary className="cursor-pointer text-accent">Full review and task details</summary>
      <p className="mt-3 font-semibold">{blocker.subject}</p>
      {data?.report && <><h4>Original report</h4><p>{data.report}</p></>}
      {data?.summary && <><h4>Work completed</h4><p>{data.summary}</p></>}
      {notes && <><h4>Full validation notes</h4><p>{notes}</p></>}
    </details>}
  </section>;
}
