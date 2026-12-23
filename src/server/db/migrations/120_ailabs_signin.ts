// AI Labs single sign-in (lib/ailabs.ts): its sessions and the sign-in log.
export const sql = /* sql */ `
CREATE TABLE ailabs_sessions (
  sid text PRIMARY KEY,
  email text NOT NULL,
  until double precision NOT NULL,
  checked_at double precision NOT NULL,
  fail_since double precision
);
CREATE TABLE signin_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  email text NOT NULL,
  action text NOT NULL
);
CREATE INDEX signin_log_at ON signin_log (at);
`;
