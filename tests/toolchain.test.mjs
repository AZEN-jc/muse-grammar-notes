import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintMarkdown, lintAll, loadTopicsSchema } from '../src/lint.mjs';
import { extractMindmapMarkdown } from '../src/mindmap-extractor.mjs';
import { renderMarkdownToHtml } from '../src/renderer.mjs';
import { buildAll, extractMnemonics, extractPreviewSections, extractSearchIndex } from '../src/build.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('lintAll passes on current notes/ without errors', () => {
  const { files, errors, warnings } = lintAll(ROOT_DIR);
  assert.ok(files.length >= 1, 'Expected at least 1 note file');
  assert.deepEqual(errors, [], `Unexpected lint errors: ${JSON.stringify(errors)}`);
  assert.deepEqual(warnings, [], `Unexpected lint warnings: ${JSON.stringify(warnings)}`);
});

test('lintMarkdown catches frontmatter, heading skip, callout, and table errors', () => {
  const { topicIds } = loadTopicsSchema(ROOT_DIR);

  const badMd = `---
id: 99-unknown
title: 测试
order: "1"
---

# 测试

### 跳级标题

> [!unknown] 非法块
> 内容

| A | B |
| :--- | :--- |
| 1 | 2 | 3 |

- 这是一条故意写得非常非常长用于触发导图节点二十八字长度警告的测试列表项内容
`;

  const { errors, warnings } = lintMarkdown(badMd, 'notes/01-nouns.md', topicIds);
  const messages = errors.map((e) => e.message).join('\n');

  assert.match(messages, /summary/);
  assert.match(messages, /updated/);
  assert.match(messages, /不一致/);
  assert.match(messages, /未在 schema\/topics\.json 中注册/);
  assert.match(messages, /order 必须为数字/);
  assert.match(messages, /标题层级跳级/);
  assert.match(messages, /未定义的语义块类型/);
  assert.match(messages, /表格数据行列数/);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /超过 28 字/);
});

test('lintMarkdown handles escaped pipes inside table cells', () => {
  const { topicIds } = loadTopicsSchema(ROOT_DIR);
  const md = `---
id: 01-nouns
title: 名词
order: 1
summary: 测试转义竖线
updated: 2026-11-19
---

# 名词

| 表达式 | 含义 |
| :--- | :--- |
| a \\| b | 或运算 |
`;
  const { errors } = lintMarkdown(md, 'notes/01-nouns.md', topicIds);
  assert.deepEqual(errors, []);
});

