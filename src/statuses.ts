import * as z from 'zod/v4';
import { db, transaction } from './db.ts';
import { ConflictError, validationError } from './errors.ts';

const name = z.string().trim().min(1).max(50);
const color = z.enum(['gray', 'green', 'amber', 'red', 'blue', 'purple']);

export const StatusInput = z.object({ name, color: color.default('gray') });
export const StatusUpdateInput = z.object({ name, color }).partial();
export const StatusOrderInput = z.object({ ids: z.array(z.number().int()) });

interface Status {
  id: number;
  name: string;
  color: z.infer<typeof color>;
  contact_count: number;
}

function listStatuses() {
  return db.prepare(`
    SELECT s.id, s.name, s.color, (SELECT COUNT(*) FROM contacts c WHERE c.status = s.name) AS contact_count
    FROM contact_statuses s ORDER BY s.position, s.id
  `).all() as unknown as Status[];
}

function sameName(a: string, b: string) {
  return a.toLowerCase() === b.toLowerCase();
}

function assertNameAvailable(newName: string, exceptId?: number) {
  if (listStatuses().some((status) => status.id !== exceptId && sameName(status.name, newName))) {
    throw new ConflictError(`A status named "${newName}" already exists.`);
  }
}

/** Finds the configured spelling of a status, ignoring case. */
export function resolveStatus(value: string) {
  const statuses = listStatuses();
  const match = statuses.find((status) => sameName(status.name, value.trim()));
  if (!match) throw validationError('status', `Unknown status "${value}". Use one of: ${statuses.map((status) => status.name).join(', ')}.`);
  return match.name;
}

/** New contacts get the first status in the list. */
export function defaultStatus() {
  return listStatuses()[0].name;
}

export const statusService = {
  listStatuses,

  createStatus(raw: z.input<typeof StatusInput>) {
    const data = StatusInput.parse(raw);
    return transaction(() => {
      assertNameAvailable(data.name);
      const { lastInsertRowid } = db.prepare(`
        INSERT INTO contact_statuses (name, color, position)
        SELECT ?, ?, COALESCE(MAX(position), -1) + 1 FROM contact_statuses
      `).run(data.name, data.color);
      return listStatuses().find(({ id }) => id === Number(lastInsertRowid));
    });
  },

  /** Renaming a status also updates every contact that uses it. */
  updateStatus(statusId: number, raw: z.input<typeof StatusUpdateInput>) {
    const data = StatusUpdateInput.parse(raw);
    return transaction(() => {
      const current = listStatuses().find(({ id }) => id === statusId);
      if (!current) return null;
      const next = { name: data.name ?? current.name, color: data.color ?? current.color };
      assertNameAvailable(next.name, statusId);
      db.prepare('UPDATE contact_statuses SET name = ?, color = ? WHERE id = ?').run(next.name, next.color, statusId);
      db.prepare('UPDATE contacts SET status = ? WHERE status = ?').run(next.name, current.name);
      return { ...current, ...next };
    });
  },

  reorderStatuses(raw: z.input<typeof StatusOrderInput>) {
    const { ids } = StatusOrderInput.parse(raw);
    return transaction(() => {
      const existing = new Set(listStatuses().map(({ id }) => id));
      if (ids.length !== existing.size || new Set(ids).size !== ids.length || !ids.every((id) => existing.has(id))) {
        throw new ConflictError('The status list has changed. Reload it and try again.');
      }
      const update = db.prepare('UPDATE contact_statuses SET position = ? WHERE id = ?');
      ids.forEach((id, position) => update.run(position, id));
      return listStatuses();
    });
  },

  /** A status that is in use needs a replacement for its contacts. */
  deleteStatus(statusId: number, replacementId?: number) {
    return transaction(() => {
      const statuses = listStatuses();
      const current = statuses.find(({ id }) => id === statusId);
      if (!current) return null;
      if (statuses.length === 1) throw new ConflictError('At least one status is required.');
      const replacement = statuses.find(({ id }) => id === replacementId && id !== statusId);
      if (replacementId !== undefined && !replacement) throw validationError('replacement_id', 'Choose another existing status.');
      if (current.contact_count && !replacement) {
        throw new ConflictError(`"${current.name}" is used by ${current.contact_count} contact(s). Choose a replacement status.`);
      }
      if (replacement) db.prepare('UPDATE contacts SET status = ? WHERE status = ?').run(replacement.name, current.name);
      db.prepare('DELETE FROM contact_statuses WHERE id = ?').run(statusId);
      return listStatuses();
    });
  },
};
