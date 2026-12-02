import { engine } from './microsoft-oauth';
import { signInFlow } from './oauth-flow';

// A person's sign-in at Microsoft that connects a Microsoft 365 mailbox, or signs one in again (oauth-flow.ts).
const { startSignIn, signInStatus, goToProvider: goToMicrosoft, finishSignIn } = signInFlow(engine);

export { startSignIn, signInStatus, goToMicrosoft, finishSignIn };
