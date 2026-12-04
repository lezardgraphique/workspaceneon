// Résumé de `pnpm audit --json` pour la veille sécurité quotidienne.
// Usage : node .github/scripts/audit-resume.mjs audit.json
// Écrit sur la sortie standard des lignes `cle=valeur` (pour $GITHUB_OUTPUT)
// et, dans le fichier résumé (RESUME, Markdown), la liste des failles.
import { readFileSync, writeFileSync } from 'node:fs'

const file = process.argv[2]
let data = {}
try {
  data = JSON.parse(readFileSync(file, 'utf8') || '{}')
} catch {
  data = {}
}
const advisories = Object.values(data.advisories ?? {})
const order = { critical: 0, high: 1, moderate: 2, low: 3, info: 4 }
const fr = { critical: 'critique', high: 'haute', moderate: 'moyenne', low: 'faible', info: 'info' }
advisories.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9))

const count = (s) => advisories.filter((a) => a.severity === s).length
// Corrigeable = une version corrigée existe (patched_versions ne dit pas « aucune »).
const fixable = (a) => a.patched_versions && !/^<0\.0\.0$/.test(a.patched_versions.trim())
const high = advisories.filter((a) => a.severity === 'critical' || a.severity === 'high')
const lines = advisories.map(
  (a) => `- **${fr[a.severity] ?? a.severity}** · \`${a.module_name}\` ${a.vulnerable_versions} — ${a.title} (corrigé : ${fixable(a) ? a.patched_versions : 'aucune version'}) ${a.url ?? ''}`,
)

writeFileSync(process.env.RESUME ?? 'resume.md', lines.length ? lines.join('\n') + '\n' : 'Aucune faille connue.\n')
console.log(`total=${advisories.length}`)
console.log(`hautes=${high.length}`)
console.log(`hautes_corrigeables=${high.filter(fixable).length}`)
console.log(`corrigeables=${advisories.filter(fixable).length}`)
console.log(`sans_correctif=${advisories.filter((a) => !fixable(a)).length}`)
console.log(`critiques=${count('critical')}`)
