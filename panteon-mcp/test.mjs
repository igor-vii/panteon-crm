/**
 * Интеграционный тест panteon-mcp: поднимает сервер как настоящий MCP-клиент
 * (stdio) и прогоняет основные инструменты на временном файле данных.
 * Запуск: npm test  (или node test.mjs)
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'panteon-test-'));
const DATA = path.join(TMP, 'panteon-data.json');

/* Стартовый набор — как мини-экспорт из CRM */
fs.writeFileSync(DATA, JSON.stringify({
  app: 'panteon-crm', version: 1, exportedAt: new Date().toISOString(),
  db: {
    projects: [{ id: 'pj-argus', name: 'Аргус', emoji: '👁️', color: '#4f7cff', status: 'active', progress: 50, budget: 100000, spent: 20000, deadline: '2027-01-31', createdAt: new Date().toISOString(), description: 'тест' }],
    contacts: [{ id: 'ct-anna', name: 'Анна Соколова', company: 'ООО «Ромашка»', role: 'Директор', email: 'a@r.ru', phone: '+7 900 100-00-00', telegram: '@anna', projectId: 'pj-argus', status: 'client', tags: ['vip'], source: 'Сайт', createdAt: new Date().toISOString(), note: '' }],
    deals: [{ id: 'dl-1', title: 'Тестовая сделка', projectId: 'pj-argus', contactId: 'ct-anna', amount: 500000, stage: 'negotiation', expClose: '2027-01-15', source: 'Сайт', priority: 2, nextStep: 'Созвон', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }],
    tasks: [], notes: [], activities: [],
  },
}, null, 2));

let passed = 0, failed = 0;
const ok = (cond, label, extra = '') => {
  if (cond) { passed++; console.log('  ✅ ' + label); }
  else { failed++; console.log('  ❌ ' + label + (extra ? ' — ' + extra : '')); }
};

const transport = new StdioClientTransport({
  command: 'node',
  args: ['server.js'],
  cwd: ROOT,
  env: { ...process.env, PANTEON_DATA: DATA },
});
const client = new Client({ name: 'panteon-test', version: '1.0.0' }, { capabilities: {} });
await client.connect(transport);

const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  return { text: (r.content || []).map(c => c.text || '').join('\n'), isError: !!r.isError };
};

console.log('\n— Список инструментов —');
const { tools } = await client.listTools();
ok(tools.length === 15, 'инструментов: ' + tools.length + ' (ожидалось 15)');

console.log('\n— Чтение —');
let r = await call('panteon_stats');
ok(!r.isError && r.text.includes('Анна Соколова') === false && r.text.includes('Сводка') === false, 'panteon_stats отвечает');
ok(r.text.includes('Контактов: 1') && r.text.includes('Сделок: 1'), 'статистика считает сущности', r.text.slice(0, 200));

r = await call('panteon_list_contacts', { search: 'анна' });
ok(!r.isError && r.text.includes('Анна Соколова'), 'поиск контакта без учёта регистра');

r = await call('panteon_contact_card', { contact: 'Ромашка' });
ok(!r.isError && r.text.includes('Анна') && r.text.includes('Тестовая сделка'), 'карточка по названию компании');

r = await call('panteon_search', { query: 'созвон' });
ok(!r.isError && r.text.length > 0, 'panteon_search');

console.log('\n— Создание —');
r = await call('panteon_create_contact', { name: 'Пётр Новиков', company: 'ООО «Тест»', phone: '+7 900 200-30-40', tags: ['новый', 'тест'], project: 'Аргус' });
ok(!r.isError && r.text.includes('Пётр Новиков'), 'контакт создан', r.text);

r = await call('panteon_create_task', { title: 'Позвонить Петру по КП', contact: 'Пётр', due: '2026-12-31', priority: 1, project: 'Аргус' });
ok(!r.isError && r.text.includes('Пётр') && r.text.includes('Высокий'), 'задача создана с клиентом по имени', r.text);

r = await call('panteon_create_deal', { title: 'Продление — Ромашка', contact: 'Анна', amount: 250000, stage: 'proposal', nextStep: 'Отправить КП' });
ok(!r.isError && r.text.includes('Предложение'), 'сделка создана', r.text);

console.log('\n— Изменение —');
r = await call('panteon_update_deal', { id: 'dl-1', stage: 'lost', lossReason: 'Дорого' });
ok(!r.isError && r.text.includes('💀 Дорого'), 'провал с причиной', r.text);

r = await call('panteon_update_task', { id: 'Позвонить Петру', done: true });
ok(!r.isError && r.text.includes('✅'), 'задача закрыта по названию', r.text);

console.log('\n— Ошибки обрабатываются мягко —');
r = await call('panteon_contact_card', { contact: 'Неизвестный Человек' });
ok(r.isError && r.text.includes('не найден'), 'ненайденный контакт даёт понятную ошибку', r.text);

r = await call('github_my_repos');
ok(r.isError && r.text.includes('GITHUB_TOKEN'), 'github без ключа подсказывает про .env', r.text);

console.log('\n— Файл данных —');
const dump = JSON.parse(fs.readFileSync(DATA, 'utf8'));
ok(dump.db.contacts.length === 2, 'контакты записаны в файл');
ok(dump.db.tasks.length === 1 && dump.db.tasks[0].contactId, 'задача связана с клиентом в файле');
ok(dump.db.deals.find(d => d.id === 'dl-1').lossReason === 'Дорого', 'причина провала сохранена');
ok(dump.db.activities.length >= 5, 'лента активности пишется (' + dump.db.activities.length + ' событий)');
ok(dump.app === 'panteon-crm' && dump.version === 1, 'формат файла совместим с импортом CRM');

await client.close();
fs.rmSync(TMP, { recursive: true, force: true });

console.log('\n================================');
console.log((failed ? '❌ ПРОВАЛЕНО: ' + failed : '🎉 ВСЁ ПРОШЛО') + ' · успешных: ' + passed);
process.exit(failed ? 1 : 0);
