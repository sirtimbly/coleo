import { useQuery } from '@tanstack/react-query';
import { runningGardenScene } from '@/components/garden/arm-layout';

import { api } from '@/lib/api';

export function useGardenScene() {
  return useQuery({
    queryKey: ['garden', 'scene'],
    queryFn: async () => {
      const response = await api.getGardenScene();
      return response.scene;
    },
    select: runningGardenScene,
    refetchInterval: 5000,
  });
}
