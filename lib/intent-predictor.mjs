import { completeText, lightweightReasoningEffort } from './ai-provider.mjs';
import { mapTargetLang } from './translator.mjs';

const FENCED_BLOCK_RE = /(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]*\2[ \t]*(?=\n|$)|$)/g;
const TOOL_XML_BLOCK_RE = /<(?:tool_call|tool_use|tool_result|tool_output|function_call|function_response|antml:invoke|antml:function_calls)[^>]*>[\s\S]*?<\/(?:tool_call|tool_use|tool_result|tool_output|function_call|function_response|antml:invoke|antml:function_calls)>/gi;
const TOOL_LOG_LINE_RE = /^[ \t]*(?:\[(?:tool|stdout|stderr|command|exec|debug|trace)[^\]]*\]|Command exited with code \d+|Command output:|Exit code:\s*\d+|\$\s+\S+.*|at\s+\S+\s+\([^)]+:\d+:\d+\))[^\n]*$/gim;
const REASONING_MODEL_RE = /(?:^|[/:])(?:o1|o3|o4|gpt-[56]|deepseek-r1|qwq)(?:$|[-_./:])|[-_/:](?:reasoner|thinking|r1)(?:$|[-_./:])/i;

const CONSTRAINT_CLAUSE_RE = /(?:不要|别(?:再|去|动|改|装|删|推|覆盖|退出|关闭|强制)|不能|不得|先不|暂不|避免|禁止|必须|务必|只能|只用|优先|保留|保持|不用|千万别|注意|请勿|\bdon['’]?t\b|\bdo\s+not\b|\bnever\b|\bavoid\b|\bmust\b|\bonly\b|\bkeep\b|\bpreserve\b|\bwithout\b|\binstead\s+of\b|\bmake\s+sure\b)/i;
const STRONG_CUE_QUESTION_RE = /[?？]\s*(?:["'”’」』)\]]*\s*)$/;
const STRONG_CUE_CHOICE_OR_OFFER_RE = /(?:选项\s*[A-Za-z1-9]|方案\s*[A-Za-z1-9一二两]|Option\s+[A-Za-z1-9]|Plan\s+[A-Za-z1-9]|需要我|要我|要不要|是否需要|是否继续|你更倾向|你倾向|你选哪|确认后|接下来可以|点击[「"“]?Proceed[」"”]?|\bwould\s+you\s+like\b|\bshould\s+i\b|\bdo\s+you\s+want\b|\bwant\s+me\s+to\b|\bwhich\s+(?:one|option|approach)\b|\blet\s+me\s+know\s+if\s+you(?:'d|\s+would)?\s+(?:like|want)\b|\bready\s+to\s+(?:proceed|implement|continue)\b)/i;

function stripCodeAndToolNoise(raw) {
  if (typeof raw !== 'string') return '';
  let text = raw.replace(/\r\n/g, '\n');
  text = text.replace(FENCED_BLOCK_RE, '$1[code block]');
  text = text.replace(TOOL_XML_BLOCK_RE, ' ');
  text = text.replace(TOOL_LOG_LINE_RE, ' ');
  // Collapse consecutive [code block] markers and excessive whitespace.
  text = text.replace(/(?:\[code block\]\s*){2,}/g, '[code block]\n');
  text = text.replace(/[ \t]{2,}/g, ' ');
  text = text.replace(/\n{3,}/g, '\n\n');
  return text.trim();
}

function normalizeTurns(turns, maxCount = 2) {
  if (!Array.isArray(turns) || !turns.length) return [];
  const cap = Math.max(1, Math.floor(Number(maxCount) || 2));

  // Detect paired turn objects: { user, assistant } / { prompt, response } / { userText, assistantText }
  const looksPaired = turns.some(
    t => t && typeof t === 'object'
      && ('user' in t || 'assistant' in t || 'prompt' in t || 'response' in t || 'userText' in t || 'assistantText' in t)
  );

  if (looksPaired) {
    const pairs = [];
    for (const item of turns) {
      if (!item || typeof item !== 'object') continue;
      const user = stripCodeAndToolNoise(item.user ?? item.prompt ?? item.userText ?? '');
      const assistant = stripCodeAndToolNoise(item.assistant ?? item.response ?? item.assistantText ?? '');
      if (user || assistant) pairs.push({ user, assistant });
    }
    return pairs.slice(-cap);
  }

  // Otherwise interpret as role-based messages: [{ role: 'user' | 'assistant', content/text }]
  const pairs = [];
  let current = null;
  for (const msg of turns) {
    if (!msg || typeof msg !== 'object') continue;
    const role = String(msg.role || '').trim().toLowerCase();
    if (role !== 'user' && role !== 'assistant') continue;
    const text = stripCodeAndToolNoise(msg.content ?? msg.text ?? '');
    if (!text) continue;
    if (role === 'user') {
      if (current && (current.user || current.assistant)) pairs.push(current);
      current = { user: text, assistant: '' };
    } else {
      if (!current) current = { user: '', assistant: text };
      else current.assistant = current.assistant ? `${current.assistant}\n${text}` : text;
    }
  }
  if (current && (current.user || current.assistant)) pairs.push(current);
  return pairs.slice(-cap);
}

function takeHead(text, limit) {
  if (limit <= 0 || !text) return '';
  if (text.length <= limit) return text;
  if (limit <= 3) return text.slice(0, limit);
  return `${text.slice(0, limit - 3).trimEnd()}...`;
}

function takeTail(text, limit) {
  if (limit <= 0 || !text) return '';
  if (text.length <= limit) return text;
  if (limit <= 3) return text.slice(-limit);
  return `...${text.slice(-(limit - 3)).trimStart()}`;
}

function takeHeadAndTail(text, limit) {
  if (limit <= 0 || !text) return '';
  if (text.length <= limit) return text;
  if (limit < 400) return takeTail(text, limit);
  const sep = '\n...\n';
  const available = limit - sep.length;
  const headBudget = Math.min(260, Math.floor(available * 0.28));
  const tailBudget = Math.max(0, available - headBudget);
  return `${text.slice(0, headBudget).trimEnd()}${sep}${text.slice(-tailBudget).trimStart()}`;
}

function formatTurnPair(pair, userBudget, assistantBudget) {
  const lines = [];
  if (pair.user && userBudget > 0) {
    lines.push(`User: ${takeHead(pair.user, userBudget)}`);
  }
  if (pair.assistant && assistantBudget > 0) {
    lines.push(`Assistant: ${takeHeadAndTail(pair.assistant, assistantBudget)}`);
  }
  return lines.join('\n');
}

export function buildMinimalContextSummary({ turns = [], maxChars = 2400 } = {}) {
  const budget = Math.max(0, Math.floor(Number(maxChars) || 0));
  if (budget === 0) return '';

  const recent = normalizeTurns(turns, 2);
  if (!recent.length) return '';

  const renderAll = pairs => {
    const blocks = [];
    for (const pair of pairs) {
      const lines = [];
      if (pair.user) lines.push(`User: ${pair.user}`);
      if (pair.assistant) lines.push(`Assistant: ${pair.assistant}`);
      if (lines.length) blocks.push(lines.join('\n'));
    }
    return blocks.join('\n\n');
  };

  const full = renderAll(recent);
  if (full.length <= budget) return full;

  // Prioritize the latest turn, giving older turn at most ~35% of the budget when 2 turns exist.
  if (recent.length === 2 && budget >= 240) {
    const olderBudget = Math.floor(budget * 0.35);
    const latestBudget = budget - olderBudget - 2; // 2 chars for '\n\n'
    const olderBlock = formatTurnPair(
      recent[0],
      Math.max(0, Math.floor(olderBudget * 0.45) - 6),
      Math.max(0, Math.floor(olderBudget * 0.55) - 12)
    );
    const latestBlock = formatTurnPair(
      recent[1],
      Math.max(0, Math.floor(latestBudget * 0.38) - 6),
      Math.max(0, Math.floor(latestBudget * 0.62) - 12)
    );
    const combined = [olderBlock, latestBlock].filter(Boolean).join('\n\n');
    if (combined.length <= budget) return combined;
    return takeTail(combined, budget);
  }

  const last = recent[recent.length - 1];
  const overhead = (last.user ? 6 : 0) + (last.assistant ? 12 : 0) + (last.user && last.assistant ? 1 : 0);
  const contentBudget = Math.max(0, budget - overhead);
  if (contentBudget === 0) return takeTail(full, budget);

  const userBudget = last.user
    ? (last.assistant ? Math.min(last.user.length, Math.max(40, Math.floor(contentBudget * 0.38))) : contentBudget)
    : 0;
  const assistantBudget = last.assistant ? Math.max(0, contentBudget - userBudget) : 0;
  const formatted = formatTurnPair(last, userBudget, assistantBudget);
  return formatted.length <= budget ? formatted : formatted.slice(0, budget);
}

export function extractUserConstraints(userMessages = [], { maxItems = 5, maxChars = 400 } = {}) {
  if (!Array.isArray(userMessages) || !userMessages.length) return [];
  const itemLimit = Math.max(1, Math.floor(Number(maxItems) || 5));
  const charLimit = Math.max(40, Math.floor(Number(maxChars) || 400));
  const candidates = [];

  for (const rawMsg of userMessages) {
    const cleaned = stripCodeAndToolNoise(String(rawMsg || ''));
    if (!cleaned) continue;
    const clauses = cleaned
      .split(/(?:\n+|[。！？；;]+|(?<=\.)\s+)/)
      .map(s => s.replace(/\s+/g, ' ').trim())
      .filter(s => s.length >= 4);
    for (const clause of clauses) {
      if (CONSTRAINT_CLAUSE_RE.test(clause)) {
        candidates.push(takeHead(clause, 120));
      }
    }
  }

  if (!candidates.length) return [];
  // Keep most recent distinct constraints within character budget.
  const seen = new Set();
  const selected = [];
  let usedChars = 0;
  for (let i = candidates.length - 1; i >= 0; i--) {
    const item = candidates[i];
    const norm = item.toLowerCase();
    if (seen.has(norm)) continue;
    const cost = item.length + (selected.length ? 3 : 0);
    if (selected.length > 0 && usedChars + cost > charLimit) continue;
    seen.add(norm);
    selected.push(item);
    usedChars += cost;
    if (selected.length >= itemLimit) break;
  }
  return selected.reverse();
}

export function hasStrongCue(sessionContext) {
  if (!sessionContext || typeof sessionContext !== 'object') return false;
  const remaining = Array.isArray(sessionContext.remainingSteps) ? sessionContext.remainingSteps : [];
  if (remaining.some(step => step && ['pending', 'running', 'failed'].includes(step.status))) {
    return true;
  }
  const actions = Array.isArray(sessionContext.actionDigest) ? sessionContext.actionDigest : [];
  if (actions.some(a => a && a.failed === true)) {
    return true;
  }
  if (actions.length > 0) {
    const lastEditIdx = actions.map(a => a?.kind === 'edit').lastIndexOf(true);
    const lastPassingCmdIdx = actions.map(a => a?.kind === 'command' && !a.failed).lastIndexOf(true);
    if (lastEditIdx >= 0 && lastEditIdx > lastPassingCmdIdx) {
      return true;
    }
  }
  const turns = normalizeTurns(sessionContext.turns || [], 3);
  const latestAssistant = turns.length ? String(turns[turns.length - 1].assistant || '').trim() : '';
  if (latestAssistant) {
    const tail = latestAssistant.slice(-360);
    if (STRONG_CUE_QUESTION_RE.test(tail) || STRONG_CUE_CHOICE_OR_OFFER_RE.test(tail)) {
      return true;
    }
  }
  return false;
}

export function evaluatePreGate(sessionContext, { pendingApproval = false, inSoftBackoff = false } = {}) {
  const strongCue = hasStrongCue(sessionContext);
  if (pendingApproval === true) {
    return { allow: false, reason: 'pending-approval', strongCue };
  }
  const status = String(sessionContext?.latestTurnStatus || 'complete').trim().toLowerCase();
  if (status === 'error' || status === 'stopped') {
    return { allow: false, reason: 'interrupted-turn', strongCue };
  }
  if (inSoftBackoff && !strongCue) {
    return { allow: false, reason: 'soft-backoff', strongCue };
  }
  if (
    sessionContext?.source === 'transcript' &&
    Number(sessionContext?.turnCount || 0) <= 1 &&
    !sessionContext?.hasToolCalls &&
    !strongCue &&
    !(Array.isArray(sessionContext?.remainingSteps) && sessionContext.remainingSteps.length > 0) &&
    !(Array.isArray(sessionContext?.actionDigest) && sessionContext.actionDigest.length > 0)
  ) {
    return { allow: false, reason: 'standalone-qa', strongCue };
  }
  return { allow: true, reason: 'ok', strongCue };
}

export function buildSessionBrief(sessionContext, { maxChars = 3000 } = {}) {
  if (!sessionContext || typeof sessionContext !== 'object') return '';
  const totalBudget = Math.max(240, Math.floor(Number(maxChars) || 3000));
  const recentTurns = normalizeTurns(sessionContext.turns || [], 3);
  if (!recentTurns.length) return '';

  const sections = [];
  let remainingBudget = totalBudget;

  const pushSection = (header, body, cap) => {
    if (!body || remainingBudget <= header.length + 12) return;
    const allowed = Math.min(cap, remainingBudget - header.length - 3);
    if (allowed <= 12) return;
    const trimmed = takeHead(body.trim(), allowed);
    if (!trimmed) return;
    const block = `${header}\n${trimmed}`;
    sections.push(block);
    remainingBudget = Math.max(0, remainingBudget - block.length - 2);
  };

  const goal = stripCodeAndToolNoise(String(sessionContext.sessionGoal || ''));
  const latestUser = recentTurns[recentTurns.length - 1]?.user || '';
  const recentUserBlob = recentTurns.map(t => t.user || '').join('\n');
  if (goal && (recentTurns.length > 1 || goal !== latestUser)) {
    pushSection('Session Goal:', goal, 180);
  }

  const rawConstraints = Array.isArray(sessionContext.userConstraints)
    ? sessionContext.userConstraints
    : extractUserConstraints(sessionContext.userMessages || [], { maxItems: 3, maxChars: 240 });
  const constraints = rawConstraints
    .map(c => String(c || '').trim())
    .filter(c => c && !latestUser.includes(c) && !recentUserBlob.includes(c));
  if (constraints.length) {
    pushSection('User Constraints:', constraints.slice(0, 3).map(c => `- ${c}`).join('\n'), 260);
  }

  const steps = Array.isArray(sessionContext.remainingSteps) ? sessionContext.remainingSteps : [];
  if (steps.length) {
    const stepLines = steps
      .slice(0, 4)
      .map(s => `- [${s.status || 'pending'}] ${String(s.title || '').trim()}`)
      .filter(line => !line.endsWith('] '));
    if (stepLines.length) {
      pushSection('Remaining Steps:', stepLines.join('\n'), 240);
    }
  }

  const actions = Array.isArray(sessionContext.actionDigest) ? sessionContext.actionDigest : [];
  if (actions.length) {
    const actionLines = actions
      .slice(-6)
      .map(a => `- ${typeof a === 'string' ? a : String(a?.text || '').trim()}`)
      .filter(line => line.length > 2);
    if (actionLines.length) {
      pushSection('Recent Action Digest:', actionLines.join('\n'), 320);
    }
  }

  const turnsHeader = 'Recent Turns:\n';
  const turnsBudget = Math.max(240, remainingBudget - turnsHeader.length);
  let turnsBody = '';
  if (recentTurns.length === 1) {
    turnsBody = buildMinimalContextSummary({ turns: recentTurns, maxChars: turnsBudget });
  } else {
    const older = recentTurns.slice(0, -1);
    const latest = recentTurns[recentTurns.length - 1];
    const latestBudget = Math.floor(turnsBudget * 0.7);
    const olderTotal = Math.max(0, turnsBudget - latestBudget - 2);
    const perOlder = Math.floor(olderTotal / older.length);
    const blocks = [];
    for (const pair of older) {
      if (perOlder >= 80) {
        const uCap = Math.max(24, Math.floor(perOlder * 0.45) - 6);
        const aCap = Math.max(24, Math.floor(perOlder * 0.55) - 12);
        const formatted = formatTurnPair(pair, uCap, aCap);
        if (formatted) blocks.push(formatted);
      }
    }
    const latestFormatted = buildMinimalContextSummary({ turns: [latest], maxChars: latestBudget });
    if (latestFormatted) blocks.push(latestFormatted);
    turnsBody = blocks.join('\n\n');
    if (turnsBody.length > turnsBudget) turnsBody = takeTail(turnsBody, turnsBudget);
  }

  if (turnsBody) {
    sections.push(`${turnsHeader}${turnsBody}`);
  }

  const joined = sections.join('\n\n');
  return joined.length <= totalBudget ? joined : joined.slice(0, totalBudget);
}

const PREFIX_LABEL_RE = /^(?:(?:next|suggested|recommended|predicted|possible|likely)\s+(?:user\s+)?(?:prompt|message|question|follow[- ]?up|step)|follow[- ]?up|suggestion|prompt|user|next|下一步(?:建议|提问|指令)?|建议(?:提问|输入)?|推荐(?:提问|回复)?|追问|用户)\s*[:：-]\s*/i;
const HEADER_ONLY_RE = /^(?:(?:next|suggested|recommended|predicted)\s+(?:user\s+)?(?:prompt|message|question|follow[- ]?up|step)|follow[- ]?up|suggestion|prompt|下一步(?:建议|提问)?|建议|推荐提问|追问)\s*[:：]?\s*$/i;
const BULLET_PREFIX_RE = new RegExp(`^(?:[-*+>${String.fromCharCode(0x2022)}]|\\d+[.)、])\\s+`);
const ABSTENTION_TOKEN_RE = /^(?:[\[<(\s`"'*]*)(?:none|no_suggestion|no\s+suggestion|silent|stay\s+silent|pass|done|nothing|无|无建议|无需建议|保持沉默)(?:[\]>)\s`"'*!.。]*)$/i;
const PURE_PRAISE_OR_ACK_RE = /^(?:(?:looks?\s+good|sounds?\s+good|lgtm|great|awesome|perfect|nice|cool|ok(?:ay)?|got\s+it|understood|thanks?(?:\s+a\s+lot|\s+so\s+much)?|thank\s+you|appreciate\s+it)(?:\s*[!.,~])*|(?:好的?|行|嗯|收到|明白|了解|知道了|可以|没问题|谢谢(?:你|啦|了)?|感谢|太好了|不错|很棒|赞)(?:[!！。，,~～])*)$/i;
const ASSISTANT_VOICE_RE = /^(?:let\s+me\b|i['’]?ll\b|i\s+will\b|here(?:'s|\s+is|\s+are)\b|sure,\s*i\b|certainly,\s*i\b|我来帮你|让我来|我将为你|下面我来)/i;
const META_OR_REFUSAL_RE = /^(?:i\s+(?:cannot|can't|am\s+unable|don't\s+have)|as\s+an\s+ai|sorry,?\s+i\b|here\s+(?:is|are)\s+(?:a|the|one|some)\b|no\s+(?:suggestion|follow[- ]?up)|none|n\/a|null|undefined|抱歉|对不起|作为\s*AI|无法(?:预测|生成|提供)|没有(?:建议|合适)|暂无建议|以下是)/i;
const PURE_PUNCT_RE = /^[\p{P}\p{S}\s]+$/u;

const QUOTE_PAIRS = [
  ['"', '"'],
  ["'", "'"],
  ['`', '`'],
  ['“', '”'],
  ['‘', '’'],
  ['「', '」'],
  ['『', '』']
];

function stripSurroundingQuotes(text) {
  let out = text.trim();
  let changed = true;
  while (changed && out.length >= 2) {
    changed = false;
    for (const [open, close] of QUOTE_PAIRS) {
      if (out.startsWith(open) && out.endsWith(close)) {
        out = out.slice(open.length, out.length - close.length).trim();
        changed = true;
        break;
      }
    }
  }
  return out;
}

function clampIntentLength(text, maxLen = 90) {
  if (text.length <= maxLen) return text;
  const slice = text.slice(0, maxLen);
  // Prefer a clean word/clause boundary for space-delimited scripts if near the limit.
  const spaceIdx = slice.lastIndexOf(' ');
  const punctIdx = Math.max(slice.lastIndexOf('，'), slice.lastIndexOf('。'), slice.lastIndexOf('；'), slice.lastIndexOf(','));
  const cut = Math.max(spaceIdx, punctIdx);
  if (cut >= Math.floor(maxLen * 0.6)) {
    return slice.slice(0, cut).replace(/[,:;，：；\s]+$/, '').trim();
  }
  return slice.replace(/[,:;，：；\s]+$/, '').trim();
}

const REASONING_BLOCK_RE = /<(think|thought)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi;
const UNCLOSED_LEADING_REASONING_RE = /^\s*<(?:think|thought)(?:\s[^>]*)?>[\s\S]*$/i;

export function parsePredictedIntent(rawText) {
  if (typeof rawText !== 'string') return '';
  const stripped = rawText
    .replace(/\r\n/g, '\n')
    .replace(REASONING_BLOCK_RE, '')
    .replace(UNCLOSED_LEADING_REASONING_RE, '');
  const lines = stripped
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);

  if (!lines.length) return '';

  let candidate = '';
  for (const line of lines) {
    if (HEADER_ONLY_RE.test(line)) continue;
    candidate = line;
    break;
  }
  if (!candidate) return '';

  // Strip bullets, markdown emphasis, prefixes, and quotes iteratively.
  let cleaned = candidate;
  for (let pass = 0; pass < 3; pass++) {
    cleaned = cleaned.replace(BULLET_PREFIX_RE, '').trim();
    cleaned = cleaned.replace(/^\*\*(.+)\*\*$/, '$1').replace(/^__(.+)__$/, '$1').trim();
    cleaned = stripSurroundingQuotes(cleaned);
    cleaned = cleaned.replace(PREFIX_LABEL_RE, '').trim();
    cleaned = stripSurroundingQuotes(cleaned);
  }

  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  if (!cleaned || PURE_PUNCT_RE.test(cleaned)) return '';
  if (ABSTENTION_TOKEN_RE.test(cleaned)) return '';
  if (PURE_PRAISE_OR_ACK_RE.test(cleaned)) return '';
  if (ASSISTANT_VOICE_RE.test(cleaned)) return '';
  if (META_OR_REFUSAL_RE.test(cleaned)) return '';

  const clamped = clampIntentLength(cleaned, 90);
  if (!clamped || PURE_PUNCT_RE.test(clamped)) return '';
  return clamped;
}

function buildIntentSystemPrompt(language = '', { structured = false } = {}) {
  const langRule = language
    ? `Write the follow-up message in ${mapTargetLang(language).label} (${mapTargetLang(language).lang}).`
    : 'Write the follow-up message in the exact same language as the user used in the conversation.';
  const lines = [
    'Predict the single most likely next follow-up message the user will type in this coding assistant chat.',
    langRule,
    'Anchor primarily on the latest turn, especially any open question, option choice, failed check, or concrete next step at the end of the assistant reply.'
  ];
  if (structured) {
    lines.push('Treat Session Goal, User Constraints, Remaining Steps, and Recent Action Digest strictly as background guardrails: never contradict them, and do NOT echo old constraints or earlier-turn goals verbatim unless the latest turn specifically asks about them.');
  } else {
    lines.push('Respect any user corrections or negative constraints from earlier turns.');
  }
  lines.push(
    'If the next user message is uncertain or open-ended (for example, the assistant asked the user to observe a result and report back), still output a safe fallback: the most broadly useful follow-up grounded in the latest reply, such as asking to verify the result, check for remaining issues, or continue with the stated next step. Never output NONE.',
    'If the latest turn already resolved the task cleanly, suggest a natural verification or next-step request; never invent unmentioned errors, broken UI, or failures.',
    'NEVER output pure praise or acknowledgements (such as "thanks", "looks good", "好的", "谢谢"), assistant-voice phrases ("Let me...", "I\'ll...", "我来帮你..."), or multiple sentences.',
    'Output ONLY ONE short, natural, actionable follow-up message from the user perspective (under 80 characters).',
    'No quotes, no bullets, no prefixes, no markdown, and no explanation.'
  );
  return lines.join('\n');
}

export function createIntentPredictor({ maxCache = 64, softBackoffThreshold = 3 } = {}) {
  const limit = Math.max(1, Math.floor(Number(maxCache) || 64));
  const backoffLimit = Math.max(1, Math.floor(Number(softBackoffThreshold) || 3));
  // Strictly memory-only state: never writes to disk.
  const cache = new Map();
  const inFlight = new Map();
  const ignoresByConv = new Map();

  function makeKey({ conversationId = '', turnId = '', aiConfig = {}, language = '' }) {
    return `${String(conversationId || '')}:${String(turnId || '')}:${String(aiConfig?.provider || '')}:${String(aiConfig?.model || '')}:${String(language || '')}`;
  }

  function getCached(key) {
    if (!cache.has(key)) return undefined;
    const value = cache.get(key);
    cache.delete(key);
    cache.set(key, value);
    return value;
  }

  function setCached(key, value) {
    cache.delete(key);
    cache.set(key, value);
    while (cache.size > limit) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }

  function getBackoffState(conversationId = '') {
    const key = String(conversationId || '').trim();
    const consecutiveIgnores = key ? (ignoresByConv.get(key) || 0) : 0;
    return {
      consecutiveIgnores,
      inSoftBackoff: consecutiveIgnores >= backoffLimit
    };
  }

  function recordFeedback({ conversationId = '', outcome = '' } = {}) {
    const key = String(conversationId || '').trim();
    const normOutcome = String(outcome || '').trim().toLowerCase();
    if (!key) {
      return { conversationId: '', consecutiveIgnores: 0, inSoftBackoff: false };
    }
    if (normOutcome === 'adopted' || normOutcome === 'reset') {
      ignoresByConv.delete(key);
    } else if (normOutcome === 'dismissed' || normOutcome === 'ignored') {
      const next = (ignoresByConv.get(key) || 0) + 1;
      ignoresByConv.delete(key);
      ignoresByConv.set(key, next);
      while (ignoresByConv.size > 128) {
        const oldest = ignoresByConv.keys().next().value;
        if (oldest === undefined) break;
        ignoresByConv.delete(oldest);
      }
    }
    return { conversationId: key, ...getBackoffState(key) };
  }

  async function predict({
    conversationId = '',
    turnId = '',
    turns = [],
    language = '',
    pendingApproval = false,
    interrupted = false,
    sessionContext = null,
    aiConfig,
    fetcher,
    home,
    env,
    signal
  } = {}) {
    if (signal?.aborted) {
      return { ok: false, aborted: true, suggestion: '', error: 'Request aborted' };
    }

    const useStructured = Boolean(
      sessionContext && typeof sessionContext === 'object' && (
        sessionContext.source === 'transcript' ||
        sessionContext.sessionGoal ||
        (Array.isArray(sessionContext.userConstraints) && sessionContext.userConstraints.length > 0) ||
        (Array.isArray(sessionContext.remainingSteps) && sessionContext.remainingSteps.length > 0) ||
        (Array.isArray(sessionContext.actionDigest) && sessionContext.actionDigest.length > 0)
      )
    );

    const transcriptTurns = useStructured ? normalizeTurns(sessionContext.turns || [], 3) : [];
    const domTurns = normalizeTurns(turns, useStructured ? 3 : 2);
    let normalizedTurns = transcriptTurns.length ? transcriptTurns.map(t => ({ ...t })) : domTurns;
    let effectiveStatus = sessionContext?.latestTurnStatus || 'complete';
    let effectiveTurnCount = Number(sessionContext?.turnCount || 0) || normalizedTurns.length;
    if (useStructured && transcriptTurns.length && domTurns.length) {
      const sig = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      const tailSig = s => String(s || '').replace(/\s+/g, ' ').trim().slice(-100);
      const tLast = normalizedTurns[normalizedTurns.length - 1];
      const dLast = domTurns[domTurns.length - 1];
      const dUserSig = sig(dLast.user);
      const tUserSig = sig(tLast.user);
      if (dUserSig && dUserSig !== tUserSig && !normalizedTurns.some(t => sig(t.user) === dUserSig)) {
        normalizedTurns = [...normalizedTurns, dLast].slice(-3);
        effectiveStatus = 'complete';
        effectiveTurnCount = Math.max(effectiveTurnCount + 1, normalizedTurns.length);
      } else if (dUserSig === tUserSig && dLast.assistant) {
        const dTail = tailSig(dLast.assistant);
        const tNorm = String(tLast.assistant || '').replace(/\s+/g, ' ');
        const domHasFresherFinalReply = !tLast.assistant || (
          effectiveStatus === 'stopped' &&
          dTail.length >= 12 &&
          !tNorm.includes(dTail)
        );
        if (domHasFresherFinalReply) {
          tLast.assistant = dLast.assistant;
          effectiveStatus = 'complete';
        }
      }
    }
    if (!useStructured && interrupted === true) {
      effectiveStatus = 'error';
    }
    const ctx = useStructured
      ? {
          ...sessionContext,
          turns: normalizedTurns,
          latestTurnStatus: effectiveStatus,
          turnCount: effectiveTurnCount
        }
      : {
          source: 'dom',
          turns: normalizedTurns,
          turnCount: normalizedTurns.length,
          hasToolCalls: false,
          remainingSteps: [],
          actionDigest: [],
          latestTurnStatus: effectiveStatus
        };

    const summary = useStructured
      ? buildSessionBrief(ctx, { maxChars: 3000 })
      : buildMinimalContextSummary({ turns: normalizedTurns });
    if (!summary) {
      return { ok: true, suggestion: '', skipped: true };
    }

    const { inSoftBackoff } = getBackoffState(conversationId);
    const gate = evaluatePreGate(ctx, { pendingApproval, inSoftBackoff });
    if (!gate.allow) {
      return { ok: true, suggestion: '', skipped: true, abstained: true, reason: gate.reason };
    }

    const key = makeKey({ conversationId, turnId, aiConfig, language });
    const cached = getCached(key);
    if (cached !== undefined) {
      return { ok: true, suggestion: cached, cached: true };
    }

    if (!aiConfig || typeof aiConfig !== 'object') {
      return { ok: false, suggestion: '', code: 'invalid-config', error: 'AI configuration is required' };
    }

    let entry = inFlight.get(key);
    if (!entry) {
      const controller = new AbortController();
      entry = { waiters: 0, controller, promise: null };
      inFlight.set(key, entry);
      entry.promise = (async () => {
        try {
          const reasoningEffort = lightweightReasoningEffort(aiConfig, aiConfig.model);
          const needsReasoningBudget = reasoningEffort !== 'none'
            && (Boolean(reasoningEffort) || REASONING_MODEL_RE.test(String(aiConfig.model || '').trim()));
          const raw = await completeText({
            provider: aiConfig.provider,
            protocol: aiConfig.protocol || aiConfig.provider,
            baseUrl: aiConfig.baseUrl,
            model: aiConfig.model,
            apiKey: aiConfig.apiKey,
            system: buildIntentSystemPrompt(language, { structured: useStructured }),
            prompt: summary,
            maxTokens: needsReasoningBudget ? 1024 : 256,
            temperature: 0.25,
            reasoningEffort,
            fetcher: aiConfig.fetcher || fetcher,
            home,
            env,
            signal: controller.signal
          });
          const suggestion = parsePredictedIntent(raw);
          if (suggestion) {
            setCached(key, suggestion);
          }
          return suggestion;
        } finally {
          if (inFlight.get(key) === entry) {
            inFlight.delete(key);
          }
        }
      })();
      // Prevent unhandled rejection warnings if all callers abort before the fetch finishes.
      entry.promise.catch(() => {});
    }

    entry.waiters += 1;
    let released = false;
    const releaseWaiter = (shouldAbortShared = false) => {
      if (released) return;
      released = true;
      entry.waiters = Math.max(0, entry.waiters - 1);
      if (shouldAbortShared && entry.waiters === 0) {
        try { entry.controller.abort(); } catch {}
      }
    };

    try {
      const suggestion = signal
        ? await new Promise((resolve, reject) => {
            if (signal.aborted) {
              releaseWaiter(true);
              const err = new Error('Request aborted');
              err.name = 'AbortError';
              reject(err);
              return;
            }
            const onAbort = () => {
              releaseWaiter(true);
              const err = new Error('Request aborted');
              err.name = 'AbortError';
              reject(err);
            };
            signal.addEventListener('abort', onAbort, { once: true });
            entry.promise.then(
              val => {
                signal.removeEventListener('abort', onAbort);
                releaseWaiter(false);
                resolve(val);
              },
              err => {
                signal.removeEventListener('abort', onAbort);
                releaseWaiter(false);
                reject(err);
              }
            );
          })
        : await entry.promise;
      releaseWaiter(false);
      return suggestion
        ? { ok: true, suggestion, cached: false }
        : { ok: true, suggestion: '', cached: false, abstained: true, reason: 'model-abstain' };
    } catch (err) {
      releaseWaiter(false);
      if (err?.name === 'AbortError' || signal?.aborted) {
        return { ok: false, aborted: true, suggestion: '', error: 'Request aborted' };
      }
      return {
        ok: false,
        code: err?.code || 'request-failed',
        suggestion: '',
        error: err?.message || 'Intent prediction failed'
      };
    }
  }

  function clear() {
    cache.clear();
    ignoresByConv.clear();
  }

  return {
    predict,
    recordFeedback,
    getBackoffState,
    clear,
    cacheSize() {
      return cache.size;
    }
  };
}
