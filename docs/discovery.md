# RELAY pilot discovery

## Client problem

The registered brief describes about 2,000 D2C brands served by Dellivery. The client brief reports that about 18% of cash-on-delivery (COD) shipments fail on the first attempt. A failed attempt creates a non-delivery report (NDR) in the transport management system (TMS). The 40-person Gurugram desk calls from a spreadsheet, reaches about 35% of customers, and often reaches them after the courier has marked the parcel for return. Each return-to-origin (RTO) costs the brand ₹150–200 in two-way freight. Delays take away opportunities to correct a slot or address before the next run.

## Users

- **Customer** needs timely contact in a supported language, a way to correct the delivery, a clear confirmation, and an effective opt-out.
- **Desk agent** needs the conversation, shipment state, and a safe way to take ownership of ambiguous or unresolved cases.
- **Operations manager** needs verified outcomes, time-to-resolution and cost measures, and evidence of duplicates or policy failures.
- **Brand or merchant** needs fewer avoidable returns, bounded recovery cost, and consistent handling of promises and consent.
- **Courier** needs one authoritative next action in the existing courier workflow.

## Proposed workflow

Ingest open NDRs from the sandbox and open a reason-specific web chat. The customer can respond in English, Hindi, Hinglish, or Tamil. Convert the response into typed candidates, then apply deterministic policy to validate the action and its fields. Show the exact proposal and require scoped confirmation. Persist a stable command identity, execute the authorized TMS mutation, and independently verify the resulting shipment state. Give operators a timeline showing confirmation, execution, and verification. The TMS remains authoritative for shipment status and the courier's next action.

The desk handles ambiguity, refusal that needs clarification, unresolved writes, and abuse. After one reminder for a non-responder, hand off to the desk. An explicit no-contact directive stops automated outreach and is distinct from rejecting the parcel. Human takeover prevents further automated contact while any already-authorized uncertain write is reconciled.

## Scope

The pilot covers real sandbox NDR ingestion, multilingual customer web chat, re-attempt scheduling, address and landmark correction, PIN validation and serviceability, COD-to-prepaid using the official TMS link, explicit parcel refusal, contact opt-out, desk escalation and takeover, verified write-back, and operations evidence. Per-brand configuration and native-script enhancements are extensions. Consent-gated in-app voice depends on organizer eligibility and an operator-approved workflow.

Outside the pilot are payment collection, refunds or discounts, free-delivery offers, courier GPS, WhatsApp Business onboarding, paid PSTN, delivery prediction, enterprise-scale availability guarantees, and automated real-customer contact during development.

## Pilot measurement

The client seeks to reach NDR customers in their language within 30 minutes of failure. Measure both contact initiation within 30 minutes and actual response. Over four weeks the client targets pilot-brand RTO below 24% from 31%, re-attempt success above 70%, and median resolution under two hours. The kickoff requests an explanation if cost per rescued shipment exceeds ₹10. These are objectives for the pilot. Phase 01B contains no measured RELAY outcomes.

- **Contact initiated** means the first message was sent on a permitted channel. **Responded** means a customer turn was received.
- **Resolved** means a verified terminal action or an explicit policy closure, reported by category. Report time from NDR to resolution and show the unresolved cohort separately.
- **Recovery action verified** means an independent TMS read confirms the intended eligible action. **Delivery rescued** requires downstream evidence of delivery in the intervention cohort.

Re-attempt success requires completed retry outcomes, and RTO rate requires actual returns and an eligible shipment denominator. Separate measured cost per delivered rescue from cost per verified recovery action when delivery outcomes are unavailable.

## Risk and rollout

Start with a small consented cohort and compare with a matched baseline. Review outcomes and language-specific failures daily with the desk. Gate expansion on safe confirmation, suppression, and takeover under concurrency. Use a durable command identity to prevent duplicate appointments and reconcile ambiguous responses before reporting success. Handle rate limits and downtime with bounded retries and a visible pending state. Minimize sensitive data and mask it before external AI calls. Confirm with the organizer whether outbound web voice qualifies, and agree with operations on delivery-outcome access, attribution, and retention before assessing impact.
