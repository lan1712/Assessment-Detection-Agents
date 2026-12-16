import { startPipeline } from '../processing/pipeline.js';

startPipeline()
  .then((close) => {
    console.log('Worker #51 | synthetic | MOCK | waiting for jobs');
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      void close().catch(() => {
        process.exitCode = 1;
      });
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  })
  .catch(() => {
    console.error('Worker failed to start. Check synthetic profile, local config, prompt and MySQL.');
    process.exitCode = 1;
  });
