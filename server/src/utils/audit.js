import { redactObject } from './redactor.js';

export async function recordAudit(
  db,
  { actorUserId = null, actorRole = 'SYSTEM', action, resourceType, resourceId, metadata = {} }
) {
  await db.run(
    `
    INSERT INTO audit_records (actor_user_id, actor_role, action, resource_type, resource_id, metadata_redacted_json)
    VALUES (?, ?, ?, ?, ?, ?)
    `,
    [
      actorUserId ?? null,
      actorRole,
      action,
      resourceType,
      String(resourceId),
      JSON.stringify(redactObject(metadata))
    ]
  );
}

export async function recordSessionEvent(db, { sessionId, actorUserId = null, eventType, payload = {} }) {
  await db.run(
    `
    INSERT INTO session_events (session_id, actor_user_id, event_type, payload_json)
    VALUES (?, ?, ?, ?)
    `,
    [sessionId, actorUserId ?? null, eventType, JSON.stringify(redactObject(payload))]
  );
}
