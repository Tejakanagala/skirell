import { config, assertProductionConfig } from './config.js';
import { initDb } from './db.js';
import { seedSampleData } from './seed.js';
import { createApp } from './app.js';
import { startSweeper } from './sweeper.js';
import { gatewayMode } from './razorpay.js';

assertProductionConfig();
initDb(config.dbPath);
if (config.seedSample) seedSampleData();
startSweeper();

createApp().listen(config.port, () => {
  console.log(`Skirell listening on :${config.port} (env=${config.env}, payments=${gatewayMode()}, otp=${config.otp.provider})`);
  if (gatewayMode() === 'mock') console.warn('⚠ Razorpay keys not set – using MOCK payments (development only)');
});
