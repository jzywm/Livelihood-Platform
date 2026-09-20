# ACC Service Specification

## Purpose

Defines the service-level behavior of the ACC account service: real-name registration via third-party relay, a pure-ledger wallet with evidence hash chains, receipt-account binding, one-time captcha verification, regulator reconciliation, and account closure — per `services/acc/docs/openapi.yaml` v1.1.0 and `services/acc/docs/er.md` v1.1.

## ADDED Requirements

### Requirement: Real-name registration through third-party relay only

The system SHALL create platform accounts only through WeChat/Alipay real-name relay. Registration requests SHALL NOT contain identity document numbers; they arrive only via the third-party callback. When the relay is unavailable, registration and related flows SHALL be suspended with an explicit message (4001) and the system MUST NOT accept any manual document verification fallback (R-02).

#### Scenario: Registration initiates relay flow
- **WHEN** a user submits a registration with mobile, role and an optional captcha token
- **THEN** the system returns a business id (rz_ prefix), an authorization URL and real-name status REALNAMING

#### Scenario: Relay unavailable suspends the flow
- **WHEN** the WeChat/Alipay real-name relay is unavailable
- **THEN** the system suspends registration and related flows with an explicit message (4001) and never falls back to manual verification

#### Scenario: Callback with invalid signature is rejected
- **WHEN** a callback arrives with an invalid or tampered signature
- **THEN** the system rejects it without changing any state and records an audit trail

#### Scenario: Duplicate open_id returns the original account
- **WHEN** a callback repeats an already-real-named open_id
- **THEN** the system idempotently returns the original account and creates no duplicate account or record

#### Scenario: Callback replay is idempotent
- **WHEN** the same callback (same bizId and payload) is delivered again
- **THEN** the system accepts it idempotently without duplicating records or state transitions

### Requirement: Real-name status machine

The system SHALL maintain real-name status as UNREALNAMED → REALNAMING → REALNAMED / SUSPENDED. Illegal transitions SHALL be rejected with 3007. The status SHALL be pollable by business id without login, returning desensitized name and id number.

#### Scenario: Status progresses through legal transitions
- **WHEN** a callback confirms the relay passed after registration was initiated
- **THEN** the status moves REALNAMING → REALNAMED and the account is created

#### Scenario: Illegal transition is rejected
- **WHEN** a transition outside the state machine is attempted (e.g., REALNAMED → REALNAMING, or SUSPENDED directly to REALNAMED)
- **THEN** the system rejects it with 3007 and leaves the status unchanged

### Requirement: Pure-ledger wallet flows with evidence hash chain

Every fund operation SHALL produce a wallet flow containing channel transaction number, timestamp, and a SHA-256 evidence hash chained per account (R-04). Flows SHALL be append-only: neither the application nor the database layer may update or delete them. The system SHALL NOT hold any fund balance; wallet totals are aggregations over flows (R-01). Flows SHALL be sharded by month using account_id + created_at, routed by the business field created_at.

#### Scenario: Flow records channel number and hash
- **WHEN** a fund operation occurs (e.g., a disbursement completes)
- **THEN** the system records a flow with channel transaction number, UTC timestamp, and hash computed as SHA-256(previous chain hash + row data + timestamp)

#### Scenario: Tampering is detectable
- **WHEN** any recorded flow field (amount, type, or hash) is tampered with
- **THEN** chain verification detects the break at the affected position

#### Scenario: No balance is held anywhere
- **WHEN** any wallet query or database inspection occurs
- **THEN** no balance field exists; the summary endpoint returns aggregated totals only

#### Scenario: Cross-month query routes across tables
- **WHEN** a user queries flows with from/to spanning several months
- **THEN** the system queries each covered monthly table, merges and sorts results, with no duplicate or missing rows across pages

#### Scenario: Query without dates covers the last 12 hot months
- **WHEN** a user queries flows without a date range
- **THEN** the system queries the last 12 monthly hot tables (inclusive of the current month)

