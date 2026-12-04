import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.join(__dirname, 'dist')
const dataDir = path.join(__dirname, 'data')
const ordersFile = path.join(dataDir, 'orders.json')
const passwordFile = path.join(dataDir, 'password.txt')
const port = Number(process.env.PORT || 4173)

await fs.mkdir(dataDir, { recursive: true })
try {
  await fs.access(ordersFile)
} catch {
  await fs.writeFile(ordersFile, '[]', 'utf8')
}
try {
  await fs.access(passwordFile)
} catch {
  await fs.writeFile(passwordFile, 'admin123', 'utf8')
}

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'))
}

function send(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  })
  res.end(JSON.stringify(data))
}

async function readBody(req) {
  let body = ''
  for await (const chunk of req) body += chunk
  try {
    return JSON.parse(body || '{}')
  } catch {
    return null
  }
}

async function adminAuthorized(req) {
  const auth = req.headers.authorization || ''
  const password = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  return password === (await fs.readFile(passwordFile, 'utf8')).trim()
}

async function serveStatic(req, res) {
  let pathname
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
  } catch {
    send(res, 400, { error: 'Noto‘g‘ri so‘rov' })
    return
  }

  if (pathname.startsWith('/api/')) {
    send(res, 404, { error: 'API topilmadi' })
    return
  }

  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
  let filePath = path.join(distDir, relativePath)
  if (!filePath.startsWith(distDir)) {
    send(res, 403, { error: 'Ruxsat yo‘q' })
    return
  }

  try {
    await fs.access(filePath)
  } catch {
    filePath = path.join(distDir, 'index.html')
  }

  const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
  }
  res.writeHead(200, { 'Content-Type': types[path.extname(filePath)] || 'application/octet-stream' })
  res.end(await fs.readFile(filePath))
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    })
    res.end()
    return
  }

  if (req.method === 'POST' && url.pathname === '/api/orders') {
    const body = await readBody(req)
    const allowed = {
      Rezyume: 3000,
      'Prezentatsiya': 4000,
      'Mustaqil ish': 5000,
      'Referat/Kurs ishi': 5000,
    }
    if (!body || !allowed[body.service] || !String(body.topic || '').trim() || !String(body.contact || '').trim()) {
      send(res, 400, { error: 'Xizmat, mavzu va kontaktni to‘liq kiriting' })
      return
    }
    const orders = await readJson(ordersFile)
    const order = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      service: body.service,
      price: allowed[body.service],
      topic: String(body.topic).trim(),
      contact: String(body.contact).trim(),
      createdAt: new Date().toISOString(),
      status: 'new',
      completed: false,
    }
    orders.unshift(order)
    await fs.writeFile(ordersFile, JSON.stringify(orders, null, 2), 'utf8')
    send(res, 201, { ok: true })
    return
  }

  if (url.pathname.startsWith('/api/admin')) {
    if (!(await adminAuthorized(req))) {
      send(res, 401, { error: 'Parol noto‘g‘ri' })
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/admin/login') {
      send(res, 200, { ok: true })
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/admin/orders') {
      send(res, 200, await readJson(ordersFile))
      return
    }

    if (req.method === 'DELETE' && url.pathname.startsWith('/api/admin/orders/')) {
      const id = decodeURIComponent(url.pathname.split('/').pop())
      const orders = await readJson(ordersFile)
      const remainingOrders = orders.filter((item) => item.id !== id)
      if (remainingOrders.length === orders.length) {
        send(res, 404, { error: 'Buyurtma topilmadi' })
        return
      }
      await fs.writeFile(ordersFile, JSON.stringify(remainingOrders, null, 2), 'utf8')
      send(res, 200, { ok: true })
      return
    }

    if (req.method === 'PATCH' && url.pathname.startsWith('/api/admin/orders/')) {
      const id = decodeURIComponent(url.pathname.split('/').pop())
      const body = await readBody(req)
      const orders = await readJson(ordersFile)
      const order = orders.find((item) => item.id === id)
      if (!order) {
        send(res, 404, { error: 'Buyurtma topilmadi' })
        return
      }
      const validStatuses = ['new', 'in_progress', 'completed']
      if (validStatuses.includes(body?.status)) {
        order.status = body.status
        order.completed = body.status === 'completed'
      } else if (typeof body?.completed === 'boolean') {
        order.completed = body.completed
        order.status = body.completed ? 'completed' : 'new'
      } else {
        send(res, 400, { error: 'Buyurtma holati noto‘g‘ri' })
        return
      }
      await fs.writeFile(ordersFile, JSON.stringify(orders, null, 2), 'utf8')
      send(res, 200, order)
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/admin/password') {
      const body = await readBody(req)
      if (!body?.password || String(body.password).trim().length < 4) {
        send(res, 400, { error: 'Yangi parol kamida 4 belgidan iborat bo‘lsin' })
        return
      }
      await fs.writeFile(passwordFile, String(body.password).trim(), 'utf8')
      send(res, 200, { ok: true })
      return
    }
  }

  await serveStatic(req, res)
})

server.listen(port, () => {
  console.log(`Rezyume.uz ishga tushdi: http://localhost:${port}`)
})
