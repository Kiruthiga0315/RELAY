import { Hono } from 'hono'
import { evaluator, type EvaluatorEnv } from './evaluator/routes'

const app = new Hono<{ Bindings: EvaluatorEnv }>()

app.get('/api/health', (context) =>
  context.json({ status: 'ok', service: 'relay', phase: '01A' }),
)

app.route('/', evaluator)

export default app
