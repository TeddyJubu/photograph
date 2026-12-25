import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

// The SQLite database is a build input, never a database connection in the webview.
// Pass assignments live in the skill's generated index, not in the entries table.
export function photoKnowledge(): Plugin {
  const id = 'virtual:photo-knowledge'
  const root = resolve('.agents/skills/photograph-photo-editor')
  return {
    name: 'photograph-knowledge',
    resolveId(source) {
      if (source === id) return `\0${id}`
    },
    async load(source) {
      if (source !== `\0${id}`) return
      const index = resolve(root, 'references/database-index.md')
      const database = resolve(root, 'resources/photo-editing-database.sqlite')
      this.addWatchFile(index)
      this.addWatchFile(database)
      const passes = new Map<string, number>()
      for (const line of readFileSync(index, 'utf8').split('\n')) {
        const match = /^\| (E-\d{3}) \|.*? \| (\d) \| `(?:native|partial|principle|external-only)` \|/.exec(line)
        if (match) passes.set(match[1], Number(match[2]))
      }
      const { DatabaseSync } = await import('node:sqlite')
      const db = new DatabaseSync(database, { readOnly: true })
      try {
        const rows = db.prepare(`
          SELECT e.id, e.name, e.summary,
            (SELECT text FROM mistakes WHERE entry_id = e.id ORDER BY rowid LIMIT 1) AS mistake
          FROM entries e ORDER BY e.id
        `).all()
        if (!rows.length || rows.length !== passes.size) throw new Error('Regenerate the photo skill database index.')
        const entries = rows.map(row => {
          const pass = passes.get(String(row.id))
          if (pass === undefined) throw new Error(`Missing editing pass for ${row.id}`)
          return { ...row, pass }
        })
        return `export default ${JSON.stringify(entries)}`
      } finally {
        db.close()
      }
    },
  }
}
