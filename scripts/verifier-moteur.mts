// Contrôle du moteur, lancé par la CI (workflow « Sécurité ») à chaque push et
// demande de fusion, mises à jour Dependabot comprises : sur chaque modèle de
// départ et chaque carte toute faite, aller-retour code ⇄ blocs, export HubSpot,
// aperçu, et « même rendu partout » (export-check.ts). Sort en erreur au moindre
// écart. Lancer : pnpm test
import { prepareDom, withDom } from '../src/server/mcp/engine.server'
import { STARTERS } from '../src/lib/templates'
import { PRESETS } from '../src/lib/presets'
import { engineOn } from '../src/lib/self-test'
import { exportDifferences } from '../src/lib/export-check'
import type { ModuleTree } from '../src/lib/types'

await prepareDom()
const problems: string[] = []
withDom(() => {
  for (const s of STARTERS) for (const p of engineOn(s.build(), s.name)) problems.push(`modèle « ${s.name} » : ${p}`)
  for (const p of PRESETS) {
    const tree = { width: 600, bg: '#ffffff', font: 'Arial, Helvetica, sans-serif', sections: [p.build()] } as ModuleTree
    const differ = exportDifferences(tree, p.label)
    if (differ.length) problems.push(`carte « ${p.label} » : export différent de l’aperçu (${differ.join(', ')})`)
  }
})
if (problems.length) {
  console.error(`${problems.length} problème(s) :\n- ${problems.join('\n- ')}`)
  process.exit(1)
}
console.log(`Moteur OK : ${STARTERS.length} modèles et ${PRESETS.length} cartes, exports identiques à l’aperçu.`)
