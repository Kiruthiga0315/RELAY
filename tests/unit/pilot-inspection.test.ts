import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { inspectPilot } from '../../scripts/inspect-pilot'

let directory: string

async function writeInputs(ndr: string, conversations: string) {
  await Promise.all([
    writeFile(join(directory, 'ndr_events.jsonl'), ndr),
    writeFile(join(directory, 'sample_conversations.jsonl'), conversations),
  ])
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'relay-synthetic-pilot-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

describe('aggregate pilot inspection', () => {
  it('counts missing, null and blank languages and reports allowlisted field presence', async () => {
    await writeInputs(
      [
        { customer: {} },
        { customer: { preferred_language: null } },
        { customer: { preferred_language: '  ' } },
        { customer: { preferred_language: 'en' }, extra_field: 'synthetic' },
      ].map((record) => JSON.stringify(record)).join('\n'),
      '',
    )
    const result = await inspectPilot(directory)
    expect(result.ndr).toMatchObject({
      validRecords: 4,
      malformedRecords: 0,
      missingLanguage: 3,
      fieldPresence: { customer: 4, awb: 0 },
      recordsWithUnexpectedFields: 1,
    })
    expect(JSON.stringify(result)).not.toContain('extra_field')
  })

  it('returns zero counts for empty inputs', async () => {
    await writeInputs('', '')
    const result = await inspectPilot(directory)
    expect(result.ndr).toMatchObject({ lines: 0, validRecords: 0, malformedRecords: 0 })
    expect(result.conversations).toMatchObject({ lines: 0, customerTurns: 0, invalidPinCases: 0 })
  })

  it('reports line numbers and categories without leaking malformed records', async () => {
    await writeInputs('{"name":"synthetic-record-secret"\n[]\n\n{}\n', '')
    const result = await inspectPilot(directory)
    expect(result.ndr.validRecords).toBe(1)
    expect(result.ndr.malformedRecords).toBe(3)
    expect(result.ndr.errors).toEqual([
      { line: 1, category: 'invalid_json' },
      { line: 2, category: 'non_object' },
      { line: 3, category: 'blank_line' },
    ])
    expect(JSON.stringify(result)).not.toContain('synthetic-record-secret')
  })

  it('reports a missing required input without revealing the directory', async () => {
    await writeFile(join(directory, 'ndr_events.jsonl'), '')
    await expect(inspectPilot(directory)).rejects.toThrow(/^Missing or inaccessible input: sample_conversations\.jsonl$/)
  })

  it('counts turns, gold actions, PIN annotations and exact sequences without exporting values', async () => {
    const sentinel = 'synthetic-pii@example.invalid'
    const sample = { language: 'en', customer_turns: ['tomorrow', sentinel], gold: { action: 'reattempt' } }
    await writeInputs('', [
      sample,
      sample,
      { language: 'HI', customer_turns: [], gold: { action: 'address_update', must_reject_pincode: '000000' } },
      { language: 'TA', customer_turns: ['first', 'second'], gold: { action: 'unrecognized-action' } },
      { language: sentinel, customer_turns: [null], [sentinel]: true },
    ].map((record) => JSON.stringify(record)).join('\n'))
    const result = await inspectPilot(directory)
    expect(result.conversations).toMatchObject({
      validRecords: 5,
      customerTurns: 6,
      invalidTurnLists: 1,
      invalidPinCases: 1,
      languages: { EN: 2, HI: 1, TA: 1, other: 1 },
      actions: { reattempt: 2, address_update: 1, other: 1, missing: 1 },
      grouping: { distinctSequences: 3, repeatedGroups: 1, recordsInRepeatedGroups: 2 },
    })
    expect(JSON.stringify(result)).not.toMatch(/synthetic-pii|unrecognized-action|000000/)
  })
})
