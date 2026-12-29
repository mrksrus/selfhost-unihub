// web-push is an ES module, whose exports cannot be replaced. A test that catches
// what is sent requires this copy instead: the app's require('web-push') gets it too.
const file = require.resolve('web-push');
const webPush = { ...(require('web-push') as typeof import('web-push')) };
require.cache[file]!.exports = webPush;
module.exports = webPush;
