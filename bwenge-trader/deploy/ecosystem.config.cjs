// PM2 process for trader.bwenge.space. Started by the "Deploy trader" workflow: pm2 startOrReload deploy/ecosystem.config.cjs
const path = require('node:path');
module.exports = {
  apps: [{
    name: 'bwenge-trader',
    cwd: path.resolve(__dirname, '..'),
    script: 'apps/server/dist/server.mjs',
    node_args: '--env-file=.env', // bwenge-trader/.env on the server holds TWELVEDATA_API_KEY and optional TRADER_PASSWORD
    instances: 1, exec_mode: 'fork', watch: false, max_memory_restart: '300M',
    env: { NODE_ENV: 'production', PORT: 5180, HOST: '127.0.0.1' },
  }],
};
