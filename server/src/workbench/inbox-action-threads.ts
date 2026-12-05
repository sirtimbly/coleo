export interface InboxActionThread {
  id: string;
  title: string;
  status: "open" | "resolved" | "informational";
  review: boolean;
  context: string;
  action: string;
  sourceIds: string[];
  updatedAt: string;
}

export interface InboxActionSource {
  id: string;
  subject: string;
  from: string;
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
