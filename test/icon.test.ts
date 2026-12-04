import { describe, expect, it } from 'vitest';
import { iconHref } from '../build/icon.js';

describe('iconHref', () => {
  it('links the icon beside the gallery page', () => {
    expect(iconHref('/index.html')).toBe('./favicon.ico');
  });

  it('links the icon two folders up from an experience', () => {
    expect(iconHref('/play/gem-clicker/index.html')).toBe('../../favicon.ico');
  });

  it('accepts Windows separators', () => {
    expect(iconHref('\\play\\coin-rush\\index.html')).toBe('../../favicon.ico');
  });
});
