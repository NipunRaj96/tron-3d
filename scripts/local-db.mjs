import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
export function database() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync('drizzle/0000_rides.sql', 'utf8'))
  return {
    prepare(sql) {
      const statement = db.prepare(sql)
      return {
        bind(...args) {
          return {
            async first() {
              return statement.get(...args) ?? null
            },
            async run() {
              return { meta: statement.run(...args) }
            },
          }
        },
      }
    },
  }
}
