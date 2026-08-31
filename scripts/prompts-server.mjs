// Локальная библиотека своих промптов Quick Prompts.
// Запускается из воркера (тогда доступна вставка в терминал через хост)
// или вручную: node scripts/library.mjs (только редактирование + копирование).
// Слушает только 127.0.0.1.

import { createServer } from 'node:http'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join as joinPath, dirname as dirName } from 'node:path'

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]))
}

function readJson(path) {
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

function page(prompts, promptsFile, orcaCommands = [], notice = '') {
  const orcaCards = orcaCommands
    .map(
      (p) => `
  <div class="card prompt" data-id="${esc(p.id)}">
    <div class="head">
      <strong>${esc(p.label)}</strong>
      <span class="row">
        <button class="ghost small insert" data-id="${esc(p.id)}" title="Вставить в первый терминал фокусного воркспейса">⤓ Вставить</button>
      </span>
    </div>
    <pre class="text">${esc(p.text)}</pre>
    <div class="hint">из настроек Orca${p.agent ? ' · агент: ' + esc(p.agent) : ''}</div>
  </div>`
    )
    .join('\n')
  const orcaSection = orcaCommands.length
    ? `<h2 style="font-size:14px;margin:18px 0 8px;">Quick Commands из Orca <span class="hint">(читаются из настроек, только вставка)</span></h2>${orcaCards}`
    : ''
  const list = prompts
    .map(
      (p) => `
  <div class="card prompt" data-id="${esc(p.id)}">
    <div class="head">
      <strong>${esc(p.title)}</strong>
      <span class="row">
        <button class="ghost small insert" data-id="${esc(p.id)}" title="Вставить в первый терминал фокусного воркспейса">⤓ Вставить</button>
        <button class="ghost small copy" data-id="${esc(p.id)}">⧉ Копировать</button>
        <button class="ghost small del" data-id="${esc(p.id)}">✕</button>
      </span>
    </div>
    <pre class="text">${esc(p.text)}</pre>
    <div class="hint">enter: ${p.enter ? 'да' : 'нет'}</div>
  </div>`
    )
    .join('\n')
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>Quick Prompts · библиотека</title>
<style>
  :root {
    --bg: #131316; --card: #1b1b1f; --border: #2b2b31; --text: #e4e4e7;
    --muted: #8f8f99; --accent: #4f7cff; --input: #101014; --code-bg: #26262c;
    --ok-bg: #142a1c; --ok-tx: #7ee2a8;
  }
  @media (prefers-color-scheme: light) {
    :root { --bg: #f7f7f8; --card: #fff; --border: #e2e2e6; --text: #232326;
            --muted: #71717a; --accent: #2563eb; --input: #fff; --code-bg: #ececf0;
            --ok-bg: #dcfce7; --ok-tx: #14532d; }
  }
  * { box-sizing: border-box; }
  body { font: 13.5px/1.55 system-ui, sans-serif; max-width: 680px; margin: 0 auto;
         padding: 28px 16px 40px; color: var(--text); background: var(--bg); }
  h1 { font-size: 17px; margin: 0 0 4px; }
  .hint { color: var(--muted); font-size: 12.5px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px;
          padding: 12px 14px; margin-bottom: 12px; }
  .head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
  .row { display: flex; gap: 6px; }
  .text { margin: 8px 0 4px; padding: 8px 10px; background: var(--code-bg); border-radius: 6px;
          white-space: pre-wrap; font: 12px/1.5 ui-monospace, monospace; }
  button { padding: 7px 14px; border: 0; border-radius: 8px; font: inherit; cursor: pointer;
           background: var(--accent); color: #fff; }
  button.ghost { background: var(--input); color: var(--text); border: 1px solid var(--border); }
  button.small { padding: 4px 9px; font-size: 12px; }
  input[type=text], textarea { width: 100%; padding: 8px 10px; border: 1px solid var(--border);
    border-radius: 8px; font: inherit; background: var(--input); color: var(--text); }
  textarea { min-height: 90px; font: 12.5px/1.5 ui-monospace, monospace; resize: vertical; }
  label { display: block; margin: 10px 0 4px; font-weight: 600; }
  .row2 { display: flex; gap: 12px; align-items: center; margin: 10px 0; flex-wrap: wrap; }
  .row2 label { margin: 0; font-weight: 400; display: flex; gap: 6px; align-items: center; }
  .notice { padding: 10px 12px; border-radius: 8px; background: var(--ok-bg); color: var(--ok-tx);
            margin-bottom: 12px; white-space: pre-wrap; }
  .empty { color: var(--muted); margin: 10px 0; }
</style>
</head>
<body>
<h1>Quick Prompts · библиотека</h1>
<p class="hint">Свои промпты. «Вставить» — в первый терминал фокусного воркспейса Orca
(работает, когда страница открыта из воркера). Кнопки доступны и в панели Orca,
но только для встроенного набора.</p>
${notice ? `<div class="notice">${esc(notice)}</div>` : ''}
<div id="list">${prompts.length ? list : '<p class="empty">Своих промптов пока нет — добавьте первый ниже.</p>'}
${orcaSection}</div>

<div class="card">
  <h2 style="font-size:14px;margin:0 0 6px;">Добавить / обновить</h2>
  <form id="form">
    <input type="hidden" name="id" id="f-id">
    <label>Название</label>
    <input type="text" name="title" id="f-title" placeholder="Ревью API-слоя" required>
    <label>Текст промпта</label>
    <textarea name="text" id="f-text" placeholder="Проведи ревью API-слоя: контракты, ошибки, валидация…" required></textarea>
    <div class="row2">
      <label><input type="checkbox" name="enter" id="f-enter"> отправлять сразу (Enter)</label>
      <button type="submit" id="f-save">Сохранить</button>
      <button type="button" class="ghost" id="f-reset">Очистить форму</button>
    </div>
  </form>
</div>
<p class="hint">Файл: <code>${esc(promptsFile)}</code>. Встроенные RU/EN промпты доступны
в панели Orca и в палитре команд.</p>
<script>
  'use strict'
  function post(path, body) {
    return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json() })
  }
  function reload() { location.reload() }

  document.getElementById('form').addEventListener('submit', async function (event) {
    event.preventDefault()
    var data = await post('/api/save', {
      id: document.getElementById('f-id').value,
      title: document.getElementById('f-title').value,
      text: document.getElementById('f-text').value,
      enter: document.getElementById('f-enter').checked
    })
    if (data.ok) reload()
  })
  document.getElementById('f-reset').addEventListener('click', function () {
    document.getElementById('f-id').value = ''
    document.getElementById('f-title').value = ''
    document.getElementById('f-text').value = ''
    document.getElementById('f-enter').checked = false
  })
  document.getElementById('list').addEventListener('click', async function (event) {
    var button = event.target.closest('button')
    if (!button) return
    var id = button.getAttribute('data-id')
    if (button.classList.contains('del')) {
      var data = await post('/api/delete', { id: id })
      if (data.ok) reload()
    }
    if (button.classList.contains('insert')) {
      var result = await post('/api/insert', { id: id })
      button.textContent = result.ok ? '✓ ' + result.terminalId : 'скопировано'
      if (!result.ok) {
        await navigator.clipboard.writeText(result.text || '').catch(function () {})
        setTimeout(function () { location.reload() }, 1200)
      } else {
        setTimeout(function () { button.textContent = '⤓ Вставить' }, 1500)
      }
    }
    if (button.classList.contains('copy')) {
      var prompt = ${JSON.stringify(Object.fromEntries(prompts.map((p) => [p.id, p.text])))}[id]
      await navigator.clipboard.writeText(prompt || '')
      button.textContent = '✓ скопировано'
      setTimeout(function () { button.textContent = '⧉ Копировать' }, 1200)
    }
  })
  document.getElementById('list').addEventListener('dblclick', function (event) {
    var card = event.target.closest('.prompt')
    if (!card) return
    var id = card.getAttribute('data-id')
    var prompts = ${JSON.stringify(prompts)}
    var found = prompts.find(function (p) { return p.id === id })
    if (found) {
      document.getElementById('f-id').value = found.id
      document.getElementById('f-title').value = found.title
      document.getElementById('f-text').value = found.text
      document.getElementById('f-enter').checked = found.enter
      window.scrollTo(0, document.body.scrollHeight)
    }
  })
</script>
</body>
</html>`
}

export async function startPromptsServer(options = {}) {
  const portStart = options.portStart ?? 8801
  const portEnd = options.portEnd ?? 8809
  const orca = options.orca ?? null
  const promptsPath = options.promptsPath ?? join(dirname(dirname(fileURLToPath(import.meta.url))), 'prompts.json')
    const loadPrompts = options.loadPrompts ?? (() => {
    const parsed = readJson(promptsPath)
    const list = Array.isArray(parsed) ? parsed : parsed?.prompts
    return Array.isArray(list) ? list : []
  })
  const savePrompts = options.savePrompts ?? ((list) => {
    mkdirSync(dirName(promptsPath), { recursive: true })
    writeFileSync(promptsPath, JSON.stringify(list, null, 2) + '\n')
  })
  const insertIntoFocused = options.insertIntoFocused ?? null
  const orcaQuickCommands = options.orcaQuickCommands ?? (() => [])

  const server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
      return
    }
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(page(loadPrompts(), promptsPath, orcaQuickCommands()))
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    let body = ''
    for await (const chunk of req) body += chunk
    let data = {}
    try {
      data = JSON.parse(body)
    } catch {
      // пустое тело
    }
    const prompts = loadPrompts()

    if (req.url === '/api/save') {
      const title = String(data.title ?? '').trim() || 'Промпт'
      const text = String(data.text ?? '')
      if (!text.trim()) {
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: 'пустой текст' }))
        return
      }
      const id = String(data.id ?? '').trim() || `prompt-${Date.now()}`
      const existing = prompts.findIndex((p) => p.id === id)
      const entry = { id, title, text, enter: data.enter === true }
      if (existing >= 0) prompts[existing] = entry
      else prompts.push(entry)
      savePrompts(prompts)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
      return
    }

    if (req.url === '/api/delete') {
      savePrompts(prompts.filter((p) => p.id !== data.id))
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
      return
    }

    if (req.url === '/api/insert') {
      if (String(data.id ?? '').startsWith('orca:')) {
        const command = orcaQuickCommands().find((p) => p.id === data.id)
        if (!command) {
          res.writeHead(404, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: 'не найден' }))
          return
        }
        try {
          const { terminalId } = await insertIntoFocused(command.text, command.enter)
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ ok: true, terminalId }))
        } catch (error) {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ ok: false, text: command.text, error: String(error?.message ?? error) }))
        }
        return
      }
      const prompt = prompts.find((p) => p.id === data.id)
      if (!prompt) {
        res.writeHead(404, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: 'не найден' }))
        return
      }
      if (!insertIntoFocused) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false, text: prompt.text, error: 'страница открыта вне Orca' }))
        return
      }
      try {
        const { terminalId } = await insertIntoFocused(prompt.text, prompt.enter)
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, terminalId }))
      } catch (error) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false, text: prompt.text, error: String(error?.message ?? error) }))
      }
      return
    }

    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: false, error: 'not found' }))
  })

  const browse = (target = url) => {
    if (process.platform !== 'win32') return
    import('node:child_process').then(({ spawn }) => {
      spawn('cmd', ['/c', 'start', '', target], { detached: true, stdio: 'ignore' }).unref()
    })
  }

  const url = await new Promise((resolve, reject) => {
    let lastError = null
    const tryPort = (port) => {
      server.once('error', onError)
      server.listen(port, '127.0.0.1', () => {
        server.off('error', onError)
        resolve(`http://127.0.0.1:${port}`)
      })
      function onError(error) {
        server.off('error', onError)
        lastError = error
        if (port < portEnd) tryPort(port + 1)
        else reject(lastError)
      }
    }
    tryPort(portStart)
  })

  if (options.autoOpen) browse(url)

  return {
    url,
    browse,
    close() {
      return new Promise((resolve) => server.close(resolve))
    }
  }
}
