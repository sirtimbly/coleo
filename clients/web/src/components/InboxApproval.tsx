import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useReviewEvidence, useReviewComment } from './inbox-review';
import { isInvestigationReview, reportedBehavior, reviewExcerpt } from './inbox-review-copy';

import type { InboxBlocker } from '../../../../server/src/workbench/inbox-action-threads';

function Screenshot({ src, label }: { src: string; label: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p className="text-sm text-muted-foreground">The attached screenshot could not be loaded.</p>;
  return <a href={src} target="_blank" rel="noopener noreferrer" className="review-screenshot">
    <img src={src} alt={label} onError={() => setFailed(true)}/>
    <span>{label} <ArrowUpRight size={15} aria-hidden/></span>
  </a>;
}

export function InboxApproval({ blocker }: { blocker: InboxBlocker }): React.JSX.Element {
  const investigation = isInvestigationReview(blocker);
  const data = useReviewEvidence(blocker);
  const comment = useReviewComment(blocker, investigation);
  const reviewer = blocker.reviewArm || comment?.name;
  const worker = data?.workerScreenshot;
  const validator = data?.validatorScreenshot ?? comment?.screenshot;
  const notes = blocker.reason.trim();
  const hasNotes = notes && notes !== 'Review the completed work.';
  const report = data?.report;
  const behavior = report ? reportedBehavior(report) : undefined;
  const evidence = hasNotes ? (investigation ? reviewExcerpt(notes) : notes) : '';
  return <section className="review-brief">
    <div>
      <h3>{investigation ? 'Did the arm reproduce this bug?' : 'Does the work meet the request?'}</h3>
      <p className="review-instruction">{investigation
        ? 'Approve the findings to complete this investigation, or request clearer evidence.'
        : 'Approve to complete this task, or explain what still needs work.'}</p>
    </div>
    {investigation && <div>
      <h4>Reported behavior</h4>
      <p>{behavior?.observation || blocker.subject.replace(/^Investigate Bug:\s*/i, '')}</p>
      {behavior?.steps && <p className="review-steps"><strong>To reproduce</strong> {behavior.steps}</p>}
    </div>}
    {worker && <Screenshot key={worker} src={worker} label="Worker screenshot"/>}
    <div>
      <h4>{reviewer ? `Validation by ${reviewer}` : 'Validation notes'}</h4>
      <p>{evidence || 'The arm did not include validation notes.'}</p>
    </div>
    {validator && validator !== worker && <Screenshot key={validator} src={validator} label="Reviewer screenshot"/>}
    {investigation && <details>
      <summary>Full review and task details</summary>
      <p className="review-task">{blocker.subject}</p>
      {report && <><h4>Original report</h4><p>{report}</p></>}
      {data?.summary && <><h4>Work completed</h4><p>{data.summary}</p></>}
      {hasNotes && <><h4>Full validation notes</h4><p>{notes}</p></>}
    </details>}
  </section>;
}
