#!/usr/bin/env node
// Быстрые проверки Quick Prompts без Orca. Запуск: node scripts/test-local.mjs
import { mkdtempSync, writeFileSync, copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
let failures = 0
function check(name, cond, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + extra}`)
  if (!cond) failures++
}

// Изолированный дом и песочница с копией плагина
const FAKE_HOME = mkdtempSync(join(tmpdir(), 'qp-home-'))
process.env.USERPROFILE = FAKE_HOME
process.env.HOME = FAKE_HOME
const dir = mkdtempSync(join(tmpdir(), 'qp-plugin-'))
copyFileSync(join(root, 'main.mjs'), join(dir, 'main.mjs'))
mkdirSync(join(dir, 'scripts'), { recursive: true })
copyFileSync(join(root, 'scripts', 'prompts-server.mjs'), join(dir, 'scripts', 'prompts-server.mjs'))
const mod = await import(pathToFileURL(join(dir, 'main.mjs')).href)

// 1. loadPrompts: пусто при отсутствии файлов
check('нет файлов — пустой список', Array.isArray(mod.loadPrompts()) && mod.loadPrompts().length === 0)

// 2. normalizePrompts: фильтр мусора, дефолты
{
  const list = mod.normalizePrompts([
    { text: '  Валидный  ', enter: 1 },
    { title: 'Без текста' },
    { id: 'x', title: '  ', text: 'ок' },
    null
  ])
  check('нормализация: 2 валидных', list.length === 2)
  check('title по умолчанию', list[1].title === 'Промпт 2')
  check('id сохранён', list[1].id === 'x')
  check('enter приведён к boolean', list[0].enter === true)
}

// 3. savePrompts пишет в пользовательский путь (вне папки плагина)
{
  const path = mod.savePrompts([{ id: 'a', title: 'Тест', text: 'текст', enter: false }])
  check('файл в ~/.orca-plugin-config', path.includes('.orca-plugin-config'))
  const parsed = JSON.parse(readFileSync(path, encoding()))
  check('запись читается обратно', parsed[0].id === 'a')
  check('конфиг не в папке плагина', !path.startsWith(dir))
}

// 4. insertIntoFocused со stub-orca: выбор первого терминала
{
  const sent = []
  const orca = {
    host: {
      call: async (method, params) => {
        if (method === 'workspace.readContext') {
          return { value: { displayName: 'demo', branch: 'main', terminals: [{ id: 'term-9' }, { id: 'term-10' }] } }
        }
        if (method === 'terminal.sendText') {
          sent.push(params)
          return { value: { accepted: true } }
        }
        return { value: null }
      }
    }
  }
  const result = await mod.insertIntoFocused(orca, 'привет', false)
  check('вставка в первый терминал', result.terminalId === 'term-9' && result.accepted === true)
  check('enter не нажат', sent[0].enter === false && sent[0].text === 'привет')
  const emptyOrca = {
    host: { call: async (method) => (method === 'workspace.readContext' ? { value: { terminals: [] } } : {}) }
  }
  await mod.insertIntoFocused(emptyOrca, 'x').then(
    () => check('нет терминалов — ошибка', false),
    (error) => check('нет терминалов — ошибка', String(error.message).includes('нет терминалов'))
  )
}

// 5. BUILTIN: три палитровых промпта
check('встроенных промптов 3', Object.keys(mod.BUILTIN).length === 3)

// 6. Сервер библиотеки: CRUD + insert через /api
{
  const { startPromptsServer } = await import(pathToFileURL(join(dir, 'scripts', 'prompts-server.mjs')).href)
  const sent = []
  const orca = {
    host: {
      call: async (method, params) => {
        if (method === 'workspace.readContext') return { value: { terminals: [{ id: 't-1' }] } }
        if (method === 'terminal.sendText') { sent.push(params); return { value: { accepted: true } } }
        return { value: null }
      }
    }
  }
  const server = await startPromptsServer({
    orca,
    insertIntoFocused: (text, enter) => mod.insertIntoFocused(orca, text, enter),
    promptsPath: join(FAKE_HOME, '.orca-plugin-config', 'orca-quick-prompts.json'),
    portStart: 8811,
    portEnd: 8819
  })
  try {
    const health = await getJson(server.url + '/health')
    check('health ok', health.ok === true)

    // список ДО этого сценария: сценарий 3 оставил свою запись в том же файле
    const before = mod.loadPrompts().length

    const saved = await postJson(server.url + '/api/save', { title: 'Из теста', text: 'текст промпта', enter: true })
    check('save ok', saved.ok === true)

    const prompts = mod.loadPrompts()
    const added = prompts.find((p) => p.title === 'Из теста')
    check('промпт записан в файл', added !== undefined && added.enter === true)

    const inserted = await postJson(server.url + '/api/insert', { id: added.id })
    check('insert через сервер — в терминал t-1', inserted.ok === true && inserted.terminalId === 't-1')
    const insertedParams = sent.find((p) => p.text === 'текст промпта')
    check('текст дошёл до хоста', insertedParams !== undefined && insertedParams.enter === true)

    const noOrca = await postJson(server.url + '/api/insert', { id: 'nope' })
    check('insert неизвестного — ошибка', noOrca.ok === false)

    const deleted = await postJson(server.url + '/api/delete', { id: added.id })
    check(
      'delete ok — промпт удалён',
      deleted.ok === true && !mod.loadPrompts().some((p) => p.id === added.id)
    )
  } finally {
    await server.close()
  }
}

function encoding() {
  return 'utf8'
}

// node:http с connection:close — undici keep-alive даёт libuv-ассерт на
// выходе в Windows, когда сокет к локальному серверу рвётся при выходе.
import http from 'node:http'
function httpJson(method, url, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body)
    const request = http.request(
      url,
      {
        method,
        headers: {
          ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
          connection: 'close'
        }
      },
      (response) => {
        let raw = ''
        response.on('data', (chunk) => (raw += chunk))
        response.on('end', () => {
          try {
            resolve(JSON.parse(raw))
          } catch {
            resolve({ raw })
          }
        })
      }
    )
    request.on('error', reject)
    if (payload) request.write(payload)
    request.end()
  })
}
async function getJson(url) {
  return httpJson('GET', url)
}
async function postJson(url, body) {
  return httpJson('POST', url, body)
}

if (failures === 0) console.log('\nВСЕ ПРОВЕРКИ ПРОЙДЕНЫ')
else console.log(`\nПРОВАЛОВ: ${failures}`)
process.exit(failures === 0 ? 0 : 1)
