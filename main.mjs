// Orca plugin worker: Quick Prompts.
// Воркер отвечает за:
//   1) палитру команд — вставка встроенных промптов в терминал фокусного
//      воркспейса (workspace.readContext → первый терминал → terminal.sendText)
//   2) локальную библиотеку своих промптов (~/.orca-plugin-config/
//      orca-quick-prompts.json): воркер сам поднимает страницу — она имеет
//      доступ к хосту и умеет вставлять промпт в терминал одним кликом.

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { startPromptsServer } from './scripts/prompts-server.mjs'

const PLUGIN_ROOT = dirname(fileURLToPath(import.meta.url))
const LOCAL_PROMPTS = join(PLUGIN_ROOT, 'prompts.json')

export function promptsPath() {
  const home = process.env.USERPROFILE || process.env.HOME || '.'
  return {
    user: join(home, '.orca-plugin-config', 'orca-quick-prompts.json'),
    local: LOCAL_PROMPTS
  }
}

// ---- свои промпты ----------------------------------------------------------

export function loadPrompts() {
  const { user, local } = promptsPath()
  for (const path of [user, local]) {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'))
      const list = Array.isArray(parsed) ? parsed : parsed.prompts
      if (Array.isArray(list)) return normalizePrompts(list)
    } catch {
      continue
    }
  }
  return []
}

export function normalizePrompts(list) {
  return list
    .filter((p) => p && typeof p.text === 'string' && p.text.trim())
    .map((p, index) => ({
      id: typeof p.id === 'string' && p.id ? p.id : `prompt-${index + 1}`,
      title: typeof p.title === 'string' && p.title.trim() ? p.title.trim() : `Промпт ${index + 1}`,
      text: p.text,
      enter: Boolean(p.enter)
    }))
}

export function savePrompts(list) {
  const path = promptsPath().user
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(list, null, 2) + '\n')
  return path
}

// ---- вставка в терминал -----------------------------------------------------

export async function insertIntoFocused(orca, text, enter = false) {
  const context = await orca.host.call('workspace.readContext', {})
  const terminals = context?.value?.terminals ?? []
  if (!terminals.length) {
    throw new Error('в фокусном воркспейсе нет терминалов')
  }
  const terminalId = terminals[0].id
  const result = await orca.host.call('terminal.sendText', { terminalId, text, enter })
  return { terminalId, accepted: result?.value?.accepted !== false }
}

// ---- встроенные промпты для палитры ----------------------------------------

export const BUILTIN = {
  'insert-review': {
    title: 'Ревью изменений',
    text: 'Проведи ревью текущих изменений: найди баги, граничные случаи и проблемы безопасности. На каждое замечание предложи конкретный фикс.'
  },
  'insert-tests': {
    title: 'Написать тесты',
    text: 'Напиши тесты для последних изменений: happy path и граничные случаи. Используй тестовый фреймворк проекта.'
  },
  'insert-commit': {
    title: 'Commit message',
    text: 'Сформулируй commit message по текущим изменениям в формате conventional commits.'
  }
}

// ---- Quick Commands из настроек Orca -----------------------------------------

// Orca хранит быстрые команды в профиле: %APPDATA%/Orca/profiles/<id>/orca-data.json
// (ключ terminalQuickCommands). Читаем best-effort, только для чтения.
let orcaCommandsCache = null
let orcaCommandsAt = 0

