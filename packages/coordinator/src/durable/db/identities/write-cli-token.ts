/** Sets the one CLI token an identity may use (its MAC), or a revoked mark: every other one stops working. */
export function writeCliToken(sql: SqlStorage, githubId: number, mac: string) {
  sql.exec(
    "INSERT INTO cli_tokens (github_id, mac) VALUES (?, ?) ON CONFLICT (github_id) DO UPDATE SET mac = excluded.mac",
    githubId,
    mac,
  );
}
