'use strict';

// Build the minimum wire-format input independently of any provider or UI.
function prices() {
  return [{
    id: 'input', league: 'L', sport: 'S', title: 'A vs B',
    start: new Date(Date.now() + 3600000).toISOString(),
    outcomes: ['A', 'B'], odds: { T: [2, 1.8] }
  }];
}

// Construct an authenticated legacy frame to test inbound validation even
// when the current sender refuses to emit that kind of message.
async function frame(key, events, kind) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = JSON.stringify({ events, kind, updatedAt: Date.now() });
  const cipher = await crypto.subtle.encrypt({
    name: 'AES-GCM', additionalData: Buffer.from('Moonshot/rooms/v1/odds'), iv
  }, key, Buffer.from(body));
  return 'M1.' + Buffer.concat([iv, Buffer.from(cipher)]).toString('base64');
}
module.exports = { prices, frame };
