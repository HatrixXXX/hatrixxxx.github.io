import type MiniSearch from 'minisearch';
import { excerptForMatch, normalizeSearchText, searchTerms, tokenizeSearchText, type SearchDocument } from '@/lib/search';

const RESULT_LIMIT = 20;
let indexPromise: Promise<MiniSearch<SearchDocument>> | undefined;
let searchRequest = 0;

function overlay(): HTMLDialogElement | null {
  return document.querySelector<HTMLDialogElement>('[data-search-overlay]');
}

async function searchIndex(): Promise<MiniSearch<SearchDocument>> {
  if (!indexPromise) {
    indexPromise = Promise.all([
      import('minisearch'),
      fetch('/search-index.json').then((response) => {
        if (!response.ok) throw new Error(`Search index request failed: ${response.status}`);
        return response.json() as Promise<SearchDocument[]>;
      })
    ])
      .then(async ([{ default: MiniSearch }, documents]) => {
        const index = new MiniSearch<SearchDocument>({
          fields: ['title', 'description', 'text'],
          storeFields: ['url', 'title', 'locked', 'paragraphs'],
          tokenize: tokenizeSearchText
        });
        await index.addAllAsync(documents, { chunkSize: 5 });
        return index;
      });
  }
  const activePromise = indexPromise;
  try {
    return await activePromise;
  } catch (error) {
    if (indexPromise === activePromise) indexPromise = undefined;
    throw error;
  }
}

async function openSearch(): Promise<void> {
  const dialog = overlay();
  const input = dialog?.querySelector<HTMLInputElement>('[data-search-input]');
  if (!dialog || !input) return;
  if (!dialog.open) dialog.showModal();
  input.focus();
  const status = dialog.querySelector<HTMLElement>('[data-search-status]');
  if (status) status.textContent = '正在载入搜索索引…';
  try {
    await searchIndex();
    if (!dialog.open || !input.isConnected) return;
    if (input.value.trim()) await renderResults(input);
    else if (status) status.textContent = '输入关键词开始搜索';
  } catch {
    if (status && dialog.open && input.isConnected) status.textContent = '搜索索引暂时无法载入';
  }
}

function closeSearch(): void {
  searchRequest += 1;
  const dialog = overlay();
  if (dialog?.open) dialog.close();
}

function appendHighlightedText(parent: HTMLElement, text: string, query: string): void {
  const terms = searchTerms(query);
  if (terms.length === 0) {
    parent.textContent = text;
    return;
  }

  const escapedTerms = terms
    .sort((left, right) => right.length - left.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const matcher = new RegExp(escapedTerms.join('|'), 'giu');
  let cursor = 0;
  for (const match of text.matchAll(matcher)) {
    const index = match.index ?? 0;
    parent.append(document.createTextNode(text.slice(cursor, index)));
    const mark = document.createElement('mark');
    mark.textContent = match[0];
    parent.append(mark);
    cursor = index + match[0].length;
  }
  parent.append(document.createTextNode(text.slice(cursor)));
}

async function renderResults(input: HTMLInputElement): Promise<void> {
  const request = ++searchRequest;
  const dialog = input.closest<HTMLDialogElement>('[data-search-overlay]');
  const results = dialog?.querySelector<HTMLOListElement>('[data-search-results]');
  const status = dialog?.querySelector<HTMLElement>('[data-search-status]');
  if (!results || !status) return;
  results.replaceChildren();
  const query = input.value.trim();
  if (!query) {
    status.textContent = '输入关键词开始搜索';
    return;
  }

  try {
    const index = await searchIndex();
    if (request !== searchRequest || !input.isConnected || input.value.trim() !== query) return;
    const matches = index
      .search(query, { prefix: true, fuzzy: 0.2, combineWith: 'AND' })
      .filter((match) => {
        if (match.locked) return false;
        try {
          const target = new URL(String(match.url), window.location.origin);
          if (target.origin !== window.location.origin) return false;
        } catch {
          return false;
        }
        const terms = searchTerms(query);
        const haystack = normalizeSearchText([match.title, ...(match.paragraphs ?? [])].join(' '));
        return terms.every((term) => haystack.includes(term));
      })
      .slice(0, RESULT_LIMIT);
    status.textContent = matches.length > 0 ? `找到 ${matches.length} 条结果` : '没有找到相关内容';
    for (const match of matches) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      const title = document.createElement('strong');
      const excerpt = document.createElement('span');
      excerpt.dataset.searchExcerpt = '';
      const target = new URL(String(match.url), window.location.origin);
      if (target.pathname.startsWith('/posts/')) target.searchParams.set('q', query);
      link.href = `${target.pathname}${target.search}${target.hash}`;
      link.dataset.searchResult = '';
      title.textContent = String(match.title);
      appendHighlightedText(excerpt, excerptForMatch(match.paragraphs ?? [], query), query);
      link.append(title, excerpt);
      item.append(link);
      results.append(item);
    }
  } catch {
    if (request === searchRequest && input.isConnected) status.textContent = '搜索索引暂时无法载入';
  }
}

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    void openSearch();
  } else if (event.key === 'Escape') {
    closeSearch();
  }
});

document.addEventListener('astro:before-swap', () => { searchRequest += 1; });

document.addEventListener('astro:page-load', () => {
  const { pathname, searchParams } = new URL(window.location.href);
  if (pathname === '/creation/') {
    const project = searchParams.get('project');
    if (project && /^\d+$/.test(project)) queueMicrotask(() => {
      document.querySelector<HTMLButtonElement>(`[data-project-badge="${project}"]`)?.click();
    });
  }
});

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  if (event.target.closest('[data-open-search]')) void openSearch();
  if (event.target.closest('[data-close-search], [data-search-result]')) closeSearch();
});

document.addEventListener('input', (event) => {
  if (event.target instanceof HTMLInputElement && event.target.matches('[data-search-input]')) {
    void renderResults(event.target);
  }
});
