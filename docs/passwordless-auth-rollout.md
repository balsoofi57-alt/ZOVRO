# Passwordless authentication rollout

Status: proposed implementation; no production authentication changes.

## User experience
One phone field with US +1 default, Continue, Apple and Google when configured, and passkey sign-in when enrolled. Six-digit SMS code with one-time-code autofill. New accounts complete name and role selection after verification. Provider verification and SMS job-alert consent remain separate.

## Security gates
- Use a dedicated login challenge, never reuse password recovery or authenticated phone verification challenges. Bind challenge to normalized phone and purpose, enforce expiry, atomic single use, attempt and resend limits, and distributed rate limits by phone and IP. Do not log codes or tokens.
- Only map verified phone numbers to existing accounts; require existing credentials or a secure recovery procedure for unverified or conflicting accounts. Do not automatically merge accounts by email.
- Validate Apple and Google tokens server-side (signature, issuer, audience, expiry, nonce); bind stable issuer/subject identifiers. Use state and PKCE where applicable. Explicit authenticated linking for existing accounts.
- Use a maintained WebAuthn library, validate RP ID, origin, challenge and user verification; store public credentials only. Face ID is device-mediated, not a server biometric credential.
- Issue sessions through the existing session mechanism after verification. Rotate sessions and protect refresh credentials; preserve logout and account deletion.
- Keep legacy login available until all enabled alternatives pass tests. Fail closed when provider configuration is missing. Never expose credentials in public source.

## Acceptance gates
Test valid, expired, wrong, replayed and concurrent OTPs; rate limits; duplicate and legacy phone accounts; new customer/provider onboarding; OAuth invalid claims and linking; passkey replay and origin mismatch; logout and revocation; real SMS delivery and signed iOS/Android device tests. Enable methods individually only after staging verification. No production rollout until checks pass.
