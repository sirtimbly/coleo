import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { runningGardenScene } from '@/components/garden/arm-layout';
import { api } from '@/lib/api';
import type { GardenSceneBug, GardenSceneTask } from '@/lib/api';

export function useGardenScene() {
  const sceneQuery = useQuery({
    queryKey: ['garden', 'scene'],
    queryFn: async () => {
      const response = await api.getGardenScene();
      return response.scene;
    },
    select: runningGardenScene,
    refetchInterval: 5000,
  });
  const scene = sceneQuery.data;
  // Older Garden servers fill all 20 reef slots with open bugs before showing
  // investigations. Recover the assigned crabs without duplicating reef IDs.
  const crowdedReef = scene?.bugs.length === 20 && scene.bugs.every((bug) => bug.status === 'open');
  const assignments = useQuery({
    queryKey: ['garden', 'assigned-bugs'],
    enabled: crowdedReef,
    queryFn: async ({ signal }) => {
      const { bugs } = await api.listBugs({ status: 'investigating,fixing,verifying', limit: 100 }, signal);
      return bugs.map((bug): GardenSceneBug => {
        let hash = 0;
        for (const c of bug.id) hash = (hash * 31 + c.charCodeAt(0)) | 0;
        const angle = hash * 2.4;
        return {
          id: bug.id,
          label: bug.title,
          position: { x: 76 * Math.cos(angle), y: -3, z: 76 * Math.sin(angle) },
          status: bug.status,
          priority: bug.priority,
          assigneeArmId: bug.assigneeArmId ?? null,
          sourceTaskId: bug.sourceTaskId ?? null,
        };
      });
    },
    refetchInterval: 10000,
  });
  // Older servers share 36 slots between active and completed tasks. A busy
  // workspace can fill every slot before the first completed task is selected.
  const needsHistory =
    !!scene &&
    !scene.tasks.some((task) => task.status === 'completed') &&
    (scene.tasks.length >= 36 || scene.brain.completedTaskCount > 0 || scene.brain.completedToday > 0);
  const history = useQuery({
    queryKey: ['garden', 'completed'],
    enabled: needsHistory,
    queryFn: async ({ signal }) => {
      const { tasks } = await api.listTasks({ status: 'completed', sort: 'created-desc', limit: 24 }, signal);
      return tasks.map(
        (task): GardenSceneTask => ({
          id: task.id,
          label: task.subject,
          position: { x: 0, y: 0, z: 0 },
          anchorId: 'brain',
          status: task.status,
          priority: task.priority,
          domain: task.domain,
          classification: task.classification,
          phase: task.phase,
          assignedTo: task.assignedTo,
          progress: task.progress ?? null,
          updatedAt: task.completedAt ?? task.updatedAt,
        }),
      );
    },
    refetchInterval: 30000,
  });
  const data = useMemo(() => {
    if (!scene) return scene;
    let { tasks, bugs } = scene;
    if (needsHistory && history.data?.length) {
      const present = new Set(tasks.map((task) => task.id));
      tasks = tasks.concat(history.data.filter((task) => !present.has(task.id)));
    }
    if (crowdedReef && assignments.data?.length) {
      const present = new Set(bugs.map((bug) => bug.id));
      const arms = new Set(scene.arms.map((arm) => arm.id));
      const current = new Set(scene.arms.map((arm) => arm.currentBugId));
      bugs = bugs.concat(
        assignments.data.filter(
          (bug) => !present.has(bug.id) && (current.has(bug.id) || arms.has(bug.assigneeArmId ?? '')),
        ),
      );
    }
    return { ...scene, tasks, bugs, stats: { ...scene.stats, visibleTasks: tasks.length, visibleBugs: bugs.length } };
  }, [scene, needsHistory, history.data, crowdedReef, assignments.data]);
  return { data, isLoading: sceneQuery.isLoading, isError: sceneQuery.isError, error: sceneQuery.error };
}
