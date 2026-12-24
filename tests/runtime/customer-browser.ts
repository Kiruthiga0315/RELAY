import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { customerControl, customerHttp, setupCustomer } from './customer.ts'
import type { Locale } from '../../src/customer/api.ts'

type Reply = { id: number; result?: unknown; error?: { message: string } }
type Evaluation<T> = { result: { value?: T }; exceptionDetails?: { text: string } }

async function until<T>(read: () => Promise<T | undefined>, label: string, ms = 10000): Promise<T> {
  const end = Date.now() + ms
  do {
    const value = await read()
    if (value !== undefined) return value
    await delay(45)
  } while (Date.now() < end)
  assert.fail('Browser verification timed out: ' + label)
}

export async function openCustomerBrowser(root: string, headed: boolean) {
  const profile = join(root, 'customer-browser-profile')
  const binary = process.env.RELAY_CHROME_PATH ??
    (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium')
  await mkdir(profile, { recursive: true })
  const chrome = spawn(binary, [
    ...(headed ? [] : ['--headless=new']), '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run',
    '--no-default-browser-check', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', 'about:blank',
  ], { stdio: 'ignore' })
  const exited = new Promise<void>((resolve) => { chrome.once('close', () => resolve()); chrome.once('error', () => resolve()) })
  try {
    const port = await until(async () => {
      if (chrome.exitCode !== null) throw new Error('Chrome exited before readiness')
      try { return Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]) || undefined }
      catch { return undefined }
    }, 'Chrome readiness')
    const debuggerUrl = 'http://127.0.0.1:' + port
    const version = await (await fetch(debuggerUrl + '/json/version')).json() as { Browser: string }
    const targets = await (await fetch(debuggerUrl + '/json/list')).json() as { type: string; webSocketDebuggerUrl: string }[]
    const socket = new WebSocket(targets.find(({ type }) => type === 'page')!.webSocketDebuggerUrl)
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true })
      socket.addEventListener('error', () => reject(new Error('Chrome debugger unavailable')), { once: true })
    })
    let sequence = 0
    const requests: string[] = []
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as { method?: string; params?: { request?: { url: string } } }
      if (message.method === 'Network.requestWillBeSent' && message.params?.request) {
        const url = new URL(message.params.request.url)
        requests.push(url.origin === 'null' ? url.protocol : url.origin + url.pathname)
      }
    })
    function send<T = unknown>(method: string, params: object = {}): Promise<T> {
      return new Promise((resolve, reject) => {
        const id = ++sequence
        const timer = setTimeout(() => { socket.removeEventListener('message', receive); reject(new Error('Chrome debugger timeout: ' + method)) }, 12000)
        function receive(event: MessageEvent) {
          const reply = JSON.parse(String(event.data)) as Reply
          if (reply.id !== id) return
          clearTimeout(timer)
          socket.removeEventListener('message', receive)
          if (reply.error) reject(new Error(method + ': ' + reply.error.message))
          else resolve(reply.result as T)
        }
        socket.addEventListener('message', receive)
        socket.send(JSON.stringify({ id, method, params }))
      })
    }
    async function evaluate<T>(expression: string) {
      const result = await send<Evaluation<T>>('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (result.exceptionDetails) throw new Error('Browser expression failed: ' + result.exceptionDetails.text)
      return result.result.value as T
    }
    async function cookie(base: string, header: string) {
      const name = header.slice(0, header.indexOf('='))
      const value = header.slice(name.length + 1)
      const result = await send<{ success: boolean }>('Network.setCookie', { name, value, url: base,
        path: '/', secure: true, httpOnly: true, sameSite: 'Strict' })
      assert.equal(result.success, true)
    }
    async function press(key: string, code = key) {
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: key === 'Tab' ? 9 : key === 'Escape' ? 27 : 13 })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code })
    }
    await send('Page.enable')
    await send('Network.enable')
    return { send, evaluate, cookie, press, requests, version: version.Browser, exited, close: async () => {
      socket.close()
      if (chrome.exitCode === null) chrome.kill('SIGTERM')
      await exited
    } }
  } catch (failure) {
    chrome.kill('SIGTERM')
    await exited
    throw failure
  }
}

