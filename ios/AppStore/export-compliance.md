# Export compliance

The answer for App Store Connect's export compliance questions, and what it
rests on. Confirm it against Apple's questions of the day before the first
submission; it is not legal advice.

## What the app uses

- **HTTPS** to the person's own server, through Apple's networking
  (`URLSession`, WKWebView). The app adds no TLS or cipher code of its own.
- **Face ID, Touch ID and the passcode** through Apple's LocalAuthentication.
- **A SHA-256 hash** (Apple's CryptoKit) to name whose contacts a card belongs
  to. It encrypts nothing.
- **Chat's end-to-end encryption** (MLS with a post-quantum key exchange
  beside the classical one, [docs/CHAT.md](../../docs/CHAT.md)) runs in the
  web pages that the person's own server sends, in the web view, not in the
  app's code. It uses standard, published algorithms.

## Answers

1. **Does your app use encryption?** Yes.
2. **Does it qualify for an exemption** (encryption limited to
   authentication, HTTPS through the operating system, and the like)? The
   app's own code does. Chat's encryption in the server's pages goes beyond
   that, so answer that the app uses **standard encryption algorithms**
   (accepted by international standards bodies such as the IETF), not
   proprietary ones, in a mass-market product.
3. **Is it available in France?** Apple then asks for France's declaration
   for standard encryption, or for the app to leave France out.

Set `ITSAppUsesNonExemptEncryption` in the Info.plist of the App Store build
to match the answer, so App Store Connect does not ask at every upload.
Nothing in the Sideloadly files needs it.
