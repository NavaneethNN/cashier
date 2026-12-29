/** The database tests create, fill and drop databases: refuses any server that isn't on this computer. */
export function assertLocal(url) {
  const { hostname, search } = new URL(url);
  // A `host` parameter would override the address.
  if (!["localhost", "127.0.0.1", "[::1]"].includes(hostname) || search)
    throw new Error(`Database tests only run on a local PostgreSQL server, not on ${hostname}${search && " with parameters in its address"}.`);
}

/** The same server's address, for another of its databases. */
export function onServer(url, database) {
  const other = new URL(url);
  other.pathname = `/${database}`;
  return other.href;
}