export async function verifyCustomerBrowser(base: string, token: string, root: string, output: string) {
  await mkdir(output, { recursive: true })
  const page = await openCustomerBrowser(root, false)
  const { send, evaluate } = page
  const evidence: Record<string, unknown> = { browser: page.version }
  const shots: string[] = []
  let session = ''
  function wait(expression: string, label: string) {
    return until(async () => await evaluate<boolean>(expression) ? true : undefined, label)
  }
  const exists = (selector: string) => '!!document.querySelector(' + JSON.stringify(selector) + ')'
  const hasText = (copy: string) => 'document.body.innerText.includes(' + JSON.stringify(copy) + ')'
  async function click(selector: string) {
    await wait('!!document.querySelector(' + JSON.stringify(selector) + ') && !document.querySelector(' + JSON.stringify(selector) + ').disabled', selector)
    await evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()')
  }
  async function button(label: string) {
    const search = 'Array.from(document.querySelectorAll("button")).find(e => e.getClientRects().length && !e.disabled && e.textContent.trim() === ' + JSON.stringify(label) + ')'
    await wait('!!' + search, label)
    await evaluate(search + '.click()')
  }
  async function field(selector: string, value: string, prototype: string) {
    await evaluate('(() => {const field = document.querySelector(' + JSON.stringify(selector) + ');' +
      'Object.getOwnPropertyDescriptor(' + prototype + '.prototype, "value").set.call(field,' + JSON.stringify(value) + ');' +
      'field.dispatchEvent(new Event("input",{bubbles:true})); field.dispatchEvent(new Event("change",{bubbles:true}));})()')
  }
  async function size(width: number, height: number) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 })
  }
  async function shot(name: string) {
    await delay(120)
    const result = await send<{ data: string }>('Page.captureScreenshot', { format: 'png', fromSurface: true })
    await writeFile(join(output, name + '.png'), Buffer.from(result.data, 'base64'))
    shots.push(name + '.png')
  }
  async function open(name: string, tenant: number, locale: Locale = 'en') {
    session = await setupCustomer(base, token, name, tenant, locale)
    await page.cookie(base, session)
    await send('Page.navigate', { url: base + '/' })
    await wait(exists('.quick-actions'), name + ' actual conversation UI')
  }
  const control = (action?: string) => customerControl(base, token, session, action)
  try {
    await size(390, 844)
    await send('Network.emulateNetworkConditions', { offline: false, latency: 650, downloadThroughput: 1600000, uploadThroughput: 750000 })
    const opening = open('ui-reschedule', 630)
    await wait(hasText('Opening conversation…'), 'initial loading state under simulated slow network')
    await opening
    await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
    await shot('01-mobile-opening')
    await page.press('Tab')
    assert.equal(await evaluate('document.activeElement.className'), 'skip', 'visible keyboard skip link')
    assert.equal(await evaluate('getComputedStyle(document.activeElement).outlineStyle'), 'solid')
    await page.press('Enter')
    assert.equal(await evaluate('document.activeElement.id'), 'chat-history')
    await button('Reschedule delivery')
    await click('.date-choice')
    await wait(exists('.slot-options'), 'slot options')
    await shot('02-mobile-date-and-slot')
    await button('Afternoon')
    await wait(exists('.confirm-card'), 'exact proposed date and slot')
    assert.match(await evaluate<string>('document.querySelector(".confirm-card p").innerText'), /\d{4}-\d{2}-\d{2}.*afternoon/iu)
    await shot('03-mobile-confirmation')
    await send('Page.reload')
    await wait(exists('.confirm-card'), 'confirmation restored after refresh')
    await control('cooldown')
    await button('Confirm request')
    await wait(hasText('Accepted for processing'), 'pending provider status')
    assert.equal((await control()).posts.length, 0)
    await shot('05-mobile-pending')
    await wait(hasText('provider verified the new delivery appointment'), 'independent verification')
    assert.equal((await control()).posts.length, 1)
    await shot('06-mobile-verified')
    await size(1440, 920)
    await shot('08-desktop-workspace')

    await size(390, 844)
    await open('ui-address', 631)
    await button('Correct address')
    await button('Review this address')
    assert.equal(await evaluate('document.activeElement.name'), 'line1')
    assert.equal(await evaluate('document.activeElement.getAttribute("aria-describedby")'), 'error-line1')
    const ax = await send<{ nodes: { name?: { value?: string }; properties?: { name: string; value?: { value?: unknown } }[] }[] }>('Accessibility.getFullAXTree')
    assert.ok(ax.nodes.some((node) => node.name?.value === 'House or flat and street'))
    await shot('04-mobile-address-validation')
    const address = { line1: 'Synthetic Suite 17', landmark: 'Demo Arch', city: 'Example City', pincode: '000000' }
    for (const [name, value] of Object.entries(address)) await field('input[name="' + name + '"]', value, 'HTMLInputElement')
    await button('Review this address')
    await wait(hasText('verify serviceability'), 'synthetic serviceability failure')
    // A second address may reuse the form, with a fresh serviceability check.
    if (!(await evaluate(exists('input[name=pincode]')))) await button('Correct address')
    for (const [name, value] of Object.entries({ ...address, pincode: '456123' })) await field('input[name="' + name + '"]', value, 'HTMLInputElement')
    await button('Review this address')
    await wait(hasText('Synthetic Suite 17, Demo Arch, Example City, 456123'), 'exact structured address confirmation')
    assert.equal(await evaluate('Object.values(sessionStorage).concat(Object.values(localStorage)).some(value => value.includes("Synthetic Suite"))'), false)
    await button('Confirm request')
    await wait(hasText('provider verified the updated delivery address'), 'address verification')
    await button('Reschedule delivery')
    await click('.date-choice')
    await button('Evening')
    await wait(exists('.confirm-card'), 'follow-on proposal')
    await size(1440, 920)
    assert.equal(await evaluate(exists('.status-tile.verified')), false, 'fresh proposal has no prior command checkmark')
    evidence.stalePriorStatus = false

    await size(390, 844)
    await open('ui-payment', 632)
    await button('Switch to prepaid')
    await button('Confirm request')
    await wait(hasText('payment'), 'payment copy')
    await wait(hasText('Payment remains unconfirmed'), 'verified prepaid mode')
    assert.doesNotMatch(await evaluate<string>('document.body.innerText'), /https?:\/\//u)
    await open('ui-refusal', 633)
    await click('.preference-button')
    await button('Refuse this parcel')
    await button('Confirm request')
    await wait(hasText('provider verified the return request'), 'verified refusal')

    await open('ui-protection', 634)
    await click('.preference-button')
    assert.equal(await evaluate('document.querySelector("dialog").open'), true)
    await button('Allow voice calls')
    await wait(hasText('Voice permission recorded'), 'voice allowed')
    await button('Do not call me')
    await wait(hasText('Voice calls off'), 'voice revoked')
    await page.press('Escape')
    assert.equal(await evaluate('document.querySelector("dialog").open'), false)
    await wait('document.activeElement.classList.contains("preference-button")', 'dialog focus restored')
    await button('Reschedule delivery')
    await click('.date-choice')
    await button('Morning')
    await control('cooldown')
    await button('Confirm request')
    await wait(hasText('Accepted for processing'), 'queued before STOP')
    await click('.preference-button')
    await button('Stop all contact')
    await wait(hasText('Contact stopped') + ' && ' + hasText('Cancelled before dispatch'), 'STOP and exact command result shown together')
    assert.equal(await evaluate(exists('.confirm-card')), false)
    await shot('10-mobile-stopped')

    await open('ui-language', 635, 'ta')
    const longText = 'நாளை பிற்பகலில் டெலிவரி செய்ய முடியுமா? '.repeat(7).trim()
    await field('#customer-message', longText, 'HTMLTextAreaElement')
    await click('.send-button')
    await wait(hasText(longText), 'long Tamil text renders')
    await shot('07-mobile-tamil')
    const sizes = [[320, 740], [375, 812], [390, 844], [430, 932], [768, 900], [1024, 768], [1440, 920], [844, 390]]
    for (const [width, height] of sizes) {
      await size(width, height)
      assert.deepEqual(await evaluate('[innerWidth,document.documentElement.scrollWidth]'), [width, width], 'viewport horizontal overflow')
      assert.equal(await evaluate('document.querySelector(".language select").getBoundingClientRect().right < innerWidth'), true, 'language control fits viewport')
      const target = await evaluate<number>('document.querySelector(".preference-button").getBoundingClientRect().height')
      assert.ok(target >= 44)
    }
    await size(390, 844)
    await field('.language select', 'hi', 'HTMLSelectElement')
    await wait('document.querySelector(".shell").lang === "hi-IN"', 'Hindi selection')
    await field('.language select', 'hinglish', 'HTMLSelectElement')
    await wait('document.querySelector(".shell").lang === "hi-Latn-IN"', 'Hinglish selection')
    await field('.language select', 'en', 'HTMLSelectElement')
    await wait('document.querySelector(".shell").lang === "en-IN"', 'English selection')
    await evaluate('document.documentElement.style.fontSize = "200%"')
    assert.equal(await evaluate('document.querySelector(".composer").getBoundingClientRect().width <= innerWidth'), true, 'composer fits enlarged text')
    assert.deepEqual(await evaluate('[innerWidth, document.documentElement.scrollWidth]'), [390, 390], 'page fits enlarged text')
    assert.equal(await evaluate('document.querySelector(".language select").getBoundingClientRect().right < innerWidth'), true, 'language control fits enlarged text')
    await shot('11-mobile-text-enlarged')
    await evaluate('document.documentElement.style.fontSize = ""')
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    assert.equal(await evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches'), true)
    const unsafe = '<img src=x onerror=alert(1)>'
    await field('#customer-message', unsafe, 'HTMLTextAreaElement')
    await click('.send-button')
    await wait(hasText(unsafe), 'inert customer text')
    assert.equal(await evaluate(exists('img[src=x]')), false)
    assert.equal(await evaluate('document.cookie.includes("__Host-relay-customer")'), false)

    await open('ui-reconnect', 636)
    await send('Network.setBlockedURLs', { urls: [base + '/api/customer/v1/turn'] })
    await field('#customer-message', 'Could you help with my parcel?', 'HTMLTextAreaElement')
    await click('.send-button')
    await wait(hasText('Connection interrupted'), 'network error and retry')
    assert.equal(await evaluate('document.querySelector("#customer-message").value'), 'Could you help with my parcel?')
    assert.equal(await evaluate('Object.values(sessionStorage).every(value => /^[0-9a-f-]{36}$/.test(value)) && localStorage.length === 0'), true)
    await shot('09-mobile-reconnect')
    await send('Network.setBlockedURLs', { urls: [] })
    await button('Retry message')
    await wait(hasText('Could you help with my parcel?'), 'manual reconnect retry')
    assert.equal(await evaluate<string[]>('Array.from(document.querySelectorAll(".customer .bubble p"), n => n.textContent)').then((values) =>
      values.filter((value) => value === 'Could you help with my parcel?').length), 1)
    const current = await customerHttp(base, session)
    assert.equal(current.status, 200)
    const replacement = await setupCustomer(base, token, 'ui-other-scope', 637)
    await page.cookie(base, replacement)
    await click('.preference-button')
    await button('Stop all contact')
    await wait(hasText('Open your authorized delivery session'), 'stale tab clears after session mismatch')
    assert.equal((await customerHttp(base, replacement)).data.contact, 'ALLOWED', 'stale STOP cannot target new scope')
    assert.equal(await evaluate(hasText('Could you help with my parcel?')), false)
    await open('ui-takeover', 638)
    await control('takeover')
    await send('Page.reload')
    await wait(hasText('Human assistance'), 'human-owned conversation')
    assert.equal(await evaluate(exists('.composer')), false)
    assert.equal((await control()).posts.length, 0)
    await shot('12-mobile-takeover')

    for (const [fixture, expected, tenant, screenshot] of [
      ['ui-observed-only', 'could not attribute the change', 651, '13-observed'],
      ['ui-no-effect-uncertain', 'provider outcome is uncertain', 652, '14-uncertain'],
    ] as const) {
      await size(1024, 768)
      await open(fixture, tenant)
      await button('Reschedule delivery')
      await click('.date-choice')
      await button('Morning')
      await button('Confirm request')
      await wait(hasText(expected), fixture + ' shows exact journal status')
      assert.equal(await evaluate(exists('.status-tile.verified')), false)
      assert.equal(await evaluate(exists('.confirm-card')), false)
      assert.equal((await control()).posts.length, 1)
      await shot(screenshot)
    }

    await size(390, 844)
    await open('ui-stale-confirmation', 653)
    await button('Reschedule delivery')
    await click('.date-choice')
    await button('Morning')
    await wait(exists('.confirm-card'), 'old customer confirmation available')
    const old = (await customerHttp(base, session)).data
    const changed = await customerHttp(base, session, 'turn', { messageId: crypto.randomUUID(),
      expectedRevision: old.revision, input: { kind: 'slot', value: 'evening' } })
    assert.equal(changed.status, 200)
    assert.notEqual(changed.data.proposal?.id, old.proposal?.id)
    await button('Confirm request')
    await wait(hasText('conversation changed') + ' && ' + hasText('evening'), 'stale browser confirmation rejected and replaced')
    assert.equal((await control()).posts.length, 0)
    await shot('15-stale-confirmation')

    await open('ui-takeover-timeout', 654)
    await button('Reschedule delivery')
    await click('.date-choice')
    await button('Morning')
    await button('Confirm request')
    await until(async () => {
      const state = await control()
      if (state.command?.status === 'DISPATCHING' && state.posts.length === 1) return true
    }, 'one in-flight provider POST')
    await control('takeover')
    await send('Page.reload')
    await wait(hasText('Human assistance') + ' && ' + hasText('Request processing'), 'takeover retains pending command label')
    await wait(hasText('Human assistance') + ' && ' + hasText('Provider verified request'), 'protected command automatically refreshes after read-back')
    assert.equal(await evaluate(exists('.composer')), false)
    assert.equal(await evaluate(exists('.confirm-card')), false)
    assert.equal((await control()).posts.length, 1)
    await shot('16-protected-readback')

    const external = page.requests.filter((url) => !url.startsWith(base + '/') && url !== 'about:')
    assert.deepEqual(external, [], 'no external browser requests')
    return { ...evidence, screenshots: shots, viewports: sizes, keyboardSkipAndDialog: true, accessibleAddressErrors: true,
      focusOutline: 'solid', reducedMotion: true, enlargedText: true, locale: ['en', 'hi', 'hinglish', 'ta'], inertRendering: true, onlyOpaquePendingIdStored: true,
      noExternalBrowserRequests: true, refreshContinuity: true, slowNetworkLoading: true, networkFailureAndManualRetry: true, staleCookieSafety: true,
      protectedOutcomeRefresh: true,
      workflows: ['reattempt', 'address', 'payment', 'refusal', 'voice', 'STOP', 'pending', 'OBSERVED', 'uncertain', 'takeover', 'stale confirmation'], requests: page.requests.length }
  } finally {
    await page.close()
  }
}
