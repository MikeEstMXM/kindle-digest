/**
 * Run the web UI on sample data, with no network, no feeds fetched and no
 * scheduler. For looking at the pages (and for scripts/layout_check.py).
 *
 *   PORT=3000 npx tsx scripts/sample-server.ts
 *
 * An in-memory database, one account (mharm) with the password below, three
 * folders of articles (one excluded), a failed and a sent delivery, and a few
 * published issues (tiny real .mobi files with a plain-colour cover, so the archive
 * pages keep them and show thumbnails). Needs test/helpers (it is a dev tool, not shipped).
 * Nothing here touches a real data directory.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DateTime } from 'luxon';
import sharp from 'sharp';
import { buildMobi } from '../test/helpers/mobi.js';
import { openDb, OWNER_USER_ID } from '../src/db/schema.js';
import { RunLogRepo, SelectionRepo, SettingsRepo, DeliveryRepo } from '../src/db/repositories.js';
import { ArticleRepo, FeedRepo, FolderSettingsRepo } from '../src/db/feedRepos.js';
import { IssueRepo } from '../src/db/issueRepo.js';
import { ReaderClient } from '../src/reader/client.js';
import type { AppContext } from '../src/app/context.js';
import { buildServer } from '../src/web/server.js';

export const SAMPLE_PASSWORD = 'sample-password-123';

const db = openDb(':memory:');
const feeds = new FeedRepo(db, OWNER_USER_ID);
const articles = new ArticleRepo(db, OWNER_USER_ID);
const delivery = new DeliveryRepo(db, OWNER_USER_ID);
const ctx: AppContext = {
  env: {
    port: 3000,
    appBaseUrl: 'http://localhost:3000',
    databasePath: ':memory:',
    smtp: { port: 587, secure: false },
    defaults: { deliveryTime: '06:30', timezone: 'UTC', deliveryMode: 'download' },
    fulltextMinChars: 1800,
    digestDir: mkdtempSync(join(tmpdir(), 'kd-sample-digests-')),
    deliveryMaxAttempts: 5,
    buildConcurrency: 1,
    kindleDir: mkdtempSync(join(tmpdir(), 'kd-sample-kindle-')),
    kindleKeepIssues: 0,
    sessionSecret: 'sample-secret',
    ebookConvertBin: 'ebook-convert',
    convertTimeoutMs: 1000,
  },
  db,
  userId: OWNER_USER_ID,
  settings: new SettingsRepo(db, OWNER_USER_ID),
  selection: new SelectionRepo(db),
  runLog: new RunLogRepo(db),
  delivery,
  feeds,
  articles,
  folderSettings: new FolderSettingsRepo(db, OWNER_USER_ID),
  issues: new IssueRepo(db, OWNER_USER_ID),
  readerClient: () => new ReaderClient(feeds, articles),
};

const now = Date.now();
const hoursAgo = (h: number): number => now - h * 3600_000;
const seed: Record<string, { feed: string; title: string; url: string; articles: [string, number][] }[]> = {
  Longreads: [
    {
      feed: 'The Browser',
      title: 'The Browser',
      url: 'https://browser.example/feed',
      articles: [
        ['The quiet economics of night trains', 3],
        ['A short history of the index fund, from a pamphlet in 1975 to the thing most of us own without knowing it', 5],
      ],
    },
    {
      feed: 'FT Alphaville',
      title: 'FT Alphaville',
      url: 'https://alphaville.example/feed',
      articles: [['Why the Bank kept rates on hold', 7]],
    },
  ],
  Markets: [
    {
      feed: 'Marginal Revolution',
      title: 'Marginal Revolution',
      url: 'https://mr.example/feed',
      articles: [
        ['Assorted links', 2],
        ['What the yield curve is not telling you', 4],
      ],
    },
  ],
  Weekend: [
    {
      feed: 'Aeon',
      title: 'Aeon',
      url: 'https://aeon.example/feed',
      articles: [['On boredom', 30], ['The case for slow reading', 40]],
    },
  ],
};
for (const [folder, list] of Object.entries(seed)) {
  for (const f of list) {
    const feed = feeds.add(f.url, f.title, folder);
    articles.upsert(
      feed.id,
      f.articles.map(([title, h], i) => ({
        guid: `${f.url}#${i}`,
        title,
        url: `${f.url}/${i}`,
        contentHtml: '<p>Sample.</p>',
        publishedAt: hoursAgo(h),
      })),
    );
  }
}
ctx.folderSettings.set('Weekend', 'weekly', 6);
feeds.setFetched(1, 'HTTP 503 from the server');

const today = DateTime.now().toISODate()!;
const yesterday = DateTime.now().minus({ days: 1 }).toISODate()!;
delivery.enqueue(today, 'Longreads');
const a = delivery.find(today, 'Longreads')!;
delivery.markBuilt(a.id, '/x.epub', 1000, 3);
delivery.markPublished(a.id, '/x.mobi');
delivery.enqueue(yesterday, 'Markets');
const b = delivery.find(yesterday, 'Markets')!;
delivery.recordFailure(b.id, 'ebook-convert exited with status 1: could not read the cover', {
  retry: false,
  nextAttemptAt: now,
  hasBuild: false,
});

const toggled = await ctx.readerClient().getRecentByFolder('Longreads', now - 24 * 3600_000);
if (toggled[1]) ctx.selection.setIncluded(today, toggled[1].itemId, 'Longreads', false);

const covers: Record<string, string> = { longreads: '#2b355e', markets: '#a63d32', weekend: '#cca481' };
for (const [slug, folder] of [['longreads', 'Longreads'], ['markets', 'Markets'], ['weekend', 'Weekend']] as const) {
  const cover = await sharp({ create: { width: 300, height: 400, channels: 3, background: covers[slug] } })
    .jpeg()
    .toBuffer();
  for (let d = 0; d < 3; d++) {
    const date = DateTime.now().minus({ days: d * 2 }).toISODate()!;
    const fileName = `${slug}-${date}.mobi`;
    const file = buildMobi({ title: folder, cover });
    mkdirSync(join(ctx.env.kindleDir, slug), { recursive: true });
    writeFileSync(join(ctx.env.kindleDir, slug, fileName), file);
    // The index says 1.4 MB and up; the file is tiny. Only the index's number is shown.
    ctx.issues.record({ slug, folder, issueDate: date, fileName, bytes: 1_400_000 + d * 90_000 });
  }
}

const app = buildServer(ctx, undefined, { auth: { cost: { N: 1024, r: 8, p: 1 } } });
const setupPage = await app.inject('/setup');
const token = /name="_csrf" value="([^"]+)"/.exec(setupPage.body)![1];
await app.inject({
  method: 'POST',
  url: '/setup',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  payload: new URLSearchParams({ _csrf: token, password: SAMPLE_PASSWORD, confirm: SAMPLE_PASSWORD }).toString(),
});
await app.listen({ port: Number(process.env.PORT ?? 3000), host: process.env.HOST ?? '0.0.0.0' });
console.log(`sample server up; sign in as mharm / ${SAMPLE_PASSWORD}`);
