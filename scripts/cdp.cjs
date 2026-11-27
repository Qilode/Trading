const http = require('http')

function getTargets() {
  return new Promise((resolve, reject) => {
    http.get('http://127.0.0.1:9222/json/list', (res) => {
      let data = ''
      res.on('data', (c) => { data += c })
      res.on('end', () => { try { resolve(JSON.parse(data)) } catch (e) { reject(e) } })
    }).on('error', reject)
  })
}

;(async () => {
  const targets = await getTargets()
  const page = targets.find((t) => t.type === 'page' && t.title.includes('AXIOM'))
  if (!page) throw new Error('No AXIOM page target')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
  })
  const send = (method, params = {}) => new Promise((resolve) => {
    const n = ++id
    pending.set(n, resolve)
    ws.send(JSON.stringify({ id: n, method, params }))
  })
  await send('Runtime.enable')
  const expression = process.argv[2]
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true })
  if (result.result?.exceptionDetails) console.log('EXCEPTION', JSON.stringify(result.result.exceptionDetails, null, 2))
  else console.log(JSON.stringify(result.result?.result?.value ?? result.result, null, 2))
  ws.close()
})().catch((e) => { console.error(String(e)); process.exit(1) })