test('extractMindmapMarkdown strips tables, why, formula, errata, and extra phrases while matching heading slugs', () => {
  const samplePath = path.join(ROOT_DIR, 'notes', '01-nouns.md');
  const raw = fs.readFileSync(samplePath, 'utf8');

  const mindmap = extractMindmapMarkdown(raw);
  const { html } = renderMarkdownToHtml(raw);

  // Keeps headings as slugged links & concise bullets & mnemonic/trap icons
  assert.match(mindmap, /# \[名词\]\(#名词\)/);
  assert.match(mindmap, /## \[可数名词复数变化规则\]\(#可数名词复数变化规则\)/);
  assert.match(mindmap, /- 💡 记忆口诀/);
  assert.match(mindmap, /- ⚠️ 考试易错坑/);

  // Strips == marks from mindmap text
  assert.doesNotMatch(mindmap, /==/);

  // Excludes table rows, [!why], [!formula], [!errata], and 顺带拓展短语
  assert.doesNotMatch(mindmap, /potatoes/);
  assert.doesNotMatch(mindmap, /底层逻辑/);
  assert.doesNotMatch(mindmap, /双重所有格公式/);
  assert.doesNotMatch(mindmap, /原稿勘误/);
  assert.doesNotMatch(mindmap, /顺带拓展短语/);
  assert.doesNotMatch(mindmap, /in need/);

  // Every slug in mindmap exists as an id in rendered HTML
  const slugMatches = [...mindmap.matchAll(/\(#([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(slugMatches.length >= 4);
  for (const slug of slugMatches) {
    assert.ok(html.includes(`id="${slug}"`), `Missing heading id="${slug}" in rendered HTML`);
  }
});

test('renderMarkdownToHtml renders all 5 callout cards and cloze marks', () => {
  const samplePath = path.join(ROOT_DIR, 'notes', '01-nouns.md');
  const raw = fs.readFileSync(samplePath, 'utf8');
  const { html } = renderMarkdownToHtml(raw);

  assert.match(html, /class="callout callout-why"/);
  assert.match(html, /class="callout callout-mnemonic"/);
  assert.match(html, /class="callout callout-trap"/);
  assert.match(html, /class="callout callout-formula"/);
  assert.match(html, /<details class="callout callout-errata">/);
  assert.match(html, /<mark class="cloze-mark"/);
  assert.match(html, /<div class="table-wrap"><table>/);
});

test('buildAll produces dist/index.html and dist/01-nouns.html', () => {
  const res = buildAll(ROOT_DIR);
  assert.ok(res.builtCount >= 1);
  assert.ok(fs.existsSync(path.join(res.distDir, 'index.html')));
  assert.ok(fs.existsSync(path.join(res.distDir, '01-nouns.html')));

  const chapterHtml = fs.readFileSync(path.join(res.distDir, '01-nouns.html'), 'utf8');
  assert.match(chapterHtml, /markmap-lib/);
  assert.match(chapterHtml, /clozeToggle/);
  assert.match(chapterHtml, /pageSearch/);
});

test('renderMarkdownToHtml preserves inline HTML in callout titles and = in cloze marks', () => {
  const md = `---
id: 01-nouns
title: 名词
order: 1
summary: test
updated: 2026-11-19
---

# 名词

> [!why] 为什么用 \`for\` 不用 \`of\`？
> 因为修饰的是事情，例如 ==a = b==。
`;
  const { html } = renderMarkdownToHtml(md);
  assert.match(html, /<span>为什么用 <code>for<\/code> 不用 <code>of<\/code>？<\/span>/);
  assert.match(html, /<div class="callout-body"><p>因为修饰的是事情，例如 <mark class="cloze-mark"[^>]*>a = b<\/mark>。<\/p>\s*<\/div>/);
});

test('createTopic scaffolds valid topic in temp workspace and collectNotesStatus reports it', async () => {
  const os = await import('node:os');
  const { createTopic } = await import('../src/new-topic.mjs');
  const { collectNotesStatus } = await import('../src/status.mjs');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muse-notes-test-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'schema'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'notes'), { recursive: true });
    fs.copyFileSync(path.join(ROOT_DIR, 'schema', 'topics.json'), path.join(tmpDir, 'schema', 'topics.json'));
    const existingTopics = loadTopicsSchema(tmpDir).topics;
    const expectedOrder = existingTopics.reduce((max, t) => Math.max(max, Number(t.order) || 0), -1) + 1;

    const res = createTopic({
      rootDir: tmpDir,
      id: '99-clauses',
      title: '从句专题',
      summary: '定语从句与状语从句',
    });

    assert.equal(res.id, '99-clauses');
    assert.equal(res.order, expectedOrder);
    assert.ok(fs.existsSync(res.notePath));

    const lintRes = lintAll(tmpDir);
    assert.deepEqual(lintRes.errors, []);

    const statusRows = collectNotesStatus(tmpDir);
    const created = statusRows.find((r) => r.id === '99-clauses');
    assert.ok(created && created.exists);
    assert.equal(created.clozeCount, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('extractMnemonics parses [!mnemonic] blocks, strips inline markdown including = in cloze, ignores code blocks, caps at 3 lines, and skips empty bodies', () => {
  const md = `
# 测试专题

> [!why] 非口诀块应忽略
> 这条不会被抽取。

\`\`\`markdown
> [!mnemonic] 代码块中的示例不应被抽取
> 忽略此行
\`\`\`

> [!mnemonic] 口诀 **一** ==重点==
> - 第一行 \`code\`
> * 第二行 **加粗**
> 第三行 ==a = b==
> 第四行应被截断

> [!mnemonic]
> 无标题时使用默认标题。

> [!mnemonic] 空内容块应跳过
>
`;

  const items = extractMnemonics(md, { id: '01-nouns', title: '名词', order: 1 });
  assert.equal(items.length, 2);

  assert.deepEqual(items[0], {
    topicId: '01-nouns',
    topicTitle: '名词',
    order: 1,
    title: '口诀 一 重点',
    lines: ['第一行 code', '第二行 加粗', '第三行 a = b'],
  });

  assert.deepEqual(items[1], {
    topicId: '01-nouns',
    topicTitle: '名词',
    order: 1,
    title: '记忆口诀',
    lines: ['无标题时使用默认标题。'],
  });

  assert.deepEqual(extractMnemonics('', { id: '00-empty', title: '空', order: 0 }), []);
});

test('extractPreviewSections returns up to 3 H2 headings, excludes extra phrases and code blocks, and cleans markdown', () => {
  const md = `
# 主标题
\`\`\`md
## 代码块内标题应忽略
\`\`\`
## **第一节** \`规则\`
### 子标题应忽略
## 顺带拓展短语（高频）
## 第二节 ==a = b==
## 第三节 辨析
## 第四节 应截断
`;

  assert.deepEqual(extractPreviewSections(md), [
    '第一节 规则',
    '第二节 a = b',
    '第三节 辨析',
  ]);
  assert.deepEqual(extractPreviewSections(''), []);
});

test('buildAll injects valid MNEMONICS_JSON, previewSections, and editorial UI hooks in index and chapter pages', () => {
  const res = buildAll(ROOT_DIR);
  const indexHtml = fs.readFileSync(path.join(res.distDir, 'index.html'), 'utf8');
  const chapterHtml = fs.readFileSync(path.join(res.distDir, '01-nouns.html'), 'utf8');

  // Verify index template hooks
  for (const hook of ['chipMark', 'motionToggle', 'museModal', 'coverProgress', 'topicChart', 'mnemonicGrid']) {
    assert.ok(indexHtml.includes(`id="${hook}"`), `Missing #${hook} in dist/index.html`);
  }
  assert.doesNotMatch(indexHtml, /\{\{[A-Z_]+\}\}/, 'Unresolved template placeholder in dist/index.html');

  // Verify injected JSON payloads are valid JSON and populated
  const topicsMatch = indexHtml.match(/const TOPICS = (\[.*\]);/);
  const mnemonicsMatch = indexHtml.match(/const MNEMONICS = (\[.*\]);/);
  assert.ok(topicsMatch, 'Missing TOPICS JSON in dist/index.html');
  assert.ok(mnemonicsMatch, 'Missing MNEMONICS JSON in dist/index.html');

  const topics = JSON.parse(topicsMatch[1]);
  const mnemonics = JSON.parse(mnemonicsMatch[1]);
  assert.ok(topics.length >= 7);
  assert.ok(topics.every((t) => Array.isArray(t.previewSections) && t.previewSections.length >= 1));
  assert.ok(mnemonics.length >= 3, 'Expected at least 3 extracted mnemonics across notes');
  assert.ok(mnemonics.every((m) => m.topicId && m.title && Array.isArray(m.lines) && m.lines.length > 0));

  // Verify chapter template hooks, styled heading anchors/errata hint, and safe JSON topic constants
  for (const hook of ['splitResizer', 'motionToggle', 'clozeToggle', 'copyMuseTopicBtn', 'fitMindmapBtn']) {
    assert.ok(chapterHtml.includes(`id="${hook}"`), `Missing #${hook} in dist/01-nouns.html`);
  }
  assert.match(chapterHtml, /const TOPIC_ID = "01-nouns";/);
  assert.match(chapterHtml, /const TOPIC_TITLE = "名词";/);
  assert.match(chapterHtml, /\.heading-anchor\s*\{/);
  assert.match(chapterHtml, /\.callout-toggle-hint\s*\{/);
  assert.match(chapterHtml, /class="callout callout-mnemonic"/);
  assert.doesNotMatch(chapterHtml, /\{\{[A-Z_]+\}\}/, 'Unresolved template placeholder in dist/01-nouns.html');
});

test('extractSearchIndex matches rendered HTML slugs, skips code/errata blocks, and builds clean snippets', () => {
  const md = `---
id: 04-articles
title: 冠词
order: 4
summary: test
updated: 2026-11-20
---

# 冠词

## 重复标题

- 核心：==in hospital== 住院

\`\`\`markdown
## 代码块中的标题不应被索引
in_code_block_token
\`\`\`

### 重复标题

| 短语 | 含义 |
| :--- | :--- |
| \`a university\` | 辅音音素开头 |

#### 四级小节并入父级
补充内容 \`for sb.\`

> [!errata] 原稿勘误
> 原稿拼写错误 Chiner 不应进入搜索摘要。
`;

  const entries = extractSearchIndex(md, { id: '04-articles', title: '冠词', order: 4 });
  const { html } = renderMarkdownToHtml(md);

  assert.equal(entries.length, 2);
  assert.equal(entries[0].slug, '重复标题');
  assert.equal(entries[1].slug, '重复标题-1');
  for (const entry of entries) {
    assert.ok(html.includes(`id="${entry.slug}"`), `Slug ${entry.slug} not found in rendered HTML`);
  }

  assert.match(entries[0].snippet, /in hospital/);
  assert.doesNotMatch(entries[0].snippet, /==|in_code_block_token/);
  assert.match(entries[1].snippet, /a university/);
  assert.match(entries[1].snippet, /四级小节并入父级/);
  assert.match(entries[1].snippet, /for sb\./);
  assert.doesNotMatch(entries[1].snippet, /Chiner/);

  assert.deepEqual(extractSearchIndex('', { id: '00-empty', title: '空', order: 0 }), []);
});

test('buildAll emits dist/search-index.json with valid slugs and wires Command Palette, review/star hooks, and @media print', () => {
  const res = buildAll(ROOT_DIR);
  const indexJsonPath = path.join(res.distDir, 'search-index.json');
  assert.ok(fs.existsSync(indexJsonPath), 'Missing dist/search-index.json');

  const searchIndex = JSON.parse(fs.readFileSync(indexJsonPath, 'utf8'));
  assert.ok(Array.isArray(searchIndex) && searchIndex.length >= 20);

  // Every slug in search-index.json must match an actual rendered id="..." in its chapter HTML
  const chapterCache = new Map();
  for (const item of searchIndex) {
    if (!chapterCache.has(item.topicId)) {
      chapterCache.set(item.topicId, fs.readFileSync(path.join(res.distDir, `${item.topicId}.html`), 'utf8'));
    }
    const chHtml = chapterCache.get(item.topicId);
    assert.ok(
      chHtml.includes(`id="${item.slug}"`),
      `Search index slug "${item.slug}" missing in dist/${item.topicId}.html`
    );
  }

  // Verify key Henan Zhuanshengben exam terms are searchable across the corpus
  const corpus = searchIndex.map((e) => `${e.heading} ${e.snippet}`).join('\n').toLowerCase();
  for (const kw of ['hospital', 'university', 'for sb', '反意疑问句']) {
    assert.ok(corpus.includes(kw.toLowerCase()), `Expected "${kw}" in dist/search-index.json`);
  }

  // Verify index.html Round 2 injections & hooks
  const indexHtml = fs.readFileSync(path.join(res.distDir, 'index.html'), 'utf8');
  const idxSearchMatch = indexHtml.match(/const SEARCH_INDEX = (\[.*\]);/);
  assert.ok(idxSearchMatch, 'Missing inline SEARCH_INDEX in dist/index.html');
  assert.equal(JSON.parse(idxSearchMatch[1]).length, searchIndex.length);
  for (const hook of ['cmdPalette', 'openCmdPalette', 'progressModeToggle', 'starredSection']) {
    assert.ok(indexHtml.includes(`id="${hook}"`), `Missing #${hook} in dist/index.html`);
  }
  assert.match(indexHtml, /\.energy-card\s*\{/);

  const mnemonicsMatch = indexHtml.match(/const MNEMONICS = (\[.*\]);/);
  const mnemonics = JSON.parse(mnemonicsMatch[1]);
  const mnemonicTopics = new Set(mnemonics.map((m) => m.topicId));
  const totalTopics = loadTopicsSchema(ROOT_DIR).topics.length;
  assert.equal(mnemonicTopics.size, totalTopics, `Expected [!mnemonic] coverage across all ${totalTopics} topics`);

  // Verify chapter.html Round 2 injections & hooks
  const chapterHtml = fs.readFileSync(path.join(res.distDir, '04-articles.html'), 'utf8');
  const chSearchMatch = chapterHtml.match(/const SEARCH_INDEX = (\[.*\]);/);
  assert.ok(chSearchMatch, 'Missing inline SEARCH_INDEX in dist/04-articles.html');
  assert.equal(JSON.parse(chSearchMatch[1]).length, searchIndex.length);
  for (const hook of ['cmdPalette', 'openCmdPalette', 'reviewToggle', 'reviewFooterBtn']) {
    assert.ok(chapterHtml.includes(`id="${hook}"`), `Missing #${hook} in dist/04-articles.html`);
  }
  assert.match(chapterHtml, /\.heading-star\s*\{/);
  assert.match(chapterHtml, /@media print\s*\{/);
  assert.match(chapterHtml, /\.callout-toggle-hint,/);
  assert.match(chapterHtml, /window\.addEventListener\('pageshow'/);
  assert.match(chapterHtml, /window\.addEventListener\('storage'/);
  assert.match(chapterHtml, /str\.matchAll\(re\)/);
  assert.match(indexHtml, /str\.matchAll\(re\)/);
  assert.match(indexHtml, /userPinnedProgressMode/);
  assert.doesNotMatch(chapterHtml, /\{\{[A-Z_]+\}\}/, 'Unresolved template placeholder in dist/04-articles.html');
});

test('extractSearchIndex strips optional ATX closing hashes to match marked slugs', () => {
  const md = `---
id: 04-articles
title: 冠词
order: 4
summary: test
updated: 2026-11-20
---

# 冠词

## 闭合标题 ##

- 测试内容
`;
  const entries = extractSearchIndex(md, { id: '04-articles', title: '冠词', order: 4 });
  const { html } = renderMarkdownToHtml(md);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].heading, '闭合标题');
  assert.equal(entries[0].slug, '闭合标题');
  assert.ok(html.includes(`id="${entries[0].slug}"`));
});

test('extractClozeCards extracts safe cloze segments and buildAll wires Round 3 desktop/mobile UX', async () => {
  const { extractClozeCards } = await import('../src/build.mjs');
  const md = `---
id: 01-nouns
title: 名词
order: 1
summary: test
updated: 2026-11-21
---

# 名词

## 核心规则

- 等式测试：==a = b== 成立
\`\`\`md
- 代码块内 ==ignored==
\`\`\`

> [!errata] 原稿勘误
> - 原稿 ==errata_ignored==
`;
  const cards = extractClozeCards(md, { id: '01-nouns', title: '名词', order: 1 });
  assert.equal(cards.length, 1);
  assert.equal(cards[0].slug, '核心规则');
  assert.ok(cards[0].parts.some((p) => p.isCloze && p.text === 'a = b'));

  const res = buildAll(ROOT_DIR);
  assert.ok(res.clozeDeckCount >= 50, 'Expected substantial cloze quiz deck');

  const indexHtml = fs.readFileSync(path.join(res.distDir, 'index.html'), 'utf8');
  assert.match(indexHtml, /id="energyCard"/);
  assert.match(indexHtml, /id="quizModal"/);
  assert.match(indexHtml, /const CLOZE_DECK = \[/);
  assert.doesNotMatch(indexHtml, /\{\{[A-Z_]+\}\}/);

  const chapterHtml = fs.readFileSync(path.join(res.distDir, '01-nouns.html'), 'utf8');
  assert.match(chapterHtml, /\.workspace\.mode-doc\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
  assert.match(chapterHtml, /initialExpandLevel:\s*2/);
  assert.match(chapterHtml, /maxWidth:\s*220/);
  assert.match(chapterHtml, /id="mobileDock"/);
  assert.match(chapterHtml, /id="mobileSheet"/);
  assert.match(chapterHtml, /function undoTodayReview\(\)/);
  assert.doesNotMatch(chapterHtml, /\{\{[A-Z_]+\}\}/);
});

test('Phase 1 grammar accuracy revisions and SKILL.md rules are enforced across notes', () => {
  const nouns = fs.readFileSync(path.join(ROOT_DIR, 'notes', '01-nouns.md'), 'utf8');
  assert.doesNotMatch(nouns, /Negro/i, 'Outdated/offensive example word must be removed');
  assert.match(nouns, /一个民族/);
  assert.match(nouns, /chiefs/);
  assert.match(nouns, /quantities== of/);
  assert.match(nouns, /a distance of 500 meters/);
  assert.match(nouns, /habit ==to get up== early/);

  const pronouns = fs.readFileSync(path.join(ROOT_DIR, 'notes', '02-pronouns.md'), 'utf8');
  assert.match(pronouns, /I have some story books\./);

  const verbs = fs.readFileSync(path.join(ROOT_DIR, 'notes', '05-verbs.md'), 'utf8');
  assert.match(verbs, /\| 实义动词 \| `dare sb\. to do sth\.`/);
  assert.match(verbs, /She told me that it ==might== be true\./);

  const skill = fs.readFileSync(path.join(ROOT_DIR, 'SKILL.md'), 'utf8');
  assert.match(skill, /严守手写原稿进度边界/);
});

test('Phase 2 & 3: spaced-repetition mistake tracker, deep cloze, and cross-topic related links have zero dead targets', () => {
  const res = buildAll(ROOT_DIR);
  const indexHtml = fs.readFileSync(path.join(res.distDir, 'index.html'), 'utf8');
  for (const id of ['mistakesSection', 'startMistakeQuizBtn', 'quizWrongBtn', 'quizRightBtn']) {
    assert.ok(indexHtml.includes(`id="${id}"`), `Missing #${id} in dist/index.html`);
  }
  assert.match(indexHtml, /STAGE_INTERVAL_DAYS = \[0, 1, 3, 7\]/);

  const deckMatch = indexHtml.match(/const CLOZE_DECK = (\[.*\]);/);
  assert.ok(deckMatch, 'Expected CLOZE_DECK in dist/index.html');
  const deck = JSON.parse(deckMatch[1]);
  assert.ok(deck.every((c) => typeof c.cardId === 'string' && c.cardId.includes('::')));

  // Verify every cross-topic related link in schema/topics.json resolves to a real file and heading id
  const { topics } = loadTopicsSchema(ROOT_DIR);
  for (const topic of topics) {
    const chHtml = fs.readFileSync(path.join(res.distDir, `${topic.id}.html`), 'utf8');
    assert.match(chHtml, /id="deepClozeBtn"/);
    assert.match(chHtml, /function captureInPageMistake/);
    assert.match(chHtml, /class="related-pill"/);

    for (const rel of topic.related || []) {
      const [filePart, hashPart] = rel.href.split('#');
      const targetPath = path.join(res.distDir, filePart);
      assert.ok(fs.existsSync(targetPath), `Missing related target file ${filePart} from ${topic.id}`);
      if (hashPart) {
        const targetHtml = fs.readFileSync(targetPath, 'utf8');
        assert.ok(
          targetHtml.includes(`id="${hashPart}"`),
          `Broken related anchor #${hashPart} in ${filePart} (referenced by ${topic.id})`
        );
      }
    }
  }
});

test('Topics 07-10 and 06 imperatives compile cleanly with tense-voice master matrix and corrected body text', () => {
  const res = buildAll(ROOT_DIR);
  const { topics } = loadTopicsSchema(ROOT_DIR);
  assert.equal(topics.length, 11);
  assert.equal(res.builtCount, 11);

  for (const id of ['07-adjectives-adverbs', '08-prepositions', '09-conjunctions', '10-tenses-voice']) {
    const htmlPath = path.join(res.distDir, `${id}.html`);
    assert.ok(fs.existsSync(htmlPath), `Missing dist/${id}.html`);
  }

  // Verify tense & passive master table covers all core tenses and voice breakdown
  const tenseMd = fs.readFileSync(path.join(ROOT_DIR, 'notes', '10-tenses-voice.md'), 'utf8');
  const tenseBody = tenseMd.split('> [!errata]')[0];
  for (const marker of ['一般现在时', '一般过去时', '一般将来时', '过去将来时', '现在进行时', '过去进行时', '将来进行时', '现在完成时', '过去完成时', '将来完成时', '现在完成进行时', '主将从现', 'had no sooner']) {
    assert.ok(tenseBody.includes(marker), `Expected "${marker}" in notes/10-tenses-voice.md`);
  }
  assert.doesNotMatch(tenseBody, /are\/is\/are \+ being|significanthly|har hair|every thing/);

  // Verify merged 07-adjectives-adverbs preserves earlier sections and adds comparison & multiples cleanly
  const adjBody = fs.readFileSync(path.join(ROOT_DIR, 'notes', '07-adjectives-adverbs.md'), 'utf8').split('> [!errata]')[0];
  assert.match(adjBody, /形容词与副词的原级比较/);
  assert.match(adjBody, /more funny than humorous/);
  assert.match(adjBody, /twenty-five times ==the size of== Japan/);
  assert.doesNotMatch(adjBody, /He is more funnier|aexpensive|harf/);

  const prepBody = fs.readFileSync(path.join(ROOT_DIR, 'notes', '08-prepositions.md'), 'utf8').split('> [!errata]')[0];
  assert.match(prepBody, /beneath/);
  assert.match(prepBody, /five-thousand-year/);
  assert.doesNotMatch(prepBody, /benearth|pensil|crowdo/);

  const conjBody = fs.readFileSync(path.join(ROOT_DIR, 'notes', '09-conjunctions.md'), 'utf8').split('> [!errata]')[0];
  assert.match(conjBody, /We were coming to see you/);
  assert.doesNotMatch(conjBody, /comeing/);

  // Verify 06-sentences preserves 五大基本句型 + adds imperatives + keeps 待补充 placeholder
  const sentMd = fs.readFileSync(path.join(ROOT_DIR, 'notes', '06-sentences.md'), 'utf8');
  assert.match(sentMd, /主谓双宾结构/);
  assert.match(sentMd, /祈使句四大开头与并列句型/);
  assert.match(sentMd, /待补充/);

  // Verify new topics are indexed in search-index.json
  const searchIndex = JSON.parse(fs.readFileSync(path.join(res.distDir, 'search-index.json'), 'utf8'));
  const corpus = searchIndex.map((e) => `${e.heading} ${e.snippet}`).join('\n').toLowerCase();
  for (const kw of ['superior', 'beneath', 'whereas', 'no sooner', '主将从现', '祈使句']) {
    assert.ok(corpus.includes(kw.toLowerCase()), `Expected "${kw}" in dist/search-index.json`);
  }
});

test('AA Grammar Gauntlet compiles all 11 stages with zero dead anchors, local audio playback, and memory UX hooks', async () => {
  const { loadGauntletBank, buildGauntletBundle } = await import('../src/quiz-extractor.mjs');
  const res = buildAll(ROOT_DIR);

  // 1. Local audio assets copied into dist/assets/audio and rendered as inline buttons
  assert.ok(res.audioAssetCount >= 60, `Expected >= 60 copied audio assets, got ${res.audioAssetCount}`);
  assert.ok(fs.existsSync(path.join(res.distDir, 'assets', 'audio', 'phonetics', 'he.mp3')));

  const phoneticsHtml = fs.readFileSync(path.join(res.distDir, '00-phonetics.html'), 'utf8');
  assert.match(phoneticsHtml, /class="audio-play-btn" data-audio="assets\/audio\/phonetics\/he\.mp3"/);
  assert.doesNotMatch(phoneticsHtml, /raw\.githubusercontent\.com\/.*assets\/audio\/.*\.mp3/);

  // 2. dist/gauntlet.html emitted cleanly with zero unresolved placeholders and valid GAUNTLET_DATA payload
  const gauntletHtmlPath = path.join(res.distDir, 'gauntlet.html');
  assert.ok(fs.existsSync(gauntletHtmlPath), 'Missing dist/gauntlet.html');
  const gauntletHtml = fs.readFileSync(gauntletHtmlPath, 'utf8');
  assert.doesNotMatch(gauntletHtml, /\{\{[A-Z_]+\}\}/, 'Unresolved placeholder in dist/gauntlet.html');
  for (const id of ['lobbyView', 'arenaView', 'revengeView', 'verdictView', 'stageGrid', 'timerFill', 'heartsEl', 'verdictStamp']) {
    assert.ok(gauntletHtml.includes(`id="${id}"`), `Missing #${id} in dist/gauntlet.html`);
  }

  const dataMatch = gauntletHtml.match(/const GAUNTLET_DATA = (\{.*\});/);
  assert.ok(dataMatch, 'Missing inline GAUNTLET_DATA in dist/gauntlet.html');
  const bundle = JSON.parse(dataMatch[1]);
  assert.equal(bundle.stages.length, 11);

  // 3. Every stage has abundant MCQ/Trap/Typing questions, 4 distinct options, and valid slugs & audio paths
  const chapterHtmlCache = new Map();
  for (const stage of bundle.stages) {
    assert.ok(stage.mcq.length >= 10, `${stage.id} has too few MCQ items (${stage.mcq.length})`);
    assert.ok(stage.trap.length >= 4, `${stage.id} has too few Trap items (${stage.trap.length})`);
    assert.ok(stage.typing.length >= 4, `${stage.id} has too few Typing items (${stage.typing.length})`);

    const chHtml = fs.readFileSync(path.join(res.distDir, `${stage.id}.html`), 'utf8');
    chapterHtmlCache.set(stage.id, chHtml);

    for (const q of [...stage.mcq, ...stage.trap]) {
      assert.equal(q.options.length, 4, `Expected 4 options for ${q.id}`);
      assert.equal(new Set(q.options).size, 4, `Duplicate options in ${q.id}`);
      assert.ok(q.options.includes(q.answer), `Answer missing from options in ${q.id}`);
      if (q.slug) {
        assert.ok(chHtml.includes(`id="${q.slug}"`), `Dead slug #${q.slug} in ${stage.id} (${q.id})`);
      }
      if (q.audio) {
        assert.ok(fs.existsSync(path.join(res.distDir, q.audio)), `Missing audio file ${q.audio} (${q.id})`);
      }
    }
    for (const q of stage.typing) {
      assert.ok(q.answer && q.answer.length >= 1, `Empty typing answer in ${q.id}`);
      if (q.slug) {
        assert.ok(chHtml.includes(`id="${q.slug}"`), `Dead slug #${q.slug} in ${stage.id} (${q.id})`);
      }
      if (q.audio) {
        assert.ok(fs.existsSync(path.join(res.distDir, q.audio)), `Missing audio file ${q.audio} (${q.id})`);
      }
    }
  }

  // 4. Verify index.html & chapter.html memory UX hooks
  const indexHtml = fs.readFileSync(path.join(res.distDir, 'index.html'), 'utf8');
  assert.doesNotMatch(indexHtml, /\{\{[A-Z_]+\}\}/);
  for (const id of ['dailyLoopCard', 'gauntletRoadmap', 'gauntletTrack', 'syncModal', 'openSyncModal', 'openGauntletHome']) {
    assert.ok(indexHtml.includes(`id="${id}"`), `Missing #${id} in dist/index.html`);
  }

  const tenseHtml = chapterHtmlCache.get('10-tenses-voice');
  assert.doesNotMatch(tenseHtml, /\{\{[A-Z_]+\}\}/);
  for (const id of ['focusModeBtn', 'focusBar', 'sectionDrillBox', 'chapterGauntletBtn', 'audioSpeedBtn']) {
    assert.ok(tenseHtml.includes(`id="${id}"`), `Missing #${id} in dist/10-tenses-voice.html`);
  }
  assert.match(tenseHtml, /sticky-first-col/);
  assert.match(tenseHtml, /col-toggleable/);

  // 5. Verify loadGauntletBank + buildGauntletBundle fallback works even for a brand-new topic with no bank entry
  const bank = loadGauntletBank(ROOT_DIR);
  assert.equal(Object.keys(bank.topics).length, 11);
  const sampleRaw = fs.readFileSync(path.join(ROOT_DIR, 'notes', '10-tenses-voice.md'), 'utf8');
  const fallbackBundle = buildGauntletBundle(
    [{ id: '11-future-topic', title: '测试新专题', order: 11, built: true }],
    new Map([['11-future-topic', sampleRaw]]),
    { topics: {} }
  );
  assert.ok(fallbackBundle.stages[0].mcq.length >= 10);
  assert.ok(fallbackBundle.stages[0].trap.length >= 3, 'Expected auto-synthesized trap fallback for new topic');
  assert.ok(fallbackBundle.stages[0].typing.length >= 4);
});
