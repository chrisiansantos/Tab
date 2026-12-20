import { createColorAllocator } from '../shared/colors.js';
import type {
  ChromeGroupColor,
  ClassifiableTab,
  ClassificationResult,
  PlannedGroup,
} from '../shared/types.js';
import { PLATFORM_RULES, THEME_RULES, type ThemeRule } from './taxonomy.js';
import { parseTabFeatures, type ParsedTabFeatures } from './tokenizer.js';

export interface ClassifyOptions {
  reservedColors?: ChromeGroupColor[];
  maxGroups?: number;
}

const MULTI_TOPIC_SOFT_DOMAINS = new Set([
  'medium.com',
  'substack.com',
  'reddit.com',
  'news.ycombinator.com',
  'wikipedia.org',
  'quora.com',
  'dev.to',
  'hashnode.com',
  'youtube.com',
  'youtu.be',
]);

const GENERIC_NON_GROUPABLE_DOMAINS = new Set([
  'google.com',
  'bing.com',
  'duckduckgo.com',
  'yahoo.com',
  'baidu.com',
  'yandex.com',
]);

interface ThemeScore {
  rule: ThemeRule;
  score: number;
}

function hostMatchesDomain(hostname: string, domain: string): boolean {
  if (!hostname || !domain) return false;
  const cleanHost = hostname.replace(/^www\./, '');
  const cleanDomain = domain.replace(/^www\./, '');
  return cleanHost === cleanDomain || cleanHost.endsWith(`.${cleanDomain}`);
}

