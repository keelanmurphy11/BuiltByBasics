/**
 * Creates (or updates) the "AI vs Human Coaching" article in Sanity as a DRAFT,
 * from studio/data/articles/ai-vs-human-coaching.md (intro) and
 * ai-vs-human-coaching.pdf (the paper, uploaded and shown below the intro).
 * Nothing goes live until you open it in Studio and click Publish.
 *
 * Usage:
 *   npm run draft:ai-coaching             (needs SANITY_API_WRITE_TOKEN in studio/.env)
 *   npm run draft:ai-coaching -- --dry-run   (prints the document, sends nothing)
 *
 * Markdown supported: ## / ### headings, "- " bullets, "> " quotes, **bold**,
 * and lines starting with "!! " become Key point callouts.
 */

import { createClient } from '@sanity/client';
import { config } from 'dotenv';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: join(__dirname, '..', '.env') });

const DRY_RUN = process.argv.includes('--dry-run');
const SLUG = 'ai-vs-human-coaching';

const SUMMARY =
  'Can an AI coach replace a human one? My review of 10 recent studies comparing AI, human and hybrid coaching, and what each does best.';

// The paper is about a 15-minute read; the intro alone would show "1 min read".
const READING_TIME_MINUTES = 15;

let keyCounter = 0;
const nextKey = (prefix: string) => `${prefix}${++keyCounter}`;

function parseInline(text: string) {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part) => {
      const bold = part.startsWith('**') && part.endsWith('**');
      return {
        _type: 'span',
        _key: nextKey('s'),
        text: bold ? part.slice(2, -2) : part,
        marks: bold ? ['strong'] : [],
      };
    });
}

function block(style: string, text: string, listItem?: 'bullet') {
  return {
    _type: 'block',
    _key: nextKey('b'),
    style,
    markDefs: [],
    children: parseInline(text),
    ...(listItem ? { listItem, level: 1 } : {}),
  };
}

function markdownToBody(markdown: string) {
  const body: object[] = [];
  let paragraph: string[] = [];

  const flush = () => {
    if (paragraph.length) body.push(block('normal', paragraph.join(' ')));
    paragraph = [];
  };

  for (const raw of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    if (line.startsWith('# ')) { flush(); continue; } // title is its own field
    if (line.startsWith('### ')) { flush(); body.push(block('h3', line.slice(4))); continue; }
    if (line.startsWith('## ')) { flush(); body.push(block('h2', line.slice(3))); continue; }
    if (line.startsWith('> ')) { flush(); body.push(block('blockquote', line.slice(2))); continue; }
    if (line.startsWith('- ')) { flush(); body.push(block('normal', line.slice(2), 'bullet')); continue; }
    if (line.startsWith('!! ')) {
      flush();
      body.push({ _type: 'keyPoint', _key: nextKey('k'), text: line.slice(3) });
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return body;
}

const markdown = readFileSync(join(__dirname, '..', 'data', 'articles', `${SLUG}.md`), 'utf8');
const title = markdown.match(/^# (.+)$/m)?.[1]?.trim() ?? 'AI vs Human Coaching';

const pdfPath = join(__dirname, '..', 'data', 'articles', `${SLUG}.pdf`);

const doc: { _id: string; _type: string; body: object[]; [field: string]: unknown } = {
  _id: `drafts.article-${SLUG}`,
  _type: 'article',
  title,
  slug: { _type: 'slug', current: SLUG },
  summary: SUMMARY,
  status: 'published',
  publishedAt: new Date().toISOString(),
  body: markdownToBody(markdown),
  evidenceLevel: 'review',
  difficulty: 'beginner',
  featured: false,
  popularityScore: 0,
  readingTime: READING_TIME_MINUTES,
};

if (DRY_RUN) {
  const out = join(__dirname, '..', 'data', 'articles', `${SLUG}.preview.json`);
  writeFileSync(out, JSON.stringify(doc, null, 2));
  console.log(`Dry run: wrote ${out} (${doc.body.length} body blocks). PDF not uploaded.`);
  process.exit(0);
}

const projectId = process.env.SANITY_STUDIO_PROJECT_ID;
const token = process.env.SANITY_API_WRITE_TOKEN;
if (!projectId || !token) {
  console.error('Set SANITY_STUDIO_PROJECT_ID and SANITY_API_WRITE_TOKEN in studio/.env');
  process.exit(1);
}

const client = createClient({
  projectId,
  dataset: process.env.SANITY_STUDIO_DATASET || 'production',
  apiVersion: '2024-01-01',
  token,
  useCdn: false,
});

async function run() {
  const asset = await client.assets.upload('file', readFileSync(pdfPath), {
    filename: `${SLUG}.pdf`,
    contentType: 'application/pdf',
  });
  doc.pdf = { _type: 'file', asset: { _type: 'reference', _ref: asset._id } };
  await client.createOrReplace(doc);
  console.log(`Draft saved: "${title}" with PDF. Open it in Studio, review, then click Publish.`);
}

run().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
