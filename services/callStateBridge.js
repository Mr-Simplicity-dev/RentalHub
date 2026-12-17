const { text } = require("./propertyProtectionPolicy");
const FIELDS = [
  "id",
  "caller",
  "receiver",
  "participants",
  "hostUserId",
  "disputeId",
  "protectionPropertyId",
  "propertyId",
  "propertyTitle",
  "callType",
  "status",
  "isSupport",
  "supportTier",
  "createdAt",
  "acceptedAt",
  "answeredAt",
  "endedAt",
  "durationSeconds",
  "callerDeviceId",
  "receiverDeviceId",
  "answeredByDeviceId",
  "answeredBySocketId",
];
const serialize = (call) =>
  Object.fromEntries(
    FIELDS.filter((k) => call[k] !== undefined).map((k) => [k, call[k]]),
  );
function createBridge({
  db,
  onUpdate = () => {},
  emit = () => {},
  logger = { error() {} },
}) {
  let client,
    connecting = false,
    stopped = false;
  const load = async (id) => {
    if (!/^[0-9a-f-]{36}$/i.test(id || "")) return null;
    const row = (
      await db.query(
        "SELECT room_state,status FROM call_sessions WHERE id=$1",
        [id],
      )
    ).rows[0];
    return row?.room_state ? { ...row.room_state, status: row.status } : null;
  };
  const save = async (call) => {
    await db.query(`UPDATE call_sessions SET room_state=CASE WHEN room_state ? 'conference'
      THEN $2::jsonb || jsonb_build_object('conference',room_state->'conference') ELSE $2::jsonb END WHERE id=$1`, [
      call.id,
      JSON.stringify(serialize(call)),
    ]);
    await db.query("SELECT pg_notify('rentalhub_call_state',$1)", [call.id]);
  };
  const start = async () => {
    if (stopped || connecting || client) return;
    connecting = true;
    try {
      const c = await db.connect();
      if (typeof c.on !== "function") {
        c.release();
        return;
      }
      client = c;
      c.on("notification", (n) => {
        if (n.channel === "rentalhub_unread_activity") {
          const userId = Number(n.payload);
          if (Number.isSafeInteger(userId) && userId > 0) emit(userId, "unread:changed", {});
          return;
        }
        if (n.channel === "rentalhub_call_alert") {
          try {
            const { callerId, callId } = JSON.parse(n.payload);
            if (callerId && /^[0-9a-f-]{36}$/i.test(callId || "")) {
              emit(callerId, "call:alert-presented", { callId, receiverAlerted: true });
            }
          } catch {}
          return;
        }
        if (n.channel === "rentalhub_call_state")
          load(n.payload)
            .then((s) => {
              if (s) onUpdate(s);
            })
            .catch((e) =>
              logger.error("Call state refresh failed", { code: e.code }),
            );
      });
      const reconnect = () => {
        if (client === c) client = null;
        try {
          c.release(true);
        } catch {}
        if (!stopped) setTimeout(start, 2000).unref?.();
      };
      c.once("error", reconnect);
      c.once("end", reconnect);
      await c.query("LISTEN rentalhub_call_state");
      await c.query("LISTEN rentalhub_call_alert");
      await c.query("LISTEN rentalhub_unread_activity");
    } catch (e) {
      logger.error("Call state listener will retry", { code: e.code });
      if (client) {
        try {
          client.release(true);
        } catch {}
        client = null;
      }
      if (!stopped) setTimeout(start, 2000).unref?.();
    } finally {
      connecting = false;
    }
  };
  const stop = async () => {
    stopped = true;
    if (client) {
      const c = client;
      client = null;
      try {
        await c.query("UNLISTEN rentalhub_call_state");
        await c.query("UNLISTEN rentalhub_call_alert");
        await c.query("UNLISTEN rentalhub_unread_activity");
      } finally {
        c.release();
      }
    }
  };
  const endCaseCalls = async (caseId, userId) => {
    const rows = (
      await db.query(
        "SELECT id,room_state FROM call_sessions WHERE dispute_id=$1 AND status IN ('ringing','accepted')",
        [caseId],
      )
    ).rows;
    for (const row of rows) {
      const state = row.room_state;
      if (!state) continue;
      const participants = [
        state.caller?.id,
        state.receiver?.id,
        ...(state.participants || []).map((p) => p.id),
      ];
      if (userId && !participants.map(Number).includes(Number(userId)))
        continue;
      const ended = { ...state, status: "ended" };
      void require("./callSoundService").notifyStopped(ended).catch(() => {});
      await db.query(
        "UPDATE call_sessions SET status='ended',ended_at=NOW(),room_state=$2 WHERE id=$1",
        [row.id, JSON.stringify(ended)],
      );
      await db.query("SELECT pg_notify('rentalhub_call_state',$1)", [row.id]);
      for (const id of new Set(participants.filter(Boolean)))
        emit(id, "call:ended", {
          callId: row.id,
          status: "ended",
          disputeId: caseId,
          reason: "Case meeting authority changed",
        });
    }
  };
  return { load, save, start, stop, endCaseCalls };
}
let current;
const getBridge = () =>
  current ||
  (current = createBridge({
    db: require("../config/middleware/database"),
    emit: require("../config/utils/realtimeEmitter").emitToUser,
    logger: require("../config/utils/logger"),
  }));
module.exports = {
  FIELDS,
  serialize,
  createBridge,
  configure: (options) => {
    current = createBridge(options);
    return current;
  },
  getBridge,
  endCaseCalls: (...args) => getBridge().endCaseCalls(...args),
};
