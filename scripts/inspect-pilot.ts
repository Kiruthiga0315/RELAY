import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const ndrFile = 'ndr_events.jsonl'
const conversationFile = 'sample_conversations.jsonl'
const ndrFields = [
  'ndr_id', 'awb', 'brand', 'reason_code', 'courier_remark', 'attempt_no',
  'attempted_at', 'payment_mode', 'cod_amount', 'customer', 'address', 'items',
]
const conversationFields = [
  'conversation_id', 'reason_code', 'language', 'city', 'brand', 'customer_turns', 'gold',
]
const languages = ['EN', 'HI', 'HINGLISH', 'TA']
const actions = [
  'reattempt', 'address_update', 'prepaid', 'rto', 'no_reply',
  'close_politely', 'redirect', 'no_promise', 'opt_out',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonblank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function counter(keys: string[]) {
  return new Map(keys.map((key) => [key, 0]))
}

function count(counter: Map<string, number>, key: string) {
  counter.set(key, (counter.get(key) ?? 0) + 1)
}

class InspectionInputError extends Error {}

async function inspectFile(
  directory: string,
  filename: string,
  fields: string[],
  visit: (record: Record<string, unknown>) => void,
) {
  const path = join(directory, filename)
  const info = await stat(path).catch(() => undefined)
  if (!info?.isFile()) throw new InspectionInputError(`Missing or inaccessible input: ${filename}`)

  const source = createReadStream(path, { encoding: 'utf8' })
  const lines = createInterface({ input: source, crlfDelay: Infinity })
  const fieldPresence = counter(fields)
  const errors: { line: number; category: 'blank_line' | 'invalid_json' | 'non_object' }[] = []
  let lineNumber = 0
  let validRecords = 0
  let recordsWithUnexpectedFields = 0

  try {
    for await (const line of lines) {
      lineNumber += 1
      if (!line.trim()) {
        errors.push({ line: lineNumber, category: 'blank_line' })
        continue
      }
      let value: unknown
      try {
        value = JSON.parse(line)
      } catch {
        errors.push({ line: lineNumber, category: 'invalid_json' })
        continue
      }
      if (!isRecord(value)) {
        errors.push({ line: lineNumber, category: 'non_object' })
        continue
      }
      validRecords += 1
      for (const field of fields) {
        if (Object.hasOwn(value, field)) count(fieldPresence, field)
      }
      if (Object.keys(value).some((key) => !fieldPresence.has(key))) recordsWithUnexpectedFields += 1
      visit(value)
    }
  } catch {
    throw new InspectionInputError(`Unable to read input: ${filename}`)
  } finally {
    lines.close()
    source.destroy()
  }

  return {
    lines: lineNumber,
    validRecords,
    malformedRecords: errors.length,
    errors,
    fieldPresence: Object.fromEntries(fieldPresence),
    recordsWithUnexpectedFields,
  }
}

export async function inspectPilot(directory: string) {
  let missingNdrLanguage = 0
  const ndr = await inspectFile(directory, ndrFile, ndrFields, (record) => {
    const language = isRecord(record.customer) ? record.customer.preferred_language : undefined
    if (!nonblank(language)) missingNdrLanguage += 1
  })

  let customerTurns = 0
  let invalidPinCases = 0
  let invalidTurnLists = 0
  const languageCounts = counter([...languages, 'missing', 'other'])
  const actionCounts = counter([...actions, 'missing', 'other'])
  const sequences = new Map<string, number>()
  const conversations = await inspectFile(directory, conversationFile, conversationFields, (record) => {
    const language = nonblank(record.language) ? record.language.trim().toUpperCase() : 'missing'
    count(languageCounts, languageCounts.has(language) ? language : 'other')

    const gold = isRecord(record.gold) ? record.gold : {}
    const action = nonblank(gold.action) ? gold.action.trim() : 'missing'
    count(actionCounts, actionCounts.has(action) ? action : 'other')
    if (nonblank(gold.must_reject_pincode)) invalidPinCases += 1

    const turns = record.customer_turns
    if (!Array.isArray(turns) || !turns.every((turn): turn is string => typeof turn === 'string')) {
      invalidTurnLists += 1
      return
    }
    customerTurns += turns.length
    count(sequences, JSON.stringify(turns))
  })

  const repeatedGroupSizes = [...sequences.values()].filter((size) => size > 1)
  return {
    ndr: { ...ndr, missingLanguage: missingNdrLanguage },
    conversations: {
      ...conversations,
      customerTurns,
      invalidTurnLists,
      invalidPinCases,
      languages: Object.fromEntries(languageCounts),
      actions: Object.fromEntries(actionCounts),
      grouping: {
        distinctSequences: sequences.size,
        repeatedGroups: repeatedGroupSizes.length,
        recordsInRepeatedGroups: repeatedGroupSizes.reduce((total, size) => total + size, 0),
      },
    },
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  if (args.length !== 1 || !args[0].trim()) {
    console.error('Usage: node scripts/inspect-pilot.ts <private-dataset-directory>')
    process.exitCode = 1
  } else {
    try {
      const result = await inspectPilot(args[0])
      console.log(JSON.stringify(result, null, 2))
      if (result.ndr.malformedRecords || result.conversations.malformedRecords ||
          result.conversations.invalidTurnLists) process.exitCode = 2
    } catch (error) {
      console.error(error instanceof InspectionInputError ? error.message : 'Pilot inspection failed.')
      process.exitCode = 1
    }
  }
}
