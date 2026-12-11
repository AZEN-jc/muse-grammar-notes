import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { createSlugger } from './slug.mjs';

function cleanInline(text) {
  return String(text || '')
    .replace(/\[🔊\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/==((?:(?!==)[^\n])+)==/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^[-*+]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasChinese(str) {
  return /[\u4e00-\u9fff]/.test(String(str || ''));
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function leaksAnswer(promptWithoutBlank, answer) {
  const cleanAns = String(answer || '').trim();
  if (!cleanAns) return true;
  if (hasChinese(cleanAns)) {
    return promptWithoutBlank.includes(cleanAns);
  }
  if (cleanAns.length <= 2) return false;
  const re = new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(cleanAns)}(?![A-Za-z0-9])`, 'i');
  return re.test(promptWithoutBlank);
}

function isCleanTypingAnswer(str) {
  const s = str.trim();
  if (s.length < 2 || s.length > 22) return false;
  if (!/^[A-Za-z][A-Za-z'\-\s]{1,21}$/.test(s)) return false;
  const words = s.split(/\s+/);
  return words.length <= 3;
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function deterministicPick(pool, count, seedStr) {
  const arr = pool.slice();
  let seed = hashSeed(seedStr);
  for (let i = arr.length - 1; i > 0; i -= 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, count);
}

export function loadGauntletBank(rootDir) {
  const bankPath = path.join(rootDir, 'schema', 'gauntlet-bank.json');
  if (!fs.existsSync(bankPath)) return { topics: {} };
  try {
    return JSON.parse(fs.readFileSync(bankPath, 'utf8'));
  } catch {
    return { topics: {} };
  }
}

/**
 * Extracts deterministic quiz items (mcq, trap, typing) for a single topic
 * by combining notes/<id>.md content with optional curated schema/gauntlet-bank.json entries.
 */
export function extractTopicGauntlet(rawMarkdown, topicMeta, curated = {}) {
  const { id, title, order = 0 } = topicMeta;
  const { content } = matter(String(rawMarkdown || ''));
  const slugify = createSlugger();
  const lines = content.split(/\r?\n/);

  let inCode = false;
  let inErrata = false;
  let inExtraPhrases = false;
  let inWhy = false;
  let inTrap = false;

  let currentH2 = title;
  let currentHeading = title;
  let currentSlug = '';

  const sectionWhy = new Map();
  const rawClozes = [];
  const rawTrapPairs = [];
  const trapBuffer = [];

  const flushTrapBuffer = () => {
    if (trapBuffer.length >= 2) {
      for (let i = 0; i < trapBuffer.length - 1; i += 1) {
        if (trapBuffer[i].kind === 'wrong' && trapBuffer[i + 1].kind === 'right') {
          rawTrapPairs.push({
            wrong: trapBuffer[i].text,
            right: trapBuffer[i + 1].text,
            heading: trapBuffer[i].heading,
            slug: trapBuffer[i].slug,
            sectionKey: trapBuffer[i].sectionKey,
          });
          i += 1;
        }
      }
    }
    trapBuffer.length = 0;
  };

  const clozeRe = /==((?:(?!==)[^\n])+)==/g;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;

    if (!trimmed.startsWith('>')) {
      inWhy = false;
      if (inTrap) {
        flushTrapBuffer();
        inTrap = false;
      }
      if (inErrata) inErrata = false;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const rawHeading = headingMatch[2].replace(/\s+#+\s*$/, '').trim();
      const slug = slugify(rawHeading);
      const cleaned = cleanInline(rawHeading);

      if (level === 2) {
        currentH2 = cleaned;
        inExtraPhrases = /^顺带拓展短语/.test(cleaned);
      }
      if (level >= 2 && level <= 3) {
        currentHeading = cleaned;
        currentSlug = slug;
      }
      continue;
    }

    if (inExtraPhrases) continue;

    if (/^>\s*\[!errata\]/i.test(trimmed)) {
      inErrata = true;
      continue;
    }
    if (inErrata) continue;

    if (/^>\s*\[!why\]/i.test(trimmed)) {
      inWhy = true;
      continue;
    }
    if (inWhy && trimmed.startsWith('>')) {
      const text = cleanInline(trimmed.replace(/^>\s?/, ''));
      if (text) {
        const prev = sectionWhy.get(currentSlug) || '';
        const merged = prev ? `${prev} ${text}` : text;
        sectionWhy.set(currentSlug, merged.slice(0, 180));
        if (!sectionWhy.has(currentH2)) {
          sectionWhy.set(currentH2, merged.slice(0, 180));
        }
      }
      continue;
    }

    if (/^>\s*\[!trap\]/i.test(trimmed)) {
      inTrap = true;
      continue;
    }
    if (inTrap && trimmed.startsWith('>')) {
      const body = trimmed.replace(/^>\s?/, '').trim();
      if (/^[-*]?\s*❌/.test(body)) {
        const text = cleanInline(body.replace(/^[-*]?\s*❌\s*/, ''));
        if (text.length >= 6) {
          trapBuffer.push({ kind: 'wrong', text, heading: currentHeading, slug: currentSlug, sectionKey: currentH2 });
        }
      } else if (/^[-*]?\s*✅/.test(body)) {
        const text = cleanInline(body.replace(/^[-*]?\s*✅\s*/, ''));
        if (text.length >= 6) {
          trapBuffer.push({ kind: 'right', text, heading: currentHeading, slug: currentSlug, sectionKey: currentH2 });
        }
      }
    }

    if (/^\|[\s:|-]+\|$/.test(trimmed)) continue;

    // Extract ==...== cloze candidates (skipping wrong ❌ lines so blanks always ask for correct forms)
    if (clozeRe.test(trimmed) && !trimmed.includes('❌')) {
      clozeRe.lastIndex = 0;
      const matches = [...trimmed.matchAll(clozeRe)];
      if (matches.length > 0) {
        const target = matches.find((m) => {
          const val = cleanInline(m[1]);
          return val.length >= 1 && val.length <= 28;
        });
        if (target) {
          const answer = cleanInline(target[1]);
          let normalized = trimmed
            .replace(/^>\s*\[!(?:why|trap|mnemonic|formula)\]\s*/i, '')
            .replace(/^>\s*/, '')
            .trim()
            .replace(/^[-*+]\s+/, '')
            .replace(/^\d+\.\s+/, '')
            .replace(/^例[：:]\s*/, '')
            .replace(/\[🔊\]\([^)]+\)/g, '')
            .trim();

          if (/^\|.*\|$/.test(normalized)) {
            const cells = normalized
              .slice(1, -1)
              .split(/(?<!\\)\|/)
              .map((c) => c.replace(/\\\|/g, '|').trim())
              .filter(Boolean);
            normalized = cells.join(' · ');
          }

          const rawToken = target[0];
          const promptWithBlank = cleanInline(normalized.replace(rawToken, '____'));
          const audioMatch = trimmed.match(/assets\/audio\/[^\s)]+\.mp3/);

          if (
            answer &&
            promptWithBlank.includes('____') &&
            promptWithBlank.length >= 10 &&
            promptWithBlank.length <= 160 &&
            promptWithBlank !== '____' &&
            !leaksAnswer(promptWithBlank, answer)
          ) {
            rawClozes.push({
              answer,
              prompt: promptWithBlank,
              heading: currentHeading,
              slug: currentSlug,
              sectionKey: currentH2,
              audio: audioMatch ? audioMatch[0] : '',
            });
          }
        }
      }
    }
  }
  flushTrapBuffer();

  const resolveWhy = (slug, sectionKey, heading) => {
    return (
      sectionWhy.get(slug) ||
      sectionWhy.get(sectionKey) ||
      `回归本节核心规则「${heading || title}」，注意关键词搭配与限定条件。`
    );
  };

  // Build candidate answer pools for high-confusion same-section / same-script distractors
  const uniqueAnswers = [...new Set(rawClozes.map((c) => c.answer))];
  const bySection = new Map();
  for (const c of rawClozes) {
    if (!bySection.has(c.sectionKey)) bySection.set(c.sectionKey, new Set());
    bySection.get(c.sectionKey).add(c.answer);
  }

  // 1. MCQ pool (curated first + auto-extracted from ==...==)
  const mcq = [];
  const seenMcqPrompts = new Set();

  for (const item of curated.mcq || []) {
    if (!item || !item.prompt || !item.answer || !Array.isArray(item.options) || item.options.length < 4) continue;
    const opts = [...new Set(item.options)].slice(0, 4);
    if (!opts.includes(item.answer) || opts.length < 4) continue;
    seenMcqPrompts.add(item.prompt);
    mcq.push({
      id: item.id || `${id}-cmcq-${mcq.length}`,
      type: 'mcq',
      topicId: id,
      topicTitle: title,
      prompt: item.prompt,
      options: opts,
      answer: item.answer,
      why: item.why || resolveWhy(item.slug, '', title),
      slug: item.slug || currentSlug,
      audio: item.audio || '',
      curated: true,
    });
  }

  for (let idx = 0; idx < rawClozes.length; idx += 1) {
    const c = rawClozes[idx];
    if (seenMcqPrompts.has(c.prompt)) continue;
    const answerHasZh = hasChinese(c.answer);

    // Same-section + same-script distractors first for maximum exam confusion
    const secPool = [...(bySection.get(c.sectionKey) || [])].filter(
      (a) => a.toLowerCase() !== c.answer.toLowerCase() && hasChinese(a) === answerHasZh
    );
    const topicSameScript = uniqueAnswers.filter(
      (a) =>
        a.toLowerCase() !== c.answer.toLowerCase() &&
        hasChinese(a) === answerHasZh &&
        !secPool.includes(a)
    );
    const topicFallback = uniqueAnswers.filter(
      (a) =>
        a.toLowerCase() !== c.answer.toLowerCase() &&
        !secPool.includes(a) &&
        !topicSameScript.includes(a)
    );

    const distractors = [];
    for (const pool of [secPool, topicSameScript, topicFallback]) {
      const picked = deterministicPick(pool, 3 - distractors.length, `${id}:${c.prompt}:${distractors.length}`);
      for (const d of picked) {
        if (!distractors.some((x) => x.toLowerCase() === d.toLowerCase())) {
          distractors.push(d);
        }
        if (distractors.length === 3) break;
      }
      if (distractors.length === 3) break;
    }

    if (distractors.length < 3) continue;

    seenMcqPrompts.add(c.prompt);
    const options = deterministicPick([c.answer, ...distractors], 4, `opt:${id}:${c.prompt}`);
    mcq.push({
      id: `${id}-mcq-${idx}`,
      type: 'mcq',
      topicId: id,
      topicTitle: title,
      prompt: c.prompt,
      options,
      answer: c.answer,
      why: resolveWhy(c.slug, c.sectionKey, c.heading),
      slug: c.slug,
      audio: c.audio || '',
      curated: false,
    });
  }

  // 2. Trap-spotting pool (curated + auto-extracted ❌/✅ + fallback synthesized traps)
  const trap = [];
  const seenTrapPrompts = new Set();

  for (const item of curated.trap || []) {
    if (!item || !item.prompt || !item.answer || !Array.isArray(item.options) || item.options.length < 4) continue;
    const opts = [...new Set(item.options)].slice(0, 4);
    if (!opts.includes(item.answer) || opts.length < 4) continue;
    seenTrapPrompts.add(item.prompt);
    trap.push({
      id: item.id || `${id}-ctrap-${trap.length}`,
      type: 'trap',
      topicId: id,
      topicTitle: title,
      prompt: item.prompt,
      options: opts,
      answer: item.answer,
      why: item.why || resolveWhy(item.slug, '', title),
      slug: item.slug || currentSlug,
      curated: true,
    });
  }

  for (let idx = 0; idx < rawTrapPairs.length; idx += 1) {
    const pair = rawTrapPairs[idx];
    const prompt = `判断正误：${pair.wrong}`;
    if (seenTrapPrompts.has(prompt)) continue;
    const correctChoice = `❌ 有错，正确写法：${pair.right}`;
    const opts = deterministicPick(
      [
        correctChoice,
        '✅ 此句完全正确，无语法错误',
        '❌ 句首时态错误，必须整体改为一般过去时',
        '❌ 标点与语序全部错误，句子无法成立',
      ],
      4,
      `trap:${id}:${idx}`
    );
    seenTrapPrompts.add(prompt);
    trap.push({
      id: `${id}-trap-${idx}`,
      type: 'trap',
      topicId: id,
      topicTitle: title,
      prompt,
      options: opts,
      answer: correctChoice,
      why: resolveWhy(pair.slug, pair.sectionKey, pair.heading),
      slug: pair.slug,
      curated: false,
    });
  }

  // Fallback for future newly added topics with < 3 traps: synthesize from MCQ pool
  if (trap.length < 3 && mcq.length >= 3) {
    for (let idx = 0; idx < mcq.length && trap.length < 4; idx += 1) {
      const m = mcq[idx];
      if (!m.prompt.includes('____')) continue;
      const wrongOpt = m.options.find((o) => o !== m.answer);
      if (!wrongOpt) continue;
      const isRightCard = trap.length % 3 === 2;
      const sentence = m.prompt.replace('____', isRightCard ? m.answer : wrongOpt);
      const prompt = `判断正误：${sentence}`;
      if (seenTrapPrompts.has(prompt)) continue;
      const answer = isRightCard
        ? '✅ 此句完全正确，无语法错误'
        : `❌ 考点词「${wrongOpt}」有误，应改为「${m.answer}」`;
      const altWrong = m.options.find((o) => o !== m.answer && o !== wrongOpt) || '其他变形';
      const opts = deterministicPick(
        [
          '✅ 此句完全正确，无语法错误',
          `❌ 考点词「${wrongOpt}」有误，应改为「${m.answer}」`,
          `❌ 考点词「${wrongOpt}」有误，应改为「${altWrong}」`,
          '❌ 该句必须改写为疑问句语序',
        ],
        4,
        `syn-trap:${id}:${idx}`
      );
      seenTrapPrompts.add(prompt);
      trap.push({
        id: `${id}-syntrap-${idx}`,
        type: 'trap',
        topicId: id,
        topicTitle: title,
        prompt,
        options: opts,
        answer,
        why: m.why,
        slug: m.slug,
        curated: false,
      });
    }
  }

  // 3. Blind-typing Boss pool (curated + clean short English clozes)
  const typing = [];
  const seenTypingAnswers = new Set();

  for (const item of curated.typing || []) {
    if (!item || !item.prompt || !item.answer) continue;
    const accept = Array.isArray(item.accept) && item.accept.length > 0
      ? item.accept.map((a) => String(a).trim())
      : [String(item.answer).trim()];
    seenTypingAnswers.add(`${item.prompt}::${item.answer.toLowerCase()}`);
    typing.push({
      id: item.id || `${id}-ctype-${typing.length}`,
      type: 'typing',
      topicId: id,
      topicTitle: title,
      prompt: item.prompt,
      answer: String(item.answer).trim(),
      accept,
      why: item.why || resolveWhy(item.slug, '', title),
      slug: item.slug || currentSlug,
      audio: item.audio || '',
      curated: true,
    });
  }

  for (let idx = 0; idx < rawClozes.length && typing.length < 18; idx += 1) {
    const c = rawClozes[idx];
    if (!isCleanTypingAnswer(c.answer)) continue;
    const key = `${c.prompt}::${c.answer.toLowerCase()}`;
    if (seenTypingAnswers.has(key)) continue;
    seenTypingAnswers.add(key);
    typing.push({
      id: `${id}-type-${idx}`,
      type: 'typing',
      topicId: id,
      topicTitle: title,
      prompt: c.prompt,
      answer: c.answer,
      accept: [c.answer],
      why: resolveWhy(c.slug, c.sectionKey, c.heading),
      slug: c.slug,
      audio: c.audio || '',
      curated: false,
    });
  }

  return {
    id,
    title,
    order,
    counts: {
      mcq: mcq.length,
      trap: trap.length,
      typing: typing.length,
      total: mcq.length + trap.length + typing.length,
    },
    mcq,
    trap,
    typing,
  };
}

export function buildGauntletBundle(mergedTopics, rawById, bankData = { topics: {} }) {
  const stages = [];
  for (const topic of mergedTopics) {
    if (!topic.built) continue;
    const raw = rawById.get(topic.id) || '';
    const curated = (bankData.topics && bankData.topics[topic.id]) || {};
    const stage = extractTopicGauntlet(raw, topic, curated);
    stages.push({
      ...stage,
      summary: topic.summary || '',
    });
  }
  stages.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return {
    version: 1,
    stages,
  };
}
