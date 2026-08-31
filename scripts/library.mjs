// CLI: библиотека промптов без Orca — только редактирование и копирование.
// node scripts/library.mjs
import { startPromptsServer } from './prompts-server.mjs'
import { join } from 'node:path'

const userFile = join(
  process.env.USERPROFILE || process.env.HOME || '.',
  '.orca-plugin-config',
  'orca-quick-prompts.json'
)

const server = await startPromptsServer({ promptsPath: userFile })
console.log(`Библиотека промптов: ${server.url}`)
console.log('Конфиг:', userFile)
console.log('Вставка в терминал доступна только из воркера Orca (команда Quick Prompts: Open prompt library).')
