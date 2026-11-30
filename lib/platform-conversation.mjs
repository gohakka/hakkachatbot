// Every page load starts an independent conversation; IDs stay in memory only.
/** @param {(...args: any[]) => Promise<any>} request */
export async function openPlatformConversation(request) {
  const opened = await request('session', { session_id: null, force_new: true });
  return { sessionId: opened.session_id };
}
export function platformMessageText(content) {
  return (content ?? []).filter(block => block.type === 'text').map(block => block.text ?? '').join('');
}
export function platformUserText(text) { return text.trim(); }
export const isSettled = status => ['completed', 'cancelled', 'interrupted', 'failed'].includes(status);
/** @param {() => Promise<{status:string}>} read @param {{signal?:AbortSignal, attempts?:number, sleep?:(ms:number)=>Promise<void>}} options */
export async function waitForPlatformRequest(read, { signal, attempts = 120, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  for (let i = 0; i < attempts && !signal?.aborted; i++) {
    const request = await read();
    if (isSettled(request.status)) return request;
    if (i + 1 < attempts) await sleep(1000);
  }
  return null;
}
