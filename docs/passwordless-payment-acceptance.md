# ZOVRO passwordless sign-in and Face ID at checkout

This branch is local-fixture work only. It does not change the shipped app, authentication, Render, Twilio, Stripe, or Apple Developer settings. The loopback preview refuses non-fixture numbers and never sends an SMS or starts a payment.

## Test sequence
1. On a clean iPhone install, sign in to an existing **test** account with only a verification code. Check that a wrong or expired code is rejected, and that correct verification restores the existing account and role. Do not use administrator or recovery credentials.
2. Open services and reopen the app while the session is valid, without a biometric prompt. Keep existing server expiry/revocation protections. Test deliberate sign-out, expiry, and deleted or disabled accounts separately.
3. In the isolated payment environment, use Apple's native Apple Pay sheet only after choosing Apple Pay and reviewing the actual order and amount. Confirm that iOS requests device authorization, that canceling never marks anything paid, and that the server confirms payment from Stripe. Do not substitute a stand-alone Face ID prompt for Apple Pay or trust a client success event alone. iOS may offer the device passcode as a fallback.
4. Do not charge a real card. Keep TestFlight internal and do not upload a new binary under a previous build's approval.

## External gates
- A working and authorized verification service is required for a real OTP. Twilio's existing expired trial cannot deliver a real code. Do not top up, switch plans, or sign up for another service without an explicit choice.
- Apple Pay requires a confirmed Merchant ID and iOS entitlement, compatible signing, and payment processing configured for an isolated test. The last read-only production config has Stripe configured but Apple Pay off. Do not enable it in production from this branch.
- A loopback browser test proves the code form and a session reload only. It does not prove iOS autofill, SMS delivery, secure native storage, device biometrics, or Apple Pay.
