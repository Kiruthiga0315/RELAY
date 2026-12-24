import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { z } from 'zod'
import { current, liveApprovalSchema, liveCredentialRef, liveManifestSchema,
  manifestDigest, matchesLiveApproval, sha256, type LiveApproval } from '../verification/manifest.ts'

const credentialSchema = z.strictObject({
  reference: liveCredentialRef,
  credential: z.string().max(4096).regex(/^[A-Za-z0-9._~+/-]+=*$/u).refine((value) => value === value.trim()),
})

export async function privateDirectory(path: string) {
  const info = await lstat(path)
  if (!info.isDirectory() || info.uid !== userInfo().uid || (info.mode & 0o777) !== 0o700 || await realpath(path) !== path) {
    throw new Error('An owner-only canonical directory is required')
  }
}

async function privateJson(root: string, name: string) {
  const file = await open(join(root, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    const limit = 8192
    if (!info.isFile() || info.uid !== userInfo().uid || (info.mode & 0o777) !== 0o600 || info.nlink !== 1 || info.size > limit) {
      throw new Error('An owner-only private JSON file is required')
    }
    const buffer = Buffer.alloc(limit + 1)
    let size = 0
    while (size <= limit) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size)
      if (!bytesRead) return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size))) as unknown
      size += bytesRead
    }
    throw new Error('Private input exceeds the size limit')
  } finally {
    await file.close()
  }
}

export async function liveRoot() {
  const root = join(await realpath(userInfo().homedir), 'RELAY-private', 'phase-02f2b')
  await privateDirectory(dirname(root))
  return root
}

export async function readLiveScope(root: string) {
  await privateDirectory(root)
  await privateDirectory(join(root, 'state'))
  const manifest = liveManifestSchema.parse(await privateJson(root, 'manifest.local.json'))
  const selected = credentialSchema.parse(await privateJson(root, 'credential.local.json'))
  if (manifest.credentialRef !== selected.reference || manifest.credentialSha256 !== await sha256(selected.credential)) {
    throw new Error('The selected credential does not match the reviewed scope')
  }
  return { manifest, credential: selected.credential, digest: await manifestDigest(manifest) }
}

const receiptName = (id: string) => 'approval-' + id + '.json'

export async function readLiveActivation(root: string, status: boolean) {
  const scope = await readLiveScope(root)
  const { manifest, digest } = scope
  const approval = liveApprovalSchema.parse(await privateJson(root, receiptName(manifest.authorizationId)))
  const now = Date.now()
  if (!matchesLiveApproval(manifest, digest, approval, now) || (!status && !current(manifest, now))) {
    throw new Error('The exact live scope requires a current owner approval')
  }
  return { ...scope, approval }
}

export async function reviewLive(root: string, approve: boolean) {
  const { manifest, digest } = await readLiveScope(root)
  if (!current(manifest, Date.now())) throw new Error('The review window is not current')
  console.log(JSON.stringify({ digest, expiresAt: manifest.expiresAt, maxTotalStarts: manifest.maxTotalStarts,
    operations: manifest.operations.map(({ id, maxStarts }) => ({ id, maxStarts })) }, null, 2))
  if (!approve) return

  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  try {
    console.log('Confirm the reviewed manifest, dedicated shipment, exclusive credential use and private state location.')
    const answer = await terminal.question('Type APPROVE followed by a space and the reviewed digest: ')
    if (answer !== 'APPROVE ' + digest) throw new Error('Approval was not entered')
  } finally {
    terminal.close()
  }

  const approvedAt = Date.now()
  if (!current(manifest, approvedAt)) throw new Error('The review window expired')
  const receipt: LiveApproval = {
    decision: 'APPROVE_PHASE_02F2B_READ_ONLY', authorizationId: manifest.authorizationId, digest,
    approvedAt, exclusiveCredentialUse: true,
  }
  const file = await open(join(root, receiptName(manifest.authorizationId)), 'wx', 0o600)
  try {
    await file.writeFile(JSON.stringify(receipt) + '\n')
    await file.sync()
  } finally {
    await file.close()
  }
  console.log('Owner approval recorded locally. No Worker was started.')
}
