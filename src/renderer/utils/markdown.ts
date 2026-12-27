import DOMPurify from 'dompurify';
import { marked } from 'marked';
import type { ChatEntityRef, ChatSourceRef } from '../../shared/types';

marked.setOptions({
  gfm: true,
  breaks: true,
});

/**
 * Normalizes `entities` from RB/AB (`Record<string, ChatEntityRef>` when non-empty, or `[]` when empty)
 * and deduplicates them against `sources` by resolved URL so cards never render twice.
 */
export function normalizeReplyLinks(
  entities: Record<string, ChatEntityRef> | ChatEntityRef[] | undefined,
  sources: ChatSourceRef[] | undefined,
  resolveUrl: (href: string) => string,
): Array<{ key: string; label: string; url: string }> {
  const seenUrls = new Set<string>();
  const result: Array<{ key: string; label: string; url: string }> = [];

  const entList: ChatEntityRef[] = Array.isArray(entities)
    ? entities
    : entities && typeof entities === 'object'
      ? Object.values(entities)
      : [];

  for (const ent of entList) {
    if (!ent || typeof ent !== 'object' || !ent.url) continue;
    const fullUrl = resolveUrl(ent.url);
    if (seenUrls.has(fullUrl)) continue;
    seenUrls.add(fullUrl);
    result.push({
      key: ent.slug || fullUrl,
      label: ent.name || ent.slug || fullUrl,
      url: fullUrl,
    });
  }

  for (const src of Array.isArray(sources) ? sources : []) {
    if (!src || typeof src !== 'object' || !src.url) continue;
    const fullUrl = resolveUrl(src.url);
    if (seenUrls.has(fullUrl)) continue;
    seenUrls.add(fullUrl);
    result.push({
      key: fullUrl,
      label: src.title || src.name || src.url,
      url: fullUrl,
    });
  }

  return result;
}

/**
 * Converts assistant markdown (or server HTML) into sanitized HTML,
 * preserving zero-token tabs (`data-ai-tabs`, `data-tab-idx`, `data-tab-panel`) and `.ai-stat-strip`,
 * and resolving relative site links (`/rfab/...`, `/gamma/...`) against the active site base URL.
 */
export function renderSafeMarkdown(
  markdown: string,
  answerHtml: string | undefined,
  resolveUrl: (href: string) => string,
): string {
  const cleanedMd = stripCustomBuilderTags(markdown || '');
  const rawHtml = answerHtml && answerHtml.trim() ? answerHtml : (marked.parse(cleanedMd) as string);

  const sanitized = DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    ADD_ATTR: [
      'target',
      'rel',
      'data-entity-slug',
      'data-tint',
      'data-ai-tabs',
      'data-tab-idx',
      'data-tab-panel',
      'class',
    ],
  });

  if (typeof document !== 'undefined') {
    const container = document.createElement('div');
    container.innerHTML = sanitized;
    for (const anchor of Array.from(container.querySelectorAll('a'))) {
      const rawHref = anchor.getAttribute('href') || '';
      if (!rawHref || rawHref.startsWith('#') || rawHref.toLowerCase().startsWith('javascript:')) {
        anchor.removeAttribute('href');
        continue;
      }
      anchor.setAttribute('href', resolveUrl(rawHref));
      if (!anchor.hasAttribute('data-entity-slug')) {
        anchor.setAttribute('target', '_blank');
        anchor.setAttribute('rel', 'noopener noreferrer');
      }
    }
    for (const table of Array.from(container.querySelectorAll('table'))) {
      if (table.parentElement?.classList.contains('ai-table-wrap')) continue;
      const wrap = document.createElement('div');
      wrap.className = 'ai-table-wrap';
      table.parentNode?.insertBefore(wrap, table);
      wrap.appendChild(table);
    }
    return container.innerHTML;
  }

  // Fallback for Node test environments without DOM
  return sanitized.replace(/href="(\/[^"]*)"/g, (_m, rel: string) => `href="${resolveUrl(rel)}" target="_blank" rel="noopener noreferrer"`);
}

export function stripCustomBuilderTags(md: string): string {
  return md
    .replace(/\[\[tabs\]\]|\[\[\/tabs\]\]/gi, '')
    .replace(/\[\[tab:([^\]]+)\]\]/gi, '\n#### $1\n')
    .replace(/\[\[\/tab\]\]/gi, '\n')
    .replace(/\[\[stats:([^\]]+)\]\]/gi, (_m, inner: string) => `\n*${inner.replace(/\|/g, ' · ')}*\n`);
}

export function stripMarkdownForSpeech(markdown: string): string {
  return stripCustomBuilderTags(markdown || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[#*_`~>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
