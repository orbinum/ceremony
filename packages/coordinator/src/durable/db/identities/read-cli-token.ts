/**
 * The MAC of the one CLI token an identity may use now, a revoked mark once it signed out, or null for
 * an identity that minted none since tokens were tracked (its older tokens stay valid until they
 * expire).
 */
export function readCliToken(sql: SqlStorage, githubId: number): string | null {
  const row = sql
    .exec<{ mac: string }>("SELECT mac FROM cli_tokens WHERE github_id = ?", githubId)
    .toArray()[0];
  return row?.mac ?? null;
}
