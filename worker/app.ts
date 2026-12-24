import { Hono } from 'hono'
import { evaluator, type EvaluatorEnv } from './evaluator/routes'
import { customer } from './customer/routes'

const app = new Hono<{ Bindings: EvaluatorEnv & { CUSTOMER_ENABLED?: string } }>()

app.get('/api/health', (context) =>
  context.json({ status: 'ok', service: 'relay', phase: '01A' }),
)

app.route('/', evaluator)
app.route('/', customer)

export default app
