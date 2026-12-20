// Apart from data-inventory.ts, so the module manifests the client reads never reach its database imports.
/** What a row's data is: UniHub's own, kept by a mail account's mode, a provider's copy, the organisation's, configuration, this installation's state, or end-to-end ciphertext. */
export type DataClass = 'local' | 'local-by-policy' | 'mirror' | 'org' | 'config' | 'installation' | 'ciphertext';
