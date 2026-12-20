#!/usr/bin/env node
'use strict'

const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '..')
const ipcPath = path.join(root, 'src', 'shared', 'ipc-channels.ts')
const tauriSrcDir = path.join(root, 'src-tauri', 'src')
const mainRsPath = path.join(tauriSrcDir, 'main.rs')
const bridgePath = path.join(root, 'src', 'renderer', 'src', 'platform', 'pos-api-bridge.ts')

const ipcSource = fs.readFileSync(ipcPath, 'utf8')
const allChannels = Array.from(
  new Set(Array.from(ipcSource.matchAll(/'(pos:[^']+)'/g), (m) => m[1]))
).sort()

const EVENT_ONLY_CHANNELS = new Set(['pos:window:state-changed'])
const invokeChannels = allChannels.filter((ch) => !EVENT_ONLY_CHANNELS.has(ch))

const mainRs = fs.readFileSync(mainRsPath, 'utf8')
const handlerMatch = mainRs.match(/tauri::generate_handler!\s*\[([\s\S]*?)\]/)
if (!handlerMatch) {
  console.error('ERROR: No se encontró tauri::generate_handler![...] en src-tauri/src/main.rs')
  process.exit(1)
}
const handlerBody = handlerMatch[1]

const missingInvoke = []
for (const ch of invokeChannels) {
  const cmd = ch.replace(/:/g, '_')
  const rx = new RegExp(`(?:^|::|,|\\s)${cmd}(?:,|\\s|$)`)
  if (!rx.test(handlerBody)) {
    missingInvoke.push({ channel: ch, cmd })
  }
}

const rsFiles = fs
  .readdirSync(tauriSrcDir)
  .filter((f) => f.endsWith('.rs'))
  .map((f) => ({ name: f, content: fs.readFileSync(path.join(tauriSrcDir, f), 'utf8') }))

const remainingStubs = []
for (const f of rsFiles) {
  if (/pendiente en Ola|unimplemented!|todo!/i.test(f.content)) {
    remainingStubs.push(f.name)
  }
}

const hasWindowStateEmit = rsFiles.some((f) => f.content.includes('pos:window:state-changed'))
const bridgeSource = fs.readFileSync(bridgePath, 'utf8')
const hasWindowStateListen = bridgeSource.includes('pos:window:state-changed')

const handlerCommands = handlerBody
  .split('\n')
  .map((l) => l.replace(/\/\/.*$/, '').trim().replace(/,$/, ''))
  .filter(Boolean)

console.log(
  `Paridad IPC Tauri v2: ${invokeChannels.length - missingInvoke.length}/${invokeChannels.length} canales invoke en generate_handler! (${handlerCommands.length} comandos registrados en total)`
)
console.log(
  `Evento window state ('pos:window:state-changed'): emit=${hasWindowStateEmit} listen=${hasWindowStateListen}`
)

if (missingInvoke.length > 0) {
  console.error('Canales invoke FALTANTES en tauri::generate_handler!:')
  for (const m of missingInvoke) {
    console.error(`  - ${m.channel} (${m.cmd})`)
  }
}
if (!hasWindowStateEmit || !hasWindowStateListen) {
  console.error('ERROR: Falta emit o listen para pos:window:state-changed')
}
if (remainingStubs.length > 0) {
  console.error('ERROR: Aún hay stubs pendientes en:', remainingStubs.join(', '))
}

if (
  missingInvoke.length > 0 ||
  !hasWindowStateEmit ||
  !hasWindowStateListen ||
  remainingStubs.length > 0
) {
  process.exit(1)
}

console.log('OK: Paridad 100% de las 32 familias IPC verificada sin stubs pendientes.')
