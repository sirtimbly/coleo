import { describe, expect, it } from 'bun:test';
import { nextPandaPressCount } from '../src/components/garden/use-panda-easter-egg';

const press = {
  key: 'a',
  target: null,
  repeat: false,
  isComposing: false,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
};

describe('Garden panda shortcut', () => {
  it('counts three separate presses even when the navigator prevented the default action', () => {
    const keys = [press, { ...press, key: 'A' }, { ...press, defaultPrevented: true }];
    expect(keys.reduce(nextPandaPressCount, 0)).toBe(3);
  });

  it('does not turn a held movement key into several presses', () => {
    const held = { ...press, repeat: true };
    expect([press, held, held, held].reduce(nextPandaPressCount, 0)).toBe(1);
  });

  it('interrupts the sequence for another key, a shortcut or text composition', () => {
    for (const change of [
      { key: 'd' },
      { metaKey: true },
      { ctrlKey: true },
      { altKey: true },
      { shiftKey: true },
      { isComposing: true },
    ]) {
      expect(nextPandaPressCount(2, { ...press, ...change })).toBe(0);
    }
  });

  it('ignores typing in form fields and editable regions', () => {
    for (const attributes of [
      { tagName: 'INPUT' },
      { tagName: 'TEXTAREA' },
      { tagName: 'SELECT' },
      { isContentEditable: true },
    ]) {
      const target = Object.assign(new EventTarget(), attributes);
      expect(nextPandaPressCount(2, { ...press, target })).toBe(0);
    }
  });
});