export function orcaQuickCommands(maxAgeMs = 30_000) {
  if (orcaCommandsCache && Date.now() - orcaCommandsAt < maxAgeMs) return orcaCommandsCache
  orcaCommandsCache = []
  try {
    const home = process.env.USERPROFILE || process.env.HOME || ''
    const appData = process.env.APPDATA || (home ? join(home, 'AppData', 'Roaming') : null)
    if (!appData) return orcaCommandsCache
    const profilesDir = join(appData, 'Orca', 'profiles')
    for (const profile of readdirSync(profilesDir)) {
      const file = join(profilesDir, profile, 'orca-data.json')
      let data
      try {
        data = JSON.parse(readFileSync(file, 'utf8'))
      } catch {
        continue
      }
      const commands = data?.settings?.terminalQuickCommands ?? data?.terminalQuickCommands
      if (!Array.isArray(commands)) continue
      for (const command of commands) {
        const text = typeof command.prompt === 'string' ? command.prompt : command.command
        if (typeof text !== 'string' || !text.trim()) continue
        orcaCommandsCache.push({
          id: `orca:${command.id}`,
          label: typeof command.label === 'string' ? command.label : command.id,
          agent: typeof command.agent === 'string' ? command.agent : '',
          text,
          enter: false
        })
      }
    }
  } catch {
    // нет доступа к профилям — просто пустой список
  }
  orcaCommandsAt = Date.now()
  return orcaCommandsCache
}

// ---- сервер библиотеки -------------------------------------------------------

let library = null // { url, close }
let libraryHeartbeat = null

export async function closeLibraryServer() {
  if (libraryHeartbeat) {
    clearInterval(libraryHeartbeat)
    libraryHeartbeat = null
  }
  if (library) {
    const closing = library
    library = null
    await closing.close()
  }
}

async function ensureLibraryServer(orca, { autoOpen = false } = {}) {
  if (library) {
    if (autoOpen) library.browse(library.url)
    return library.url
  }
  try {
    library = await startPromptsServer({
      orca,
      orcaQuickCommands: () => orcaQuickCommands(),
      promptsPath: promptsPath().user,
      loadPrompts,
      savePrompts,
      insertIntoFocused: (text, enter) => insertIntoFocused(orca, text, enter),
      portStart: 8801,
      portEnd: 8809,
      autoOpen
    })
  } catch (error) {
    orca.log(`не удалось поднять библиотеку промптов: ${String(error?.message ?? error)}`)
    return null
  }
  orca.log(`библиотека промптов: ${library.url}`)
  const startedAt = Date.now()
  libraryHeartbeat = setInterval(() => {
    if (Date.now() - startedAt > 15 * 60_000) {
      void closeLibraryServer()
      orca.log('библиотека промптов закрыта (таймаут) — откройте заново командой')
      return
    }
    orca.log(`библиотека промптов активна: ${library.url}`)
  }, 60_000)
  return library.url
}

// ---- активация ---------------------------------------------------------------

export default function activate(orca) {
  orca.commands.register('open-library', async (args) => {
    const autoOpen = args?.autoOpen !== false
    const url = await ensureLibraryServer(orca, { autoOpen })
    if (!url) {
      await orca.host
        .call('notifications.show', {
          title: 'Quick Prompts',
          body: 'Не удалось открыть библиотеку — детали в логе плагина.'
        })
        .catch(() => undefined)
      return { ok: false }
    }
    await orca.host
      .call('notifications.show', { title: 'Quick Prompts', body: `Библиотека промптов: ${url}` })
      .catch(() => undefined)
    return { ok: true, url }
  })

  for (const [commandId, prompt] of Object.entries(BUILTIN)) {
    orca.commands.register(commandId, async () => {
      try {
        const { terminalId, accepted } = await insertIntoFocused(orca, prompt.text, false)
        await orca.host
          .call('notifications.show', {
            title: 'Quick Prompts',
            body: accepted
              ? `«${prompt.title}» вставлено в ${terminalId}`
              : `Терминал ${terminalId} отклонил ввод`
          })
          .catch(() => undefined)
        return { ok: accepted }
      } catch (error) {
        const message = String(error?.message ?? error)
        orca.log(`ошибка вставки: ${message}`)
        await orca.host
          .call('notifications.show', { title: 'Quick Prompts', body: `Ошибка: ${message}` })
          .catch(() => undefined)
        return { ok: false, error: message }
      }
    })
  }

  orca.log('Quick Prompts активен')
}
