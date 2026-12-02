import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

// Upgrade step 36: team tasks. No existing row changes meaning.
// - calendar_events and calendar_event_subtasks: the person an item is given
//   to and who gave it; both are emptied when that person is deleted.
// - calendar_event_subtasks: a point in progress, and its due day.
// - todo_status is varchar(20) already: 'in_progress' needs no change.
// DDL commits on its own: an ALTER is skipped when an interrupted run already made it.

type Executor = Pick<PoolConnection, 'execute'>;

// Each existing table changes in one ALTER, so a large table is copied once.
const ALTERS: readonly [string, string][] = [
  ['calendar_events', `ALTER TABLE calendar_events ADD COLUMN assignee_id CHAR(36) NULL, ADD COLUMN assigned_by CHAR(36) NULL,
    ADD KEY idx_calendar_events_assignee (assignee_id),
    ADD CONSTRAINT fk_calendar_events_assignee FOREIGN KEY (assignee_id) REFERENCES users (id) ON DELETE SET NULL,
    ADD CONSTRAINT fk_calendar_events_assigned_by FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE SET NULL`],
  ['calendar_event_subtasks', `ALTER TABLE calendar_event_subtasks ADD COLUMN assignee_id CHAR(36) NULL, ADD COLUMN assigned_by CHAR(36) NULL,
    ADD COLUMN in_progress TINYINT(1) NOT NULL DEFAULT 0, ADD COLUMN due_date DATE NULL,
    ADD KEY idx_calendar_event_subtasks_assignee (assignee_id),
    ADD CONSTRAINT fk_calendar_event_subtasks_assignee FOREIGN KEY (assignee_id) REFERENCES users (id) ON DELETE SET NULL,
    ADD CONSTRAINT fk_calendar_event_subtasks_assigned_by FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE SET NULL`],
];

async function hasColumn(connection: Executor, table: string, column: string) {
  const [present] = await connection.execute<RowDataPacket[]>(`SHOW COLUMNS FROM \`${table}\` WHERE Field = ?`, [column]);
  return present.length > 0;
}

async function addTeamTasks(connection: Executor) {
  for (const [table, alter] of ALTERS) if (!await hasColumn(connection, table, 'assignee_id')) await connection.execute(alter);
}

async function verifyTeamTasks(connection: Executor) {
  for (const [table] of ALTERS) if (!await hasColumn(connection, table, 'assignee_id')) throw new Error(`${table} is not changed for team tasks`);
  if (!await hasColumn(connection, 'calendar_event_subtasks', 'due_date')) throw new Error('calendar_event_subtasks.due_date is missing');
}

export { addTeamTasks, verifyTeamTasks };
