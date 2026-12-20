import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'

/**
 * A real git smart-HTTP server for tests: `git http-backend` behind Basic auth
 * (any username, password `token`), serving one bare repository at /repo.git.
 */
export async function startGitServer(token = 'test-token') {
  const root = mkdtempSync(path.join(tmpdir(), 'cms-git-server-'))
  const repo = path.join(root, 'repo.git')
  execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', repo])
  execFileSync('git', ['-C', repo, 'config', 'http.receivepack', 'true'])

  const server = http.createServer((req, res) => {
    const [, encoded = ''] = (req.headers.authorization ?? '').split(' ')
    const password = Buffer.from(encoded, 'base64').toString().split(':').slice(1).join(':')
    if (password !== token) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="git"' })
      return res.end()
    }
    const url = new URL(req.url ?? '/', 'http://localhost')
    const cgi = spawn('git', ['http-backend'], {
      env: {
        ...process.env,
        GIT_PROJECT_ROOT: root,
        GIT_HTTP_EXPORT_ALL: '1',
        PATH_INFO: url.pathname,
        QUERY_STRING: url.search.slice(1),
        REQUEST_METHOD: req.method,
        CONTENT_TYPE: req.headers['content-type'] ?? '',
        REMOTE_USER: 'git',
      },
    })
    req.pipe(cgi.stdin)
    let head: Buffer | null = Buffer.alloc(0)
    cgi.stdout.on('data', (chunk: Buffer) => {
      if (head === null) return void res.write(chunk)
      head = Buffer.concat([head, chunk])
      const end = head.indexOf('\r\n\r\n')
      if (end < 0) return
      let status = 200
      const headers: Record<string, string> = {}
      for (const line of head.subarray(0, end).toString().split('\r\n')) {
        const [key = '', ...rest] = line.split(':')
        if (key.toLowerCase() === 'status') status = Number.parseInt(rest.join(':'), 10)
        else headers[key] = rest.join(':').trim()
      }
      res.writeHead(status, headers)
      res.write(head.subarray(end + 4))
      head = null
    })
    cgi.stdout.on('end', () => res.end())
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}/repo.git`,
    token,
    /** Run a git command against the bare repository. */
    git: (...args: string[]) => execFileSync('git', ['-C', repo, ...args]).toString(),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}
