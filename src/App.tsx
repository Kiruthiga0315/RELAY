import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { customerRequest, RequestError } from './customer/api'
import type { Address, Choice, Conversation, Input, Locale, Message, Slot, Turn } from './customer/api'
import { choiceText, languageTag, slotText, statusText, translate } from './customer/copy'

const icons: Record<string, string> = {
  parcel: 'M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zm9 4.5 9-4.5M12 12 3 7.5M12 12v9M7.5 5.25l9 4.5',
  chat: 'M20 11a8 8 0 0 1-8 8H5l1.5-3A8 8 0 1 1 20 11ZM9 11h6',
  calendar: 'M7 3v4m10-4v4M4 10h16M4 5h16v15H4zM8 14h2m4 0h2',
  pin: 'M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 1 1 14 0ZM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  card: 'M3 6h18v12H3zM3 10h18m-14 4h4',
  send: 'M21 3 3 10l7 3 3 7 8-17ZM10 13 21 3',
  sliders: 'M4 7h16M4 17h16M8 3v8m8 2v8',
  shield: 'M12 22s7-3 7-10V5l-7-3-7 3v7c0 7 7 10 7 10Zm-3-10 2 2 4-5',
  check: 'm5 12 4 4L19 6',
  clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  stop: 'M6 6h12v12H6z',
  close: 'm6 6 12 12M18 6 6 18',
  arrow: 'm9 6 6 6-6 6',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3a15 15 0 0 1 0 18m0-18a15 15 0 0 0 0 18',
}
function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>
}
const fieldNames = ['line1', 'landmark', 'city', 'pincode'] as const
const emptyAddress: Address = { line1: '', landmark: '', city: '', pincode: '' }
const slots: Slot[] = ['morning', 'afternoon', 'evening']
const waiting = new Set(['READY', 'DISPATCHING', 'RESPONSE_UNVERIFIED', 'WRITE_UNCERTAIN'])
const storageKey = 'relay.customer.pending'
const readPending = () => { try { return sessionStorage.getItem(storageKey) } catch { return null } }
function setPending(id?: string) {
  try { if (id) sessionStorage.setItem(storageKey, id); else sessionStorage.removeItem(storageKey) } catch { /* Browser storage can be disabled. */ }
}
function messageText(locale: Locale, message: Message): string {
  if (message.text !== undefined) return message.text
  if (message.direction === 'agent') return ''
  const { input } = message
  switch (input.kind) {
    case 'choice': return choiceText(locale, input.value)
    case 'date': return formatDate(locale, input.value, { weekday: 'short', month: 'short', day: 'numeric' })
    case 'slot': return slotText(locale, input.value)
    case 'address': return translate(locale, 'address')
    default: return translate(locale, 'receiptUnknown')
  }
}
function formatDate(locale: Locale, value: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(languageTag[locale], { timeZone: 'Asia/Kolkata', ...options }).format(new Date(`${value}T12:00:00Z`))
}
function checkStatus(state: Conversation) {
  return state.command?.status === 'VERIFIED' && ['collecting', 'awaiting_confirmation'].includes(state.status)
    ? state.status : state.command?.status ?? state.status
}

