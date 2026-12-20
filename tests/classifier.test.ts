import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyTabs } from '../src/core/classifier.js';
import type { ClassifiableTab } from '../src/shared/types.js';

function makeTab(id: number, url: string, title: string, overrides: Partial<ClassifiableTab> = {}): ClassifiableTab {
  return {
    id,
    url,
    title,
    index: id - 1,
    pinned: false,
    groupId: -1,
    ...overrides,
  };
}

test('classifies core examples into YT, DEV, AI, STUDY, and SHOP with distinct native colors', () => {
  const tabs: ClassifiableTab[] = [
    makeTab(1, 'https://www.youtube.com/watch?v=abc', 'Lofi Hip Hop Radio - YouTube'),
    makeTab(2, 'https://youtu.be/xyz123', 'Chrome Extensions MV3 Crash Course - YouTube'),
    makeTab(3, 'https://github.com/microsoft/TypeScript', 'microsoft/TypeScript: TypeScript is a superset of JavaScript'),
    makeTab(4, 'https://stackoverflow.com/questions/12345', 'How to type chrome.tabs.group in TypeScript - Stack Overflow'),
    makeTab(5, 'https://developer.mozilla.org/en-US/docs/Web/API', 'Web APIs | MDN'),
    makeTab(6, 'https://chatgpt.com/c/123', 'ChatGPT - Architecture review'),
    makeTab(7, 'https://gemini.google.com/app', 'Gemini'),
    makeTab(8, 'https://claude.ai/chat/456', 'Claude'),
    makeTab(9, 'https://arxiv.org/abs/2401.00001', 'Attention Is All You Need - Research Paper'),
    makeTab(10, 'https://campus.unal.edu.co/moodle/course/view.php?id=5', 'Campus Virtual - Universidad Nacional'),
    makeTab(11, 'https://www.amazon.com/dp/B09V3KXJPB', 'Sony WH-1000XM5 Headphones - Amazon'),
    makeTab(12, 'https://articulo.mercadolibre.com.co/MCO-123', 'Teclado Mecánico Keychron - MercadoLibre'),
  ];

  const result = classifyTabs(tabs);
  const byTitle = new Map(result.groups.map((g) => [g.title, g]));

  assert.deepEqual(byTitle.get('YT')?.tabIds, [1, 2]);
  assert.deepEqual(byTitle.get('DEV')?.tabIds, [3, 4, 5]);
  assert.deepEqual(byTitle.get('AI')?.tabIds, [6, 7, 8]);
  assert.deepEqual(byTitle.get('STUDY')?.tabIds, [9, 10]);
  assert.deepEqual(byTitle.get('SHOP')?.tabIds, [11, 12]);

  // Every group gets a distinct Chrome color
  const colors = result.groups.map((g) => g.color);
  assert.equal(new Set(colors).size, colors.length);
});

test('groups cross-site related articles and search queries by topic rather than domain alone', () => {
  const tabs: ClassifiableTab[] = [
    makeTab(1, 'https://www.google.com/search?q=typescript+generic+constraints+documentation', 'typescript generic constraints - Buscar con Google'),
    makeTab(2, 'https://medium.com/@author/building-fast-chrome-extensions-with-typescript', 'Building Fast Chrome Extensions with TypeScript and Manifest V3'),
    makeTab(3, 'https://github.com/evanw/esbuild', 'evanw/esbuild: An extremely fast bundler for the web'),
    makeTab(4, 'https://medium.com/@ai-writer/prompt-engineering-gemini-llm-agents', 'Prompt Engineering for Gemini and Claude LLM Agents'),
    makeTab(5, 'https://aistudio.google.com/prompts/new', 'Google AI Studio'),
  ];

  const result = classifyTabs(tabs);
  const byTitle = new Map(result.groups.map((g) => [g.title, g]));

  assert.deepEqual(byTitle.get('DEV')?.tabIds, [1, 2, 3]);
  assert.deepEqual(byTitle.get('AI')?.tabIds, [4, 5]);
});

test('groups unrelated uncategorized pages into OTR (grey) and skips pinned/internal tabs', () => {
  const tabs: ClassifiableTab[] = [
    makeTab(1, 'https://mail.google.com/mail/u/0/#inbox', 'Gmail', { pinned: true }),
    makeTab(2, 'chrome://newtab/', 'Nueva pestaña'),
    makeTab(3, 'https://example-alpha.org/about', 'Alpha Overview'),
    makeTab(4, 'https://example-beta.net/contact', 'Beta Contact Information'),
    makeTab(5, 'https://example-gamma.io/pricing', 'Gamma Enterprise Plans'),
  ];

  const result = classifyTabs(tabs);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0]?.title, 'OTR');
  assert.equal(result.groups[0]?.color, 'grey');
  assert.equal(result.groups[0]?.reason, 'other');
  assert.deepEqual(result.groups[0]?.tabIds, [3, 4, 5]);
  assert.ok(!result.ungroupedTabIds.includes(1)); // pinned excluded completely
  assert.deepEqual(result.ungroupedTabIds, [2]); // internal newtab remains ungrouped
});

test('discovers cross-domain semantic clusters and places remaining unmatched tabs in OTR (grey)', () => {
  const tabs: ClassifiableTab[] = [
    makeTab(1, 'https://cocinacasera.example/lasagna', 'Receta autentica de lasagna italiana con bechamel'),
    makeTab(2, 'https://saboresdelmundo.example/pasta', 'Lasagna italiana paso a paso con salsa bechamel'),
    makeTab(3, 'https://unmatched-site.example/random', 'Weather forecast tomorrow'),
  ];

  const result = classifyTabs(tabs);
  assert.equal(result.groups.length, 2);
  assert.deepEqual(result.groups[0]?.tabIds, [1, 2]);
  assert.equal(result.groups[0]?.reason, 'semantic');
  assert.equal(result.groups[1]?.title, 'OTR');
  assert.equal(result.groups[1]?.color, 'grey');
  assert.deepEqual(result.groups[1]?.tabIds, [3]);
});

test('respects reserved colors from manual groups to prevent color collisions', () => {
  const tabs: ClassifiableTab[] = [
    makeTab(1, 'https://github.com/a/b', 'Repo A'),
    makeTab(2, 'https://stackoverflow.com/questions/1', 'Question 1'),
  ];

  const result = classifyTabs(tabs, { reservedColors: ['blue'] });
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0]?.title, 'DEV');
  assert.notEqual(result.groups[0]?.color, 'blue');
});
