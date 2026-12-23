# RELAY Phase 02F.2b owner authorization procedure

**Stage A review only. Actual provider execution remains unauthorized.** The isolated launcher supports local owner review, receipt creation and a receipt-gated native runtime. The generic private template remains unpopulated. Complete the local ceremony only after separately approving the reviewed implementation and exact private scope.

## Proposed initial read-only round

Use the fixed origin in the [accepted sandbox plan](phase-02f2-sandbox-verification-plan.md), with manual redirects and one dedicated owner-approved sandbox credential. Record the actual private values outside Git and outside sanitized evidence.

| ID | Exact allowed operation | Outbound-start ceiling | Stop condition |
| --- | --- | ---: | --- |
| A01 | GET `/v1/shipments/<approved-awb>` with empty query and body | 3 including retries | Stop on authorization or scope mismatch, auth denial, redirect, incompatible shipment, schema failure, expiry or exhausted budget. |
| B01 | GET `/v1/ndr?status=open&page=1&per_page=50&awb=<approved-awb>` with empty body | 3 including retries | Requires independently approved B01 plus durable A01 success. Stop on missing or conflicting matching evidence, a nonterminal cursor, provider error outside retry policy, expiry or exhausted budget. |
| C01 | Local-only review of the normalized A01/B01 evidence | 0 | Requires both durable read outcomes. Leave unknown fields and receipt semantics unevaluated. |

The owner may approve fewer starts or only A01. The absolute proposed ceiling is six outbound starts and zero mutations. Optional paging, PIN checks, provider setup, webhook creation, and all POSTs, replays and cleanup mutations are excluded. Earlier approval for the Phase 01F bridge is unrelated to this scope.

## Exact owner decision and binding

1. Select the dedicated sandbox credential reference and exact dedicated test shipment. Review the plaintext reference locally without placing a key, AWB, raw response or capability in chat, Git or the public archive.
2. Approve A01 and B01 individually, including exact query, maximum starts, shared total, issue time, expiry, timeout and stop conditions. Record approval independently of the private draft manifest. A distinct explicit owner decision is required for a fresh authorization identity.
3. Bind the canonical manifest digest and identity to a receipt using the interactive ceremony below. The CLI, isolated runtime and Worker all check the binding. Trust rests on the owner-controlled local OS account and checkout. The receipt represents the owner's local action and carries no cryptographic proof of personal identity.
4. Approve exclusive use of the same provider key during verification or demonstrate genuinely shared quota accounting. Verify the existing 27-start rolling policy, reservation freshness and cooldown without weakening either the operation cap or the total cap. Do not run ordinary RELAY or another tool with that credential under an independent budget.
5. Approve the isolated native execution mechanism separately. Verify the proposed activation diff against the Stage A audit, including the exact outbound boundary, durable counters, scope, retries, redirects and failure evidence.
6. Approve the fixed owner-only ledger location below. Separately select a private location and retention policy for exported review notes. Keep the ledger and receipt intact across restarts. Deployment, provisioning, evaluator activation, customer capabilities and organizer evaluation are outside this authorization.

## Private local review and receipt

Use a local terminal in the reviewed checkout. The owner selects the dedicated shipment and credential privately. Create the following locations only after selecting the scope. Keep directories at mode `0700` and files at mode `0600`. Use ordinary files owned by the OS account, with no links or redirected state paths.

```bash
umask 077
mkdir -p -m 700 "$HOME/RELAY-private/phase-02f2b/state"
```

In a private editor, save `credential.local.json` under `$HOME/RELAY-private/phase-02f2b`. Give it exactly two fields, `reference` for the dedicated credential's stable local label and `credential` for the credential itself. Keep both out of terminal arguments, chat and audit materials. Compute the binding fingerprint locally. The command reads the private file and prints only the digest for use in the private manifest.

```bash
node --input-type=module -e 'import {readFileSync} from "node:fs"; import {createHash} from "node:crypto"; const {credential}=JSON.parse(readFileSync(process.argv[1],"utf8")); console.log(createHash("sha256").update(credential).digest("hex"));' "$HOME/RELAY-private/phase-02f2b/credential.local.json"
```

