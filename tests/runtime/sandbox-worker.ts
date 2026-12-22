import { WorkerEntrypoint } from 'cloudflare:workers'
import { resolveTenant, type TenantEnv } from '../../worker/tenant/identity'
import { prepareMutation, responseSchemas, type ReadResponses } from '../../worker/tms/contracts'
import { TenantCoordinator as Coordinator } from '../../worker/tenant/coordinator'
import { effectMatches } from '../../worker/commands/policy'

interface ReattemptScope {
  tenant: string
  date: string
  slot: 'afternoon'
  note: string
  mode: 'reattempt' | 'replay'
  commandId?: string
}

interface ProbeEnvironment extends Omit<TenantEnv, 'TENANTS'> {
  TENANTS: DurableObjectNamespace<TenantCoordinator>
  RELAY_PROBE_CREDENTIAL?: string
  RELAY_PROBE_AWB?: string
  RELAY_PROBE_TRANSPORT?: Fetcher
  RELAY_PROBE_SESSION?: string
  RELAY_PROBE_SCOPE?: ReattemptScope
}

function probeRequest(env: ProbeEnvironment) {
  const scope = env.RELAY_PROBE_SCOPE
  const awb = env.RELAY_PROBE_AWB
  if (!scope || !awb) return
  const { date, slot, note } = scope
  const prepared = prepareMutation({ kind: 'reattempt', awb, body: { date, slot, note } })
  if (!prepared.ok) throw new Error('Invalid sandbox scope')
  return prepared.value
}

export class TenantCoordinator extends Coordinator {
  constructor(ctx: DurableObjectState, env: ProbeEnvironment) {
    const transport = env.RELAY_PROBE_TRANSPORT
    if (!transport) throw new Error('Probe transport unavailable')
    const send: typeof fetch = (input, init) => {
      const outbound = new Request(input, init)
      if (outbound.method === 'POST') {
        // The local service bridge reconstructs the Request and does not forward its abort signal.
        if (init?.signal?.aborted) return Promise.reject(new Error('Sandbox dispatch aborted'))
        outbound.headers.set('X-Relay-Probe-Deadline', String(Date.now() + 1_500))
      }
      return transport.fetch(outbound)
    }
    const scope = env.RELAY_PROBE_SCOPE
    const request = probeRequest(env)
    super(ctx, env, send, undefined, scope && request
      ? { tenant: scope.tenant, request, send, mode: scope.mode, commandId: scope.commandId } : undefined)
  }
}

function shape(value: unknown) {
  if (value === null) return 'null'
  if (value === undefined) return 'missing'
  return Array.isArray(value) ? 'array' : typeof value
}

function shipmentSummary(value: ReadResponses['shipment'], awb: string) {
  return {
    awbMatches: value.awb === awb,
    status: ['NDR', 'REATTEMPT_SCHEDULED', 'RTO_CONFIRMED'].includes(value.status) ? value.status : 'unrecognized',
    optOut: typeof value.opted_out === 'boolean' ? value.opted_out : shape(value.opted_out),
    paymentMode: ['cod', 'prepaid', 'COD', 'PREPAID'].some((mode) => mode === value.payment_mode)
      ? value.payment_mode : shape(value.payment_mode),
    nextAttempt: shape(value.next_attempt),
    timelineCount: value.timeline.length,
    timeline: ['id', 'event_id', 'event', 'type', 'at', 'timestamp', 'idempotency_key', 'date', 'slot', 'payload', 'data'].map((field) => ({
      field, types: [...new Set(value.timeline.map((event) => shape(event[field])))],
    })).filter(({ types }) => types.some((type) => type !== 'missing')),
  }
}

export default class SandboxProbe extends WorkerEntrypoint<ProbeEnvironment> {
  async fetch(request: Request): Promise<Response> {
    const token = this.env.RELAY_PROBE_SESSION
    if (!token || request.headers.get('Authorization') !== `Bearer ${token}`) return new Response(null, { status: 404 })
    const route = new URL(request.url).pathname
    if (route === '/discover' && request.method === 'GET' && !this.env.RELAY_PROBE_SCOPE) return Response.json(await this.discover())
    if (route === '/reattempt' && request.method === 'POST' && this.env.RELAY_PROBE_SCOPE?.mode === 'reattempt') {
      return Response.json(await this.reattempt())
    }
    if (route === '/replay' && request.method === 'POST' && this.env.RELAY_PROBE_SCOPE?.mode === 'replay') {
      const scope = this.env.RELAY_PROBE_SCOPE
      const credential = this.env.RELAY_PROBE_CREDENTIAL
      if (!scope.commandId || !credential) return new Response(null, { status: 404 })
      const tenant = await resolveTenant(this.env, credential)
      return Response.json(await tenant.replayApprovedSandboxCommand(scope.commandId))
    }
    return new Response(null, { status: 404 })
  }

