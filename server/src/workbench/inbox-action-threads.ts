export interface InboxActionThread {
  id: string;
  title: string;
  status: "open" | "resolved" | "informational";
  review: boolean;
  context: string;
  action: string;
  sourceIds: string[];
  relatedTaskIds?: string[];
  replySourceId?: string;
  kind?: "decision" | "stale_claim" | "bug" | "operator_recovery" | "coleo_runtime" | "other";
  updatedAt: string;
}

export interface InboxActionSource {
  id: string;
  subject: string;
  from: string;
  messageType?: string;
  reportedBy?: string;
  timestamp: string;
  mailbox: "inbox" | "sent" | "archive";
  unread: boolean;
}

export interface InboxActionThreads {
  revision: string | null;
  preparedAt: string | null;
  checkedAt: string | null;
  status: "pending" | "updating" | "ready" | "error";
  detail: string;
  error?: string;
  threads: InboxActionThread[];
  sources: InboxActionSource[];
  needsReview: Array<{ sourceId: string; reason: string }>;
}

export interface InboxBlocker {
  id: string;
  mailThreadId?: string | null;
  subject: string;
  reason: string;
  kind: "planning" | "approval" | "blocked";
  priority: string;
  waitingSince: string;
  version: string;
  dependents: number;
  resource?: "task" | "bug" | "discovery" | "plan";
  requestedBy?: "brain" | null;
  reviewArm?: string | null;
}