export default function App() {
  const [current, setCurrent] = useState<Conversation>()
  const [loading, setLoading] = useState(true)
  const [problem, setProblem] = useState('')
  const [text, setText] = useState('')
  const [pane, setPane] = useState<'options' | 'schedule' | 'address'>('options')
  const [address, setAddress] = useState<Address>(emptyAddress)
  const [errors, setErrors] = useState<Partial<Address>>({})
  const [sending, setSending] = useState(false)
  const [retry, setRetry] = useState<Turn>()
  const [pendingId, setPendingId] = useState(readPending)
  const dialog = useRef<HTMLDialogElement>(null)
  const preferenceButton = useRef<HTMLButtonElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const nearBottom = useRef(true)
  const sendLock = useRef(false)
  const activeScope = useRef<string | undefined>(undefined)
  const discardedScope = useRef<string | undefined>(undefined)
  const local = current?.locale ?? 'en'
  const t = (key: Parameters<typeof translate>[1]) => translate(local, key)
  const choice = (key: Choice) => choiceText(local, key)
  const clearSession = useCallback(() => {
    activeScope.current = undefined
    dialog.current?.close()
    setCurrent(undefined)
    setText('')
    setAddress(emptyAddress)
    setErrors({})
    setPane('options')
    setRetry(undefined)
    setPending()
    setPendingId(null)
  }, [])
  const store = useCallback((data: Conversation) => {
    if (discardedScope.current === data.scope) return
    if (activeScope.current && activeScope.current !== data.scope) {
      clearSession()
      window.location.reload()
      return
    }
    activeScope.current = data.scope
    setCurrent((old) => !old || data.revision > old.revision || (data.revision === old.revision && data.now >= old.now) ? data : old)
  }, [clearSession])
  const report = useCallback((error: unknown) => {
    const code = error instanceof RequestError ? error.code : 'NETWORK'
    if (code === 'UNAUTHORIZED') {
      discardedScope.current = activeScope.current ?? discardedScope.current
      clearSession()
    }
    setProblem(code)
    return code
  }, [clearSession])
  const displayStatus = current ? checkStatus(current) : undefined
  const ownershipStatus = current?.contact === 'SUPPRESSED' ? t('noContact') : current?.owned ? t('human') : undefined
  const spokenStatus = ownershipStatus ?? (displayStatus ? statusText(local, displayStatus) : t('loading'))
  const verified = !ownershipStatus && displayStatus === 'VERIFIED'
  const protectedOutcome = ownershipStatus && current?.command ? statusText(local, current.command.status) : undefined
  const allowed = !!current && !current.owned && current.contact === 'ALLOWED' && !current.readOnly
  const followOn = allowed && current?.status === 'verified_resolved' && current.command?.action === 'address'
  const canChoose = allowed && (!current?.command || followOn || current.status === 'collecting' || current.status === 'awaiting_confirmation')
  const pendingProvider = !!(current?.command && waiting.has(current.command.status))
  // An already-dispatched command can still settle through read-back after STOP or takeover.
  const pollActive = pendingProvider || (allowed && !['verified_resolved', 'closed_refusal', 'closed_abuse', 'needs_human'].includes(current.status))
  const activePane = pane === 'options' && current?.draft.date && !current.proposal && canChoose && !current.command ? 'schedule' : pane
  const proposal = current?.proposal && current.messages.find((item) => item.direction === 'agent' && item.proposalId === current.proposal?.id)
  const canRetry = retry && allowed && !current?.messages.some(({ id }) => id === retry.messageId) &&
    (retry.replyTo ? current?.proposal?.id === retry.replyTo : true) && current?.revision === retry.expectedRevision ? retry : undefined
  const proposalExpiry = current?.proposal?.expiresAt
  const serverNow = current?.now
  const messages = current?.messages ?? []
  const lastMessage = messages.at(-1)?.id
  const dateStamp = messages.length ? new Intl.DateTimeFormat(languageTag[local], {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', weekday: 'long',
  }).format(messages[0].at) : ''

  useEffect(() => {
    const abort = new AbortController()
    customerRequest<Conversation>('conversation', undefined, abort.signal).then(store).catch((error: unknown) => {
      if (!abort.signal.aborted) report(error)
    }).finally(() => { if (!abort.signal.aborted) setLoading(false) })
    return () => abort.abort()
  }, [report, store])

  useEffect(() => {
    if (!pollActive) return
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let busy = false
    async function refresh() {
      if (busy || document.hidden || abort.signal.aborted) return
      busy = true
      try {
        store(await customerRequest<Conversation>('conversation', undefined, abort.signal))
      } catch (error) {
        if (!abort.signal.aborted) report(error)
      } finally { busy = false }
    }
    function tick() {
      void refresh()
      timer = setTimeout(tick, pendingProvider ? 900 : 5000)
    }
    timer = setTimeout(tick, pendingProvider ? 650 : 5000)
    const show = () => { if (!document.hidden) void refresh() }
    window.addEventListener('online', show)
    document.addEventListener('visibilitychange', show)
    return () => {
      clearTimeout(timer)
      abort.abort()
      window.removeEventListener('online', show)
      document.removeEventListener('visibilitychange', show)
    }
  }, [pollActive, pendingProvider, report, store])

  useEffect(() => {
    if (!proposalExpiry || serverNow === undefined || proposalExpiry <= serverNow) return
    const abort = new AbortController()
    const timer = setTimeout(() => {
      // The page discards its own action immediately while refreshing the exact server state.
      setCurrent((state) => state?.proposal?.expiresAt === proposalExpiry ? { ...state, proposal: null } : state)
      void customerRequest<Conversation>('conversation', undefined, abort.signal).then(store).catch((error: unknown) => {
        if (!abort.signal.aborted) report(error)
      })
    }, proposalExpiry - serverNow)
    return () => { clearTimeout(timer); abort.abort() }
  }, [proposalExpiry, serverNow, report, store])

  useEffect(() => {
    if (nearBottom.current && log.current) log.current.scrollTop = log.current.scrollHeight
  }, [lastMessage, activePane, proposal?.id])

  useEffect(() => {
    if (!current) return
    const ids = current.messages.flatMap((item) => item.direction === 'agent' && !item.acknowledged ? [item.id] : [])
    const abort = new AbortController()
    for (let i = 0; i < ids.length; i += 32) {
      void customerRequest('ack', { ids: ids.slice(i, i + 32) }, abort.signal, current.scope).catch((error: unknown) => {
        if (!abort.signal.aborted && error instanceof RequestError && error.code === 'UNAUTHORIZED') report(error)
      })
    }
    return () => abort.abort()
  }, [current, report])
  useEffect(() => {
    if (pendingId && current?.messages.some(({ id }) => id === pendingId)) setPending()
  }, [pendingId, current])

  async function refresh() {
    setProblem('')
    setLoading(true)
    discardedScope.current = undefined
    try { store(await customerRequest<Conversation>('conversation')) }
    catch (error) { report(error) }
    finally { setLoading(false) }
  }

  async function send(input: Input, replyTo?: string, again?: Turn) {
    const safety = input.kind === 'choice' && ['no_contact', 'no_calls'].includes(input.value)
    if (!current || (sendLock.current && !safety)) return
    if (!safety) { sendLock.current = true; setSending(true) }
    const attempt = again ?? { input, messageId: crypto.randomUUID(), expectedRevision: current.revision, replyTo }
    if (!safety) { setPending(attempt.messageId); setPendingId(attempt.messageId) }
    setProblem('')
    try {
      const received = await customerRequest<Conversation>('turn', attempt, undefined, current.scope)
      store(received)
      if (input.kind === 'text') setText('')
      setRetry(undefined)
      if (input.kind === 'address') setPane('options')
      if (input.kind === 'slot') setPane('options')
      if (input.kind === 'choice' && input.value === 'no_contact') dialog.current?.close()
    } catch (error) {
      const code = report(error)
      setRetry(code === 'NETWORK' || code === 'UNAVAILABLE' || code === 'BUSY' ? attempt : undefined)
      if (code === 'STALE' || code === 'CONFLICT' || code === 'INTERLEAVED') {
        setPending()
        setPendingId(null)
        void customerRequest<Conversation>('conversation').then(store).catch(report)
      }
    } finally {
      if (!safety) { sendLock.current = false; setSending(false) }
    }
  }
  function enter(event: FormEvent) {
    event.preventDefault()
    if (text.trim()) void send({ kind: 'text', text: text.trim() })
  }
  function submitAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const invalid: Partial<Address> = {}
    for (const field of fieldNames) if (!address[field].trim()) invalid[field] = t('required')
    if (!/^\d{6}$/u.test(address.pincode)) invalid.pincode = t('invalidPin')
    setErrors(invalid)
    const first = fieldNames.find((name) => invalid[name])
    if (first) { event.currentTarget.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus(); return }
    void send({ kind: 'address', value: address })
  }
  async function changeLanguage(locale: Locale) {
    if (!current) return
    try { store(await customerRequest<Conversation>('locale', { locale }, undefined, current.scope)) }
    catch (error) { report(error) }
  }

  let panel: ReactNode
  if (allowed && current?.proposal && proposal && !sending) {
    panel = <section className="action-card confirm-card" aria-labelledby="confirm-title">
      <div className="card-heading"><span className="action-icon"><Icon name="shield" /></span><h2 id="confirm-title">{t('confirmHeading')}</h2></div>
      {current.proposal.kind === 'paymentMode' && current.paymentMode === 'cod' && <p className="current-payment">{t('cashOnDelivery')}</p>}
      <p>{proposal.text}</p>
      <div className="confirm-actions"><button className="primary" onClick={() => void send({ kind: 'choice', value: 'confirm' }, current.proposal?.id)}>{choice('confirm')}</button>
        <button className="secondary" onClick={() => {
          setPane(current.proposal?.kind === 'address' ? 'address' : current.proposal?.kind === 'reattempt' ? 'schedule' : 'options')
          void send({ kind: 'choice', value: 'reject' }, current.proposal?.id)
        }}>{current.proposal.kind === 'address' || current.proposal.kind === 'reattempt' ? t('change') : choice('reject')}</button></div>
    </section>
  } else if (canChoose && activePane === 'address') {
    panel = <form className="action-card address-card" onSubmit={submitAddress} aria-labelledby="address-title" autoComplete="off" noValidate>
      <div className="card-heading"><span className="action-icon"><Icon name="pin" /></span><h2 id="address-title">{t('address')}</h2>
        <button type="button" className="icon-button panel-close" aria-label={t('close')} onClick={() => setPane('options')}><Icon name="close" size={18} /></button></div>
      <div className="address-fields">{fieldNames.map((name) => <label key={name}>
        <span>{t(name)}</span><input name={name} autoComplete="off" inputMode={name === 'pincode' ? 'numeric' : 'text'} required
          maxLength={name === 'pincode' ? 6 : 180} value={address[name]} aria-invalid={!!errors[name]} aria-describedby={errors[name] ? `error-${name}` : undefined}
          onChange={(event) => { setAddress({ ...address, [name]: event.target.value }); setErrors({ ...errors, [name]: undefined }) }} />
        {errors[name] && <span className="field-error" id={`error-${name}`}>{errors[name]}</span>}
      </label>)}</div>
      <button type="submit" className="primary" disabled={sending}>{t('checkAddress')}</button>
    </form>
  } else if (canChoose && current && activePane === 'schedule') {
    panel = <section className="action-card date-card" aria-labelledby="date-title">
      <div className="card-heading"><span className="action-icon"><Icon name="calendar" /></span><h2 id="date-title">{t('chooseDate')}</h2>
        <button className="icon-button panel-close" aria-label={t('close')} onClick={() => setPane('options')}><Icon name="close" size={18} /></button></div>
      <div className="date-options">{current.dates.map((date) => <button key={date} className="date-choice"
        disabled={sending} aria-pressed={current.draft.date === date} onClick={() => void send({ kind: 'date', value: date })}>
        <span>{formatDate(local, date, { weekday: 'short' })}</span><strong>{formatDate(local, date, { day: 'numeric' })}</strong><span>{formatDate(local, date, { month: 'short' })}</span>
      </button>)}</div>
      {current.draft.date && <><h3>{t('chooseSlot')}</h3><div className="slot-options">{slots.map((slot) =>
        <button key={slot} disabled={sending} className="secondary" onClick={() => void send({ kind: 'slot', value: slot })}>{slotText(local, slot)}</button>)}</div></>}
    </section>
  } else if (canChoose) {
    panel = <section className="quick-actions" aria-label={t('actions')}>
      <button disabled={sending} onClick={() => {
        setPane('schedule')
        if (followOn || current?.draft.action !== 'reattempt') void send({ kind: 'choice', value: 'reschedule' })
      }}><Icon name="calendar" />{choice('reschedule')}</button>
      {!followOn && <><button disabled={sending} onClick={() => setPane('address')}><Icon name="pin" />{choice('address')}</button>
        <button disabled={sending} onClick={() => void send({ kind: 'choice', value: 'prepaid' })}><Icon name="card" />{choice('prepaid')}</button></>}
    </section>
  }

  return <div className="shell" lang={languageTag[local]}>
    <a className="skip" href="#chat-history">{t('skip')}</a>
    <header className="topbar">
      <div className="wordmark"><span className="mark"><Icon name="parcel" size={24} /></span><span>RELAY</span></div>
      <div className="top-actions">{current && <><span className="demo-label"><i />{t('demo')}</span>
        <label className="language"><Icon name="globe" size={17} /><span className="sr-only">{t('language')}</span>
          <select value={local} onChange={(event) => void changeLanguage(event.target.value as Locale)}>
            <option value="en" lang="en">English</option><option value="hi" lang="hi">हिन्दी</option>
            <option value="hinglish" lang="hi-Latn">Hinglish</option><option value="ta" lang="ta">தமிழ்</option>
          </select></label></>}</div>
    </header>
    <main className="workspace">
      {current && <aside className="summary" aria-label={t('summary')}>
        <div className="summary-top"><div className="package-art"><Icon name="parcel" size={47} /></div>
          <h2>{t('summary')}</h2><p className="shipment-tag">•••• {current.shipment}</p></div>
        <div className="summary-status"><h3>{t('status')}</h3>
          <div className={`status-tile ${verified ? 'verified' : ''}`}>
            <Icon name={verified ? 'check' : 'clock'} /><span>{spokenStatus}{protectedOutcome && <small>{protectedOutcome}</small>}</span></div></div>
        <div className="summary-bottom"><Icon name="shield" size={17} /><span>{t('delivery')}</span></div>
      </aside>}
      <section className="chat" aria-labelledby="conversation-title">
        <header className="chat-header">
          <span className="avatar"><Icon name="chat" size={23} /></span>
          <div className="identity"><h1 id="conversation-title">{t('title')}</h1>
            <p>{current ? <>{t('summary')} <b>•••• {current.shipment}</b></> : t('delivery')}</p></div>
          {current && <button ref={preferenceButton} className="icon-button preference-button" aria-label={t('preferences')} title={t('preferences')} onClick={() => dialog.current?.showModal()}><Icon name="sliders" /></button>}
        </header>
        <div id="chat-history" tabIndex={0} className="chat-history" ref={log} aria-label={t('history')}
          onScroll={(event) => { const target = event.currentTarget; nearBottom.current = target.scrollHeight - target.scrollTop - target.clientHeight < 100 }}>
          {dateStamp && <div className="date-separator"><span><Icon name="calendar" size={13} />{dateStamp}</span></div>}
          {loading && !current && <div className="empty" role="status"><Icon name="chat" size={31} /><p>{t('loading')}</p></div>}
          {!loading && !current && <div className="empty"><Icon name="shield" size={33} /><p>{t('empty')}</p><button className="secondary" onClick={() => void refresh()}>{t('refresh')}</button></div>}
          <ol className="transcript" aria-label={t('history')}>{messages.filter((item) => item.id !== proposal?.id).map((message) =>
            <li className={message.direction} key={message.id}><div className="bubble">
              <p>{messageText(local, message)}</p><time dateTime={new Date(message.at).toISOString()}>
                {new Intl.DateTimeFormat(languageTag[local], { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }).format(message.at)}
                {message.direction === 'customer' && <>
                  <Icon name={message.delivery === 'accepted' ? 'check' : 'clock'} size={13} />
                  <span className="sr-only">{t(message.delivery === 'accepted' ? 'receiptAccepted' : message.delivery === 'rejected' ? 'receiptRejected' : 'receiptUnknown')}</span>
                </>}
              </time></div></li>)}</ol>
          {current && (!allowed || pendingProvider || current.owned) && <div className={`system-status ${pendingProvider ? 'processing' : ''}`} role="status"><Icon name={pendingProvider ? 'clock' : 'shield'} size={17} /><span>{spokenStatus}{protectedOutcome && <small>{protectedOutcome}</small>}</span></div>}
          {current?.pinStatus === 'unknown' && !current.owned && current.contact === 'ALLOWED' && <p className="system-status" role="status">{t('pinUnknown')}</p>}
          {panel}
        </div>
        <footer className="chat-footer">
          {problem && current && <div role="alert" className="notice"><span>{problem === 'NETWORK' || problem === 'UNAVAILABLE' ? t('offline') : t('stale')}</span>
            {canRetry ? <button onClick={() => void send(canRetry.input, canRetry.replyTo, canRetry)} disabled={sending}>{t('retry')}</button>
              : <button onClick={() => void refresh()}>{t('refresh')}</button>}</div>}
          {!problem && !sending && pendingId && current && !messages.some(({ id }) => id === pendingId) && <div className="notice" role="status">{t('receiptUnknown')}</div>}
          {allowed && <form className="composer" onSubmit={enter}>
            <label className="sr-only" htmlFor="customer-message">{t('write')}</label>
            <textarea ref={composer} id="customer-message" rows={1} maxLength={1024} value={text} placeholder={t('write')} onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} />
            <button type="submit" className="send-button" aria-label={t('send')} title={t('send')} disabled={!text.trim() || sending}><Icon name="send" size={19} /></button>
          </form>}
          {sending && <span className="sr-only" role="status">{t('submitting')}</span>}
          <div className="sr-only" aria-live="polite">{messages.at(-1)?.direction === 'agent' ? messages.at(-1)?.text : ''}</div>
        </footer>
      </section>
    </main>
    {current && <dialog ref={dialog} className="preferences" aria-labelledby="preferences-title" onClose={() => preferenceButton.current?.focus()}>
      <div className="card-heading"><span className="action-icon"><Icon name="sliders" /></span><h2 id="preferences-title">{t('preferences')}</h2>
        <button className="icon-button panel-close" aria-label={t('close')} onClick={() => dialog.current?.close()}><Icon name="close" size={18} /></button></div>
      <p>{t('consentNote')}</p>
      {current.voice !== 'UNKNOWN' && <p role="status">{t(current.voice === 'SUPPRESSED' ? 'noCalls' : 'callsAllowed')}</p>}
      <div className="preferences-actions">
        {allowed && current.voice === 'UNKNOWN' && <button className="secondary" onClick={() => void send({ kind: 'choice', value: 'allow_voice_call' })}>{choice('allow_voice_call')}</button>}
        {current.voice !== 'SUPPRESSED' && <button className="secondary" onClick={() => void send({ kind: 'choice', value: 'no_calls' })}>{choice('no_calls')}</button>}
        {canChoose && !followOn && <button className="secondary" onClick={() => { dialog.current?.close(); void send({ kind: 'choice', value: 'help' }) }}>{choice('help')}</button>}
        {canChoose && !followOn && <button className="secondary" onClick={() => { dialog.current?.close(); void send({ kind: 'choice', value: 'refuse' }) }}>{choice('refuse')}</button>}
        {current.contact === 'ALLOWED' && <button className="danger" onClick={() => void send({ kind: 'choice', value: 'no_contact' })}><Icon name="stop" size={16} />{choice('no_contact')}</button>}
      </div>
    </dialog>}
  </div>
}
