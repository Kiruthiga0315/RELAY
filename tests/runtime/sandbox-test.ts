import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runSandboxProbe } from '../../scripts/sandbox-probe.ts'

export async function verifySandboxProbe(directory: string) {
  await mkdir(directory, { mode: 0o700 })
  const awb = 'relay-synthetic-probe-awb'
  const credential = 'synthetic-relay-probe-credential'
  const tenantLabel = 'relay-synthetic-probe'
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format()
  const date = new Date(`${today}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + (date.getUTCDay() === 6 ? 2 : 1))
  const plan = { tenantLabel, awb, date: date.toISOString().slice(0, 10), slot: 'afternoon', note: 'RELAY Phase 01F synthetic verification' }
  const save = (name: string, value: unknown) => writeFile(join(directory, name), JSON.stringify(value), { mode: 0o600 })
  await save('tenant.local.json', {
    label: tenantLabel, credential,
    identityKey: randomBytes(32).toString('hex'), encryptionKey: randomBytes(32).toString('hex'),
  })
  await save('shipment.local.json', { awb })
  const posts: Request[] = []
  let appointment: { date: string; slot: string } | null = null
  const provider: typeof fetch = async (input, options) => {
    const request = new Request(input, options)
    const url = new URL(request.url)
    assert.equal(url.origin, 'https://d2fx6o52qv8n2b.cloudfront.net')
    assert.equal(request.headers.get('Authorization'), `Bearer ${credential}`)
    assert.equal(request.redirect, 'manual')
    const shipmentPath = `/v1/shipments/${awb}`
    if (request.method === 'POST') {
      assert.equal(url.pathname, `${shipmentPath}/reattempt`)
      posts.push(request.clone())
      const body = await request.json() as typeof plan
      assert.equal(body.date, plan.date)
      assert.equal(body.slot, plan.slot)
      appointment = { date: body.date, slot: body.slot }
      return new Response(null, { status: 200 })
    }
    assert.equal(request.method, 'GET')
    assert.equal(url.pathname, shipmentPath)
    return Response.json({
      awb, status: appointment ? 'REATTEMPT_SCHEDULED' : 'NDR', next_attempt: appointment, opted_out: false,
      timeline: appointment ? [{ event: 'ndr', at: 'first' }, { event: 'reattempt', at: 'second' }] : [{ event: 'ndr', at: 'first' }],
    })
  }

  await assert.rejects(() => runSandboxProbe(directory, 'reattempt', provider))
  await save('reattempt.approval.json', { ...plan, awb: 'unapproved-shipment' })
  await assert.rejects(() => runSandboxProbe(directory, 'reattempt', provider), /Invalid reattempt approval scope/)
  assert.equal(posts.length, 0)
  await save('reattempt.approval.json', plan)
  const first = JSON.parse(await runSandboxProbe(directory, 'reattempt', provider)).reattempt
  assert.equal(first.confirmationAccepted, true)
  assert.equal(first.firstState.attempts, 0)
  assert.equal(first.command.status, 'OBSERVED')
  assert.equal(first.readBack.exactAppointment, true)
  assert.equal(posts.length, 1)

  await save('replay.approval.json', { ...plan, commandId: '00000000-0000-4000-8000-000000000000' })
  const wrong = JSON.parse(await runSandboxProbe(directory, 'replay', provider)).replay
  assert.deepEqual(wrong, { ok: false, code: 'SANDBOX_REPLAY_BLOCKED' })
  assert.equal(posts.length, 1)
  await save('replay.approval.json', { ...plan, commandId: first.commandId })
  const marker = join(directory, 'reattempt.attempt.json')
  const original = await readFile(marker)
  await save('reattempt.attempt.json', null)
  await assert.rejects(() => runSandboxProbe(directory, 'replay', provider), /Valid original dispatch evidence is required/)
  assert.equal(posts.length, 1)
  await writeFile(marker, original, { mode: 0o600 })
  const checked = JSON.parse(await runSandboxProbe(directory, 'replay', provider))
  assert.equal(checked.originalBytesAndKey, true)
  assert.equal(checked.replay.comparison.sameTimeline, true)
  assert.equal(posts.length, 2)
  assert.equal(posts[0].url, posts[1].url)
  assert.equal(posts[0].headers.get('content-type'), posts[1].headers.get('content-type'))
  assert.ok(posts[0].headers.get('idempotency-key'))
  assert.equal(posts[0].headers.get('idempotency-key'), posts[1].headers.get('idempotency-key'))
  assert.equal(await posts[0].text(), await posts[1].text())
  const duplicate = JSON.parse(await runSandboxProbe(directory, 'replay', provider)).replay
  assert.deepEqual(duplicate, { ok: false, code: 'SANDBOX_REPLAY_BLOCKED' })
  assert.equal(posts.length, 2)
}
