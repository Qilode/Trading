const http = require('http')
const WebSocket = global.WebSocket

function targets() {
  return new Promise((resolve, reject) => {
    http.get('http://127.0.0.1:9222/json/list', (res) => {
      let d = ''; res.on('data', (c) => { d += c }); res.on('end', () => resolve(JSON.parse(d)))
    }).on('error', reject)
  })
}

;(async () => {
  const page = (await targets()).find((t) => t.title.includes('AXIOM'))
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  const pending = new Map(); let id = 0
  const logs = []
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return }
    if (m.method === 'Runtime.exceptionThrown') logs.push('EXCEPTION ' + JSON.stringify(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text))
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push(m.params.type.toUpperCase() + ' ' + m.params.args.map((a) => a.value ?? a.description).join(' '))
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logs.push('LOG ' + m.params.entry.text)
  })
  const send = (method, params = {}) => new Promise((resolve) => { const n = ++id; pending.set(n, resolve); ws.send(JSON.stringify({ id: n, method, params })) })
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable')
  await send('Page.reload', { ignoreCache: true })
  await new Promise((r) => setTimeout(r, 4000))
  await send('Runtime.evaluate', { expression: `[...document.querySelectorAll('.tf-btn')].find(x=>x.innerText==='1D')?.click()` })
  await new Promise((r) => setTimeout(r, 5000))
  const body = await send('Runtime.evaluate', { expression: `document.body.innerText.slice(0,300)`, returnByValue: true })
  console.log('BODY:', body.result?.result?.value)
  console.log('LOGS:\n' + logs.slice(-30).join('\n'))
  ws.close()
})().catch((e) => { console.error(e); process.exit(1) })