  private async reattempt() {
    const credential = this.env.RELAY_PROBE_CREDENTIAL
    const scope = this.env.RELAY_PROBE_SCOPE
    const request = probeRequest(this.env)
    if (!credential || !scope || !request) return { code: 'SANDBOX_SCOPE_MISMATCH' }
    const { awb } = request
    const tenant = await resolveTenant(this.env, credential)
    const conversationId = 'relay-phase-01f-synthetic'
    const created = await tenant.createCase(conversationId, awb)
    if (!created || !(await tenant.updateWorkflow(conversationId, 0, 'COLLECTING')).applied) return { code: 'CASE_ALREADY_USED' }
    const proposal = await tenant.proposeAction(conversationId, 1, {
      kind: 'reattempt', awb, body: { date: scope.date, slot: scope.slot, note: scope.note },
    })
    if (!proposal.ok) return { proposal }
    if (proposal.binding.tenant !== scope.tenant) return { proposalPersisted: true, code: 'SANDBOX_SCOPE_MISMATCH' }
    const admitted = await tenant.confirmAction(proposal.binding)
    if (!admitted.ok) return { proposalPersisted: true, admitted }
    const firstState = await tenant.commandStatus(admitted.commandId)
    const end = Date.now() + 20_000
    let command = firstState
    while (command?.nextAt != null && Date.now() < end) {
      await new Promise((done) => setTimeout(done, 75))
      command = await tenant.commandStatus(admitted.commandId)
    }
    const readBack = await tenant.readTms({ operation: 'shipment', awb })
    const parsed = readBack.ok ? responseSchemas.shipment.safeParse(readBack.value) : undefined
    return {
      proposalPersisted: true, confirmationAccepted: true, commandId: admitted.commandId, firstState, command,
      readBack: parsed?.success ? { ...shipmentSummary(parsed.data, awb), exactAppointment: effectMatches(request, parsed.data) }
        : { code: readBack.ok ? 'INVALID_OPERATION_RESULT' : readBack.code },
    }
  }

  async discover() {
    const awb = this.env.RELAY_PROBE_AWB
    const credential = this.env.RELAY_PROBE_CREDENTIAL
    if (!awb || !credential) throw new Error('Sandbox probe is unavailable')
    const tenant = await resolveTenant(this.env, credential)
    const initial = Date.now()
    const shipment = await tenant.readTms({ operation: 'shipment', awb })
    const parsedShipment = shipment.ok ? responseSchemas.shipment.safeParse(shipment.value) : undefined
    const shipmentMs = Date.now() - initial
    const filtered = await tenant.readTms({ operation: 'ndr', status: 'open', awb })
    const page = await tenant.readTms({ operation: 'ndr', status: 'open', page: 1 })
    const next = page.ok && 'next_page' in page.value && page.value.next_page !== null
      ? await tenant.readTms({ operation: 'ndr', status: 'open', page: page.value.next_page }) : null
    const summarizePage = (result: typeof page) => {
      if (!result.ok) return { code: result.code, status: result.status }
      if (!('data' in result.value)) return { code: 'INVALID_OPERATION_RESULT' }
      return { count: result.value.data.length, nextPage: result.value.next_page }
    }
    return {
      shipmentMs,
      shipment: !shipment.ok ? { code: shipment.code, status: shipment.status }
        : parsedShipment?.success ? shipmentSummary(parsedShipment.data, awb) : { code: 'INVALID_OPERATION_RESULT' },
      dedicatedNdr: filtered.ok && 'data' in filtered.value
        ? { matches: filtered.value.data.filter((record) => record.awb === awb).length, ...summarizePage(filtered) }
        : summarizePage(filtered),
      page: summarizePage(page),
      next: next ? summarizePage(next) : null,
    }
  }
}
