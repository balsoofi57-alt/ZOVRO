# Face ID and wallet acceptance criteria

- First sign-in: email or phone, Apple or Google when configured; never show nonfunctional OAuth buttons as active.
- Prefer native Face ID on supported opted-in devices, Android strong biometrics where available. Keep password recovery available. Never store raw passwords or biometric data.
- Keep valid active sessions without repeated prompts; preserve existing secure storage and session expiry. Do not silently bypass existing locked-session policy.
- Use Stripe Apple Pay / Google Pay for wallet confirmation. OS controls authentication and may allow device credentials; do not claim biometric-only wallet authorization.
- Cancellation must not mark a request paid. Verify payment status on the server using authenticated Stripe events; prevent duplicate charges and test retries.
- Test email login, recovery, OAuth callbacks, biometric cancellation, logout, expired sessions, wallet cancellation and successful test-mode payments on physical iOS and Android devices.
- No production rollout until device tests and merchant configuration are verified.
