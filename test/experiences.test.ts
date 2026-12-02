import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const playDir = resolve(import.meta.dirname, '..', 'play');
const slugs = readdirSync(playDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

describe('play/', () => {
  it('holds at least one experience', () => {
    expect(slugs.length).toBeGreaterThan(0);
  });

  describe.each(slugs)('%s', (slug) => {
    it('has a URL-safe folder name', () => {
      expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    });

    it('has an index.html, so it is built and reachable', () => {
      expect(existsSync(resolve(playDir, slug, 'index.html'))).toBe(true);
    });

    it('has a meta.json the gallery can list', () => {
      const meta: unknown = JSON.parse(readFileSync(resolve(playDir, slug, 'meta.json'), 'utf8'));
      expect(meta).toEqual({
        title: expect.stringMatching(/\S/) as unknown,
        description: expect.stringMatching(/\S/) as unknown,
        added: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as unknown,
      });
    });
  });
});
