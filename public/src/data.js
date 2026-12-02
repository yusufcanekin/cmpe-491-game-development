// Shared data access for the local server and the GitHub Pages export.
const root = new URL('../', import.meta.url);
async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Veri yüklenemedi (${response.status})`);
  return response.json();
}
export const config = json(new URL('runtime-config.json', root));
export async function getStatus() {
  return (await config).static ? {jev:false,static:true} : json('/api/status');
}
export async function getResults() {
  return json((await config).static ? new URL('data/results.json', root) : '/api/results');
}
export async function getReplayIndex(run) {
  return json((await config).static
    ? new URL(`data/replays/${encodeURIComponent(run)}/index.json`, root)
    : `/api/replays?${new URLSearchParams({run})}`);
}
export async function getReplay({run,level,agent,seed}) {
  return json((await config).static
    ? new URL(`data/replays/${encodeURIComponent(run)}/${level}-${encodeURIComponent(agent)}-${seed}.json`, root)
    : `/api/replay?${new URLSearchParams({run,level,agent,seed})}`);
}
