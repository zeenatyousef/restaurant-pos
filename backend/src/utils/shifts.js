// Ensure an open shift exists for order attribution; create one with 0 float if none.
export async function getOrCreateOpenShift(client, userId) {
  const { rows } = await client.query(
    "SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1"
  );
  if (rows[0]) return rows[0].id;

  // Use a savepoint so a concurrent open-shift race (23505) does not abort the caller's transaction
  await client.query('SAVEPOINT auto_open_shift');
  try {
    const { rows: created } = await client.query(
      `INSERT INTO shifts (opened_at, opened_by, status, opening_cash)
       VALUES (now(), $1, 'open', 0) RETURNING id`,
      [userId]
    );
    await client.query('RELEASE SAVEPOINT auto_open_shift');
    return created[0].id;
  } catch (err) {
    if (err?.code === '23505') {
      await client.query('ROLLBACK TO SAVEPOINT auto_open_shift');
      await client.query('RELEASE SAVEPOINT auto_open_shift');
      const { rows: winner } = await client.query(
        "SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1"
      );
      if (winner[0]) return winner[0].id;
    }
    throw err;
  }
}