function containsKeyword(haystack: string, tokenSet: Set<string>, keyword: string): boolean {
  if (keyword.includes(' ')) {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`);
    return regex.test(haystack);
  }
  return tokenSet.has(keyword);
}

function scoreThemeForTab(features: ParsedTabFeatures, rule: ThemeRule): number {
  let score = 0;

  // 1. Domain exact/suffix match
  let domainMatched = false;
  for (const domain of rule.domains) {
    if (hostMatchesDomain(features.hostname, domain)) {
      domainMatched = true;
      break;
    }
  }

  if (domainMatched) {
    const isSoftHost = MULTI_TOPIC_SOFT_DOMAINS.has(features.rootDomain);
    score += isSoftHost ? 6 : 13;
  }

  // 2. Domain regex patterns (*.edu, docs.*, shop.*, etc.)
  if (!domainMatched && rule.domainPatterns) {
    for (const pattern of rule.domainPatterns) {
      if (pattern.test(features.hostname)) {
        score += 9;
        break;
      }
    }
  }

  // 3. URL path patterns (/dp/, /docs/, /paper/, etc.)
  if (rule.urlPatterns) {
    const urlTarget = `${features.hostname}${features.pathname}`;
    for (const pattern of rule.urlPatterns) {
      if (pattern.test(urlTarget)) {
        score += 4;
        break;
      }
    }
  }

  // 4. Keyword scoring on title + search query + path
  const textHaystack = `${features.normalizedTitle} ${features.searchText}`.trim();
  const titleTokenSet = new Set(features.titleTokens);
  const allTokenSet = new Set(features.allTokens);

  let strongPoints = 0;
  for (const kw of rule.strongKeywords) {
    if (containsKeyword(textHaystack, titleTokenSet, kw)) {
      strongPoints += 5;
      if (strongPoints >= 15) break;
    } else if (!kw.includes(' ') && allTokenSet.has(kw)) {
      strongPoints += 3;
      if (strongPoints >= 15) break;
    }
  }
  score += Math.min(strongPoints, 15);

  let mediumPoints = 0;
  for (const kw of rule.mediumKeywords) {
    if (containsKeyword(textHaystack, allTokenSet, kw)) {
      mediumPoints += 2;
      if (mediumPoints >= 8) break;
    }
  }
  score += Math.min(mediumPoints, 8);

  return score;
}

function scoreAllThemes(features: ParsedTabFeatures): ThemeScore[] {
  const scores: ThemeScore[] = [];

  for (const rule of THEME_RULES) {
    const score = scoreThemeForTab(features, rule);
    if (score > 0) {
      scores.push({ rule, score });
    }
  }

  scores.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.rule.priority - a.rule.priority;
  });

  return scores;
}

function formatShortLabel(raw: string): string {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 9);
  return cleaned || 'TABS';
}

function buildSemanticClusters(
  remaining: ParsedTabFeatures[]
): Array<{ label: string; tabIds: number[] }> {
  if (remaining.length < 2) return [];

  // Document frequency across remaining tabs
  const docFreq = new Map<string, number>();
  const tokenSets = new Map<number, Set<string>>();

  for (const tab of remaining) {
    // Only meaningful tokens >= 3 chars for cross-domain semantic discovery
    const meaningful = new Set(
      tab.titleTokens.filter((token) => token.length >= 3 && token !== tab.brandName)
    );
    tokenSets.set(tab.tabId, meaningful);
    for (const token of meaningful) {
      docFreq.set(token, (docFreq.get(token) ?? 0) + 1);
    }
  }

  const totalDocs = remaining.length;
  const idf = (token: string): number => {
    const df = docFreq.get(token) ?? 1;
    return Math.log((totalDocs + 1) / (df + 0.5)) + 1;
  };

  // Build adjacency graph for tabs with meaningful shared vocabulary
  const adjacency = new Map<number, Set<number>>();
  for (const tab of remaining) {
    adjacency.set(tab.tabId, new Set());
  }

  for (let i = 0; i < remaining.length; i += 1) {
    const a = remaining[i];
    if (!a) continue;
    const setA = tokenSets.get(a.tabId) ?? new Set<string>();
    if (setA.size === 0) continue;

    for (let j = i + 1; j < remaining.length; j += 1) {
      const b = remaining[j];
      if (!b) continue;
      const setB = tokenSets.get(b.tabId) ?? new Set<string>();
      if (setB.size === 0) continue;

      let sharedCount = 0;
      let sharedWeight = 0;
      let unionWeight = 0;
      const unionTokens = new Set([...setA, ...setB]);

      for (const token of unionTokens) {
        const w = idf(token);
        unionWeight += w;
        if (setA.has(token) && setB.has(token)) {
          sharedCount += 1;
          sharedWeight += w;
        }
      }

      const weightedJaccard = unionWeight > 0 ? sharedWeight / unionWeight : 0;
      const hasStrongPair =
        (sharedCount >= 2 && weightedJaccard >= 0.22) ||
        (sharedCount === 1 && weightedJaccard >= 0.40 && sharedWeight >= 1.5);

      if (hasStrongPair) {
        adjacency.get(a.tabId)?.add(b.tabId);
        adjacency.get(b.tabId)?.add(a.tabId);
      }
    }
  }

  // Extract connected components
  const visited = new Set<number>();
  const clusters: Array<{ label: string; tabIds: number[] }> = [];

  for (const tab of remaining) {
    if (visited.has(tab.tabId)) continue;
    const queue = [tab.tabId];
    const component: number[] = [];
    visited.add(tab.tabId);

    while (queue.length > 0) {
      const current = queue.shift();
      if (current === undefined) break;
      component.push(current);

      for (const neighbor of adjacency.get(current) ?? []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }

    if (component.length >= 2) {
      // Choose the best shared keyword across this component as its crisp label
      const tokenVotes = new Map<string, number>();
      for (const id of component) {
        for (const token of tokenSets.get(id) ?? []) {
          tokenVotes.set(token, (tokenVotes.get(token) ?? 0) + 1);
        }
      }

      let bestToken = '';
      let bestScore = -1;
      for (const [token, count] of tokenVotes.entries()) {
        if (count < 2) continue;
        const score = count * idf(token) + Math.min(token.length, 8) * 0.05;
        if (score > bestScore) {
          bestScore = score;
          bestToken = token;
        }
      }

      if (bestToken) {
        clusters.push({
          label: formatShortLabel(bestToken),
          tabIds: component,
        });
      }
    }
  }

  return clusters;
}

export function classifyTabs(
  tabs: ClassifiableTab[],
  options: ClassifyOptions = {}
): ClassificationResult {
  const maxGroups = options.maxGroups ?? 8;
  const tabById = new Map<number, ClassifiableTab>();
  const eligibleFeatures: ParsedTabFeatures[] = [];
  const ungroupedTabIds: number[] = [];

  for (const tab of tabs) {
    tabById.set(tab.id, tab);
    if (tab.pinned) {
      continue;
    }
    const features = parseTabFeatures(tab.id, tab.url, tab.title);
    if (features.isInternalUtility) {
      ungroupedTabIds.push(tab.id);
      continue;
    }
    eligibleFeatures.push(features);
  }

  if (eligibleFeatures.length < 2) {
    return {
      groups: [],
      ungroupedTabIds: [...ungroupedTabIds, ...eligibleFeatures.map((f) => f.tabId)],
    };
  }

  const assignedTabIds = new Set<number>();
  const rawGroups: Array<{
    key: string;
    title: string;
    preferredColor?: ChromeGroupColor;
    tabIds: number[];
    reason: PlannedGroup['reason'];
    priority: number;
  }> = [];

  // Layer 1: Dedicated platform clusters (e.g., 2+ YouTube tabs -> YT)
  for (const platform of PLATFORM_RULES) {
    const matched = eligibleFeatures.filter(
      (f) => !assignedTabIds.has(f.tabId) && platform.domains.some((d) => hostMatchesDomain(f.hostname, d))
    );

    if (matched.length >= platform.minTabsForDedicatedGroup) {
      const ids = matched.map((m) => m.tabId);
      for (const id of ids) assignedTabIds.add(id);
      rawGroups.push({
        key: platform.key,
        title: platform.label,
        preferredColor: platform.color,
        tabIds: ids,
        reason: 'platform',
        priority: 110,
      });
    }
  }

  // Layer 2: Multi-signal Thematic Scoring
  const remainingForThemes = eligibleFeatures.filter((f) => !assignedTabIds.has(f.tabId));
  const scoresByTabId = new Map<number, ThemeScore[]>();
  const themeBuckets = new Map<string, { rule: ThemeRule; tabIds: number[] }>();

  for (const features of remainingForThemes) {
    const scores = scoreAllThemes(features);
    scoresByTabId.set(features.tabId, scores);

    const best = scores[0];
    if (best && best.score >= 5) {
      const existing = themeBuckets.get(best.rule.key);
      if (existing) {
        existing.tabIds.push(features.tabId);
      } else {
        themeBuckets.set(best.rule.key, { rule: best.rule, tabIds: [features.tabId] });
      }
    }
  }

  // Activate theme groups with >= 2 tabs
  const activeThemeBuckets = new Map<string, { rule: ThemeRule; tabIds: number[] }>();
  const themeSingletons: Array<{ tabId: number; scores: ThemeScore[] }> = [];

  for (const [key, bucket] of themeBuckets.entries()) {
    if (bucket.tabIds.length >= 2) {
      activeThemeBuckets.set(key, bucket);
      for (const id of bucket.tabIds) assignedTabIds.add(id);
    } else {
      const loneId = bucket.tabIds[0];
      if (loneId !== undefined) {
        themeSingletons.push({ tabId: loneId, scores: scoresByTabId.get(loneId) ?? [] });
      }
    }
  }

  // Smart consolidation: attach singletons to a secondary active theme if strongly related
  for (const singleton of themeSingletons) {
    const fallbackMatch = singleton.scores.find(
      (candidate) => candidate.score >= 4 && activeThemeBuckets.has(candidate.rule.key)
    );
    if (fallbackMatch) {
      activeThemeBuckets.get(fallbackMatch.rule.key)?.tabIds.push(singleton.tabId);
      assignedTabIds.add(singleton.tabId);
    }
  }

  for (const bucket of activeThemeBuckets.values()) {
    rawGroups.push({
      key: bucket.rule.key,
      title: bucket.rule.label,
      preferredColor: bucket.rule.color,
      tabIds: bucket.tabIds,
      reason: 'theme',
      priority: bucket.rule.priority,
    });
  }

  // Layer 3a: Same-domain clustering for unassigned non-generic sites (>= 2 tabs)
  const unassignedAfterThemes = eligibleFeatures.filter((f) => !assignedTabIds.has(f.tabId));
  const domainBuckets = new Map<string, ParsedTabFeatures[]>();

  for (const features of unassignedAfterThemes) {
    if (!features.rootDomain || GENERIC_NON_GROUPABLE_DOMAINS.has(features.rootDomain) || features.isSearchEngine) {
      continue;
    }
    const list = domainBuckets.get(features.rootDomain);
    if (list) {
      list.push(features);
    } else {
      domainBuckets.set(features.rootDomain, [features]);
    }
  }

  for (const [domain, groupTabs] of domainBuckets.entries()) {
    if (groupTabs.length >= 2) {
      const ids = groupTabs.map((t) => t.tabId);
      for (const id of ids) assignedTabIds.add(id);
      const brandLabel = formatShortLabel(groupTabs[0]?.brandName || domain);
      rawGroups.push({
        key: `domain:${domain}`,
        title: brandLabel,
        tabIds: ids,
        reason: 'domain',
        priority: 50,
      });
    }
  }

  // Layer 3b: Cross-domain semantic similarity clustering on remaining tabs
  const unassignedForSemantic = eligibleFeatures.filter((f) => !assignedTabIds.has(f.tabId));
  const semanticClusters = buildSemanticClusters(unassignedForSemantic);

  for (const cluster of semanticClusters) {
    for (const id of cluster.tabIds) assignedTabIds.add(id);
    rawGroups.push({
      key: `semantic:${cluster.label}`,
      title: cluster.label,
      tabIds: cluster.tabIds,
      reason: 'semantic',
      priority: 40,
    });
  }

  // Layer 4: Group any remaining uncategorized tabs into 'OTR' (grey)
  const remainingOtherIds = eligibleFeatures
    .filter((f) => !assignedTabIds.has(f.tabId))
    .map((f) => f.tabId);

  if (remainingOtherIds.length > 0) {
    for (const id of remainingOtherIds) assignedTabIds.add(id);
    rawGroups.push({
      key: 'other:otr',
      title: 'OTR',
      preferredColor: 'grey',
      tabIds: remainingOtherIds,
      reason: 'other',
      priority: 10,
    });
  }

  // Anti-fragmentation cap: keep the strongest / largest groups if exceeding maxGroups
  let finalRawGroups = rawGroups;
  if (rawGroups.length > maxGroups) {
    const ranked = [...rawGroups].sort((a, b) => {
      if (a.reason === 'other' && b.reason !== 'other') return 1;
      if (b.reason === 'other' && a.reason !== 'other') return -1;
      if (b.tabIds.length !== a.tabIds.length) return b.tabIds.length - a.tabIds.length;
      return b.priority - a.priority;
    });
    const kept = ranked.slice(0, maxGroups);
    const dropped = ranked.slice(maxGroups);
    for (const d of dropped) {
      for (const id of d.tabIds) {
        assignedTabIds.delete(id);
      }
    }
    finalRawGroups = kept;
  }

  // Preserve visual tab strip order: sort tabs within each group and groups by earliest tab index
  const getMinIndex = (tabIds: number[]): number => {
    let min = Number.MAX_SAFE_INTEGER;
    for (const id of tabIds) {
      const idx = tabById.get(id)?.index ?? Number.MAX_SAFE_INTEGER;
      if (idx < min) min = idx;
    }
    return min;
  };

  for (const group of finalRawGroups) {
    group.tabIds.sort((a, b) => (tabById.get(a)?.index ?? 0) - (tabById.get(b)?.index ?? 0));
  }
  finalRawGroups.sort((a, b) => getMinIndex(a.tabIds) - getMinIndex(b.tabIds));

  // Assign distinct native Chrome colors (respecting manual groups' colors too), keeping OTR always grey
  const hasOtrGroup = finalRawGroups.some((g) => g.reason === 'other');
  const reservedWithOtr = hasOtrGroup
    ? Array.from(new Set<ChromeGroupColor>([...(options.reservedColors ?? []), 'grey']))
    : (options.reservedColors ?? []);
  const allocateColor = createColorAllocator(reservedWithOtr);
  const plannedGroups: PlannedGroup[] = finalRawGroups.map((group) => ({
    key: group.key,
    title: group.title,
    color: group.reason === 'other' ? 'grey' : allocateColor(group.preferredColor),
    tabIds: group.tabIds,
    reason: group.reason,
  }));

  for (const features of eligibleFeatures) {
    if (!assignedTabIds.has(features.tabId)) {
      ungroupedTabIds.push(features.tabId);
    }
  }

  return {
    groups: plannedGroups,
    ungroupedTabIds,
  };
}
