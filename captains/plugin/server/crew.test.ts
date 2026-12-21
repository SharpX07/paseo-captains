import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { captainsSettings } from "../shared/settings";
import { Crew, type PaseoApi, withNotes } from "./crew";
import { layoutFor } from "./harness";
import { diffFingerprint, type Verdict } from "./inspector";
import { type Captain, State } from "./state";

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

interface Sent {
  agentId: string;
  text: string;
  behavior: string | undefined;
}

// A harness on a temporary root, with a Paseo whose agents only record what they are sent.
function harness(options: { failSend?: boolean } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "captains-crew-"));
  dirs.push(root);
  const layout = layoutFor(root);
  const state = new State(layout.stateFile);
  const crew = new Crew({
    started: async () => ({ layout, state, errors: {} }),
    settings: async () => captainsSettings.schema.parse({ root }),
    notifications: { send: async () => ({}) } as never,
  });
  const sent: Sent[] = [];
  const paseo = {
    agents: {
      ref: (agentId: string) => ({
        send: async (text: string, opts?: { activeTurnBehavior?: string }) => {
          if (options.failSend) throw new Error("daemon down");
          sent.push({ agentId, text, behavior: opts?.activeTurnBehavior });
        },
      }),
    },
  } as unknown as PaseoApi;
  state.insertCaptain({ id: "c1", domain: "web", repo: root });
  state.setCaptainAgent("c1", "agent-c1");
  const captain = state.captain("c1") as Captain;
  return { crew, state, paseo, sent, captain };
}

function verdict(veredicto: "aprobado" | "rechazado"): Verdict {
  return {
    veredicto,
    resumen: "resumen",
    contrato: [],
    hallazgos:
      veredicto === "rechazado" ? [{ severidad: "bloqueante", archivo: "", detalle: "x" }] : [],
    evidencia: [],
    guia: { grupos: [], acoplamientos: [] },
    auditoria: [],
    dependencias: false,
    por: "inspector",
  } as Verdict;
}

async function inspect(veredicto: "aprobado" | "rechazado") {
  const h = harness();
  const ticket = h.state.insertTicket({
    id: "T-1",
    kind: "ticket",
    source: "test",
    title: "Ticket",
    body: "",
    captainId: "c1",
    idempotencyKey: null,
  });
  const inspection = h.state.insertInspection(ticket.id);
  // finish is the step that turns a verdict into what the Capitán and Miguel hear.
  await h.crew.inspector["finish"](h.paseo, inspection, ticket, h.captain, [], verdict(veredicto));
  return h;
}

test("withNotes puts pending notes before the message, oldest first", () => {
  assert.equal(withNotes([], "hola"), "hola");
  assert.equal(
    withNotes(
      [
        { id: 1, text: "uno" },
        { id: 2, text: "dos" },
      ],
      "hola",
    ),
    "[Harness] Notas desde tu último turno:\nuno\ndos\n\nhola",
  );
  assert.equal(
    withNotes([{ id: 1, text: "uno" }], null),
    "[Harness] Notas desde tu último turno:\nuno",
  );
});

test("note does not write to the Capitán; the next tell carries it once", async () => {
  const { crew, paseo, sent, captain } = harness();
  await crew.note(captain, "[Inspector] Aprobado T-1");
  assert.deepEqual(sent, []);

  await crew.tell(paseo, captain, "[Buzón] algo");
  await crew.tell(paseo, captain, "[Buzón] otra cosa");
  assert.deepEqual(sent, [
    {
      agentId: "agent-c1",
      text: "[Harness] Notas desde tu último turno:\n[Inspector] Aprobado T-1\n\n[Buzón] algo",
      behavior: "queue",
    },
    { agentId: "agent-c1", text: "[Buzón] otra cosa", behavior: "queue" },
  ]);
});

test("deliverNotes steers pending notes into the running turn, and does nothing without notes", async () => {
  const { crew, paseo, sent, captain } = harness();
  await crew.deliverNotes(paseo, captain);
  assert.deepEqual(sent, []);

  await crew.note(captain, "[Inspector] Aprobado T-1");
  await crew.deliverNotes(paseo, captain);
  await crew.deliverNotes(paseo, captain);
  assert.deepEqual(sent, [
    {
      agentId: "agent-c1",
      text: "[Harness] Notas desde tu último turno:\n[Inspector] Aprobado T-1",
      behavior: "steer",
    },
  ]);
});

