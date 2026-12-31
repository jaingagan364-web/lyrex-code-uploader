import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const receptionist = readFileSync(
  new URL("../src/routes/receptionist.tsx", import.meta.url),
  "utf8",
);

test("a second browser call cannot start while a Vapi client is still attached", () => {
  assert.ok(receptionist.includes("if (\n      vapiRef.current ||"));
  assert.ok(receptionist.includes('phase === "ending"'));
});

test("ending a Vapi call awaits stop and completes locally if call-end is not emitted", () => {
  assert.ok(receptionist.includes("async function endCall()"));
  assert.ok(receptionist.includes("await client.stop()"));
  assert.ok(receptionist.includes("if (vapiRef.current === client)"));
  assert.ok(receptionist.includes('setMessage("The voice session has ended.")'));
});

test("a failed stop keeps the provider session reference and navigation lock for retry", () => {
  assert.ok(receptionist.includes("} catch {\n      // Keep the client reference and navigation lock."));
  assert.ok(receptionist.includes('setPhase("error")'));
  assert.ok(receptionist.includes("We could not confirm the voice session ended."));
  assert.ok(receptionist.includes('(phase === "error" && vapiRef.current !== null)'));
  assert.ok(receptionist.includes("Retry ending session"));
  assert.ok(receptionist.includes("navigationDisabled={isBusy || isInCall}"));
});

test("mute controls are not offered after a stop failure", () => {
  assert.ok(receptionist.includes('{phase === "in-call" && ('));
  assert.ok(receptionist.includes("onClick={toggleMute}"));
});

test("Vapi error events confirm stop before clearing the active client", () => {
  const errorStart = receptionist.indexOf('client.on("error", (event) => {');
  const errorEnd = receptionist.indexOf('      setPhase("connecting")', errorStart);
  assert.ok(errorStart >= 0 && errorEnd > errorStart);
  const handler = receptionist.slice(errorStart, errorEnd);
  assert.ok(handler.includes("await client.stop()"));
  assert.ok(handler.includes("if (vapiRef.current === client)"));
  assert.ok(handler.includes("vapiRef.current = null"));
  assert.ok(handler.indexOf("await client.stop()") < handler.indexOf("vapiRef.current = null"));
  assert.ok(handler.includes("stopRequestedByError"));
  assert.ok(handler.includes("could not confirm it ended"));
  assert.ok(handler.includes("retry ending the session"));
});

test("call-end releases only a reservation that was never activated", () => {
  const callEndStart = receptionist.indexOf('client.on("call-end", () => {');
  const callEndEnd = receptionist.indexOf('client.on("message"', callEndStart);
  assert.ok(callEndStart >= 0 && callEndEnd > callEndStart);
  const handler = receptionist.slice(callEndStart, callEndEnd);
  assert.ok(handler.includes("void releaseUnusedReservation()"));
  const releaseStart = receptionist.indexOf("const releaseUnusedReservation = async () =>");
  const releaseEnd = receptionist.indexOf("};", releaseStart);
  assert.ok(releaseStart >= 0 && releaseEnd > releaseStart);
  assert.ok(receptionist.slice(releaseStart, releaseEnd).includes("callHasStarted"));
  assert.ok(receptionist.includes('client.on("call-start", () => {\n        callHasStarted = true;'));
});
