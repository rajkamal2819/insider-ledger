// Entry point for the offline verifier (tools/verify.html): the same checks, no app, no network.
import { mountVerifier } from './verifyUi';

mountVerifier(document.getElementById('app') as HTMLElement);
