import { config, assertProductionConfig } from './config.js';
import { initDb } from './db.js';
import { seedSampleData, seedCore } from './seed.js';
import { createApp } from './app.js';
import { startSweeper } from './sweeper.js';
import { gatewayMode } from './razorpay.js';
import { seedIngredientTestData } from './ingredient/seed.js';

assertProductionConfig();
initDb(config.dbPath);
seedCore();
if (config.seedSample) { seedSampleData(); seedIngredientTestData(); }
startSweeper();

createApp().listen(config.port, () => {
  console.log(`Skirell listening on :${config.port} (env=${config.env}, payments=${gatewayMode()}, otp=${config.otp.provider})`);
  if (gatewayMode() === 'mock') console.warn('⚠ Razorpay keys not set – using MOCK payments (development only)');
});