test("a failed delivery keeps the notes for the next one", async () => {
  const { crew, state, paseo, captain } = harness({ failSend: true });
  await crew.note(captain, "nota");
  await assert.rejects(crew.tell(paseo, captain, "aviso"));
  assert.deepEqual(
    state.takeCaptainNotes("c1").map((note) => note.text),
    ["nota"],
  );
});

test("an approval leaves a note and does not wake the Capitán", async () => {
  const { sent, state } = await inspect("aprobado");
  assert.deepEqual(sent, []);
  const notes = state.takeCaptainNotes("c1");
  assert.equal(notes.length, 1);
  assert.match(notes[0].text, /^\[Inspector\] Aprobado T-1 \(ronda 1\)/);
  assert.equal(state.pendingAsk("T-1", "merge")?.kind, "merge");
});

test("a rejection wakes the Capitán as before", async () => {
  const { sent, state } = await inspect("rechazado");
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /^\[Inspector\] Rechazado T-1 \(ronda 1\)/);
  assert.equal(sent[0].behavior, "queue");
  assert.deepEqual(state.takeCaptainNotes("c1"), []);
});

const DIFF = `diff --git a/src/a.ts b/src/a.ts
index 1111111..2222222 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -10,6 +10,7 @@ export function a() {
   const x = 1;
-  return x;
+  const y = 2;
+  return x + y;
 }
`;

test("diffFingerprint ignores what a rebase moves: blob ids and hunk positions", () => {
  const rebased = DIFF.replace("index 1111111..2222222", "index 3333333..4444444").replace(
    "@@ -10,6 +10,7 @@",
    "@@ -42,6 +42,7 @@",
  );
  assert.equal(diffFingerprint([DIFF]), diffFingerprint([rebased]));
});

test("diffFingerprint changes with a changed line or another PR", () => {
  const edited = DIFF.replace("const y = 2;", "const y = 3;");
  assert.notEqual(diffFingerprint([DIFF]), diffFingerprint([edited]));
  assert.notEqual(diffFingerprint([DIFF]), diffFingerprint([DIFF, DIFF]));
});

async function approvedRound(diffs: string[]) {
  const h = harness();
  const ticket = h.state.insertTicket({
    id: "T-2",
    kind: "ticket",
    source: "test",
    title: "Ticket",
    body: "",
    captainId: "c1",
    idempotencyKey: null,
  });
  const inspection = h.state.insertInspection(ticket.id);
  h.state.updateInspection(inspection.id, {
    status: "aprobado",
    heads: ["old-head"],
    diffHash: diffFingerprint(diffs),
  });
  return { ...h, ticket };
}

test("a new head with the same diff keeps the approval, now for the new head", async () => {
  const { crew, state, ticket } = await approvedRound([DIFF]);
  const rebased = DIFF.replace("@@ -10,6 +10,7 @@", "@@ -42,6 +42,7 @@");
  assert.equal(
    await crew.inspector.approvalSurvives(ticket, ["new-head"], async () => [rebased]),
    true,
  );
  assert.deepEqual(await crew.inspector.approvedHeads("T-2"), ["new-head"]);
  assert.equal(state.latestInspection("T-2")?.round, 1);
});

test("a new head with another diff loses the approval", async () => {
  const { crew, ticket } = await approvedRound([DIFF]);
  const edited = DIFF.replace("const y = 2;", "const y = 3;");
  assert.equal(
    await crew.inspector.approvalSurvives(ticket, ["new-head"], async () => [edited]),
    false,
  );
  assert.deepEqual(await crew.inspector.approvedHeads("T-2"), ["old-head"]);
});

test("a round approved before diffs were fingerprinted needs a new round", async () => {
  const { crew, state, ticket } = await approvedRound([DIFF]);
  const legacy = state.insertInspection(ticket.id);
  state.updateInspection(legacy.id, { status: "aprobado", heads: ["old-head"] });
  assert.equal(
    await crew.inspector.approvalSurvives(ticket, ["new-head"], async () => [DIFF]),
    false,
  );
});
