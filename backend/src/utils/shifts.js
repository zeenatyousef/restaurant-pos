// Ensure an open shift exists for order attribution; create one with 0 float if none.
export async function getOrCreateOpenShift(client, userId) {
  const { rows } = await client.query(
    "SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1"
  );
  if (rows[0]) return rows[0].id;
  const { rows: created } = await client.query(
    `INSERT INTO shifts (opened_at, opened_by, status, opening_cash)
     VALUES (now(), $1, 'open', 0) RETURNING id`,
    [userId]
  );
  return created[0].id;
}
