import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { connect, type Socket } from 'node:net'
import { resolve } from 'node:path'
import { request } from '@playwright/test'

export default async function setup() {
  const cwd = resolve(import.meta.dirname, '../../backend')
  const python = resolve(cwd, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python')
  process.env.E2E_RUN = randomUUID().slice(0, 12)
  process.env.E2E_PASSWORD = randomUUID() + 'A1!'
  const server = spawn(existsSync(python) ? python : 'python', ['e2e_server.py'], {
    cwd, stdio: ['pipe', 'pipe', 'inherit'],
  })
  const exit = once(server, 'close')
  const lines = createInterface({ input: server.stdout })
  let control: Socket | undefined
  const stop = async () => {
    control?.end()
    const [code] = await exit
    if (code !== 0) throw new Error('Django test server or transactional cleanup failed')
  }
  try {
    const port = await Promise.race([
      new Promise<number>(ready => lines.on('line', line => {
        if (line.startsWith('STOCKFLOW_READY ')) ready(Number(line.split(' ')[1]))
        else if (line) console.log(line)
      })),
      exit.then(() => { throw new Error('Django test server exited before startup') }),
    ])
    control = connect(port, '127.0.0.1')
    await once(control, 'connect')
    const client = await request.newContext()
    try {
      const response = await client.get('http://127.0.0.1:5174/api/v1/health/')
      const { database } = await response.json()
      if (database.engine !== 'mysql' || database.status !== 'connected' ||
          !database.name.toLowerCase().split('_').includes('test')) {
        throw new Error('Vite is not connected to the MySQL test schema')
      }
    } finally {
      await client.dispose()
    }
    return stop
  } catch (error) {
    control?.end()
    await exit
    throw error
  }
}
