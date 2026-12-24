// SDK notifications and explicit restore/sign-in results can arrive in either
// order. A newer observation wins; session tracking always precedes UI readiness.
export function createSessionPublication<User, Session>(
  observe: (session: Session | null) => void,
  publish: (user: User | null) => void,
) {
  let revision = 0;
  function apply(user: User | null, session: Session | null) {
    revision++;
    observe(user ? session : null);
    publish(user);
  }
  return {
    event: apply,
    beginRead() {
      const atStart = ++revision; // A newer explicit operation supersedes older reads, too.
      return (user: User | null, session: Session | null) => {
        if (revision !== atStart) return false;
        apply(user, session);
        return true;
      };
    },
  };
}
