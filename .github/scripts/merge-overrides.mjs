// `pnpm audit --fix` (pnpm 10) écrit ses correctifs dans pnpm-workspace.yaml.
// Ce dépôt garde les siens dans package.json (« pnpm.overrides ») : on les y
// reporte, puis on supprime le pnpm-workspace.yaml créé pour l'occasion.
// Affiche les règles ajoutées (une par ligne), rien si aucune.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const ws = 'pnpm-workspace.yaml'
if (!existsSync(ws)) process.exit(0)
const yaml = readFileSync(ws, 'utf8')
const added = {}
let inOverrides = false
for (const line of yaml.split('\n')) {
  if (/^overrides:\s*$/.test(line)) {
    inOverrides = true
    continue
  }
  if (inOverrides) {
    if (/^\S/.test(line)) break
    const m = /^\s+(['"]?)(.+?)\1:\s*(['"]?)(.+?)\3\s*$/.exec(line)
    if (m) added[m[2]] = m[4]
  }
}
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
pkg.pnpm ??= {}
pkg.pnpm.overrides ??= {}
const news = []
for (const [k, v] of Object.entries(added)) {
  if (pkg.pnpm.overrides[k] === v) continue
  pkg.pnpm.overrides[k] = v
  news.push(`${k} → ${v}`)
}
writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n')
// Le fichier n'existait pas dans le dépôt : il ne servait qu'à pnpm audit --fix.
rmSync(ws)
if (news.length) console.log(news.join('\n'))
