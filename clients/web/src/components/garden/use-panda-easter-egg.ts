import { useEffect, useState } from 'react';
import { useThree } from '@react-three/fiber';

const REQUIRED_PRESSES = 3;

type GardenKey = Pick<
  KeyboardEvent,
  'key' | 'target' | 'repeat' | 'isComposing' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'
>;

export function nextPandaPressCount(count: number, event: GardenKey): number {
  const target = event.target as HTMLElement | null;
  if (
    event.key.toLowerCase() !== 'a' ||
    event.isComposing ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    target?.isContentEditable ||
    target?.tagName === 'INPUT' ||
    target?.tagName === 'TEXTAREA' ||
    target?.tagName === 'SELECT'
  ) {
    return 0;
  }
  return event.repeat ? count : count + 1;
}

export function usePandaEasterEgg(): boolean {
  const canvas = useThree((state) => state.gl.domElement);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (revealed) return;
    let count = 0;
    const reset = () => {
      count = 0;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      count = nextPandaPressCount(count, event);
      // Golden Layout keeps hidden tabs mounted. Never collect presses for a hidden garden.
      if (count && !canvas.getClientRects().length) reset();
      if (count === REQUIRED_PRESSES) setRevealed(true);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', reset);
    };
  }, [canvas, revealed]);

  return revealed;
}
