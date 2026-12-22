import { Hono } from 'hono'

const app = new Hono()

app.get('/api/health', (context) =>
  context.json({ status: 'ok', service: 'relay', phase: '01A' }),
)

export default app
