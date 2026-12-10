export interface PlanReviewTask {
  id: string;
  subject: string;
  status: string;
  source: string;
  active: boolean;
}

export interface PlanTaskReview {
  revision: string;
  added: PlanReviewTask[];
  missing: PlanReviewTask[];
  matching: PlanReviewTask[];
  omitted: PlanReviewTask[];
  active: PlanReviewTask[];
  deleteCount: number;
  preserveCount: number;
  rebuildCount: number;
}

export interface AcceptedPlan {
  hash: string;
  addedIds: string[];
}
