// Runs one episode per message off the main thread. Posts back the summary row (no trace).
import {runLocalEpisode} from './simulate.js';

self.onmessage = async ({data: job}) => {
  const result = await runLocalEpisode({...job, mode: 'raw'});
  self.postMessage({jobId: job.jobId, result});
};
