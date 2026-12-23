// A process that ends runs as `helper-runner.mjs` does: the helper let go, then the end written.
const { release, runDir, writeStatus } = await import(process.argv[2]);
process.on("message", ({ root, key, run }) => {
  let error;
  try { release(root, key, run); } catch (thrown) { error = String(thrown.code); }
  writeStatus(runDir(root, run), { state: "done", pid: null });
  process.send({ error });
});
