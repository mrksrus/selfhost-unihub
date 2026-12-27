/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

/** Help's pictures by language and name: size in file pixels and the looks that have a file (scripts/help-pictures.mts). */
declare const __HELP_PICTURES__: Record<string, Record<string, { w: number; h: number; looks: string[] }>>;