Save `manifest.local.json` in the same private directory. Use the shape below and substitute private values locally. Generate a fresh lowercase UUID with `node -p 'crypto.randomUUID()'`. Set issue and expiry to UTC epoch milliseconds within a 15-minute authorization window. Choose expiry based on the planned review and execution window. The same dedicated AWB must appear in its three positions. The supported manifest accepts ASCII letters, digits, underscore and hyphen in a shipment ID.

```json
{
  "version": 1,
  "mode": "live",
  "authorizationId": "<fresh-lowercase-uuid>",
  "issuedAt": 0,
  "expiresAt": 0,
  "credentialRef": "<dedicated-reference>",
  "credentialSha256": "<credential-fingerprint>",
  "awb": "<dedicated-awb>",
  "operations": [
    {"id":"A01","method":"GET","path":"/v1/shipments/<dedicated-awb>","query":{},"body":null,"maxStarts":3,"requires":[]},
    {"id":"B01","method":"GET","path":"/v1/ndr","query":{"status":"open","page":1,"per_page":50,"awb":"<dedicated-awb>"},"body":null,"maxStarts":3,"requires":["A01"]},
    {"id":"C01","method":"LOCAL","path":null,"query":{},"body":null,"maxStarts":0,"requires":["A01","B01"]}
  ],
  "maxTotalStarts": 6,
  "attemptTimeoutMs": 2000,
  "operationTimeoutMs": 6000,
  "ratePolicy": "relay-default-27-per-minute"
}
```

For A01-only approval, omit B01 and C01 and lower `maxTotalStarts` to the A01 cap. For a shorter combined budget, lower caps in the manifest before review. B01 and C01 never run automatically.

1. Inspect the private manifest in the editor. Confirm the scope, the exact query, expiry, retry-inclusive caps, selected key's exclusive use, and the private evidence location.
2. Run `node scripts/native-verification.ts --review-live`. It validates the selected credential and manifest and prints the canonical digest, selected operation IDs, caps and expiry. Preserve that digest for the separate owner decision. It starts no Worker.
3. After separate approval of the reviewed activation diff and exact private scope, the **owner** runs `node scripts/native-verification.ts --approve-live` in an interactive terminal and types `APPROVE <reviewed-digest>`. Piped input is rejected. The command creates a new owner-only `approval-<authorization-id>.json` without replacing an existing receipt. It starts no Worker.
4. Actual `--live` operation commands remain subject to Stage B preflight and separate authorization. A scope change requires a fresh reviewed identity and receipt. Preserve earlier receipts and durable accounting for the approved retention period.

## Execution and stop procedure after future approval

Confirm the durable counter starts at the expected state. The fixed ledger is `$HOME/RELAY-private/phase-02f2b/state`. The child rechecks the private receipt and credential and binds them directly into the isolated Workerd process. The actual credential stays out of temporary configuration, arguments and inherited environment variables. The durable ledger counts each outbound allowance consumption before native fetch, including retries, and records invocation and response separately. Preserve an unresolved or consumed entry after loss of response, interruption or timeout.

Stop immediately on a discrepancy, authorization or evidence persistence failure, or exhausted applicable cap. B01 requires conclusive A01. Redirects are terminal. A 429 applies the durable cooldown, and an approved retry must fit the remaining cap and deadline. Cancellation of an in-flight live command terminates its process group before lock release. An uncatchable process death can leave a fail-closed lock and local control files. Before repairing that lock, the owner must verify the original process group has stopped. Preserve the ledger and evidence during cleanup.

Keep the exact authorization scope, receipts and live ledger private. The ledger retains request accounting and bounded parsed-field summaries without raw responses, AWBs, event IDs, credentials or provider reason text. Where a provider omits a field or its meaning is unclear, record that limitation in C01. Use only sanitized templates, response classes, schema decisions, timings, counts and limitations in the public summary. Report actual DNS, TLS and provider connectivity only to the extent an authorized native attempt establishes them.
