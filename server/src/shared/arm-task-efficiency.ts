export interface ArmTaskEfficiency {
  completedTasks: number;
  measuredTasks: number;
  medianTimeMs: number | null;
  medianTokens: number | null;
  medianCost: number | null;
  estimateModel: string | null;
}
