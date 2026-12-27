// The German articles as one chunk, asked for when Help is first needed.
export default import.meta.glob<string>('./content/de/*.md', { query: '?raw', import: 'default', eager: true });