### Requirement: Owner-only flow access

A user SHALL query only their own wallet flows. Any attempt to read another account's flows SHALL be denied with 2002 (horizontal privilege check).

#### Scenario: Unauthorized flow query is blocked
- **WHEN** a user queries another account's ledger flows
- **THEN** the system denies the request with 2002

### Requirement: Receipt account binding lifecycle

Binding a receipt account SHALL verify real-name consistency (mismatch → 3002) and channel verification (failure/timeout → 4002, retryable). A repeat binding of the same account and channel SHALL idempotently return the original binding by reusing the row. Unbinding SHALL mark UNBOUND without deleting the row; rebinding SHALL reuse the same row. A repeated Idempotency-Key SHALL return the first result (3008).

#### Scenario: Rebind returns original binding
- **WHEN** an account binds the same channel again after being bound
- **THEN** the system returns the original bindingId and reuses the existing row

#### Scenario: Unbind then rebind reuses the row
- **WHEN** a binding is unbound and later rebound for the same account and channel
- **THEN** the row status returns to BOUND instead of creating a new row

#### Scenario: Real-name mismatch rejects binding
- **WHEN** the payee name does not match the account's real name
- **THEN** the system rejects the binding with 3002

### Requirement: One-time captcha challenge

Captcha challenges SHALL keep the correct answer server-side only, never in the response. Verification SHALL consume the challenge exactly once; challenges and verify tokens SHALL expire after 5 minutes. Excessive attempts SHALL be rate limited with 429.

#### Scenario: Challenge hides the answer
- **WHEN** a captcha challenge is issued (SLIDER by default, IMAGE on degradation)
- **THEN** the response contains captchaId, type and expireAt but never the answer

#### Scenario: Challenge is consumed exactly once
- **WHEN** the same challenge is verified twice
- **THEN** the first verification with the correct answer succeeds and the second fails, even with the correct answer

### Requirement: Regulator reconciliation and fund audit

A regulator SHALL trigger reconciliation over a date range, comparing platform flows with channel statements asynchronously. Zero difference SHALL complete the task as DONE; any difference SHALL mark DIFF and raise an alert (3009). A repeated Idempotency-Key SHALL return the original task. The audit view SHALL be restricted to the regulator role with secondary authentication (otherwise 403).

#### Scenario: Reconciliation with no difference completes
- **WHEN** reconciliation over a range finds platform flows matching the channel statement
- **THEN** the task ends DONE with diffCount 0

#### Scenario: Reconciliation with difference alerts
- **WHEN** reconciliation finds any mismatch
- **THEN** the task ends DIFF with diffCount above zero and raises the 3009 alert

#### Scenario: Non-regulator access is forbidden
- **WHEN** a non-regulator role accesses the audit view or triggers reconciliation
- **THEN** the system denies the request with 403

### Requirement: Account closure leaves a trail

Closing an account SHALL be a soft close: closed_at and close_reason are recorded and no row is physically deleted. A closed account SHALL no longer pass authentication.

#### Scenario: Closure records a trail
- **WHEN** a user closes their account
- **THEN** the system records closed_at and close_reason and keeps the account row

#### Scenario: Closed account is denied access
- **WHEN** a closed account attempts to authenticate
- **THEN** the system denies access

### Requirement: Encrypted storage and desensitized output

L1 sensitive fields (mobile, real name, id number, payee account and payee name) SHALL be stored encrypted (AES-256-GCM) and every API output SHALL be desensitized (e.g., 138****8000, 张*三, 1301**********1234).

#### Scenario: Sensitive fields are stored encrypted
- **WHEN** a database inspection occurs
- **THEN** mobile, real name, id number, payee account and payee name exist only as ciphertext

#### Scenario: Outputs are desensitized
- **WHEN** any API returns account, binding or flow data
- **THEN** no plaintext sensitive field appears; outputs use masks such as 138****8000 and 1301**********1234
