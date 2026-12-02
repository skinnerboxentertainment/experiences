/** Shape of every play/<slug>/meta.json. test/experiences.test.ts enforces it. */
export interface ExperienceMeta {
  readonly title: string;
  readonly description: string;
  /** ISO date (YYYY-MM-DD) the experience was added; newest is listed first. */
  readonly added: string;
}

const metas = import.meta.glob<ExperienceMeta>('../play/*/meta.json', {
  eager: true,
  import: 'default',
});

const list = document.querySelector('#list');
if (!list) throw new Error('Gallery markup is missing #list');

const entries = Object.entries(metas)
  .map(([path, meta]) => ({ slug: path.split('/').at(-2) ?? '', meta }))
  .sort((a, b) => b.meta.added.localeCompare(a.meta.added));

for (const { slug, meta } of entries) {
  const title = document.createElement('strong');
  title.textContent = meta.title;
  const description = document.createElement('span');
  description.textContent = meta.description;
  const link = document.createElement('a');
  link.href = `./play/${slug}/`;
  link.append(title, description);
  const item = document.createElement('li');
  item.append(link);
  list.append(item);
}
