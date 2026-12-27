// The English articles as one chunk, asked for when Help is first needed.
export default import.meta.glob<string>('./content/en/*.md', { query: '?raw', import: 'default', eager: true });
